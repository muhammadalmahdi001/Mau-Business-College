"""INS011 Fees Policy Assistance.

Fee items and the fee policy (refund bands, late-payment charge, instalment rules, payment channels, scholarships) are approved records.  Amounts are summed with ``Decimal``
and rounded half-up to the cent, so the answer a student sees is the answer the Finance Office would calculate.  The service never sees a student's ledger: balances,
payments and dates are supplied by the person asking, and every calculation echoes the rule it applied so it can be checked.
"""
from __future__ import annotations

import math
import re
from decimal import Decimal

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import D, Finding, as_list, choice_field, clip, date_field, day_start, fmt_date, money, need, norm, num_field, q2, record_source, text_field, to_date
from .records import KindSpec, Rec, RecordStore

CATEGORIES = ("tuition", "registration", "examination", "library", "ict", "activity", "accommodation", "caution", "certificate", "other")
PERIODS = ("term", "semester", "year", "once", "month")
PERIOD_TEXT = {"term": "per term", "semester": "per semester", "year": "per year", "once": "one-off", "month": "per month"}


def validate_item(d: dict) -> dict:
    out = {"name": text_field(d, "name", max_len=160), "category": choice_field(d, "category", CATEGORIES), "amount": float(num_field(d, "amount", lo=0, hi=100_000_000)),
           "currency": (d.get("currency") or "KES").upper()[:3], "per": choice_field(d, "per", PERIODS, default="term"), "mandatory": bool(d.get("mandatory", True)),
           "programme_codes": [c.strip() for c in as_list(d.get("programme_codes"), "programme_codes")], "levels": [c.strip().lower() for c in as_list(d.get("levels"), "levels")],
           "academic_year": text_field(d, "academic_year", max_len=9, required=False), "due_event": text_field(d, "due_event", max_len=80, required=False), "notes": text_field(d, "notes", max_len=600, required=False)}
    need(not out["academic_year"] or re.fullmatch(r"20\d{2}/20\d{2}", out["academic_year"]), "academic_year looks like 2026/2027")
    return out


def validate_policy(d: dict) -> dict:
    out: dict = {"refund_bands": [], "refund_admin_fee": float(num_field(d, "refund_admin_fee", lo=0, hi=10_000_000, default=0)), "currency": (d.get("currency") or "KES").upper()[:3]}
    last = -1
    for b in sorted(d.get("refund_bands") or [], key=lambda x: x.get("within_days", 0)):
        w, pc = b.get("within_days"), b.get("percent")
        need(isinstance(w, int) and w >= 0 and isinstance(pc, (int, float)) and 0 <= pc <= 100, "each refund band needs 'within_days' (whole number) and 'percent' (0-100)")
        need(w > last, "refund bands must have different 'within_days' values")
        last = w
        out["refund_bands"].append({"within_days": w, "percent": float(pc)})
    lf = d.get("late_fee")
    if lf:
        need(isinstance(lf, dict), "late_fee must be an object")
        out["late_fee"] = {"percent": float(num_field(lf, "percent", lo=0, hi=100)), "period_days": int(num_field(lf, "period_days", lo=1, hi=365, default=7)), "grace_days": int(num_field(lf, "grace_days", lo=0, hi=365, default=0)),
                           "cap_percent": float(num_field(lf, "cap_percent", lo=0, hi=100, default=100))}
    ins = d.get("instalments")
    if ins:
        need(isinstance(ins, dict), "instalments must be an object")
        sched = []
        for s in ins.get("schedule") or []:
            sched.append({"percent": float(num_field(s, "percent", lo=0.01, hi=100)), "due_days_from_start": int(num_field(s, "due_days_from_start", lo=0, hi=730))})
        if sched:
            need(abs(sum(s["percent"] for s in sched) - 100) < 0.001, "instalment percentages must add up to 100")
        out["instalments"] = {"min_first_percent": float(num_field(ins, "min_first_percent", lo=0, hi=100, default=0)), "max_count": int(num_field(ins, "max_count", lo=1, hi=12, default=3)), "schedule": sched}
    out["payment_channels"] = [{"name": clip(c.get("name", ""), 80), "details": clip(c.get("details", ""), 300)} for c in d.get("payment_channels") or [] if isinstance(c, dict) and c.get("name")]
    out["scholarships"] = [{"name": clip(s["name"], 120), "criteria": clip(s.get("criteria", ""), 400), "percent": s.get("percent"), "amount": s.get("amount"), "min_mean_grade": s.get("min_mean_grade"), "min_gpa": s.get("min_gpa"),
                            "need_based": bool(s.get("need_based", False))} for s in d.get("scholarships") or [] if isinstance(s, dict) and s.get("name")]
    out["deferral"] = text_field(d, "deferral", max_len=800, required=False)
    return out


class FeeService:
    def __init__(self, app, store: RecordStore, calendar, programmes):
        self.app, self.store, self.calendar, self.programmes = app, store, calendar, programmes
        store.register_kind(KindSpec("fee_item", "Fee item", validate_item, search_fields=("name", "category", "programme_codes", "notes"),
                                     description="One charge: tuition, registration, examination and so on, for a programme or for everyone.",
                                     example={"name": "Tuition - Diploma in Business Management", "category": "tuition", "amount": 45000, "per": "term", "programme_codes": ["DBM"], "academic_year": "2026/2027"}))
        store.register_kind(KindSpec("fee_policy", "Fee policy", validate_policy, search_fields=("payment_channels", "scholarships", "deferral"),
                                     description="Refund bands, late-payment charge, instalment rules, payment channels and scholarships.",
                                     example={"refund_bands": [{"within_days": 14, "percent": 75}, {"within_days": 28, "percent": 50}], "late_fee": {"percent": 2, "period_days": 7, "grace_days": 7, "cap_percent": 10},
                                              "instalments": {"min_first_percent": 50, "max_count": 3}}))

    def policy(self, tenant_id: str) -> Rec:
        rec = self.store.live_one(tenant_id, "fee_policy", "default") or next(iter(self.store.live(tenant_id, "fee_policy")), None)
        if rec is None:
            raise NotFound("no approved fee policy exists")
        return rec

    # ------------------------------------------------------------------ schedule
    def schedule(self, p: Principal, *, programme: str | None = None, level: str | None = None, academic_year: str | None = None, include_optional: bool = True) -> dict:
        prog = self.programmes.programme(p.tenant_id, programme) if programme else None
        items = []
        for r in self.store.live(p.tenant_id, "fee_item"):
            d = r.data
            if prog and d["programme_codes"] and prog.key.lower() not in [c.lower() for c in d["programme_codes"]]:
                continue
            if not prog and programme is None and d["programme_codes"]:
                continue
            if level and d["levels"] and level.lower() not in d["levels"]:
                continue
            if academic_year and d["academic_year"] and d["academic_year"] != academic_year:
                continue
            if not include_optional and not d["mandatory"]:
                continue
            items.append(r)
        need(items, "no approved fee items match" + (f" {prog.title}" if prog else ""))
        by_per: dict[str, Decimal] = {}
        rows = []
        for r in items:
            d = r.data
            by_per[d["per"]] = by_per.get(d["per"], Decimal(0)) + (D(d["amount"]) if d["mandatory"] else Decimal(0))
            rows.append({"key": r.key, "name": r.title, "category": d["category"], "amount": float(q2(D(d["amount"]))), "formatted": money(d["amount"], d["currency"]), "per": d["per"], "mandatory": d["mandatory"], "notes": d["notes"] or None, "version": r.version})
        currencies = {r.data["currency"] for r in items}
        return {"programme": prog.key if prog else None, "items": rows, "mandatory_totals": {k: float(q2(v)) for k, v in by_per.items()}, "currency": currencies.pop() if len(currencies) == 1 else "mixed",
                "total_first_term": float(q2(by_per.get("term", Decimal(0)) + by_per.get("once", Decimal(0)) + by_per.get("semester", Decimal(0)))), "academic_year": academic_year}

    # ------------------------------------------------------------------ calculators
    def instalment_plan(self, p: Principal, total, *, start: float | None = None, count: int | None = None, first_percent: float | None = None) -> dict:
        pol = self.policy(p.tenant_id)
        ins = pol.data.get("instalments")
        need(ins is not None, "the fee policy does not allow instalments")
        total = D(total)
        need(total > 0, "the amount to pay must be positive")
        start = start if start is not None else day_start(now())
        if ins["schedule"] and count is None and first_percent is None:
            plan = [(Decimal(str(s["percent"])), start + s["due_days_from_start"] * 86400) for s in ins["schedule"]]
        else:
            n = count or ins["max_count"]
            need(1 <= n <= ins["max_count"], f"at most {ins['max_count']} instalments are allowed")
            first = Decimal(str(first_percent if first_percent is not None else max(ins["min_first_percent"], 100 / n)))
            need(first >= Decimal(str(ins["min_first_percent"])), f"the first instalment must be at least {ins['min_first_percent']:g}%")
            need(first <= 100, "the first instalment cannot exceed 100%")
            rest = (100 - first) / (n - 1) if n > 1 else Decimal(0)
            plan = [(first, start)] + [(rest, start + 30 * 86400 * i) for i in range(1, n)] if n > 1 else [(Decimal(100), start)]
        rows, running = [], Decimal(0)
        for i, (pc, due) in enumerate(plan, 1):
            amt = q2(total * pc / 100) if i < len(plan) else q2(total - running)
            running += amt
            rows.append({"instalment": i, "percent": float(q2(pc)), "amount": float(amt), "formatted": money(amt, pol.data["currency"]), "due": fmt_date(due), "due_ts": due})
        return {"total": float(q2(total)), "instalments": rows, "sum": float(running), "rule": {"min_first_percent": ins["min_first_percent"], "max_count": ins["max_count"]}, "policy_version": pol.version}

    def refund(self, p: Principal, amount_paid, days_since_start: int, *, reason: str = "withdrawal") -> dict:
        pol = self.policy(p.tenant_id)
        bands = pol.data["refund_bands"]
        need(bands, "the fee policy has no refund bands")
        paid = D(amount_paid)
        need(paid >= 0 and days_since_start >= -365, "enter the amount paid and the days since the term began (negative if it has not begun)")
        band = next((b for b in bands if days_since_start <= b["within_days"]), None)
        pct = Decimal(str(band["percent"])) if band else Decimal(0)
        gross = q2(paid * pct / 100)
        admin = D(pol.data["refund_admin_fee"]) if gross > 0 else Decimal(0)
        net = max(Decimal(0), q2(gross - admin))
        return {"amount_paid": float(q2(paid)), "days_since_start": days_since_start, "band": band, "refund_percent": float(pct), "gross_refund": float(gross), "administration_fee": float(q2(admin)), "net_refund": float(net),
                "formatted": money(net, pol.data["currency"]), "message": (f"Withdrawing {days_since_start} days after the start falls in the band 'within {band['within_days']} days': {pct:g}% refund." if band
                                                                               else f"{days_since_start} days after the start is outside every refund band, so no refund is due."), "reason": reason, "policy_version": pol.version}

    def late_fee(self, p: Principal, balance, due: float, *, today: float | None = None) -> dict:
        pol = self.policy(p.tenant_id)
        lf = pol.data.get("late_fee")
        need(lf, "the fee policy has no late-payment charge")
        bal = D(balance)
        need(bal >= 0, "the balance cannot be negative")
        today = day_start(today if today is not None else now())
        late_days = round((today - day_start(due)) / 86400)
        if late_days <= lf["grace_days"]:
            return {"balance": float(q2(bal)), "days_late": max(0, late_days), "periods": 0, "late_fee": 0.0, "message": "No late fee applies yet." if late_days <= 0 else f"Within the {lf['grace_days']}-day grace period, so no late fee applies.", "policy_version": pol.version}
        periods = math.ceil((late_days - lf["grace_days"]) / lf["period_days"])
        raw = q2(bal * Decimal(str(lf["percent"])) / 100 * periods)
        cap = q2(bal * Decimal(str(lf["cap_percent"])) / 100)
        fee = min(raw, cap)
        return {"balance": float(q2(bal)), "days_late": late_days, "periods": periods, "rate_percent_per_period": lf["percent"], "uncapped_fee": float(raw), "cap": float(cap), "late_fee": float(fee), "capped": raw > cap,
                "total_due": float(q2(bal + fee)), "formatted": money(fee, pol.data["currency"]), "policy_version": pol.version}

    def balance_check(self, p: Principal, *, total_due, paid) -> dict:
        total, pd = D(total_due), D(paid)
        need(total >= 0 and pd >= 0, "amounts cannot be negative")
        bal = q2(total - pd)
        return {"total_due": float(q2(total)), "paid": float(q2(pd)), "balance": float(bal), "status": "overpaid" if bal < 0 else "cleared" if bal == 0 else "outstanding", "percent_paid": float(q2(pd / total * 100)) if total else None}

    def scholarships(self, p: Principal, *, mean_grade: str | None = None, gpa: float | None = None, in_need: bool | None = None) -> list[dict]:
        from .admissions import grade_points
        out = []
        for s in self.policy(p.tenant_id).data["scholarships"]:
            status, why = "possible", []
            if s.get("min_mean_grade") and mean_grade:
                ok = grade_points(mean_grade) >= grade_points(s["min_mean_grade"])
                status = "possible" if ok else "not_eligible"
                why.append(f"needs mean grade {s['min_mean_grade']}")
            elif s.get("min_mean_grade"):
                status = "unknown"
                why.append("mean grade not provided")
            if s.get("min_gpa") is not None:
                if gpa is None:
                    status = "unknown" if status != "not_eligible" else status
                    why.append("GPA not provided")
                elif gpa < s["min_gpa"]:
                    status = "not_eligible"
                    why.append(f"needs GPA {s['min_gpa']}")
            if s["need_based"] and in_need is False:
                status = "not_eligible"
                why.append("need-based")
            out.append({"name": s["name"], "criteria": s["criteria"], "benefit": f"{s['percent']:g}% of tuition" if s.get("percent") else money(s["amount"], self.policy(p.tenant_id).data["currency"]) if s.get("amount") else None, "status": status, "notes": why})
        return out

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        try:
            pol = self.policy(p.tenant_id)
            psrc = record_source(pol)
        except NotFound:
            pol = psrc = None
        prog = ents.programmes[0] if ents.programmes else None
        if re.search(r"\b(refund|money back|reimburse)\b", n) and pol:
            bands = pol.data["refund_bands"]
            if bands:
                days = re.search(r"(\d+)\s*(?:days?|weeks?)", n)
                if days and ents.amounts:
                    d_ = int(days.group(1)) * (7 if "week" in days.group(0) else 1)
                    r = self.refund(p, ents.amounts[0], d_)
                    out.append(Finding("fees", "refund", f"{r['message']} On {money(r['amount_paid'])} paid, the refund is {money(r['gross_refund'])}" + (f" less a {money(r['administration_fee'])} administration fee = {r['formatted']}." if r["administration_fee"] else "."), {"net_refund": r["net_refund"]}, psrc))
                else:
                    out.append(Finding("fees", "refund", "Refund bands: " + "; ".join(f"within {b['within_days']} days of the start: {b['percent']:g}%" for b in bands) + (f". Administration fee: {money(pol.data['refund_admin_fee'], pol.data['currency'])}." if pol.data["refund_admin_fee"] else "."), {"bands": bands}, psrc))
            return out
        if re.search(r"\b(late fee|penalty|late payment|fine for)\b", n) and pol and pol.data.get("late_fee"):
            lf = pol.data["late_fee"]
            out.append(Finding("fees", "late_fee", f"A late-payment charge of {lf['percent']:g}% of the balance applies for each {lf['period_days']} days after a {lf['grace_days']}-day grace period, capped at {lf['cap_percent']:g}% of the balance.", lf, psrc))
            return out
        if re.search(r"\b(instal+ments?|pay in parts|payment plan|pay slowly|pay gradually)\b", n) and pol and pol.data.get("instalments"):
            i = pol.data["instalments"]
            out.append(Finding("fees", "instalments", f"Fees may be paid in up to {i['max_count']} instalments; the first must be at least {i['min_first_percent']:g}% of the amount due.", i, psrc))
            return out
        if re.search(r"\b(pay|paybill|mpesa|m-pesa|bank|account number|channels?|how (?:do|can) i pay)\b", n) and pol and pol.data["payment_channels"]:
            for c in pol.data["payment_channels"]:
                out.append(Finding("fees", "channel", f"{c['name']}: {c['details']}", {"channel": c["name"]}, psrc))
            return out
        if re.search(r"\b(scholarships?|bursar(?:y|ies)|sponsorship|helb|financial aid)\b", n) and pol and pol.data["scholarships"]:
            for s in pol.data["scholarships"][:5]:
                out.append(Finding("fees", "scholarship", f"{s['name']}: {s['criteria']}", {"name": s["name"]}, psrc))
            return out
        if re.search(r"\b(defer|deferment|postpone)\b", n) and pol and pol.data["deferral"]:
            return [Finding("fees", "deferral", pol.data["deferral"], {}, psrc)]
        try:
            sch = self.schedule(p, programme=prog)
        except (ValidationError, NotFound):
            return out
        wanted = re.search(r"\b(exam|examination|registration|library|ict|caution|certificate|accommodation|hostel)\b", n)
        for it in sch["items"]:
            if wanted and wanted.group(1) not in norm(it["name"] + " " + it["category"]):
                continue
            out.append(Finding("fees", "fee_item", f"{it['name']}: {it['formatted']} {PERIOD_TEXT[it['per']]}" + ("" if it["mandatory"] else " (optional)") + ".", {"amount": it["amount"], "per": it["per"]},
                               {"type": "record", "kind": "fee_item", "key": it["key"], "version": it["version"], "title": it["name"]}))
        if out and not wanted and sch["total_first_term"]:
            out.append(Finding("fees", "total", f"Mandatory charges for the first term add up to {money(sch['total_first_term'], sch['currency'] if sch['currency'] != 'mixed' else 'KES')}.", {"total_first_term": sch["total_first_term"]},
                               {"type": "record", "kind": "fee_item", "key": "*", "version": None, "title": "fee schedule"}))
        return out[:10]
