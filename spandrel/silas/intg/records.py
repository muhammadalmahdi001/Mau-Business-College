"""INTG016 Library Integration, and the signed-in person's own portal record (fees, library, registration).

This is the answer to *"how much do I owe?"*, *"which books are overdue?"* and *"am I registered this term?"*: SILAS reads **only the signed-in person's own record** from the portal, only with their
consent (purpose ``portal_record_access``), keeps it for a short time, and says when the figure was true.

* the portal reference is taken from the person's own account - never from the question
* the answer is cut down to the fields needed (no ID numbers, phone numbers or payment history details)
* results are cached for two minutes; if the portal is down, a result up to a day old is shown *marked as old*; otherwise the person is told plainly that it cannot be checked now
* a registrar may look at someone's record only with a written reason; the view is audited
"""
from __future__ import annotations

import re
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads
from ..errors import Forbidden, NotFound, ProviderError, ServiceUnavailable, ValidationError
from .common import pick, to_ts

KINDS = ("fees", "library", "registration")
CONNECTOR_FOR = {"fees": "portal", "registration": "portal", "library": "library"}
QUESTION_RX = {"fees": re.compile(r"(?i)\b(?:my\s+)?(?:fee\s*balance|balance|how much (?:do i|i) owe|outstanding\s+fees?|arrears|fees? (?:i|that i) (?:owe|have to pay)|did my (?:fees?|payment))\b|\bmy\s+(?:fees?|school fees?)\b"),
               "library": re.compile(r"(?i)\bmy\s+(?:library|books?|loans?|borrowed|fines?)\b|\b(?:overdue|due back|borrowed)\b.*\b(?:book|library)|library fines?\s+(?:i|do i)"),
               "registration": re.compile(r"(?i)\bam\s+i\s+(?:registered|enrolled)\b|\bmy\s+registration\b|\bregistered\s+(?:for|this|units)\b|\bmy\s+(?:registered\s+)?units\b")}


def money(v) -> float | None:
    try:
        return round(float(str(v).replace(",", "")), 2)
    except (TypeError, ValueError):
        return None


class StudentRecords:
    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    # ---------------------------------------------------------------- shaping
    @staticmethod
    def shape(kind: str, raw) -> dict:
        d = raw if isinstance(raw, dict) else {}
        if kind == "fees":
            f = d.get("fees") if isinstance(d.get("fees"), dict) else d
            items = [{"name": str(pick(i, "name", "description", default="item"))[:60], "amount": money(pick(i, "amount", "value"))} for i in (f.get("items") or [])[:20] if isinstance(i, dict)]
            return {"balance": money(pick(f, "balance", "outstanding", "arrears")), "currency": str(pick(f, "currency", default="KES"))[:3].upper(), "billed": money(pick(f, "billed", "total_billed")), "paid": money(pick(f, "paid", "total_paid")),
                    "due_date": pick(f, "due_date", "next_due"), "last_payment_date": pick(f, "last_payment_date", "last_paid"), "items": items}
        if kind == "library":
            loans = [{"title": str(pick(l, "title", "book", default="book"))[:100], "due": pick(l, "due", "due_date"), "overdue": bool(pick(l, "overdue", default=False))} for l in (d.get("loans") or [])[:30] if isinstance(l, dict)]
            for l in loans:
                ts = to_ts(l["due"]) if l["due"] else None
                if ts and ts < now() and not l["overdue"]:
                    l["overdue"] = True
            return {"loans": loans, "overdue_count": sum(l["overdue"] for l in loans), "fines": money(pick(d, "fines", "fine_total", "fines_total")), "currency": str(pick(d, "currency", default="KES"))[:3].upper()}
        if kind == "registration":
            return {"status": str(pick(d, "status", "registration_status", default="unknown")).lower(), "term": pick(d, "term", "semester"), "academic_year": pick(d, "academic_year", "year"), "programme": pick(d, "programme"),
                    "registered_units": [str(u)[:20] for u in (d.get("registered_units") or d.get("units") or [])[:40]], "registered_on": pick(d, "registered_on", "date")}
        raise ValidationError(f"kind must be one of {list(KINDS)}")

    # ---------------------------------------------------------------- access
    def _portal_ref(self, tenant_id: str, user_id: str) -> str:
        u = self.db.one("SELECT external_id FROM users WHERE id=? AND tenant_id=?", [user_id, tenant_id])
        prof = self.db.one("SELECT external_id FROM intg_profiles WHERE tenant_id=? AND user_id=? AND kind='student' AND status='active'", [tenant_id, user_id])
        ref = (prof or u or {}).get("external_id")
        if not ref:
            raise NotFound("your account is not linked to a portal record yet")
        return ref

    def _cached(self, tenant_id: str, user_id: str, kind: str) -> dict | None:
        r = self.db.one("SELECT data, fetched_at, expires_at FROM intg_records_cache WHERE tenant_id=? AND user_id=? AND kind=?", [tenant_id, user_id, kind])
        return {"data": jloads(r["data"], {}), "fetched_at": r["fetched_at"], "fresh": r["expires_at"] > now()} if r else None

    def _store(self, tenant_id: str, user_id: str, kind: str, data: dict) -> None:
        ttl = float(self.app.config.get("intg.records_cache_ttl_s", tenant_id, 120))
        self.db.execute("DELETE FROM intg_records_cache WHERE tenant_id=? AND user_id=? AND kind=?", [tenant_id, user_id, kind])
        self.db.insert("intg_records_cache", {"tenant_id": tenant_id, "user_id": user_id, "kind": kind, "data": jdumps(data), "fetched_at": now(), "expires_at": now() + ttl})

    def fetch(self, tenant_id: str, user_id: str, kind: str, *, actor: str | None = None, use_cache: bool = True) -> dict:
        if kind not in KINDS:
            raise ValidationError(f"kind must be one of {list(KINDS)}")
        cached = self._cached(tenant_id, user_id, kind)
        if cached and cached["fresh"] and use_cache:
            return {"kind": kind, "data": cached["data"], "as_of": cached["fetched_at"], "stale": False, "source": "cache"}
        ref = self._portal_ref(tenant_id, user_id)
        try:
            conn = self.hub.registry.by_kind(tenant_id, CONNECTOR_FOR[kind])
            endpoint = {"fees": "student_record", "registration": "student_record", "library": "loans"}[kind]
            resp = conn.get(endpoint, path_args={"ref": ref}, operation=f"record.{kind}", actor=actor or user_id)
            data = self.shape(kind, resp.data)
            if kind == "library" and not data.get("fines") and "fines" in conn.endpoints:
                try:
                    data["fines"] = self.shape("library", {"fines": (conn.get("fines", path_args={"ref": ref}, operation="record.library.fines", actor=actor or user_id).data or {}).get("total")})["fines"]
                except (ServiceUnavailable, ProviderError):
                    pass
            self._store(tenant_id, user_id, kind, data)
            return {"kind": kind, "data": data, "as_of": now(), "stale": False, "source": "portal"}
        except (ServiceUnavailable, ProviderError) as exc:
            max_age = float(self.app.config.get("intg.records_stale_max_s", tenant_id, 86400))
            if cached and now() - cached["fetched_at"] <= max_age:
                return {"kind": kind, "data": cached["data"], "as_of": cached["fetched_at"], "stale": True, "source": "cache", "note": "The portal could not be reached, so this is the last figure SILAS saw."}
            raise ServiceUnavailable("The college portal cannot be reached right now, so this cannot be checked. Please try again later or ask at the finance/registrar office.", detail={"reason": str(exc)[:120]}) from exc

    def my(self, p: Principal, kind: str) -> dict:
        if p.role not in ("student",) and kind in ("fees", "registration"):
            raise Forbidden("this is a student record; staff can view a student's record with a reason through the registrar route")
        if getattr(self.app, "sec", None):
            self.app.sec.consent.require(p, "portal_record_access")
        out = self.fetch(p.tenant_id, p.user_id, kind, actor=p.user_id)
        self.app.audit.record("intg.record.read", actor=p.user_id, tenant_id=p.tenant_id, target=kind, detail={"source": out["source"], "stale": out["stale"]})
        return out

    def for_user(self, p: Principal, user_id: str, kind: str, reason: str) -> dict:
        p.require("intg.sync")
        if len((reason or "").strip()) < 10:
            raise ValidationError("a reason of at least 10 characters is required to view another person's record")
        out = self.fetch(p.tenant_id, user_id, kind, actor=p.user_id)
        self.app.audit.record("intg.record.read_other", actor=p.user_id, tenant_id=p.tenant_id, target=user_id, detail={"kind": kind, "reason": reason[:200]})
        return out

    def clear_cache(self, p: Principal, user_id: str | None = None) -> dict:
        uid = user_id if user_id and p.can("intg.admin") else p.user_id
        return {"cleared": self.db.execute("DELETE FROM intg_records_cache WHERE tenant_id=? AND user_id=?", [p.tenant_id, uid])}

    # ---------------------------------------------------------------- natural-language bridge used by the assistant
    def detect(self, question: str) -> str | None:
        return next((k for k, rx in QUESTION_RX.items() if rx.search(question or "")), None)

    def answer_for(self, p: Principal, question: str) -> dict | None:
        """Returns None when the question is not about the person's own record. Otherwise an answer dict - or a refusal that says what is missing (consent, link, portal)."""
        kind = self.detect(question)
        if not kind or p.role != "student" and kind != "library":
            return None
        when = lambda ts: time.strftime("%d %b %Y %H:%M", time.gmtime(ts + 3 * 3600)) + " EAT"
        try:
            rec = self.my(p, kind)
        except Forbidden as exc:
            if exc.detail.get("consent_required"):
                return {"kind": kind, "answered": False, "reason": "consent", "text": "To check this I need your permission to read your own record from the college portal. You can allow it under Privacy > Consents (purpose: portal_record_access)."}
            raise
        except NotFound:
            return {"kind": kind, "answered": False, "reason": "not_linked", "text": "Your SILAS account is not linked to a portal record yet, so I cannot look this up. Please ask the registrar's office to link it."}
        except ServiceUnavailable as exc:
            return {"kind": kind, "answered": False, "reason": "portal_down", "text": exc.message}
        d, tail = rec["data"], f" (as at {when(rec['as_of'])}{', last known figure - the portal could not be reached' if rec['stale'] else ''})"
        if kind == "fees":
            if d.get("balance") is None:
                return {"kind": kind, "answered": False, "reason": "no_data", "text": "The portal did not return a fee balance for you. Please ask the finance office."}
            bal, cur = d["balance"], d["currency"]
            if bal > 0:
                text = f"Your outstanding fee balance is {cur} {bal:,.2f}" + (f", due {d['due_date']}" if d.get("due_date") else "") + "." + tail
            elif bal == 0:
                text = "You have no outstanding fee balance." + tail
            else:
                text = f"You have no outstanding fee balance - you are in credit by {cur} {abs(bal):,.2f}." + tail
        elif kind == "library":
            n = len(d["loans"])
            text = (f"You have {n} book{'s' if n != 1 else ''} on loan" + (f", {d['overdue_count']} overdue" if d["overdue_count"] else "") + (f". Library fines: {d['currency']} {d['fines']:,.2f}" if d.get("fines") else "") + ".") + tail
            if d["overdue_count"]:
                text += " Overdue: " + "; ".join(l["title"] for l in d["loans"] if l["overdue"])[:200] + "."
        else:
            st = d["status"]
            text = (f"You are registered for {d.get('term') and 'term ' + str(d['term']) or 'the current term'}" + (f" with {len(d['registered_units'])} unit(s)" if d["registered_units"] else "") + "." if st in ("registered", "active", "enrolled")
                    else f"Your registration status is '{st}'. Please check with the registrar's office if this is not what you expect.") + tail
        return {"kind": kind, "answered": True, "text": text, "as_of": rec["as_of"], "stale": rec["stale"], "source": "college portal"}
