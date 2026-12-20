"""RES001 AI Research Assistant.

A conversational assistant bound to one research project.  It answers only from the project's own material (evidence items, source text, notes, saved results), cites what it used as
[cite_key] / [note: title], quotes verbatim, says so when the project does not contain the answer, and proposes next actions from a fixed list of real platform operations (so it can never
suggest a feature that does not exist).  ``plan`` is a deterministic research coach: it inspects the project's state and returns the next steps in order, with the reason for each and the
operation that performs it.  Conversation turns are stored per project and session.
"""
from __future__ import annotations
import re

from ..ai.textkit import BM25, find_quote, nstems
from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads, new_id
from ..errors import NotFound, ValidationError
from .common import Analyses, Projects, ResLLM, sentence_spans, usage

ACTIONS = {
    "discover_sources": "Search for sources (POST /res/discover)", "add_source": "Add a source to the project", "extract_evidence": "Extract evidence from a source", "analyze_literature": "Analyse the sources (aims, designs, samples)",
    "find_themes": "Find themes across the sources", "generate_questions": "Generate and evaluate research questions", "recommend_method": "Get a methodology recommendation", "sample_size": "Calculate a sample size",
    "run_statistics": "Run a statistical test on your data", "appraise_sources": "Appraise the quality of the sources", "detect_contradictions": "Look for contradictory evidence", "find_gaps": "Identify research gaps",
    "draft_proposal": "Draft a proposal section", "draft_review": "Draft a literature review section", "check_integrity": "Run the integrity checks", "build_timeline": "Plan the timeline", "export_project": "Export the project", "archive_project": "Archive the project"}
ANSWER_SCHEMA = {"type": "object", "required": ["answerable", "answer", "citations"], "properties": {"answerable": {"type": "boolean"}, "answer": {"type": "string"}, "citations": {"type": "array", "items": {"type": "object", "required": ["passage"],
                 "properties": {"passage": {"type": "integer", "minimum": 1}, "quote": {"type": "string"}}}}, "next_actions": {"type": "array", "items": {"type": "string"}}}}


class AssistantService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    # ---------------------------------------------------------------- coach
    def plan(self, p: Principal, pid: str) -> dict:
        pr = self.pr.project(p, pid)
        c = lambda sql, *a: self.db.scalar(sql, list(a), default=0) or 0
        n_src, n_q = c("SELECT COUNT(*) FROM res_sources WHERE project_id=?", pid), c("SELECT COUNT(*) FROM res_questions WHERE project_id=?", pid)
        n_ev, n_task = c("SELECT COUNT(*) FROM res_evidence WHERE project_id=?", pid), c("SELECT COUNT(*) FROM res_tasks WHERE project_id=?", pid)
        analysed, appraised = len(self.an.all(pid, "literature")), c("SELECT COUNT(*) FROM res_appraisals WHERE project_id=?", pid)
        srcs_with_ev = c("SELECT COUNT(DISTINCT source_id) FROM res_evidence WHERE project_id=?", pid)
        contra_open = c("SELECT COUNT(*) FROM res_contradictions WHERE project_id=? AND status='open' AND severity>=0.5", pid)
        n_doc = c("SELECT COUNT(*) FROM res_documents WHERE project_id=?", pid)
        stats_done = len(self.an.all(pid, "stats"))
        steps = []

        def step(action, why, priority):
            steps.append({"action": action, "label": ACTIONS[action], "why": why, "priority": priority})
        if n_q == 0:
            step("generate_questions", "the project has no research questions yet; everything else depends on them", 1)
        if n_src < 5:
            step("discover_sources", f"only {n_src} source(s); a literature base usually needs at least 5-10", 2)
        if n_src and srcs_with_ev < n_src:
            step("extract_evidence", f"{n_src - srcs_with_ev} of {n_src} source(s) have no extracted evidence", 3)
        if n_src >= 3 and analysed < n_src:
            step("analyze_literature", f"{n_src - analysed} source(s) have not been analysed", 4)
        if analysed >= 3 and not self.an.get(pid, "themes"):
            step("find_themes", "enough analysed sources to group into themes", 5)
        if n_src and appraised < n_src:
            step("appraise_sources", "source quality has not been appraised", 6)
        if n_ev >= 4 and not self.db.scalar("SELECT 1 FROM res_contradictions WHERE project_id=?", [pid]) and contra_open == 0:
            step("detect_contradictions", "evidence has not been checked for disagreement between sources", 7)
        if self.an.get(pid, "themes") and not self.an.get(pid, "gaps"):
            step("find_gaps", "themes exist but gaps have not been identified", 8)
        if n_q and not self.an.get(pid, "method-recommendation"):
            step("recommend_method", "research questions exist but no methodology has been recommended", 9)
        if n_q and n_doc == 0:
            step("draft_proposal", "no proposal or draft document exists yet", 10)
        if n_task == 0:
            step("build_timeline", "no tasks or deadlines are planned", 11)
        if contra_open:
            step("detect_contradictions", f"{contra_open} open contradiction(s) need to be resolved or explained", 6)
        if n_doc and not self.an.get(pid, "integrity"):
            step("check_integrity", "a draft exists but no integrity check has been run", 12)
        if n_doc and stats_done == 0 and pr["status"] == "active":
            step("run_statistics", "no results have been analysed yet (skip if the study is qualitative)", 13)
        steps.sort(key=lambda s: s["priority"])
        seen, uniq = set(), []
        for s in steps:
            if s["action"] not in seen:
                seen.add(s["action"]); uniq.append(s)
        return {"project": pr["title"], "state": {"sources": n_src, "questions": n_q, "evidence": n_ev, "analysed": analysed, "appraised": appraised, "tasks": n_task, "documents": n_doc, "open_contradictions": contra_open},
                "next_steps": uniq[:6], "all_steps": uniq, "complete": not uniq}

    # ---------------------------------------------------------------- Q&A over the project
    def pool(self, pid: str) -> list[dict]:
        out = []
        for e in self.db.query("SELECT e.text, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=?", [pid]):
            out.append({"ref": f"[{e['cite_key']}]", "key": e["cite_key"], "text": e["text"], "kind": "evidence"})
        seen = {o["text"] for o in out}
        for s in self.db.query("SELECT cite_key, text FROM res_sources WHERE project_id=?", [pid]):
            for a, b in sentence_spans(s["text"] or ""):
                t = s["text"][a:b].strip()
                if len(t) > 50 and t not in seen:
                    out.append({"ref": f"[{s['cite_key']}]", "key": s["cite_key"], "text": t, "kind": "source"})
        for n in self.db.query("SELECT title, body FROM res_notes WHERE project_id=?", [pid]):
            for a, b in sentence_spans(n["body"]):
                t = n["body"][a:b].strip()
                if len(t) > 30:
                    out.append({"ref": f"[note: {n['title']}]", "key": None, "text": t, "kind": "note"})
        for r in self.an.all(pid, "stats"):
            out.append({"ref": f"[result: {r.get('label')}]", "key": None, "text": f"{r.get('label')}: {r.get('result', {}).get('apa', '')} {r.get('result', {}).get('reading', '')}", "kind": "result"})
        return out

    def ask(self, p: Principal, pid: str, message: str, *, session: str | None = None, k: int = 6) -> dict:
        self.pr.project(p, pid, "viewer")
        if not (message or "").strip():
            raise ValidationError("message is empty")
        session = session or new_id("rsn")
        pool = self.pool(pid)
        hist = self.history(p, pid, session, limit=6)
        plan_hint = [s["action"] for s in self.plan(p, pid)["next_steps"][:3]]
        if not pool:
            ans = {"answerable": False, "answer": "This project has no sources, notes or results yet, so I have nothing to answer from. Add sources first.", "citations": [], "next_actions": ["discover_sources", "add_source"], "grounded": True}
            return self._finish(p, pid, session, message, ans, None)
        bm = BM25([x["text"] for x in pool])
        hits = [pool[i] | {"score": sc} for i, sc in bm.search(message, limit=k, min_score=0.3)]
        if not hits:
            ans = {"answerable": False, "answer": "The project's sources, evidence and notes do not contain information that answers this question.", "citations": [], "next_actions": ["discover_sources"] + [a for a in plan_hint if a != "discover_sources"][:1], "grounded": True}
            return self._finish(p, pid, session, message, ans, None)
        for i, h in enumerate(hits, 1):
            h["n"] = i
        by = {h["n"]: h for h in hits}
        ctx = "\n\n".join(f"[{h['n']}] {h['ref']}\n{h['text']}" for h in hits)
        convo = "\n".join(f"{t['role']}: {t['content'][:200]}" for t in hist)

        def validate(d):
            iss = [f"citation [{c['passage']}] does not exist" for c in d.get("citations", []) if c["passage"] not in by]
            iss += [f"quote for [{c['passage']}] is not verbatim" for c in d.get("citations", []) if c["passage"] in by and c.get("quote") and not find_quote(by[c["passage"]]["text"], c["quote"])]
            if d.get("answerable") and not d.get("citations"):
                iss.append("an answerable response must cite a passage")
            iss += [f"unknown action '{a}'" for a in d.get("next_actions", []) if a not in ACTIONS]
            return iss
        r = self.llm.structured(p, "assistant-answer", (f"CONVERSATION:\n{convo}\n\n" if convo else "") + f"QUESTION: {message}\nAnswer only from the PASSAGES, citing passage numbers with exact quotes. If they do not answer the question set answerable=false. next_actions may only use: {', '.join(ACTIONS)}.",
                                ANSWER_SCHEMA, context="PASSAGES:\n" + ctx, classification="internal", max_tokens=700, validators=[validate], soft=True)
        d = r.data if isinstance(r.data, dict) else {}
        issues = validate(d) if d else ["no answer"]
        cites = [{"passage": c["passage"], "ref": by[c["passage"]]["ref"], "source": by[c["passage"]]["key"], "quote": next((by[c["passage"]]["text"][a:b] for a, b in [find_quote(by[c["passage"]]["text"], c.get("quote", "")) or (0, 0)] if b), None), "text": by[c["passage"]]["text"][:200]}
                 for c in d.get("citations", []) if c.get("passage") in by]
        if not cites and not (d and d.get("answerable") is False and not issues):
            ans = {"answerable": False, "answer": "I could not produce an answer that is supported by the project's material.", "citations": [], "next_actions": [], "grounded": False, "issues": issues}
        else:
            ans = {"answerable": bool(d.get("answerable")) and bool(cites), "answer": d.get("answer", ""), "citations": cites, "next_actions": [a for a in d.get("next_actions", []) if a in ACTIONS], "grounded": not issues or bool(cites), "issues": issues}
        return self._finish(p, pid, session, message, ans, usage(r))

    def _finish(self, p, pid, session, message, ans, u) -> dict:
        ts = now()
        for role, content, meta in (("user", message.strip(), {}), ("assistant", ans["answer"], {"citations": ans["citations"], "answerable": ans["answerable"], "next_actions": ans.get("next_actions", [])})):
            self.an.put(p, pid, "assistant-turn", session, {"role": role, "content": content, "meta": meta, "at": ts, "user": p.user_id}, replace=False)
        self.pr.log(p, pid, "assistant.asked", session, {"answerable": ans["answerable"], "citations": len(ans["citations"])})
        self.app.metering.record("res.assistant_turns", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return {"session": session, **ans, "actions": [{"action": a, "label": ACTIONS[a]} for a in ans.get("next_actions", [])], "model": (u or {}).get("model")}

    def history(self, p: Principal, pid: str, session: str, limit: int = 50) -> list[dict]:
        self.pr.project(p, pid)
        rows = self.db.query("SELECT result FROM res_analyses WHERE project_id=? AND kind='assistant-turn' AND subject_id=? ORDER BY created_at, rowid", [pid, session])
        out = [jloads(r["result"], {}) for r in rows]
        return [t for t in out if t.get("user") == p.user_id][-limit:]

    def sessions(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        rows = self.db.query("SELECT subject_id, COUNT(*) n, MAX(created_at) last FROM res_analyses WHERE project_id=? AND kind='assistant-turn' AND created_by=? GROUP BY subject_id ORDER BY last DESC", [pid, p.user_id])
        return [{"session": r["subject_id"], "turns": r["n"], "last_at": r["last"]} for r in rows]
