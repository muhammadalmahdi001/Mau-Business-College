"""INS018 Institutional Reporting Assistance.

Builds the management and quality reports the college writes every term from data the platform already holds - assistant usage, service-desk performance, workflow turnaround, FAQ and
knowledge health, quality-framework compliance, calendar status, record housekeeping and any ANA dataset the author names.

Principles that keep a generated report honest:
* every figure carries the source it came from (``figures``); narrative sentences are built from those figures with fixed wording, never from a model;
* what the platform does not hold (enrolment numbers, finance results, ...) is **not invented**: the section is marked as a *gap* with what is needed and who normally holds it, so the author
  fills it in or attaches a dataset;
* reports are stored per author, can be exported as Markdown, HTML or Word, and say at the top exactly which period and data they cover.
"""
from __future__ import annotations

import html
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from . import docx_min
from .common import DAY_S, Finding, clip, fmt_date, need, norm, pct, text_field

TEMPLATES = {
    "term_summary": {"title": "Term summary report", "sections": ["calendar_status", "assistant_usage", "service_desk", "workflow_stats", "faq_health", "gap:Enrolment and retention figures:the Registrar's enrolment dataset", "gap:Financial position:the Finance Office"]},
    "quality_self_assessment": {"title": "Quality self-assessment report", "sections": ["qa_compliance", "records_health", "kb_health", "gap:Corrective actions and owners:the Quality Assurance Office"]},
    "service_performance": {"title": "Service performance report", "sections": ["service_desk", "workflow_stats", "office_load"]},
    "knowledge_health": {"title": "Knowledge and assistant health report", "sections": ["assistant_usage", "unanswered", "coverage", "kb_health", "faq_health"]},
    "programme_review": {"title": "Programme review report", "sections": ["catalogue", "dataset", "gap:Graduate outcomes and employer feedback:the Academic Office", "gap:Resource needs:the head of department"]},
}


class ReportService:
    def __init__(self, app, store, analytics, desk, processes, faq, quality, programmes, calendar):
        self.app, self.store, self.db = app, store, app.db
        self.analytics, self.desk, self.processes, self.faq, self.quality, self.programmes, self.calendar = analytics, desk, processes, faq, quality, programmes, calendar

    def templates(self, p: Principal) -> list[dict]:
        return [{"key": k, "title": v["title"], "sections": [s.split(":")[0] if not s.startswith("gap:") else s.split(":")[1] for s in v["sections"]]} for k, v in TEMPLATES.items()]

    # ------------------------------------------------------------------ section builders: each returns (blocks, figures, gaps)
    def _fig(self, name: str, value, source: str, unit: str = "") -> dict:
        return {"name": name, "value": value, "unit": unit, "source": source}

    def _s_assistant_usage(self, p, days, params):
        o = self.analytics.overview(p, days)
        if not o.get("questions"):
            return [{"type": "p", "text": "The assistant received no questions in this period."}], [self._fig("questions", 0, "ins_questions")], []
        figs = [self._fig("questions", o["questions"], "ins_questions"), self._fig("answer rate", o["answer_rate"], "ins_questions", "ratio"), self._fig("abstention rate", o["abstention_rate"], "ins_questions", "ratio"),
                self._fig("median latency", o["latency_ms"]["p50"], "ins_questions", "ms")]
        top = o["by_domain"][:3]
        txt = (f"The assistant answered {o['questions']} questions in {days} days. {pct(o['answer_rate'])} were answered from approved sources and {pct(o['abstention_rate'])} could not be answered and were referred to an office. "
               f"The busiest areas were {', '.join(d['domain'].replace('_', ' ') for d in top)}.")
        if o["helpful_rate"] is not None:
            txt += f" Of {o['feedback_given']} ratings, {pct(o['helpful_rate'])} were helpful."
            figs.append(self._fig("helpful rate", o["helpful_rate"], "ins_questions", "ratio"))
        blocks = [{"type": "p", "text": txt}, {"type": "table", "rows": [["Area", "Questions", "Share"]] + [[d["domain"].replace("_", " "), d["questions"], pct(d["share"])] for d in o["by_domain"][:8]]}]
        return blocks, figs, []

    def _s_unanswered(self, p, days, params):
        u = self.analytics.unanswered(p, days, limit=8)
        if not u["clusters"]:
            return [{"type": "p", "text": "No recurring unanswered questions were found."}], [self._fig("unanswered questions", u["unanswered_questions"], "ins_questions")], []
        blocks = [{"type": "p", "text": f"{u['unanswered_questions']} questions could not be answered. The recurring themes below need approved records or documents."},
                  {"type": "table", "rows": [["Theme (example)", "Times asked", "Area", "Suggested action"]] + [[c["example"], c["questions"], c["domain"].replace("_", " "), c["suggested_action"]] for c in u["clusters"]]}]
        return blocks, [self._fig("unanswered questions", u["unanswered_questions"], "ins_questions"), self._fig("recurring unanswered themes", len(u["clusters"]), "ins_questions")], []

    def _s_coverage(self, p, days, params):
        c = self.analytics.coverage(p, max(days, 30))
        weak = [d for d in c["domains"] if d["health"] in ("no_sources", "weak")]
        blocks = [{"type": "p", "text": f"{len(weak)} of {len(c['domains'])} areas have no approved sources or a low answer rate." if weak else "Every area with questions has approved sources and an acceptable answer rate."}]
        if weak:
            blocks.append({"type": "table", "rows": [["Area", "Questions", "Answer rate", "Records", "Documents", "Health"]] + [[d["domain"].replace("_", " "), d["questions"], pct(d["answer_rate"]) if d["answer_rate"] is not None else "-", d["approved_records"] if d["approved_records"] is not None else "-", d["approved_documents"], d["health"].replace("_", " ")] for d in weak]})
        return blocks, [self._fig("areas needing sources", len(weak), "ins records and documents")], []

    def _s_service_desk(self, p, days, params):
        m = self.desk.metrics(p, days=days)
        figs = [self._fig("requests", m["requests"], "ins_requests"), self._fig("median first response", m["median_first_response_hours"], "ins_requests", "hours"), self._fig("median resolution", m["median_resolution_hours"], "ins_requests", "hours"),
                self._fig("resolved within SLA", m["resolved_within_sla_percent"], "ins_requests", "%"), self._fig("backlog", m["backlog"], "ins_requests"), self._fig("overdue now", m["overdue_now"], "ins_requests")]
        if not m["requests"]:
            return [{"type": "p", "text": "No service requests were opened in this period."}], figs, []
        txt = (f"{m['requests']} service requests were opened. The median first response took {m['median_first_response_hours']} hours and the median resolution {m['median_resolution_hours']} hours; "
               f"{m['resolved_within_sla_percent']}% of resolved requests met the service level. {m['backlog']} are open now, {m['overdue_now']} of them overdue.").replace("None", "not yet measured")
        rows = [["Type", "Requests"]] + [[k.replace("_", " "), v] for k, v in sorted(m["by_kind"].items(), key=lambda kv: -kv[1])]
        return [{"type": "p", "text": txt}, {"type": "table", "rows": rows}], figs, []

    def _s_workflow_stats(self, p, days, params):
        s = self.processes.stats(p, days=days)
        if not s["cases"]:
            return [{"type": "p", "text": "No workflow cases were opened in this period."}], [self._fig("cases", 0, "ins_cases")], []
        txt = f"{s['cases']} cases were opened ({s['open']} open, {s['closed']} closed). Closed cases took {s['average_days_to_close']} days on average." if s["average_days_to_close"] is not None else f"{s['cases']} cases were opened."
        blocks = [{"type": "p", "text": txt}]
        if s["slowest_steps"]:
            blocks.append({"type": "table", "rows": [["Slowest steps", "Average days", "Cases"]] + [[x["step"].replace("_", " "), x["average_days"], x["samples"]] for x in s["slowest_steps"]]})
        return blocks, [self._fig("cases", s["cases"], "ins_cases"), self._fig("average days to close", s["average_days_to_close"], "ins_cases", "days"), self._fig("overdue steps", s["overdue_now"], "ins_case_steps")], []

    def _s_faq_health(self, p, days, params):
        m = self.faq.metrics(p, days)
        txt = f"{m['published']} FAQs are published; {m['needs_review']} need review because their sources changed. FAQs answered {m['deflected_by_faq']} of {m['questions']} questions"
        txt += f" ({pct(m['deflection_rate'])})." if m["deflection_rate"] is not None else "."
        return [{"type": "p", "text": txt}], [self._fig("published FAQs", m["published"], "ins_faq"), self._fig("FAQs needing review", m["needs_review"], "ins_faq"), self._fig("deflection rate", m["deflection_rate"], "ins_questions", "ratio")], []

    def _s_kb_health(self, p, days, params):
        kn = getattr(self.app, "knowledge", None)
        if kn is None:
            return [], [], [{"section": "Knowledge base", "needed": "the knowledge service is not installed"}]
        a = kn.governance.analytics(p, since=now() - days * DAY_S)
        docs = self.db.one("SELECT COUNT(*) AS n, SUM(CASE WHEN approval_state='approved' THEN 1 ELSE 0 END) AS ok FROM documents WHERE tenant_id=?", [p.tenant_id])
        conflicts = self.db.scalar("SELECT COUNT(*) FROM knowledge_conflicts WHERE tenant_id=? AND status='open'", [p.tenant_id], default=0)
        gaps = self.db.scalar("SELECT COUNT(*) FROM knowledge_gaps WHERE tenant_id=? AND status='open'", [p.tenant_id], default=0)
        txt = f"The knowledge base holds {docs['n']} documents, {docs['ok'] or 0} approved. There are {conflicts} unresolved conflicts between documents and {gaps} open knowledge gaps."
        return [{"type": "p", "text": txt}], [self._fig("documents", docs["n"], "documents"), self._fig("approved documents", docs["ok"] or 0, "documents"), self._fig("open conflicts", conflicts, "knowledge_conflicts"), self._fig("open gaps", gaps, "knowledge_gaps")], []

    def _s_qa_compliance(self, p, days, params):
        fw = params.get("framework")
        if not fw:
            fws = self.quality.frameworks(p)
            if not fws:
                return [], [], [{"section": "Quality compliance", "needed": "approved quality standards (record kind qa_standard)"}]
            fw = fws[0]["framework"]
        c = self.quality.compliance_summary(p, fw)
        txt = f"Against {fw}, {c['percent_compliant']}% of mandatory clauses have current approved evidence. {len(c['gaps'])} clauses have no current evidence and {len(c['due_soon'])} fall due within 30 days."
        blocks = [{"type": "p", "text": txt}, {"type": "table", "rows": [["Area", "Compliant", "Total", "Percent"]] + [[a, v["compliant"], v["total"], f"{v['percent']}%"] for a, v in c["by_area"].items()]}]
        if c["gaps"]:
            blocks.append({"type": "table", "rows": [["Clause", "Requirement", "Status", "Owner"]] + [[g["clause"], g["requirement"], g["status"].replace("_", " "), g["owner"] or "-"] for g in c["gaps"][:15]]})
        return blocks, [self._fig(f"{fw} compliance", c["percent_compliant"], "qa_evidence", "%"), self._fig("clauses without current evidence", len(c["gaps"]), "qa_evidence")], []

    def _s_records_health(self, p, days, params):
        r = self.store.review_due(p)
        st = self.store.stats(p)
        txt = f"{sum(st['live'].values())} institutional records are live. {len(r['expired'])} have passed their end date, {len(r['expiring'])} end within 30 days and {len(r['not_reviewed_for_a_long_time'])} have not been reviewed for a year."
        return [{"type": "p", "text": txt}], [self._fig("live records", sum(st["live"].values()), "ins_records"), self._fig("expired records", len(r["expired"]), "ins_record_versions")], []

    def _s_calendar_status(self, p, days, params):
        ts = self.calendar.term_status(p)
        up = self.calendar.upcoming(p, days=45, limit=8)
        blocks = []
        if ts["current_term"]:
            c = ts["current_term"]
            blocks.append({"type": "p", "text": f"{c['title']} is in week {c['week']} ({fmt_date(c['start_ts'], weekday=False)} – {fmt_date(c['end_ts'], weekday=False)})."})
        elif ts["next_term"]:
            blocks.append({"type": "p", "text": f"The college is between terms; {ts['next_term']['title']} begins on {fmt_date(ts['next_term']['start_ts'], weekday=False)}."})
        else:
            return [], [], [{"section": "Calendar", "needed": "approved academic calendar events"}]
        if up:
            blocks.append({"type": "table", "rows": [["Coming up", "Date", "Days"]] + [[e["title"], fmt_date(e["start_ts"], weekday=False), e["days_until"]] for e in up]})
        return blocks, [self._fig("events in the next 45 days", len(up), "calendar_event")], []

    def _s_office_load(self, p, days, params):
        rows = self.analytics.office_load(p, days)
        if not rows:
            return [], [], [{"section": "Office workload", "needed": "questions or requests in the period"}]
        return [{"type": "table", "rows": [["Office", "Questions", "Unanswered", "Open requests", "Overdue"]] + [[r["office"], r["questions"], r["unanswered"], r["open_requests"], r["overdue_requests"]] for r in rows[:10]]}], [], []

    def _s_catalogue(self, p, days, params):
        c = self.programmes.catalogue_check(p)
        txt = f"The catalogue has {c['programmes']} programmes and {c['courses']} units; {c['errors']} errors and {c['warnings']} warnings were found."
        blocks = [{"type": "p", "text": txt}]
        if c["issues"]:
            blocks.append({"type": "table", "rows": [["Severity", "Issue"]] + [[i["severity"], i["message"]] for i in c["issues"][:15]]})
        return blocks, [self._fig("programmes", c["programmes"], "programme"), self._fig("units", c["courses"], "course"), self._fig("catalogue errors", c["errors"], "programme/course")], []

    def _s_dataset(self, p, days, params):
        did = params.get("dataset_id")
        if not did:
            return [], [], [{"section": "Dataset", "needed": "pass params.dataset_id with an ANA dataset (for example enrolment by programme)"}]
        try:
            res = self.app.ana.engine.run(p, "describe", did, {}, save=False)
        except Exception as exc:  # noqa: BLE001 - report the failure as a gap, not a crash
            return [], [], [{"section": "Dataset", "needed": f"the dataset could not be described: {getattr(exc, 'message', str(exc))}"}]
        cols = res.get("columns") or res.get("result", {}).get("columns") or []
        rows = [["Column", "Type", "Non-empty", "Mean / most common"]]
        for c in cols[:15]:
            rows.append([c.get("name"), c.get("type"), c.get("count", c.get("non_null", "-")), c.get("mean", c.get("top", "-"))])
        figs = [self._fig("dataset columns", len(cols), f"ana:{did}")]
        return [{"type": "p", "text": f"Dataset {did}: {len(cols)} columns described."}, {"type": "table", "rows": rows}], figs, []

    # ------------------------------------------------------------------ generation
    def generate(self, p: Principal, template_key: str, *, days: int = 30, params: dict | None = None, title: str | None = None, notes: str = "") -> dict:
        p.require("ins.analytics")
        need(1 <= days <= 730, "days must be between 1 and 730")
        t = TEMPLATES.get(template_key)
        if t is None:
            raise ValidationError(f"unknown report template '{template_key}'", detail={"templates": sorted(TEMPLATES)})
        params = params or {}
        blocks, figures, gaps = [], [], []
        end = now()
        blocks.append({"type": "note", "text": f"Period: {fmt_date(end - days * DAY_S, weekday=False)} to {fmt_date(end, weekday=False)} ({days} days). Generated {fmt_date(end, weekday=False)} from SILAS data; figures show their source."})
        if notes:
            blocks.append({"type": "p", "text": clip(notes, 1500)})
        for sec in t["sections"]:
            if sec.startswith("gap:"):
                _, name, who = sec.split(":", 2)
                blocks += [{"type": "h2", "text": name}, {"type": "note", "text": f"Not available in the platform. To be completed by the author with data from {who}."}]
                gaps.append({"section": name, "needed": who})
                continue
            fn = getattr(self, f"_s_{sec}")
            b, f, g = fn(p, days, params)
            blocks.append({"type": "h2", "text": sec.replace("_", " ").capitalize()})
            blocks += b or [{"type": "note", "text": "No data available for this section."}]
            figures += f
            for x in g:
                gaps.append(x)
                blocks.append({"type": "note", "text": f"Gap: {x['needed']}."})
        rid = new_id("insrp")
        title = title or t["title"]
        self.db.insert("ins_reports", {"id": rid, "tenant_id": p.tenant_id, "user_id": p.user_id, "template_key": template_key, "title": title, "period_start": end - days * DAY_S, "period_end": end,
                                       "content": jdumps(blocks), "figures": jdumps(figures), "gaps": jdumps(gaps), "created_at": end})
        self.app.audit.record("ins.report_generate", actor=p.user_id, tenant_id=p.tenant_id, target=rid, detail={"template": template_key, "days": days})
        return self.get(p, rid)

    def _row(self, p: Principal, rid: str) -> dict:
        r = self.db.one("SELECT * FROM ins_reports WHERE id=? AND tenant_id=?", [rid, p.tenant_id])
        if not r or (r["user_id"] != p.user_id and p.role not in ("registrar", "admin")):
            raise NotFound("report not found")
        return r

    def get(self, p: Principal, rid: str) -> dict:
        r = self._row(p, rid)
        return {"id": r["id"], "title": r["title"], "template": r["template_key"], "period_start": r["period_start"], "period_end": r["period_end"], "blocks": jloads(r["content"], []), "figures": jloads(r["figures"], []),
                "gaps": jloads(r["gaps"], []), "created_at": r["created_at"], "author": r["user_id"]}

    def list(self, p: Principal, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT id,title,template_key,created_at FROM ins_reports WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT ?", [p.tenant_id, p.user_id, limit])
        return [dict(r) for r in rows]

    def export(self, p: Principal, rid: str, fmt: str = "md") -> tuple[bytes, str, str]:
        rep = self.get(p, rid)
        safe = re.sub(r"[^A-Za-z0-9_-]+", "_", rep["title"])[:60] or "report"
        if fmt == "md":
            return docx_min.to_markdown(rep["blocks"], rep["title"]).encode(), "text/markdown; charset=utf-8", f"{safe}.md"
        if fmt == "docx":
            return docx_min.from_blocks(rep["blocks"], title=rep["title"], footer="SILAS report"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", f"{safe}.docx"
        if fmt == "html":
            body = []
            for b in rep["blocks"]:
                t = b.get("type", "p")
                if t in ("h1", "h2", "h3"):
                    body.append(f"<{t}>{html.escape(b['text'])}</{t}>")
                elif t == "table":
                    rows = b["rows"]
                    body.append("<table border='1' cellpadding='4' style='border-collapse:collapse'><tr>" + "".join(f"<th>{html.escape(str(c))}</th>" for c in rows[0]) + "</tr>" + "".join("<tr>" + "".join(f"<td>{html.escape(str(c))}</td>" for c in r) + "</tr>" for r in rows[1:]) + "</table>")
                elif t == "bullet":
                    body.append(f"<li>{html.escape(b['text'])}</li>")
                else:
                    style = " style='font-style:italic'" if t == "note" else ""
                    body.append(f"<p{style}>{html.escape(b.get('text', ''))}</p>")
            doc = f"<!doctype html><html lang='en'><meta charset='utf-8'><title>{html.escape(rep['title'])}</title><body style='font-family:Calibri,Arial,sans-serif;max-width:48rem;margin:2rem auto'><h1>{html.escape(rep['title'])}</h1>{''.join(body)}</body></html>"
            return doc.encode(), "text/html; charset=utf-8", f"{safe}.html"
        raise ValidationError("format must be md, docx or html")

    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        out = []
        n = norm(question)
        for key, t in TEMPLATES.items():
            if any(w in n for w in norm(t["title"]).split() if len(w) > 5):
                out.append(Finding("reporting", "template", f"I can generate the '{t['title']}' from platform data: sections " + ", ".join(s.split(":")[1] if s.startswith("gap:") else s.replace("_", " ") for s in t["sections"]) +
                                   ". Anything the platform does not hold is marked as a gap for you to complete.", {"template": key}, {"type": "record", "kind": "report_template", "key": key, "version": None, "title": t["title"]}, confidence=0.7))
        return out[:2]
