"""INS015 Library Assistance.

Catalogue entries (books, e-books, journals, databases, past papers) and borrowing rules are approved records, so availability, call numbers, loan periods and fines come from the
library itself.  The service searches the catalogue (title, author, subject, ISBN, course), builds a reading list for a unit, works out due dates and fines with the college's own
holidays, and formats a citation for any item in a chosen referencing style using the platform's reference formatter.
"""
from __future__ import annotations

import datetime as dt
import re

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, day_start, fmt_date, money, need, norm, num_field, record_source, text_field, to_date, toks, working_days_between
from .programmes import norm_code
from .records import KindSpec, Rec, RecordStore

FORMATS = ("book", "ebook", "journal", "database", "thesis", "past_paper", "reference", "other")
MEMBERS = ("student", "trainer", "staff", "*")


def validate_resource(d: dict) -> dict:
    out = {"title": text_field(d, "title", max_len=300), "authors": [clip(a, 120) for a in as_list(d.get("authors"), "authors")], "isbn": re.sub(r"[\s-]", "", str(d.get("isbn") or "")),
           "subjects": [s.strip().lower() for s in as_list(d.get("subjects"), "subjects")], "course_codes": [norm_code(c) for c in as_list(d.get("course_codes"), "course_codes")],
           "format": choice_field(d, "format", FORMATS, default="book"), "tier": choice_field(d, "tier", ("core", "recommended", "further"), default="recommended"), "location": text_field(d, "location", max_len=120, required=False),
           "call_number": text_field(d, "call_number", max_len=60, required=False), "copies": int(num_field(d, "copies", lo=0, hi=10000, default=1)), "available": int(num_field(d, "available", lo=0, hi=10000, default=1)),
           "url": text_field(d, "url", max_len=400, required=False), "edition": text_field(d, "edition", max_len=40, required=False), "year": str(d.get("year") or ""), "publisher": text_field(d, "publisher", max_len=120, required=False),
           "access": choice_field(d, "access", ("campus", "remote", "open", "none"), default="none"), "reference_only": bool(d.get("reference_only", False))}
    need(out["available"] <= out["copies"] or out["format"] in ("ebook", "database", "journal"), "available copies cannot exceed total copies")
    need(not out["isbn"] or re.fullmatch(r"\d{9}[\dXx]|\d{13}", out["isbn"]), "ISBN must have 10 or 13 digits")
    need(not out["year"] or re.fullmatch(r"\d{4}", out["year"]), "year must be four digits")
    need(not out["url"] or re.match(r"https?://", out["url"]), "url must start with http:// or https://")
    return out


def validate_rule(d: dict) -> dict:
    return {"member_type": choice_field(d, "member_type", MEMBERS), "loan_days": int(num_field(d, "loan_days", lo=1, hi=365)), "max_items": int(num_field(d, "max_items", lo=1, hi=100)),
            "renewals": int(num_field(d, "renewals", lo=0, hi=10, default=1)), "renewal_days": int(num_field(d, "renewal_days", lo=1, hi=365, default=7)), "fine_per_day": float(num_field(d, "fine_per_day", lo=0, hi=100000, default=0)),
            "max_fine": float(num_field(d, "max_fine", lo=0, hi=1000000, default=0)), "reserve_hold_days": int(num_field(d, "reserve_hold_days", lo=1, hi=60, default=3)), "currency": (d.get("currency") or "KES").upper()[:3],
            "no_loan_formats": [f for f in as_list(d.get("no_loan_formats"), "no_loan_formats") if f in FORMATS], "notes": text_field(d, "notes", max_len=600, required=False)}


class LibraryService:
    def __init__(self, app, store: RecordStore, calendar):
        self.app, self.store, self.calendar = app, store, calendar
        store.register_kind(KindSpec("library_resource", "Library resource", validate_resource, search_fields=("title", "authors", "subjects", "isbn", "call_number", "course_codes"),
                                     description="A catalogue entry with availability, location and the courses it supports.",
                                     example={"title": "Management: A Practical Introduction", "authors": ["Kinicki, Angelo"], "isbn": "9781260088250", "subjects": ["management"], "course_codes": ["BUS101"], "copies": 6, "available": 4, "call_number": "658 KIN"}))
        store.register_kind(KindSpec("library_rule", "Library borrowing rule", validate_rule, search_fields=("member_type", "notes"), description="Loan period, item limit, renewals and fines for a type of member.",
                                     example={"member_type": "student", "loan_days": 14, "max_items": 4, "renewals": 2, "fine_per_day": 10, "max_fine": 500}))

    # ------------------------------------------------------------------ catalogue
    @staticmethod
    def _public(r: Rec) -> dict:
        d = r.data
        return {"key": r.key, "title": r.title, "authors": d["authors"], "format": d["format"], "isbn": d["isbn"] or None, "edition": d["edition"] or None, "year": d["year"] or None, "location": d["location"] or None,
                "call_number": d["call_number"] or None, "copies": d["copies"], "available": d["available"], "can_borrow": d["available"] > 0 and not d["reference_only"] and d["format"] not in ("ebook", "database", "journal"),
                "url": d["url"] or None, "access": d["access"], "tier": d["tier"], "course_codes": d["course_codes"], "reference_only": d["reference_only"], "version": r.version}

    def search(self, p: Principal, q: str, *, subject: str | None = None, course: str | None = None, fmt: str | None = None, available_only: bool = False, limit: int = 10) -> list[dict]:
        qt, n = set(toks(q or "")), norm(q or "")
        digits = re.sub(r"[^0-9Xx]", "", q or "")
        out = []
        for r in self.store.live(p.tenant_id, "library_resource"):
            d = r.data
            if subject and subject.lower() not in d["subjects"] or course and norm_code(course) not in d["course_codes"] or fmt and d["format"] != fmt or available_only and d["available"] <= 0:
                continue
            score = 0.0
            if digits and len(digits) in (10, 13) and d["isbn"] and d["isbn"].upper() == digits.upper():
                score = 2.0
            elif qt:
                title = len(qt & set(toks(r.title))) / len(qt)
                auth = len(qt & set(toks(" ".join(d["authors"])))) / len(qt)
                subj = len(qt & set(toks(" ".join(d["subjects"])))) / len(qt)
                call = 1.0 if d["call_number"] and norm(d["call_number"]) in n else 0.0
                score = max(title, 0.95 * auth, 0.8 * subj) + 0.3 * call
                if norm(r.title) in n and len(r.title) > 8:
                    score += 0.5
            elif subject or course or fmt:
                score = 0.3
            if score >= 0.3:
                out.append((score, r))
        out.sort(key=lambda x: (-x[0], x[1].title))
        return [{**self._public(r), "score": round(s, 3)} for s, r in out[:limit]]

    def reading_list(self, p: Principal, course_code: str) -> dict:
        code = norm_code(course_code)
        items = [r for r in self.store.live(p.tenant_id, "library_resource") if code in r.data["course_codes"]]
        need(items, f"no library resources are linked to {code}")
        order = {"core": 0, "recommended": 1, "further": 2}
        items.sort(key=lambda r: (order[r.data["tier"]], r.title))
        tiers: dict[str, list] = {}
        for r in items:
            tiers.setdefault(r.data["tier"], []).append(self._public(r))
        course = self.store.live_one(p.tenant_id, "course", code)
        return {"course": code, "title": course.title if course else None, "tiers": tiers, "total": len(items), "available_now": sum(1 for r in items if r.data["available"] > 0 or r.data["format"] in ("ebook", "database"))}

    def citation(self, p: Principal, key: str, style: str = "apa") -> dict:
        from ..res.citations import format_reference
        r = self.store.live_one(p.tenant_id, "library_resource", key)
        if r is None:
            raise NotFound("catalogue item not found")
        d = r.data
        authors = []
        for a in d["authors"]:
            fam, _, giv = a.partition(",")
            authors.append({"family": fam.strip(), "given": giv.strip()} if giv else {"family": a.strip(), "given": ""})
        ref = {"type": "book" if d["format"] in ("book", "reference", "ebook") else "journal" if d["format"] == "journal" else "thesis" if d["format"] == "thesis" else "report", "title": r.title, "authors": authors, "year": d["year"] or None,
               "publisher": d["publisher"] or None, "edition": d["edition"] or None}
        style = {"apa": "apa7", "mla": "mla9"}.get(style.lower(), style.lower())
        return {"key": key, "style": style, "citation": format_reference({k: v for k, v in ref.items() if v}, style), "missing": [f for f in ("authors", "year", "publisher") if not ref.get(f)]}

    # ------------------------------------------------------------------ rules
    def rule(self, tenant_id: str, member_type: str) -> Rec:
        rules = self.store.live(tenant_id, "library_rule")
        rec = next((r for r in rules if r.data["member_type"] == member_type), None) or next((r for r in rules if r.data["member_type"] == "*"), None)
        if rec is None:
            raise NotFound("no approved borrowing rule applies")
        return rec

    def due_date(self, p: Principal, *, member_type: str | None = None, checkout: float | None = None, renewals_used: int = 0) -> dict:
        r = self.rule(p.tenant_id, member_type or ("student" if p.role == "student" else "staff"))
        d = r.data
        need(0 <= renewals_used <= d["renewals"], f"this member type can renew at most {d['renewals']} time(s)")
        start = day_start(checkout if checkout is not None else now())
        due = to_date(start) + dt.timedelta(days=d["loan_days"] + renewals_used * d["renewal_days"])
        holidays = self.calendar.holidays(p.tenant_id)
        moved = None
        while due.weekday() == 6 or due in holidays:
            moved = moved or due
            due += dt.timedelta(days=1)
        return {"checkout": fmt_date(start), "loan_days": d["loan_days"], "renewals_used": renewals_used, "renewals_left": d["renewals"] - renewals_used, "due": fmt_date(day_start(due)), "due_ts": day_start(due),
                "moved_from": fmt_date(day_start(moved)) if moved else None, "rule_version": r.version}

    def fine(self, p: Principal, *, due: float, returned: float | None = None, member_type: str | None = None, items: int = 1) -> dict:
        r = self.rule(p.tenant_id, member_type or ("student" if p.role == "student" else "staff"))
        d = r.data
        ret = day_start(returned if returned is not None else now())
        late = max(0, working_days_between(day_start(due), ret, self.calendar.holidays(p.tenant_id)))
        need(1 <= items <= 100, "items must be 1 to 100")
        per_item = min(late * d["fine_per_day"], d["max_fine"]) if d["max_fine"] else late * d["fine_per_day"]
        return {"days_overdue": late, "fine_per_day": d["fine_per_day"], "items": items, "fine": round(per_item * items, 2), "capped": bool(d["max_fine"] and late * d["fine_per_day"] > d["max_fine"]),
                "formatted": money(per_item * items, d["currency"]), "note": "Only days the library is open are counted." if late else "Not overdue.", "rule_version": r.version}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        member = "student" if p.role == "student" else "staff"
        if re.search(r"\b(borrow|loan|how long|how many books|renew|overdue|fine|reserve|hold)\b", n):
            try:
                rr = self.rule(p.tenant_id, member)
                d, src = rr.data, record_source(rr)
                if re.search(r"\b(fine|overdue|late)\b", n):
                    out.append(Finding("library", "fine", f"Overdue items are fined {money(d['fine_per_day'], d['currency'])} per day" + (f", up to {money(d['max_fine'], d['currency'])} per item." if d["max_fine"] else "."), {"fine_per_day": d["fine_per_day"]}, src))
                elif re.search(r"\b(renew)\b", n):
                    out.append(Finding("library", "renew", f"You can renew {d['renewals']} time(s), each for {d['renewal_days']} days, unless another member has reserved the item.", {"renewals": d["renewals"]}, src))
                elif re.search(r"\b(reserve|hold)\b", n):
                    out.append(Finding("library", "reserve", f"Reserved items are held for {d['reserve_hold_days']} days.", {"hold_days": d["reserve_hold_days"]}, src))
                else:
                    out.append(Finding("library", "loan", f"{member.capitalize()}s may borrow up to {d['max_items']} items for {d['loan_days']} days each.", {"max_items": d["max_items"], "loan_days": d["loan_days"]}, src))
            except NotFound:
                pass
        if re.search(r"\b(reading list|recommended (?:reading|books)|textbooks?)\b", n) and ents.course_codes:
            try:
                rl = self.reading_list(p, ents.course_codes[0])
                for tier, items in rl["tiers"].items():
                    out.append(Finding("library", "reading_list", f"{tier.capitalize()} reading for {rl['course']}: " + "; ".join(f"{i['title']}" + (f" ({', '.join(i['authors'][:2])})" if i["authors"] else "") + (" - available" if i["available"] else " - on loan" if i["can_borrow"] is False and i["format"] == "book" else "") for i in items[:5]) + ".",
                                       {"course": rl["course"], "tier": tier}, {"type": "record", "kind": "library_resource", "key": rl["course"], "version": None, "title": f"reading list {rl['course']}"}))
            except ValidationError as exc:
                out.append(Finding("library", "reading_list", exc.message + ". The library can advise.", {}, None, confidence=0.4))
        elif re.search(r"\b(book|books|find|search|journal|ebook|e-book|isbn|textbook|thesis|past papers?|do you have|is .{3,60} available)\b", n):
            hits = self.search(p, question, limit=3)
            for h in hits:
                where = f"call number {h['call_number']}" + (f", {h['location']}" if h["location"] else "") if h["call_number"] else (h["url"] or "online")
                avail = (f"{h['available']} of {h['copies']} copies available" if h["format"] == "book" else f"online ({h['access']})")
                out.append(Finding("library", "catalogue", f"{h['title']}" + (f" by {', '.join(h['authors'][:2])}" if h["authors"] else "") + f": {avail}; {where}.", {"key": h["key"], "available": h["available"]},
                                   {"type": "record", "kind": "library_resource", "key": h["key"], "version": h["version"], "title": h["title"]}, confidence=min(0.95, 0.4 + h["score"] / 1.5)))
        return out
