"""RES015 Research Report Generation and RES025 Research Export.

Statistical results are run through the project (``ResultsService``), stored with their parameters and explained either by rule or, optionally, by the model - whose explanation is rejected if
it states any number that is not in the computed result or claims proof/causation.  The report generator assembles an IMRaD report from what the project actually contains (proposal sections,
literature-review drafts, methodology notes, saved results, contradictions and gaps, evidence-backed discussion) and marks every section either ``generated`` or ``scaffold`` with explicit
TO DO markers for what is missing - it never fabricates content to fill a gap.  The report is committed to the project's version-controlled document.

Export packages a project as a reproducible zip: the report in Markdown/HTML/DOCX/PDF, references as BibTeX, RIS and CSL-JSON, sources and evidence as CSV, an annotated bibliography, the notes,
the timeline as an iCalendar file, the research log and a manifest with SHA-256 checksums, model names used and counts.
"""
from __future__ import annotations
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..doc.convert import build as doc_build
from ..doc.structure import analyze
from ..edu.summarize import textrank
from ..errors import NotFound, ValidationError
from .citations import build_bibliography, to_bibtex, to_csl, to_ris
from .common import Analyses, Projects, ResLLM, cite_keys_in
from .stats import run_test, unsupported_numbers

EXPLAIN_SCHEMA = {"type": "object", "required": ["explanation"], "properties": {"explanation": {"type": "string", "minLength": 30}}}
DISCUSS_SCHEMA = {"type": "object", "required": ["text"], "properties": {"text": {"type": "string", "minLength": 80}}}
ABSOLUTE = re.compile(r"(?i)\b(?:proves?|proved|proven|definitively|undoubtedly|causes?|caused by|guarantees?)\b")
REPORT_KINDS = {"imrad": ["abstract", "introduction", "literature", "methods", "results", "discussion", "conclusion", "references"], "short": ["abstract", "introduction", "methods", "results", "conclusion", "references"]}
TITLES = {"abstract": "Abstract", "introduction": "Introduction", "literature": "Literature Review", "methods": "Methodology", "results": "Results", "discussion": "Discussion", "conclusion": "Conclusion", "references": "References"}


class ResultsService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    def run(self, p: Principal, pid: str, test: str, body: dict, label: str, *, save: bool = True) -> dict:
        self.pr.writable(p, pid)
        if not label.strip():
            raise ValidationError("label is required (e.g. 'H1: training vs performance')")
        res = run_test(test, body)
        rid = None
        if save:
            rid = new_id("rst")
            self.an.put(p, pid, "stats", rid, {"id": rid, "label": label.strip()[:120], "test": test, "input_summary": {k: (len(v) if isinstance(v, list) else "...") for k, v in body.items() if k != "alpha"}, "result": res, "at": now()}, replace=False)
            self.pr.log(p, pid, "stats.run", rid, {"test": test, "label": label[:60], "significant": res.get("significant")})
        return {"id": rid, "label": label, "test": test, "result": res}

    def list(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        return [{"id": r["id"], "label": r["label"], "test": r["test"], "apa": r["result"].get("apa"), "significant": r["result"].get("significant"), "reading": r["result"].get("reading")} for r in self.an.all(pid, "stats")]

    def explain(self, p: Principal, pid: str, rid: str, *, use_model: bool = False, audience: str = "student") -> dict:
        self.pr.project(p, pid)
        r = next((x for x in self.an.all(pid, "stats") if x["id"] == rid), None)
        if not r:
            raise NotFound("result not found")
        res = r["result"]
        out = {"id": rid, "label": r["label"], "reading": res.get("reading"), "apa": res.get("apa"), "warnings": res.get("warnings", []), "method": "rules"}
        if use_model:
            facts = json.dumps({k: res[k] for k in res if k in ("test", "apa", "p", "significant", "effect", "reading", "warnings", "groups", "r", "r_squared", "cohens_d", "eta_squared", "cramers_v", "mean_difference", "ci95")}, default=str)[:1500]

            def validate(d):
                t, iss = d.get("explanation", ""), []
                bad = unsupported_numbers(t, res)
                if bad:
                    iss.append(f"numbers not in the result: {bad[:5]}")
                if ABSOLUTE.search(t):
                    iss.append("do not use words like proves/causes/guarantees; statistics here show association unless the design is experimental")
                return iss
            m = self.llm.structured(p, "stats-explain", f"Explain this statistical result to a {audience} in 3-5 plain sentences. Use only numbers from RESULT. Mention the effect size and one limitation.", EXPLAIN_SCHEMA, context="RESULT:\n" + facts,
                                    classification="internal", max_tokens=400, validators=[validate], soft=True)
            d = m.data if isinstance(m.data, dict) else {}
            if d.get("explanation") and not validate(d):
                out.update({"explanation": d["explanation"], "method": "model (verified against the result)", "model": m.model})
            else:
                out.update({"method": "rules (the model explanation failed verification)", "model_issues": validate(d) if d else ["no output"]})
        return out


class ReportService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    def _section(self, p, pid, key, style, use_model) -> dict:
        pr = self.pr.project(p, pid)
        have = {a["_subject"]: a for a in self.an.all(pid, "proposal-section")}
        text, status, notes = "", "scaffold", []
        if key == "introduction":
            parts = [have[k]["text"] for k in ("background", "problem") if k in have]
            qs = [r["text"] for r in self.db.query("SELECT text FROM res_questions WHERE project_id=? AND status='selected' ORDER BY created_at", [pid])]
            if parts:
                text, status = "\n\n".join(parts), "generated"
            if qs:
                text += ("\n\n" if text else "") + "This study addressed the following research questions:\n" + "\n".join(f"{i}. {q}" for i, q in enumerate(qs, 1))
                status = "generated" if text else status
            if not parts:
                notes.append("write the background and problem statement (proposal sections) or add text here")
        elif key == "literature":
            drafts = self.an.all(pid, "review-draft")
            if drafts:
                text, status = "\n\n".join(f"### {d['section']}\n\n{d['draft']}" for d in drafts), "generated"
            else:
                notes.append("no literature review drafts yet: analyse sources, find themes and draft the sections")
        elif key == "methods":
            parts = [have[k]["text"] for k in ("methodology", "ethics") if k in have]
            rec = self.an.get(pid, "method-recommendation")
            if parts:
                text, status = "\n\n".join(parts), "generated"
            elif rec:
                text, status = rec.get("summary", ""), "generated"
            else:
                notes.append("describe design, sampling, instruments, data collection, analysis and ethics")
        elif key == "results":
            res = self.an.all(pid, "stats")
            if res:
                lines = []
                for i, r in enumerate(res, 1):
                    x = r["result"]
                    lines.append(f"### {r['label']}\n\n{x.get('reading', '')} ({x.get('apa', '')}).")
                    if x.get("warnings"):
                        lines.append("Note: " + " ".join(x["warnings"]))
                text, status = "\n\n".join(lines), "generated"
            else:
                notes.append("run the statistical tests and save the results in the project")
        elif key == "discussion":
            res = self.an.all(pid, "stats")
            ev = self.db.query("SELECT e.text, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? AND e.kind IN ('finding','statistic') ORDER BY s.cite_key LIMIT 12", [pid])
            if res and ev and use_model:
                allowed = {e["cite_key"] for e in ev}
                ctx = "RESULTS:\n" + "\n".join(f"- {r['label']}: {r['result'].get('apa')} {r['result'].get('reading')}" for r in res) + "\nPRIOR EVIDENCE:\n" + "\n".join(f"[{e['cite_key']}] {e['text']}" for e in ev)

                def validate(d):
                    t = d.get("text", "")
                    iss = [f"[{k}] is not a source with evidence" for k in set(cite_keys_in(t)) - allowed]
                    if ABSOLUTE.search(t):
                        iss.append("avoid 'proves/causes'; interpret cautiously")
                    return iss
                m = self.llm.structured(p, "report-discussion", "Write a discussion of 2-3 paragraphs comparing the RESULTS with the PRIOR EVIDENCE. Cite as [cite_key]. State limitations. Do not add numbers or sources.", DISCUSS_SCHEMA, context=ctx, classification="internal", max_tokens=800, validators=[validate], soft=True)
                d = m.data if isinstance(m.data, dict) else {}
                if d.get("text") and not validate(d):
                    text, status = d["text"], "generated"
                else:
                    notes.append("the model's discussion did not pass verification and was not used")
            if not text:
                con = [c for c in self.db.query("SELECT detail, severity FROM res_contradictions WHERE project_id=? AND status='open'", [pid])]
                gaps = self.an.get(pid, "gaps")
                bullets = []
                if res:
                    bullets += [f"- Result: {r['label']} - {r['result'].get('reading', '')}" for r in res]
                if con:
                    bullets.append(f"- {len(con)} unresolved disagreement(s) between sources should be discussed.")
                if gaps:
                    bullets += [f"- Gap addressed: {g['statement']}" for g in gaps["gaps"][:3]]
                text = ("[TO DO: interpret these points against the literature]\n" + "\n".join(bullets)) if bullets else ""
                notes.append("write the discussion: interpret the results against the literature and state limitations")
        elif key == "conclusion":
            qs = self.db.query("SELECT text FROM res_questions WHERE project_id=? AND status='selected'", [pid])
            if qs:
                text = "[TO DO: answer each research question]\n" + "\n".join(f"- {q['text']}" for q in qs)
            notes.append("state what was found for each question, implications and recommendations")
        elif key == "abstract":
            others = [self._section(p, pid, k, style, False) for k in ("introduction", "methods", "results")]
            joined = " ".join(o["text"] for o in others if o["status"] == "generated")
            if len(joined.split()) > 60:
                sents = textrank(joined, 5)
                text, status = " ".join(s for _, s, _ in sents), "generated"
            else:
                notes.append("the abstract is built from the introduction, methods and results once those exist")
        elif key == "references":
            keys = set()
            for k in ("introduction", "literature", "methods", "results", "discussion"):
                keys |= set(cite_keys_in(self._section(p, pid, k, style, False)["text"])) if k != "references" else set()
            rows = [{"key": r["cite_key"], "ref": {**jloads(r["data"], {}), "type": r["source_type"] or "journal"}} for r in self.db.query("SELECT cite_key, data, source_type FROM res_sources WHERE project_id=?", [pid]) if r["cite_key"] in keys]
            if rows:
                bib = build_bibliography(rows, style, order=sorted(keys))
                text, status = "\n\n".join(e["reference"] for e in bib["entries"]), "generated"
            else:
                notes.append("no citations were found in the report text")
        return {"key": key, "title": TITLES[key], "text": text.strip(), "status": status if text.strip() else "scaffold", "notes": notes}

    def _apply_style(self, text: str, keys_style: dict, style: str) -> str:
        return text

    def generate(self, p: Principal, pid: str, *, kind: str = "imrad", use_model: bool = False, commit: bool = True, style: str | None = None, title: str | None = None) -> dict:
        pr = self.pr.writable(p, pid)
        if kind not in REPORT_KINDS:
            raise ValidationError("kind must be one of " + ", ".join(REPORT_KINDS))
        style = style or pr["settings"].get("citation_style", "apa7")
        secs = [self._section(p, pid, k, style, use_model) for k in REPORT_KINDS[kind]]
        md = [f"# {title or pr['title']}", ""]
        for s in secs:
            md += [f"## {s['title']}", "", s["text"] or f"[TO DO: {s['notes'][0] if s['notes'] else 'write this section'}]", ""]
        text = "\n".join(md)
        # in-text keys -> author-date or numbers
        keys_used = list(dict.fromkeys(cite_keys_in(text)))
        rows = {r["cite_key"]: {"key": r["cite_key"], "ref": {**jloads(r["data"], {}), "type": r["source_type"] or "journal"}} for r in self.db.query("SELECT cite_key, data, source_type FROM res_sources WHERE project_id=?", [pid])}
        if keys_used:
            bib = build_bibliography([rows[k] for k in keys_used if k in rows], style, order=keys_used)
            by_key = {e["key"]: e for e in bib["entries"]}
            text = re.sub(r"\[([a-z][a-z0-9\-]*\d{4}[a-z]?)\]", lambda m: by_key[m.group(1)]["in_text"] if m.group(1) in by_key else m.group(0), text)
        placeholders = len(re.findall(r"\[TO DO", text))
        wc = len(text.split())
        res = {"kind": kind, "style": style, "sections": [{k: v for k, v in s.items() if k != "text"} | {"words": len(s["text"].split())} for s in secs], "words": wc, "placeholders": placeholders, "complete": placeholders == 0 and all(s["status"] == "generated" for s in secs), "text": text}
        if commit:
            doc = self.db.one("SELECT id FROM res_documents WHERE project_id=? AND kind='report' ORDER BY created_at LIMIT 1", [pid])
            vcs = self.app.res.vcs
            if doc:
                try:
                    c = vcs.commit(p, doc["id"], text, "Regenerate report")
                    res.update({"document_id": doc["id"], "version": c["id"]})
                except ValidationError:
                    res.update({"document_id": doc["id"], "unchanged": True})
            else:
                d = vcs.create(p, pid, (title or pr["title"]) + " - Report", text, kind="report", message="Generate report")
                res.update({"document_id": d["id"], "version": d["head"]})
        self.pr.log(p, pid, "report.generated", res.get("document_id"), {"kind": kind, "words": wc, "placeholders": placeholders})
        return res

    # ---------------------------------------------------------------- RES025
    def export(self, p: Principal, pid: str, *, formats: list[str] | None = None, style: str | None = None) -> tuple[bytes, dict]:
        pr = self.pr.project(p, pid)
        formats = formats or ["md", "html", "docx", "pdf"]
        bad = [f for f in formats if f not in ("md", "html", "docx", "pdf")]
        if bad:
            raise ValidationError("formats must be from md, html, docx, pdf")
        style = style or pr["settings"].get("citation_style", "apa7")
        doc = self.db.one("SELECT id FROM res_documents WHERE project_id=? AND kind='report' ORDER BY created_at DESC LIMIT 1", [pid])
        report = self.app.res.vcs.get(p, doc["id"])["content"] if doc else self.generate(p, pid, commit=False, style=style)["text"] if ROLE_OK(self, p, pid) else None
        if report is None:
            raise ValidationError("this project has no report yet; ask an editor to generate one")
        files: dict[str, bytes] = {}
        st = analyze(report)
        for f in formats:
            files[f"report.{f}"] = doc_build(pr["title"], report, st, {"md": "md", "html": "html", "docx": "docx", "pdf": "pdf"}[f])
        srcs = self.db.query("SELECT * FROM res_sources WHERE project_id=? ORDER BY cite_key", [pid])
        items = [{"key": s["cite_key"], "ref": {**jloads(s["data"], {}), "type": s["source_type"] or "journal"}} for s in srcs]
        if items:
            files["references.bib"] = to_bibtex(items).encode()
            files["references.ris"] = to_ris(items).encode()
            files["references.csl.json"] = to_csl(items).encode()
            bib = build_bibliography(items, style if style != "vancouver" else "apa7")
            files["bibliography.txt"] = bib["text"].encode()
        buf = io.StringIO(); w = csv.writer(buf)
        w.writerow(["cite_key", "title", "authors", "year", "type", "venue", "doi", "design", "reliability_grade", "reliability_score"])
        for s in srcs:
            d, cl, rel = jloads(s["data"], {}), jloads(s["classification"], {}), jloads(s["reliability"], {})
            w.writerow([s["cite_key"], d.get("title"), "; ".join(f"{a.get('family', '')}, {a.get('given', '')}" for a in d.get("authors", [])), d.get("year"), s["source_type"], d.get("container"), d.get("doi"), (cl.get("designs") or [{}])[0].get("design"), rel.get("grade"), rel.get("overall")])
        files["sources.csv"] = buf.getvalue().encode()
        buf = io.StringIO(); w = csv.writer(buf)
        w.writerow(["cite_key", "kind", "text", "metric", "value", "unit", "polarity", "strength", "locator", "tags"])
        for e in self.db.query("SELECT e.*, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? ORDER BY s.cite_key, e.start_char", [pid]):
            w.writerow([e["cite_key"], e["kind"], e["quote"], e["metric"], e["value"], e["unit"], e["polarity"], e["strength"], e["locator"], ",".join(jloads(e["tags"], []))])
        files["evidence.csv"] = buf.getvalue().encode()
        ann = [f"# Annotated bibliography: {pr['title']}", ""]
        for s in srcs:
            d, rel = jloads(s["data"], {}), jloads(s["reliability"], {})
            ev = self.db.query("SELECT quote, kind FROM res_evidence WHERE source_id=? AND kind IN ('finding','statistic') ORDER BY start_char LIMIT 3", [s["id"]])
            ann += [f"## {s['cite_key']}: {d.get('title')}", f"*{d.get('container') or s['source_type']}, {d.get('year') or 'n.d.'}*" + (f" - reliability: {rel.get('grade')} ({rel.get('overall')})" if rel else ""), ""] + [f"- \"{e['quote'][:240]}\"" for e in ev] + [""]
        files["annotated_bibliography.md"] = "\n".join(ann).encode()
        notes = ["# Notes", ""] + [f"## {n['title']}\n\n{n['body']}\n" for n in self.db.query("SELECT title, body FROM res_notes WHERE project_id=? ORDER BY created_at", [pid])]
        files["notes.md"] = "\n".join(notes).encode()
        if self.db.scalar("SELECT COUNT(*) FROM res_tasks WHERE project_id=?", [pid], default=0):
            files["timeline.ics"] = self.app.res.timeline.ics(p, pid).encode()
        log = ["# Research log", ""] + [f"- {datetime.fromtimestamp(a['at'], timezone.utc).strftime('%Y-%m-%d %H:%M')} {a['actor']}: {a['action']} {a['target'] or ''}" for a in reversed(self.app.res.workspace.activity(p, pid, limit=200))]
        files["research_log.md"] = "\n".join(log).encode()
        models = sorted({r["model"] for r in self.db.query("SELECT DISTINCT model FROM res_analyses WHERE project_id=? AND model IS NOT NULL", [pid])})
        manifest = {"project": {"id": pid, "title": pr["title"]}, "exported_by": p.user_id, "exported_at": datetime.now(timezone.utc).isoformat(), "citation_style": style, "models_used": models,
                    "counts": {"sources": len(srcs), "evidence": self.db.scalar("SELECT COUNT(*) FROM res_evidence WHERE project_id=?", [pid], default=0), "notes": self.db.scalar("SELECT COUNT(*) FROM res_notes WHERE project_id=?", [pid], default=0)},
                    "report_version": self.db.scalar("SELECT head FROM res_doc_branches WHERE document_id=? AND name='main'", [doc["id"]]) if doc else None,
                    "files": {n: {"sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b)} for n, b in sorted(files.items())}, "software": "SILAS RES (MAU Business College)"}
        files["manifest.json"] = json.dumps(manifest, indent=1, ensure_ascii=False).encode()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for n, b in sorted(files.items()):
                z.writestr(zipfile.ZipInfo(n, date_time=(2026, 1, 1, 0, 0, 0)), b, zipfile.ZIP_DEFLATED)
        data = buf.getvalue()
        self.db.insert("res_exports", {"id": new_id("rex"), "project_id": pid, "tenant_id": p.tenant_id, "kind": "bundle", "sha256": hashlib.sha256(data).hexdigest(), "size_bytes": len(data), "manifest": jdumps(manifest), "created_by": p.user_id, "created_at": now()})
        self.pr.log(p, pid, "project.exported", None, {"files": len(files), "bytes": len(data)})
        self.app.metering.record("res.exports", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return data, manifest

    def exports(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        return [{"id": r["id"], "sha256": r["sha256"], "bytes": r["size_bytes"], "at": r["created_at"], "files": len(jloads(r["manifest"], {}).get("files", {}))} for r in self.db.query("SELECT * FROM res_exports WHERE project_id=? ORDER BY created_at DESC", [pid])]


def ROLE_OK(svc, p, pid) -> bool:
    from .common import ROLE_RANK
    return ROLE_RANK.get(svc.pr.role(p, pid) or "", 0) >= ROLE_RANK["editor"]
