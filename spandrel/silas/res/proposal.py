"""RES004 Research Proposal Assistance.

Section-by-section drafting grounded in the project: the model sees the selected research questions, the project description and the evidence items of the project's sources, and a draft is
rejected if it cites a source that is not in the project, states a figure that is not in the supplied facts, or is far over the section's word limit.  Around the drafting sit deterministic tools:
an objectives <-> research questions <-> methods alignment matrix, a budget calculator (categories, contingency, totals, sanity checks), a work-plan table built from the project's timeline
(critical path included), a completeness check against the proposal checklist and a one-call assembly of the full proposal text (with references) into the project's version-controlled document.
"""
from __future__ import annotations
import math
import re

from ..ai.textkit import nstems, cosine, tfidf_vectors
from ..core.security import Principal
from ..core.util import jloads
from ..doc.checks import CHECKLISTS, completeness_report
from ..doc.structure import analyze
from ..edu.common import numbers_in
from ..errors import NotFound, ValidationError
from .citations import build_bibliography
from .common import Analyses, Projects, ResLLM, cite_keys_in

SECTIONS = {
    "background": {"title": "Background of the Study", "words": 250, "guide": "Set the context, define key concepts and show why the topic matters in the Kenyan setting, citing sources."},
    "problem": {"title": "Statement of the Problem", "words": 180, "guide": "State what is not known or not working, with evidence that it is a problem, and why it needs study."},
    "objectives": {"title": "Research Objectives", "words": 120, "guide": "One general objective and 3-4 specific objectives that match the research questions."},
    "significance": {"title": "Significance of the Study", "words": 150, "guide": "Who benefits (practice, policy, theory) and how."},
    "literature": {"title": "Literature Review Outline", "words": 250, "guide": "Group the sources into themes and state what each theme tells us and where the gap lies."},
    "methodology": {"title": "Research Methodology", "words": 300, "guide": "Design, population, sampling and sample size, instruments, validity/reliability, data collection and analysis."},
    "ethics": {"title": "Ethical Considerations", "words": 150, "guide": "Consent, confidentiality, approvals (institutional ethics, NACOSTI), data protection."},
    "outcomes": {"title": "Expected Outcomes", "words": 100, "guide": "What the study will produce."}}
DRAFT_SCHEMA = {"type": "object", "required": ["text"], "properties": {"text": {"type": "string", "minLength": 60}}}
METHOD_TERMS = {"survey": ["survey", "questionnaire", "likert", "respondents"], "interviews": ["interview", "focus group", "qualitative"], "experiment": ["experiment", "treatment", "control group", "randomi"], "case": ["case study", "case"],
                "documents": ["document analysis", "content analysis", "secondary data"], "regression": ["regression", "correlation", "anova", "t-test", "chi-square", "inferential"], "thematic": ["thematic", "coding", "themes"], "descriptive": ["descriptive statistics", "frequencies", "means"]}


def parse_list_section(text: str, heads: tuple[str, ...]) -> list[str]:
    m = re.search(r"(?is)(?:^|\n)\s*(?:#+\s*)?(?:\d+[.)]?\s*)?(?:" + "|".join(heads) + r")[^\n]*\n(.*?)(?=\n\s*(?:#+\s*)?(?:\d+[.)]?\s*)?[A-Z][A-Za-z ]{3,40}\s*\n|\Z)", text)
    if not m:
        return []
    items = [re.sub(r"^\s*(?:[-*\u2022]|\d+[.)]|\(?[a-z]\)|RQ\s?\d+:?|RO\s?\d+:?)\s*", "", l).strip() for l in m.group(1).splitlines() if l.strip()]
    return [i for i in items if len(i.split()) >= 4]


def alignment(text: str) -> dict:
    objectives = parse_list_section(text, ("objectives?", "research objectives?", "specific objectives?"))
    rqs = parse_list_section(text, ("research questions?",))
    if not rqs:
        rqs = [m.group(1).strip() for m in re.finditer(r"(?im)^\s*(?:RQ\s?\d+[:.]?|\d+[.)])\s*([^\n]*\?)", text)]
    methods_text = ""
    m = re.search(r"(?is)(?:^|\n)\s*(?:#+\s*)?(?:\d+[.)]?\s*)?(?:research )?methodolog(?:y|ies)[^\n]*\n(.*?)(?=\n\s*(?:#+\s*)?(?:\d+[.)]?\s*)?[A-Z][A-Za-z ]{3,40}\s*\n|\Z)", text)
    methods_text = m.group(1) if m else ""
    methods = sorted(k for k, terms in METHOD_TERMS.items() if any(t in methods_text.lower() for t in terms))
    matrix, issues = [], []
    if objectives and rqs:
        vecs, _ = tfidf_vectors(objectives + rqs)
        ov, qv = vecs[:len(objectives)], vecs[len(objectives):]
        for i, o in enumerate(objectives):
            sims = [(cosine(ov[i], q), j) for j, q in enumerate(qv)]
            best = max(sims)
            matrix.append({"objective": o[:140], "best_question": rqs[best[1]][:140], "similarity": round(best[0], 3), "aligned": best[0] >= 0.15})
        for j, q in enumerate(rqs):
            if not any(cosine(qv[j], ov[i]) >= 0.15 for i in range(len(objectives))):
                issues.append({"kind": "question_without_objective", "text": q[:140]})
        for row in matrix:
            if not row["aligned"]:
                issues.append({"kind": "objective_without_question", "text": row["objective"]})
    elif not objectives:
        issues.append({"kind": "no_objectives", "text": "no 'Objectives' list found"})
    elif not rqs:
        issues.append({"kind": "no_questions", "text": "no research questions found"})
    if objectives and rqs and len(objectives) != len(rqs):
        issues.append({"kind": "count_mismatch", "text": f"{len(objectives)} objectives but {len(rqs)} research questions; they normally correspond one to one"})
    if not methods:
        issues.append({"kind": "no_methods", "text": "the methodology section does not name a recognisable design or analysis"})
    qtypes = {"causal": r"effect|impact|influence", "relationship": r"relationship|association", "comparative": r"difference|compare"}
    needs_infer = any(re.search(rx, " ".join(rqs).lower()) for rx in qtypes.values())
    if needs_infer and "regression" not in methods and methods:
        issues.append({"kind": "method_cannot_answer", "text": "the questions ask about effects, relationships or differences but no inferential analysis (regression, correlation, t-test, ANOVA) is named"})
    return {"objectives": len(objectives), "research_questions": len(rqs), "methods_detected": methods, "matrix": matrix, "issues": issues, "aligned": not issues}


def budget(items: list[dict], *, contingency_pct: float = 10.0, currency: str = "KES") -> dict:
    if not items:
        raise ValidationError("add at least one budget line")
    if not 0 <= contingency_pct <= 50:
        raise ValidationError("contingency_pct must be between 0 and 50")
    lines, cats = [], {}
    for i, it in enumerate(items, 1):
        try:
            qty, unit = float(it.get("quantity", 1)), float(it.get("unit_cost"))
        except (TypeError, ValueError):
            raise ValidationError(f"line {i}: quantity and unit_cost must be numbers")
        if qty < 0 or unit < 0:
            raise ValidationError(f"line {i}: negative amounts are not allowed")
        desc = (it.get("description") or "").strip()
        if not desc:
            raise ValidationError(f"line {i}: description is required")
        cat = (it.get("category") or "other").strip().lower()
        total = round(qty * unit, 2)
        cats[cat] = round(cats.get(cat, 0) + total, 2)
        lines.append({"line": i, "description": desc, "category": cat, "quantity": qty, "unit_cost": unit, "total": total})
    sub = round(sum(l["total"] for l in lines), 2)
    cont = round(sub * contingency_pct / 100, 2)
    grand = round(sub + cont, 2)
    warn = []
    if contingency_pct < 5:
        warn.append("contingency under 5% leaves no room for price changes")
    if sub <= 0:
        raise ValidationError("the budget total is zero: enter a unit cost for at least one line")
    if "personnel" in cats and cats["personnel"] / sub > 0.6:
        warn.append("personnel is more than 60% of the budget")
    for need in ("data collection", "dissemination"):
        if need not in cats:
            warn.append(f"no '{need}' category; check that these costs are covered")
    big = max(lines, key=lambda l: l["total"])
    if big["total"] / sub > 0.5 and len(lines) > 3:
        warn.append(f"'{big['description']}' is {round(100 * big['total'] / sub)}% of the total")
    return {"currency": currency, "lines": lines, "by_category": {k: {"total": v, "share": round(v / sub, 3) if sub else 0} for k, v in sorted(cats.items(), key=lambda kv: -kv[1])}, "subtotal": sub, "contingency_pct": contingency_pct, "contingency": cont, "grand_total": grand, "warnings": warn}


class ProposalService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    def sections(self) -> list[dict]:
        return [{"key": k, **v} for k, v in SECTIONS.items()]

    def _facts(self, p: Principal, pid: str) -> dict:
        pr = self.pr.project(p, pid)
        qs = [r["text"] for r in self.db.query("SELECT text FROM res_questions WHERE project_id=? AND status='selected' ORDER BY created_at", [pid])] or [r["text"] for r in self.db.query("SELECT text FROM res_questions WHERE project_id=? ORDER BY created_at LIMIT 4", [pid])]
        ev = {}
        for e in self.db.query("SELECT e.text, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? AND e.kind IN ('finding','statistic','claim','definition') ORDER BY s.cite_key, e.start_char", [pid]):
            ev.setdefault(e["cite_key"], [])
            if len(ev[e["cite_key"]]) < 3:
                ev[e["cite_key"]].append(e["text"])
        method = self.an.get(pid, "method-recommendation")
        return {"project": pr, "questions": qs, "evidence": ev, "method": method}

    def draft(self, p: Principal, pid: str, section: str, *, instructions: str = "") -> dict:
        self.pr.writable(p, pid)
        if section not in SECTIONS:
            raise ValidationError("section must be one of " + ", ".join(SECTIONS))
        spec, f = SECTIONS[section], self._facts(p, pid)
        if section in ("background", "problem", "literature") and not f["evidence"]:
            raise ValidationError("this section needs sources: add sources and extract evidence first")
        if section in ("objectives", "methodology") and not f["questions"]:
            raise ValidationError("add or select research questions first")
        allowed = set(f["evidence"])
        facts_lines = [f"PROJECT TITLE: {f['project']['title']}", f"DESCRIPTION: {f['project']['description'] or '-'}"] + [f"RESEARCH QUESTION {i + 1}: {q}" for i, q in enumerate(f["questions"])]
        if f["method"]:
            facts_lines.append("METHOD NOTES: " + str(f["method"].get("summary", ""))[:400])
        facts_lines += [f"[{k}] " + " ".join(v) for k, v in f["evidence"].items()]
        ctx = "\n".join(facts_lines)
        allowed_nums = {round(n, 2) for n in numbers_in(ctx)}
        limit = spec["words"]

        def validate(d):
            t, iss = d.get("text", ""), []
            iss += [f"[{k}] is not a source in this project" for k in set(cite_keys_in(t)) - allowed]
            bad = sorted({n for n in numbers_in(t) if round(n, 2) not in allowed_nums and not (1900 <= n <= 2100) and n > 4})
            if bad:
                iss.append(f"these numbers are not in the supplied facts: {bad[:5]}")
            if len(t.split()) > limit * 1.4:
                iss.append(f"too long: {len(t.split())} words, limit about {limit}")
            return iss
        r = self.llm.structured(p, "proposal-section", f"Write the '{spec['title']}' section of a research proposal (about {limit} words). {spec['guide']} Cite sources only as [cite_key]. Use only the FACTS. {instructions}", DRAFT_SCHEMA,
                                context="FACTS:\n" + ctx, classification="internal", max_tokens=min(1400, limit * 4), validators=[validate], soft=True)
        d = r.data if isinstance(r.data, dict) else {}
        if not d.get("text"):
            raise ValidationError("the model did not return a draft")
        issues = validate(d)
        res = {"section": section, "title": spec["title"], "text": d["text"].strip(), "words": len(d["text"].split()), "word_limit": limit, "cited": sorted(set(cite_keys_in(d["text"]))), "issues": issues, "grounded": not issues, "model": r.model}
        self.an.put(p, pid, "proposal-section", section, res, model=r.model)
        self.pr.log(p, pid, "proposal.drafted", section, {"grounded": res["grounded"], "words": res["words"]})
        return res

    def save_section(self, p: Principal, pid: str, section: str, text: str) -> dict:
        self.pr.writable(p, pid)
        if section not in SECTIONS:
            raise ValidationError("section must be one of " + ", ".join(SECTIONS))
        keys = {r["cite_key"] for r in self.db.query("SELECT cite_key FROM res_sources WHERE project_id=?", [pid])}
        unknown = sorted(set(cite_keys_in(text)) - keys)
        if unknown:
            raise ValidationError("the text cites keys that are not sources in this project", detail={"unknown": unknown})
        res = {"section": section, "title": SECTIONS[section]["title"], "text": text.strip(), "words": len(text.split()), "word_limit": SECTIONS[section]["words"], "cited": sorted(set(cite_keys_in(text))), "issues": [], "grounded": True, "model": None, "edited_by": p.user_id}
        self.an.put(p, pid, "proposal-section", section, res)
        return res

    def saved(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        have = {a["_subject"]: a for a in self.an.all(pid, "proposal-section")}
        return [{"key": k, "title": v["title"], "present": k in have, "words": have[k]["words"] if k in have else 0, "word_limit": v["words"], "grounded": have[k]["grounded"] if k in have else None} for k, v in SECTIONS.items()]

    def alignment(self, p: Principal, pid: str | None, text: str | None = None) -> dict:
        p.require("res.use")
        if pid:
            self.pr.project(p, pid)
        if not text:
            if not pid:
                raise ValidationError("provide text or a project")
            text = self.assemble_text(p, pid)
        return alignment(text)

    def budget(self, p: Principal, items: list[dict], *, contingency_pct: float = 10.0, currency: str = "KES", project_id: str | None = None) -> dict:
        p.require("res.use")
        res = budget(items, contingency_pct=contingency_pct, currency=currency)
        if project_id:
            self.pr.writable(p, project_id)
            self.an.put(p, project_id, "budget", None, res)
            self.pr.log(p, project_id, "proposal.budget", None, {"grand_total": res["grand_total"]})
        return res

    def workplan(self, p: Principal, pid: str) -> dict:
        s = self.app.res.timeline.schedule(p, pid)
        rows = [{"task": t["title"], "start": t["es"], "end": t["ef"], "working_days": t["duration"], "critical": t["critical"], "depends_on": len(t["depends_on"])} for t in sorted(s["tasks"], key=lambda t: (t["es"], t["ef"]))]
        return {"start": s["start"], "finish": s["finish"], "tasks": rows, "critical_path": s["critical_path"]}

    def assemble_text(self, p: Principal, pid: str, *, style: str | None = None) -> str:
        pr = self.pr.project(p, pid)
        style = style or pr["settings"].get("citation_style", "apa7")
        parts = [f"# {pr['title']}", "", "Research Proposal", ""]
        have = {a["_subject"]: a for a in self.an.all(pid, "proposal-section")}
        qs = [r["text"] for r in self.db.query("SELECT text FROM res_questions WHERE project_id=? AND status='selected' ORDER BY created_at", [pid])]
        for key, spec in SECTIONS.items():
            parts += [f"## {spec['title']}", ""]
            if key == "objectives" and key not in have and qs:
                parts += ["Specific objectives:"] + [f"{i}. {self.app.res.topics.evaluate(p, q)['objective']}" for i, q in enumerate(qs, 1)] + [""]
            elif key in have:
                parts += [have[key]["text"], ""]
            else:
                parts += [f"[TO DO: write the {spec['title'].lower()}]", ""]
            if key == "objectives" and qs:
                parts += ["Research questions:"] + [f"{i}. {q}" for i, q in enumerate(qs, 1)] + [""]
        b = self.an.get(pid, "budget")
        if b:
            parts += ["## Budget", "", "| Item | Category | Quantity | Unit cost | Total |", "| --- | --- | --- | --- | --- |"] + [f"| {l['description']} | {l['category']} | {l['quantity']:g} | {l['unit_cost']:,.0f} | {l['total']:,.0f} |" for l in b["lines"]] + \
                     [f"| Contingency ({b['contingency_pct']:g}%) | | | | {b['contingency']:,.0f} |", f"| Total ({b['currency']}) | | | | {b['grand_total']:,.0f} |", ""]
        if self.db.scalar("SELECT COUNT(*) FROM res_tasks WHERE project_id=?", [pid], default=0):
            wp = self.workplan(p, pid)
            parts += ["## Work Plan", "", "| Activity | Start | End | Working days |", "| --- | --- | --- | --- |"] + [f"| {t['task']} | {t['start']} | {t['end']} | {t['working_days']} |" for t in wp["tasks"]] + [""]
        cited = sorted({k for a in have.values() for k in a["cited"]})
        rows = [{"key": r["cite_key"], "ref": {**jloads(r["data"], {}), "type": r["source_type"] or "journal"}} for r in self.db.query("SELECT cite_key, data, source_type FROM res_sources WHERE project_id=?", [pid]) if r["cite_key"] in cited]
        if rows:
            bib = build_bibliography(rows, style if style != "vancouver" else "apa7", order=cited)
            parts += ["## References", ""] + [e["reference"] + "\n" for e in bib["entries"]]
        return "\n".join(parts)

    def assemble(self, p: Principal, pid: str, *, message: str = "Assemble proposal") -> dict:
        self.pr.writable(p, pid)
        text = self.assemble_text(p, pid)
        doc = self.db.one("SELECT id FROM res_documents WHERE project_id=? AND kind='proposal' ORDER BY created_at LIMIT 1", [pid])
        vcs = self.app.res.vcs
        if doc:
            try:
                c = vcs.commit(p, doc["id"], text, message)
                return {"document_id": doc["id"], "version": c["id"], "words": len(text.split()), "placeholders": len(re.findall(r"\[TO DO", text))}
            except ValidationError:
                return {"document_id": doc["id"], "unchanged": True, "words": len(text.split()), "placeholders": len(re.findall(r"\[TO DO", text))}
        d = vcs.create(p, pid, self.pr.project(p, pid)["title"] + " - Research Proposal", text, kind="proposal", message=message)
        return {"document_id": d["id"], "version": d["head"], "words": len(text.split()), "placeholders": len(re.findall(r"\[TO DO", text))}

    def check(self, p: Principal, pid: str) -> dict:
        text = self.assemble_text(p, pid)
        st = analyze(text)
        comp = completeness_report(text, st, CHECKLISTS["proposal"])
        al = alignment(text)
        have = {a["_subject"]: a for a in self.an.all(pid, "proposal-section")}
        over = [{"section": k, "words": a["words"], "limit": a["word_limit"]} for k, a in have.items() if a["words"] > a["word_limit"] * 1.3]
        todo = re.findall(r"\[TO DO: write the ([^\]]+)\]", text)
        return {"completeness": {"score": comp["score"], "missing": comp["missing"], "thin": comp["thin"]}, "alignment": {"aligned": al["aligned"], "issues": al["issues"]}, "sections_missing": todo, "over_word_limit": over,
                "ready": comp["score"] >= 80 and al["aligned"] and not todo and not over}
