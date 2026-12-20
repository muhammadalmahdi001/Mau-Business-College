"""INS021 FAQ Intelligence.

Turns what people actually ask into a maintained, trustworthy FAQ - and keeps it trustworthy.

1. *Candidates*: questions the assistant answered well (grounded, confident, not downvoted) that keep recurring are clustered; each cluster becomes a proposed FAQ with the answer
   the assistant gave and the sources behind it.
2. *Publishing*: a person with ``ins.manage`` drafts or edits the FAQ; a registrar or administrator approves it.  An FAQ without sources cannot be published.
3. *Matching*: before the full pipeline runs, a close match to a published, current FAQ is answered at once (deflection) with the date it was last verified.
4. *Review*: every night each published FAQ is checked against its sources.  If a cited record has a newer approved version, or a cited document has a newer version, has expired or is
   no longer approved, the FAQ is flagged ``needs_review`` and stops being served until a person confirms or edits it.
"""
from __future__ import annotations

import hashlib

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .analytics import cluster
from .common import DAY_S, DOMAINS, clip, fmt_date, jaccard, need, norm, strip_pii, text_field, tokset, toks

MATCH_THRESHOLD = 0.72
STATUSES = ("draft", "published", "retired")


class FaqService:
    def __init__(self, app, store):
        self.app, self.store, self.db = app, store, app.db

    # ------------------------------------------------------------------ helpers
    def _row(self, p: Principal, fid: str) -> dict:
        row = self.db.one("SELECT * FROM ins_faq WHERE id=? AND tenant_id=? AND deleted_at IS NULL", [fid, p.tenant_id])
        if not row:
            raise NotFound("FAQ not found")
        return row

    @staticmethod
    def _public(r: dict, *, staff: bool = False) -> dict:
        out = {"id": r["id"], "domain": r["domain"], "question": r["question"], "answer": r["answer"], "variants": jloads(r["variants"], []), "sources": jloads(r["sources"], []), "status": r["status"],
               "last_verified_at": r["last_verified_at"], "helpful": r["helpful"], "unhelpful": r["unhelpful"], "updated_at": r["updated_at"]}
        if staff:
            out.update({"needs_review": bool(r["needs_review"]), "review_reason": r["review_reason"], "hits": r["hits"], "created_by": r["created_by"], "approved_by": r["approved_by"]})
        return out

    # ------------------------------------------------------------------ candidates
    def candidates(self, p: Principal, days: int = 60, min_count: int = 3, limit: int = 20) -> dict:
        p.require("ins.manage")
        rows = self.db.query("SELECT id,user_id,domain,question,normalized,confidence,feedback,sources,structured,faq_id,created_at FROM ins_questions WHERE tenant_id=? AND created_at>=? AND status='answered' AND sensitive=0 "
                             "AND confidence>=0.6 AND (feedback IS NULL OR feedback>0) AND faq_id IS NULL", [p.tenant_id, now() - days * DAY_S])
        items = [{"tokens": tokset(r["normalized"]), "row": r} for r in rows if tokset(r["normalized"]) and jloads(r["sources"], [])]
        existing = []
        for f in self.db.query("SELECT question,variants FROM ins_faq WHERE tenant_id=? AND deleted_at IS NULL AND status!='retired'", [p.tenant_id]):
            existing.append(tokset(f["question"]).union(*[tokset(v) for v in jloads(f["variants"], [])]))
        out = []
        for g in cluster(items, 0.55):
            if len(g) < min_count:
                continue
            rs = sorted((x["row"] for x in g), key=lambda r: (-(r["feedback"] or 0), -r["confidence"], -r["created_at"]))
            best = rs[0]
            toks_ = set().union(*[x["tokens"] for x in g])
            if any(jaccard(toks_, e) > 0.6 for e in existing):
                continue
            data = jloads(best["structured"], {})
            answer = data.get("answer") if isinstance(data, dict) else None
            if not answer:
                continue
            cid = hashlib.sha1(" ".join(sorted(toks_)).encode()).hexdigest()[:12]
            out.append({"cluster": cid, "domain": best["domain"], "asked": len(rs), "distinct_users": len({r["user_id"] for r in rs}),
                        "question": best["question"], "variants": [r["question"] for r in rs[1:4] if r["question"] != best["question"]], "proposed_answer": answer, "sources": jloads(best["sources"], []), "from_question_id": best["id"],
                        "average_confidence": round(sum(r["confidence"] for r in rs) / len(rs), 3), "helpful_votes": sum(1 for r in rs if (r["feedback"] or 0) > 0)})
        out.sort(key=lambda c: (-c["asked"], -c["average_confidence"]))
        return {"window_days": days, "candidates": out[:limit]}

    # ------------------------------------------------------------------ authoring
    def create(self, p: Principal, domain: str, question: str, answer: str, *, sources: list[dict], variants: list[str] | None = None, publish: bool = False) -> dict:
        p.require("ins.manage")
        if domain not in DOMAINS:
            raise ValidationError(f"domain must be one of {sorted(DOMAINS)}")
        question, answer = text_field({"q": question}, "q", max_len=400), text_field({"a": answer}, "a", max_len=4000)
        need(isinstance(sources, list) and sources, "an FAQ needs at least one source (record or document) so it can be re-checked")
        for s in sources:
            need(isinstance(s, dict) and (s.get("type") in ("record", "kb")), "each source must say whether it is a 'record' or 'kb'")
        variants = [clip(strip_pii(v)[0], 300) for v in (variants or [])][:10]
        dup = self._similar(p, question)
        if dup:
            raise Conflict("a very similar FAQ already exists", detail={"faq_id": dup["id"], "question": dup["question"]})
        ts, fid = now(), new_id("insf")
        toks_ = " ".join(sorted(tokset(question).union(*[tokset(v) for v in variants])))
        self.db.insert("ins_faq", {"id": fid, "tenant_id": p.tenant_id, "domain": domain, "question": strip_pii(question)[0], "answer": answer, "tokens": toks_, "variants": jdumps(variants), "sources": jdumps(sources),
                                   "status": "draft", "last_verified_at": ts, "created_by": p.user_id, "created_at": ts, "updated_at": ts})
        self.app.audit.record("ins.faq_create", actor=p.user_id, tenant_id=p.tenant_id, target=fid)
        return self.publish(p, fid) if publish else self.get(p, fid)

    def promote(self, p: Principal, question_id: str, *, edit_answer: str | None = None) -> dict:
        p.require("ins.manage")
        q = self.db.one("SELECT * FROM ins_questions WHERE id=? AND tenant_id=?", [question_id, p.tenant_id])
        if not q or q["status"] != "answered" or q["sensitive"]:
            raise NotFound("no answered question with that id")
        data = jloads(q["structured"], {})
        answer = edit_answer or (data.get("answer") if isinstance(data, dict) else None)
        if not answer:
            raise ValidationError("this question has no stored answer; supply 'edit_answer'")
        return self.create(p, q["domain"], q["question"], answer, sources=jloads(q["sources"], []))

    def update(self, p: Principal, fid: str, *, question: str | None = None, answer: str | None = None, variants: list[str] | None = None, sources: list[dict] | None = None) -> dict:
        p.require("ins.manage")
        row = self._row(p, fid)
        upd: dict = {"updated_at": now()}
        if question is not None:
            upd["question"] = strip_pii(text_field({"q": question}, "q", max_len=400))[0]
        if answer is not None:
            upd["answer"] = text_field({"a": answer}, "a", max_len=4000)
        if variants is not None:
            upd["variants"] = jdumps([clip(strip_pii(v)[0], 300) for v in variants][:10])
        if sources is not None:
            need(sources, "an FAQ needs at least one source")
            upd["sources"] = jdumps(sources)
        if row["status"] == "published":
            upd.update({"status": "draft", "needs_review": 0, "review_reason": "edited after publication; approval needed"})
        self.db.update("ins_faq", upd, "id=?", [fid])
        merged = self._row(p, fid)
        self.db.update("ins_faq", {"tokens": " ".join(sorted(tokset(merged["question"]).union(*[tokset(v) for v in jloads(merged["variants"], [])])))}, "id=?", [fid])
        return self.get(p, fid)

    def publish(self, p: Principal, fid: str) -> dict:
        p.require("ins.approve")
        row = self._row(p, fid)
        if not jloads(row["sources"], []):
            raise ValidationError("an FAQ without sources cannot be published")
        if row["created_by"] == p.user_id and not (p.role == "admin" and self.app.config.get("ins.allow_self_approval", p.tenant_id, False)):
            raise Forbidden("the author of an FAQ cannot publish it", detail={"separation_of_duties": True})
        self.db.update("ins_faq", {"status": "published", "needs_review": 0, "review_reason": None, "approved_by": p.user_id, "last_verified_at": now(), "updated_at": now()}, "id=?", [fid])
        self.app.audit.record("ins.faq_publish", actor=p.user_id, tenant_id=p.tenant_id, target=fid)
        return self.get(p, fid)

    def confirm(self, p: Principal, fid: str) -> dict:
        """A reviewer re-reads a flagged FAQ against its sources and confirms it is still right."""
        p.require("ins.manage")
        row = self._row(p, fid)
        src = self._refresh_sources(p.tenant_id, jloads(row["sources"], []))
        self.db.update("ins_faq", {"sources": jdumps(src), "needs_review": 0, "review_reason": None, "last_verified_at": now(), "updated_at": now()}, "id=?", [fid])
        self.app.audit.record("ins.faq_confirm", actor=p.user_id, tenant_id=p.tenant_id, target=fid)
        return self.get(p, fid)

    def retire(self, p: Principal, fid: str) -> dict:
        p.require("ins.manage")
        self._row(p, fid)
        self.db.update("ins_faq", {"status": "retired", "updated_at": now()}, "id=?", [fid])
        return {"id": fid, "status": "retired"}

    def get(self, p: Principal, fid: str) -> dict:
        r = self._row(p, fid)
        if r["status"] != "published" and not p.can("ins.manage"):
            raise NotFound("FAQ not found")
        return self._public(r, staff=p.can("ins.manage"))

    def list(self, p: Principal, *, domain: str | None = None, status: str | None = None, q: str | None = None, needs_review: bool = False, limit: int = 50, offset: int = 0) -> dict:
        staff = p.can("ins.manage")
        clauses, prm = ["tenant_id=?", "deleted_at IS NULL"], [p.tenant_id]
        if not staff:
            clauses.append("status='published'")
            clauses.append("needs_review=0")
        elif status:
            need(status in STATUSES, f"status must be one of {STATUSES}")
            clauses.append("status=?")
            prm.append(status)
        if domain:
            clauses.append("domain=?")
            prm.append(domain)
        if needs_review and staff:
            clauses.append("needs_review=1")
        rows = self.db.query("SELECT * FROM ins_faq WHERE " + " AND ".join(clauses) + " ORDER BY hits DESC, updated_at DESC", prm)
        if q:
            qt = tokset(q)
            rows = [r for r in rows if qt & (tokset(r["question"]) | tokset(r["answer"]))]
        return {"total": len(rows), "faqs": [self._public(r, staff=staff) for r in rows[offset: offset + limit]]}

    # ------------------------------------------------------------------ matching and feedback
    def _similar(self, p: Principal, question: str) -> dict | None:
        qt = tokset(question)
        for r in self.db.query("SELECT id,question,tokens FROM ins_faq WHERE tenant_id=? AND deleted_at IS NULL AND status!='retired'", [p.tenant_id]):
            if jaccard(qt, set(r["tokens"].split())) >= 0.8 or jaccard(qt, tokset(r["question"])) >= 0.8:
                return r
        return None

    def match(self, p: Principal, text: str) -> dict | None:
        qt = tokset(text)
        if len(qt) < 2:
            return None
        threshold = float(self.app.config.get("ins.faq_match_threshold", p.tenant_id, MATCH_THRESHOLD))
        best, best_s = None, 0.0
        for r in self.db.query("SELECT * FROM ins_faq WHERE tenant_id=? AND status='published' AND needs_review=0 AND deleted_at IS NULL", [p.tenant_id]):
            cands = [r["question"]] + jloads(r["variants"], [])
            s = max(0.6 * jaccard(qt, tokset(c)) + 0.4 * (len(qt & tokset(c)) / len(qt)) for c in cands)
            if s > best_s:
                best, best_s = r, s
        if best is None or best_s < threshold:
            return None
        spec = DOMAINS.get(best["domain"], {})
        if spec.get("roles") and p.role not in spec["roles"]:
            return None
        self.db.execute("UPDATE ins_faq SET hits=hits+1 WHERE id=?", [best["id"]])
        return {"id": best["id"], "domain": best["domain"], "answer": best["answer"] + f"\n\n(Answer last verified {fmt_date(best['last_verified_at'] or best['updated_at'], weekday=False)}.)",
                "sources": jloads(best["sources"], []), "score": round(min(0.97, best_s), 3), "last_verified_at": best["last_verified_at"]}

    def vote(self, fid: str, helpful: bool) -> None:
        self.db.execute(f"UPDATE ins_faq SET {'helpful' if helpful else 'unhelpful'}={'helpful' if helpful else 'unhelpful'}+1 WHERE id=?", [fid])

    # ------------------------------------------------------------------ staleness
    def _refresh_sources(self, tenant_id: str, sources: list[dict]) -> list[dict]:
        out = []
        for s in sources:
            s = dict(s)
            if s.get("type") == "record" and s.get("kind") and s.get("key") and s["key"] != "*":
                rec = self.store.live_one(tenant_id, s["kind"], s["key"])
                if rec:
                    s["version"] = rec.version
            elif s.get("type") == "kb" and s.get("document_id"):
                d = self.db.one("SELECT current_version FROM documents WHERE id=?", [s["document_id"]])
                if d:
                    s["version"] = d["current_version"]
            out.append(s)
        return out

    def check_sources(self, tenant_id: str, sources: list[dict]) -> list[str]:
        reasons = []
        for s in sources:
            if s.get("type") == "record" and s.get("kind") and s.get("key") and s["key"] != "*":
                rec = self.store.live_one(tenant_id, s["kind"], s["key"]) if s["kind"] in self.store.kinds else None
                if rec is None:
                    reasons.append(f"record {s['kind']} '{s['key']}' is no longer live")
                elif s.get("version") and rec.version != s["version"]:
                    reasons.append(f"record {s['kind']} '{s['key']}' changed from version {s['version']} to {rec.version}")
            elif s.get("type") == "kb" and s.get("document_id"):
                d = self.db.one("SELECT title,current_version,approval_state,expires_at FROM documents WHERE id=?", [s["document_id"]])
                if not d:
                    reasons.append("a cited document was deleted")
                elif d["approval_state"] != "approved":
                    reasons.append(f"document '{d['title']}' is now {d['approval_state']}")
                elif s.get("version") and d["current_version"] > s["version"]:
                    reasons.append(f"document '{d['title']}' has a newer version ({d['current_version']})")
                elif d["expires_at"] and d["expires_at"] < now():
                    reasons.append(f"document '{d['title']}' has expired")
        return reasons

    def review_scan(self, tenant_id: str | None = None) -> dict:
        rows = self.db.query("SELECT * FROM ins_faq WHERE status='published' AND needs_review=0 AND deleted_at IS NULL" + (" AND tenant_id=?" if tenant_id else ""), [tenant_id] if tenant_id else [])
        flagged = []
        for r in rows:
            reasons = self.check_sources(r["tenant_id"], jloads(r["sources"], []))
            if reasons:
                self.db.update("ins_faq", {"needs_review": 1, "review_reason": "; ".join(reasons)[:500], "updated_at": now()}, "id=?", [r["id"]])
                self.app.events.publish("ins.faq.needs_review", {"id": r["id"], "reason": reasons[0]}, tenant_id=r["tenant_id"])
                flagged.append(r["id"])
        return {"checked": len(rows), "flagged": len(flagged), "ids": flagged}

    def metrics(self, p: Principal, days: int = 30) -> dict:
        p.require("ins.analytics")
        since = now() - days * DAY_S
        total = self.db.scalar("SELECT COUNT(*) FROM ins_questions WHERE tenant_id=? AND created_at>=?", [p.tenant_id, since], default=0)
        deflected = self.db.scalar("SELECT COUNT(*) FROM ins_questions WHERE tenant_id=? AND created_at>=? AND faq_id IS NOT NULL", [p.tenant_id, since], default=0)
        rows = self.db.query("SELECT status,needs_review,helpful,unhelpful,hits FROM ins_faq WHERE tenant_id=? AND deleted_at IS NULL", [p.tenant_id])
        helpful, unhelpful = sum(r["helpful"] for r in rows), sum(r["unhelpful"] for r in rows)
        top = self.db.query("SELECT id,question,hits,helpful,unhelpful FROM ins_faq WHERE tenant_id=? AND status='published' AND deleted_at IS NULL ORDER BY hits DESC LIMIT 5", [p.tenant_id])
        worst = [dict(r) for r in self.db.query("SELECT id,question,helpful,unhelpful FROM ins_faq WHERE tenant_id=? AND status='published' AND unhelpful>helpful AND unhelpful>=2 AND deleted_at IS NULL ORDER BY unhelpful DESC LIMIT 5", [p.tenant_id])]
        return {"window_days": days, "published": sum(r["status"] == "published" for r in rows), "drafts": sum(r["status"] == "draft" for r in rows), "needs_review": sum(bool(r["needs_review"]) for r in rows),
                "questions": total, "deflected_by_faq": deflected, "deflection_rate": round(deflected / total, 3) if total else None, "helpful_rate": round(helpful / (helpful + unhelpful), 3) if helpful + unhelpful else None,
                "most_used": [dict(r) for r in top], "poorly_rated": worst}
