"""INS025 Institutional Decision Support.

A decision *brief* states the question, the options, the criteria with their weights, and a score for each option on each criterion (with the evidence for the score).  The service then
does the arithmetic a committee should not do by hand and rarely does honestly:

* normalises each criterion (benefit or cost direction) and computes weighted scores and ranks;
* applies hard constraints (an option that breaks one is excluded, and why is shown);
* tests how fragile the ranking is - each weight moved by plus and minus 20%, the smallest weight change that would flip first place, and a seeded Monte-Carlo over plausible weights that
  reports the probability each option is ranked first;
* finds dominated options, summarises risk per option, and pulls the policy passages from the approved knowledge base that bear on each option;
* checks the brief is ready (missing scores, weights, evidence) and says so before anyone relies on the result.

The output is advice.  A human decides: ``decide`` needs a rationale, may not be done by the brief's owner unless ``ins.decision_requires_second_person`` is turned off, and records whether
the decision followed the analysis or overrode it.
"""
from __future__ import annotations

import datetime as dt
import random
import re
import zlib

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import DOMAINS, Finding, as_list, clip, fmt_date, need, norm, parse_date, text_field

OPS = {">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, "<": lambda a, b: a < b, "==": lambda a, b: a == b, "!=": lambda a, b: a != b}
STATUSES = ("draft", "analysed", "decided", "withdrawn")
KEY_RX = re.compile(r"[a-z][a-z0-9_]{0,30}")


def validate_brief(b: dict) -> dict:
    need(isinstance(b, dict), "the brief must be an object")
    opts, crits = b.get("options") or [], b.get("criteria") or []
    need(isinstance(opts, list) and 2 <= len(opts) <= 12, "give between 2 and 12 options")
    need(isinstance(crits, list) and 1 <= len(crits) <= 15, "give between 1 and 15 criteria")
    okeys, ckeys, out_o, out_c = set(), set(), [], []
    for o in opts:
        need(isinstance(o, dict) and KEY_RX.fullmatch(str(o.get("key", ""))), "every option needs a 'key' of lower-case letters, digits and underscores")
        need(o["key"] not in okeys, f"option '{o['key']}' is listed twice")
        okeys.add(o["key"])
        risks = []
        for r in o.get("risks") or []:
            need(isinstance(r, dict) and r.get("text"), f"option '{o['key']}': a risk needs 'text'")
            li, im = r.get("likelihood", 3), r.get("impact", 3)
            need(isinstance(li, int) and isinstance(im, int) and 1 <= li <= 5 and 1 <= im <= 5, f"option '{o['key']}': likelihood and impact are whole numbers from 1 to 5")
            risks.append({"text": clip(r["text"], 200), "likelihood": li, "impact": im})
        out_o.append({"key": o["key"], "name": clip(o.get("name") or o["key"], 120), "description": clip(o.get("description", ""), 600), "risks": risks})
    for c in crits:
        need(isinstance(c, dict) and KEY_RX.fullmatch(str(c.get("key", ""))), "every criterion needs a 'key' of lower-case letters, digits and underscores")
        need(c["key"] not in ckeys, f"criterion '{c['key']}' is listed twice")
        ckeys.add(c["key"])
        w = c.get("weight")
        need(isinstance(w, (int, float)) and not isinstance(w, bool) and w > 0, f"criterion '{c['key']}': weight must be a positive number")
        d = c.get("direction", "benefit")
        need(d in ("benefit", "cost"), f"criterion '{c['key']}': direction must be 'benefit' or 'cost'")
        out_c.append({"key": c["key"], "name": clip(c.get("name") or c["key"], 120), "weight": float(w), "direction": d, "unit": clip(c.get("unit", ""), 20)})
    scores, evidence = {}, {}
    for ok, row in (b.get("scores") or {}).items():
        need(ok in okeys, f"scores refer to unknown option '{ok}'")
        need(isinstance(row, dict), f"scores for '{ok}' must be an object")
        scores[ok] = {}
        for ck, v in row.items():
            need(ck in ckeys, f"scores for '{ok}' refer to unknown criterion '{ck}'")
            need(isinstance(v, (int, float)) and not isinstance(v, bool), f"score of '{ok}' on '{ck}' must be a number")
            scores[ok][ck] = float(v)
    for ok, row in (b.get("evidence") or {}).items():
        need(ok in okeys and isinstance(row, dict), f"evidence refers to unknown option '{ok}'")
        evidence[ok] = {ck: clip(str(v), 300) for ck, v in row.items() if ck in ckeys}
    cons = []
    for c in b.get("constraints") or []:
        need(isinstance(c, dict) and c.get("criterion") in ckeys and c.get("op") in OPS and isinstance(c.get("value"), (int, float)), "a constraint needs 'criterion', 'op' (>= <= > < == !=) and a numeric 'value'")
        cons.append({"name": clip(c.get("name") or f"{c['criterion']} {c['op']} {c['value']}", 120), "criterion": c["criterion"], "op": c["op"], "value": float(c["value"])})
    return {"options": out_o, "criteria": out_c, "scores": scores, "evidence": evidence, "constraints": cons, "policy_topics": [clip(t, 120) for t in as_list(b.get("policy_topics"), "policy_topics")][:5], "context": clip(b.get("context", ""), 1500)}


def normalise(brief: dict) -> tuple[dict, list[str]]:
    """Min-max normalisation per criterion on the options that have a score; returns {option: {criterion: 0..1}} and the criteria that do not discriminate."""
    out = {o["key"]: {} for o in brief["options"]}
    flat = []
    for c in brief["criteria"]:
        vals = {ok: brief["scores"].get(ok, {}).get(c["key"]) for ok in out}
        present = [v for v in vals.values() if v is not None]
        if not present:
            continue
        lo, hi = min(present), max(present)
        if hi == lo:
            flat.append(c["key"])
        for ok, v in vals.items():
            if v is None:
                continue
            out[ok][c["key"]] = 1.0 if hi == lo else ((v - lo) / (hi - lo) if c["direction"] == "benefit" else (hi - v) / (hi - lo))
    return out, flat


def score_options(norm_scores: dict, weights: dict) -> dict:
    tot = sum(weights.values())
    return {ok: sum(weights[c] / tot * row.get(c, 0.0) for c in weights) for ok, row in norm_scores.items()}


class DecisionService:
    def __init__(self, app, store, kb=None):
        self.app, self.store, self.kb, self.db = app, store, kb, app.db

    # ------------------------------------------------------------------ persistence helpers
    def _row(self, p: Principal, did: str) -> dict:
        r = self.db.one("SELECT * FROM ins_decisions WHERE id=? AND tenant_id=?", [did, p.tenant_id])
        if not r or not (r["owner_id"] == p.user_id or p.can("ins.manage")):
            raise NotFound("decision brief not found")
        return r

    def _event(self, did: str, tenant_id: str, actor: str, event: str, detail: dict | None = None):
        self.db.insert("ins_decision_events", {"id": new_id("insde"), "decision_id": did, "tenant_id": tenant_id, "actor_id": actor, "event": event, "detail": jdumps(detail or {}), "created_at": now()})

    def _public(self, r: dict, *, events: bool = False) -> dict:
        out = {"id": r["id"], "title": r["title"], "question": r["question"], "owner_id": r["owner_id"], "status": r["status"], "brief": jloads(r["brief"], {}), "analysis": jloads(r["analysis"], {}) or None, "decision": r["decision"],
               "rationale": r["rationale"], "decided_by": r["decided_by"], "decided_at": r["decided_at"], "review_at": r["review_at"], "created_at": r["created_at"], "updated_at": r["updated_at"]}
        if events:
            out["events"] = [{"actor": e["actor_id"], "event": e["event"], "detail": jloads(e["detail"], {}), "at": e["created_at"]} for e in self.db.query("SELECT * FROM ins_decision_events WHERE decision_id=? ORDER BY created_at, rowid", [r["id"]])]
        return out

    # ------------------------------------------------------------------ lifecycle
    def create(self, p: Principal, title: str, question: str, brief: dict) -> dict:
        p.require("ins.manage")
        title, question = text_field({"t": title}, "t", max_len=200), text_field({"q": question}, "q", max_len=1500)
        clean = validate_brief(brief)
        did, ts = new_id("insd"), now()
        self.db.insert("ins_decisions", {"id": did, "tenant_id": p.tenant_id, "title": title, "question": question, "owner_id": p.user_id, "status": "draft", "brief": jdumps(clean), "analysis": "{}", "created_at": ts, "updated_at": ts})
        self._event(did, p.tenant_id, p.user_id, "created", {"options": len(clean["options"]), "criteria": len(clean["criteria"])})
        self.app.audit.record("ins.decision_create", actor=p.user_id, tenant_id=p.tenant_id, target=did)
        return self._public(self._row(p, did))

    def update_brief(self, p: Principal, did: str, patch: dict) -> dict:
        r = self._row(p, did)
        if r["status"] in ("decided", "withdrawn"):
            raise Conflict(f"a {r['status']} decision cannot be changed")
        if r["owner_id"] != p.user_id and not p.can("ins.manage"):
            raise Forbidden("only the owner can change the brief")
        brief = {**jloads(r["brief"], {}), **{k: v for k, v in patch.items() if k in ("options", "criteria", "scores", "evidence", "constraints", "policy_topics", "context")}}
        clean = validate_brief(brief)
        self.db.update("ins_decisions", {"brief": jdumps(clean), "analysis": "{}", "status": "draft", "updated_at": now()}, "id=?", [did])
        self._event(did, p.tenant_id, p.user_id, "brief_updated", {"fields": sorted(patch)})
        return self._public(self._row(p, did))

    def get(self, p: Principal, did: str) -> dict:
        return self._public(self._row(p, did), events=True)

    def list(self, p: Principal, *, status: str | None = None, mine: bool = False, limit: int = 30) -> list[dict]:
        sql, prm = "SELECT * FROM ins_decisions WHERE tenant_id=?", [p.tenant_id]
        if mine or not p.can("ins.manage"):
            sql += " AND owner_id=?"
            prm.append(p.user_id)
        if status:
            need(status in STATUSES, f"status must be one of {STATUSES}")
            sql += " AND status=?"
            prm.append(status)
        return [{k: v for k, v in self._public(r).items() if k not in ("brief", "analysis")} for r in self.db.query(sql + " ORDER BY updated_at DESC LIMIT ?", prm + [limit])]

    # ------------------------------------------------------------------ analysis
    def readiness(self, brief: dict) -> dict:
        issues = []
        for o in brief["options"]:
            missing = [c["key"] for c in brief["criteria"] if brief["scores"].get(o["key"], {}).get(c["key"]) is None]
            if missing:
                issues.append({"severity": "error", "message": f"option '{o['key']}' has no score for {', '.join(missing)}"})
            unsupported = [c["key"] for c in brief["criteria"] if not brief["evidence"].get(o["key"], {}).get(c["key"])]
            if len(unsupported) == len(brief["criteria"]):
                issues.append({"severity": "warning", "message": f"option '{o['key']}' has no evidence noted for any score"})
        if len(brief["criteria"]) == 1:
            issues.append({"severity": "warning", "message": "only one criterion: the result is simply the ranking on that criterion"})
        ws = [c["weight"] for c in brief["criteria"]]
        if max(ws) / sum(ws) > 0.6 and len(ws) > 1:
            issues.append({"severity": "warning", "message": "one criterion carries more than 60% of the weight and will dominate the result"})
        return {"ready": not any(i["severity"] == "error" for i in issues), "issues": issues}

    def _constraints(self, brief: dict) -> dict[str, list[str]]:
        bad: dict[str, list[str]] = {}
        for c in brief["constraints"]:
            for ok in (o["key"] for o in brief["options"]):
                v = brief["scores"].get(ok, {}).get(c["criterion"])
                if v is not None and not OPS[c["op"]](v, c["value"]):
                    bad.setdefault(ok, []).append(f"{c['name']} (score {v:g})")
        return bad

    @staticmethod
    def _dominance(norm_scores: dict, keys: list[str], crits: list[str]) -> list[dict]:
        out = []
        for a in keys:
            for b in keys:
                if a == b:
                    continue
                ra, rb = norm_scores[a], norm_scores[b]
                if all(ra.get(c, 0) >= rb.get(c, 0) for c in crits) and any(ra.get(c, 0) > rb.get(c, 0) for c in crits):
                    out.append({"dominant": a, "dominated": b})
        return out

    @staticmethod
    def _breakeven(norm_scores: dict, weights: dict, first: str, second: str) -> list[dict]:
        out = []
        for c in weights:
            flip = None
            for step in range(0, 101):
                for sign in (1, -1):
                    ww = dict(weights)
                    ww[c] = max(1e-9, weights[c] * (1 + sign * step / 20))
                    sc = score_options(norm_scores, ww)
                    if sc[second] > sc[first]:
                        flip = {"criterion": c, "change": f"{'+' if sign > 0 else '-'}{step * 5}%", "new_weight_share": round(ww[c] / sum(ww.values()), 3)}
                        break
                if flip:
                    break
            if flip:
                out.append(flip)
        out.sort(key=lambda x: abs(int(x["change"][:-1])))
        return out

    def analyse(self, p: Principal, did: str, *, seed: int | None = None, simulations: int = 2000) -> dict:
        r = self._row(p, did)
        if r["status"] in ("decided", "withdrawn"):
            raise Conflict(f"a {r['status']} decision cannot be re-analysed")
        brief = jloads(r["brief"], {})
        ready = self.readiness(brief)
        if not ready["ready"]:
            raise ValidationError("the brief is not ready for analysis", detail=ready)
        need(100 <= simulations <= 20000, "simulations must be between 100 and 20000")
        norm_scores, flat = normalise(brief)
        weights = {c["key"]: c["weight"] for c in brief["criteria"]}
        total_w = sum(weights.values())
        violated = self._constraints(brief)
        eligible = [o["key"] for o in brief["options"] if o["key"] not in violated]
        need(eligible, "every option breaks a hard constraint", violations=violated)
        base = score_options({k: norm_scores[k] for k in eligible}, weights)
        ranking = sorted(eligible, key=lambda k: -base[k])
        names = {o["key"]: o["name"] for o in brief["options"]}
        contributions = {k: {c: round(weights[c] / total_w * norm_scores[k].get(c, 0), 4) for c in weights} for k in eligible}
        sens = []
        for c in weights:
            tops = set()
            for f in (0.8, 1.2):
                w = dict(weights)
                w[c] *= f
                sc = score_options({k: norm_scores[k] for k in eligible}, w)
                tops.add(max(sc, key=sc.get))
            sens.append({"criterion": c, "first_place_changes": len(tops) > 1 or tops != {ranking[0]}, "winners": sorted(names[t] for t in tops)})
        rng = random.Random(seed if seed is not None else zlib.crc32(did.encode()))
        wins = {k: 0 for k in eligible}
        rank_sum = {k: 0.0 for k in eligible}
        alphas = [max(0.5, 20 * weights[c] / total_w) for c in weights]
        cks = list(weights)
        for _ in range(simulations):
            draws = [rng.gammavariate(a, 1.0) for a in alphas]
            w = dict(zip(cks, draws))
            sc = score_options({k: norm_scores[k] for k in eligible}, w)
            order = sorted(eligible, key=lambda k: -sc[k])
            wins[order[0]] += 1
            for i, k in enumerate(order, 1):
                rank_sum[k] += i
        prob = {k: wins[k] / simulations for k in eligible}
        risk = {}
        for o in brief["options"]:
            rs = o["risks"]
            exposure = sum(x["likelihood"] * x["impact"] for x in rs)
            risk[o["key"]] = {"risks": len(rs), "exposure": exposure, "max_possible": 25 * len(rs) or None, "highest": max(rs, key=lambda x: x["likelihood"] * x["impact"])["text"] if rs else None}
        first, second = ranking[0], ranking[1] if len(ranking) > 1 else None
        stable = not any(s["first_place_changes"] for s in sens)
        pf = prob[first]
        confidence = "clear" if pf >= 0.7 and stable else "leaning" if pf >= 0.5 else "no_clear_winner"
        margin = base[first] - base[second] if second else 1.0
        notes = []
        if flat:
            notes.append(f"criteria that do not tell the options apart: {', '.join(flat)}")
        if confidence != "clear":
            notes.append("the ranking changes under small changes in weights; discuss the weights before deciding")
        if violated:
            notes.append("excluded for breaking constraints: " + "; ".join(f"{names[k]} ({', '.join(v)})" for k, v in violated.items()))
        analysis = {"ranking": [{"rank": i + 1, "option": k, "name": names[k], "score": round(base[k], 4), "probability_first": round(prob[k], 3), "mean_rank": round(rank_sum[k] / simulations, 2), "contributions": contributions[k], "risk": risk[k]} for i, k in enumerate(ranking)],
                    "excluded": [{"option": k, "name": names[k], "violations": v} for k, v in violated.items()], "weights": {c: round(w / total_w, 4) for c, w in weights.items()}, "sensitivity": sens,
                    "break_even": self._breakeven({k: norm_scores[k] for k in eligible}, weights, first, second) if second else [], "dominated": self._dominance(norm_scores, eligible, cks), "non_discriminating_criteria": flat,
                    "recommendation": {"option": first, "name": names[first], "confidence": confidence, "margin_over_second": round(margin, 4), "stable_under_weight_changes": stable, "notes": notes,
                                       "advisory": "This is a calculation from the scores and weights entered. People decide; record the decision with its rationale."},
                    "simulations": simulations, "readiness": ready, "policy": self._policy_evidence(p, brief), "analysed_at": now()}
        self.db.update("ins_decisions", {"analysis": jdumps(analysis), "status": "analysed", "updated_at": now()}, "id=?", [did])
        self._event(did, p.tenant_id, p.user_id, "analysed", {"first": first, "confidence": confidence})
        return self._public(self._row(p, did))

    def _policy_evidence(self, p: Principal, brief: dict) -> list[dict]:
        if self.kb is None:
            return []
        out = []
        topics = brief["policy_topics"] or [o["name"] for o in brief["options"]]
        for t in topics[:6]:
            try:
                hits, info = self.kb.retrieve(p, t, "policy", top_k=2, strict=False)
            except Exception:  # noqa: BLE001 - evidence is optional
                continue
            for h in hits[:2]:
                sents = [s for s in self.kb.best_sentences(t, h.expanded_text or h.text, 1)]
                if sents:
                    out.append({"topic": t, "passage": clip(sents[0][1], 300), "document": h.title, "version": h.version, "document_id": h.document_id, "page": h.page})
        return out

    # ------------------------------------------------------------------ the human decision
    def decide(self, p: Principal, did: str, option_key: str, rationale: str, *, review_on: str | None = None) -> dict:
        p.require("ins.manage")
        r = self._row(p, did)
        if r["status"] != "analysed":
            raise Conflict("analyse the brief before deciding" if r["status"] == "draft" else f"this decision is {r['status']}")
        if r["owner_id"] == p.user_id and self.app.config.get("ins.decision_requires_second_person", p.tenant_id, True):
            raise Forbidden("a decision brief is decided by someone other than its owner", detail={"separation_of_duties": True})
        if getattr(self.app, "sec", None) is not None:
            self.app.sec.oversight.gate(p, "ins", "decision.decide", "decision", did, {"option": option_key}, what="recording this institutional decision")
        brief, analysis = jloads(r["brief"], {}), jloads(r["analysis"], {})
        if option_key not in {o["key"] for o in brief["options"]}:
            raise ValidationError("option_key is not one of the options")
        excluded = {e["option"] for e in analysis.get("excluded", [])}
        rationale = (rationale or "").strip()
        need(len(rationale) >= 20, "write the reasons for the decision (at least a sentence)")
        rec = analysis["recommendation"]["option"]
        override = option_key != rec
        if option_key in excluded and len(rationale) < 60:
            raise ValidationError("this option breaks a hard constraint; explain in detail why it is chosen anyway")
        review = parse_date(review_on) if review_on else None
        need(review is None or review > now(), "the review date must be in the future")
        ts = now()
        self.db.update("ins_decisions", {"status": "decided", "decision": option_key, "rationale": rationale[:3000], "decided_by": p.user_id, "decided_at": ts, "review_at": review, "updated_at": ts}, "id=?", [did])
        self._event(did, p.tenant_id, p.user_id, "decided", {"option": option_key, "followed_analysis": not override, "override_of": rec if override else None, "breaks_constraint": option_key in excluded})
        self.app.audit.record("ins.decision_decide", actor=p.user_id, tenant_id=p.tenant_id, target=did, detail={"option": option_key, "override": override})
        return self._public(self._row(p, did), events=True)

    def withdraw(self, p: Principal, did: str, reason: str) -> dict:
        r = self._row(p, did)
        if r["owner_id"] != p.user_id and not p.can("ins.approve"):
            raise Forbidden("only the owner or a registrar can withdraw a brief")
        if r["status"] in ("decided", "withdrawn"):
            raise Conflict(f"this decision is already {r['status']}")
        self.db.update("ins_decisions", {"status": "withdrawn", "updated_at": now()}, "id=?", [did])
        self._event(did, p.tenant_id, p.user_id, "withdrawn", {"reason": clip(reason, 300)})
        return {"id": did, "status": "withdrawn"}

    def due_for_review(self, p: Principal) -> list[dict]:
        p.require("ins.manage")
        rows = self.db.query("SELECT id,title,decision,review_at FROM ins_decisions WHERE tenant_id=? AND status='decided' AND review_at IS NOT NULL AND review_at<? ORDER BY review_at", [p.tenant_id, now() + 14 * 86400])
        return [dict(r) | {"overdue": r["review_at"] < now()} for r in rows]

    def record(self, p: Principal, did: str) -> str:
        """A plain-text decision record suitable for minutes: question, options, scores, recommendation, decision and rationale."""
        d = self._public(self._row(p, did), events=True)
        a, b = d["analysis"] or {}, d["brief"]
        names = {o["key"]: o["name"] for o in b["options"]}
        lines = [f"DECISION RECORD: {d['title']}", f"Question: {d['question']}", f"Status: {d['status']}", ""]
        lines.append("Criteria (weight share): " + "; ".join(f"{c['name']} {a.get('weights', {}).get(c['key'], 0) * 100:.0f}% ({c['direction']})" for c in b["criteria"]))
        for row in a.get("ranking", []):
            lines.append(f"  {row['rank']}. {row['name']}: score {row['score']:.3f}, first in {row['probability_first'] * 100:.0f}% of weight variations")
        if a.get("excluded"):
            lines.append("Excluded: " + "; ".join(f"{e['name']} - {', '.join(e['violations'])}" for e in a["excluded"]))
        if a.get("recommendation"):
            lines.append(f"Analysis suggests: {a['recommendation']['name']} ({a['recommendation']['confidence'].replace('_', ' ')}). " + a["recommendation"]["advisory"])
        if d["decision"]:
            lines += ["", f"DECISION: {names.get(d['decision'], d['decision'])} on {fmt_date(d['decided_at'], weekday=False)} by {d['decided_by']}", f"Rationale: {d['rationale']}"]
            ev = [e for e in d["events"] if e["event"] == "decided"]
            if ev and not ev[-1]["detail"].get("followed_analysis", True):
                lines.append("Note: this decision differs from the option the analysis ranked first.")
            if d["review_at"]:
                lines.append(f"Review on: {fmt_date(d['review_at'], weekday=False)}")
        return "\n".join(lines)

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        out = []
        if p.can("ins.manage") and re.search(r"\b(my|open|pending) (?:decisions?|briefs?)\b", norm(question)):
            for d in self.list(p, mine=True, limit=5):
                out.append(Finding("decision", "brief", f"{d['title']}: {d['status']}" + (f", decided: {d['decision']}" if d["decision"] else ""), {"id": d["id"]}, None, confidence=0.8))
        if not out:
            out.append(Finding("decision", "guide", "I can structure a decision: list the options, the criteria and their weights, and score each option with its evidence. I then rank the options, test how fragile the ranking is, "
                                                    "check hard constraints, and attach the relevant policy passages. The decision itself stays with the people responsible.", {}, None, confidence=0.6))
        return out
