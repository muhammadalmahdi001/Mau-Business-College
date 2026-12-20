"""INS023 Student Service Navigation.

The college's services (replacement ID, transcript, deferment, hostel booking, clearance ...) and offices (location, contacts, hours) are approved records.  Services can depend on
other services ("clearance needs the library clearance form and a cleared fee account"), forming a graph.  ``path`` walks that graph and returns the steps in the order a student
must do them, with the office, the documents, the fee and the time each step needs, skipping steps the student says they have done, and telling them whether each office is open
*now* (hours plus the holidays and breaks in the academic calendar).

``check_graph`` finds the mistakes that make navigation useless: circular dependencies, services that depend on a service that does not exist, offices that are not defined.
"""
from __future__ import annotations

import datetime as dt
import re

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import EAT, WEEKDAYS, Finding, as_list, clip, fmt_date, money, need, norm, record_source, text_field, to_dt, toks
from .records import KindSpec, Rec, RecordStore

DAY_KEYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def parse_hours(spec) -> dict:
    """Hours like {"mon-fri": "08:00-17:00", "sat": "09:00-13:00"} to {0: (480, 1020), ...} minutes after midnight."""
    out: dict[int, list[tuple[int, int]]] = {}
    if not spec:
        return out
    need(isinstance(spec, dict), "hours must be an object such as {\"mon-fri\": \"08:00-17:00\"}")
    for days, rng in spec.items():
        m = re.fullmatch(r"\s*([a-z]{3})(?:\s*-\s*([a-z]{3}))?\s*", str(days).lower())
        need(m and m[1] in DAY_KEYS and (m[2] is None or m[2] in DAY_KEYS), f"'{days}' is not a day or day range (mon, tue ... sun)")
        a = DAY_KEYS.index(m[1])
        b = DAY_KEYS.index(m[2]) if m[2] else a
        idxs = list(range(a, b + 1)) if b >= a else list(range(a, 7)) + list(range(0, b + 1))
        ranges = rng if isinstance(rng, list) else [rng]
        parsed = []
        for r in ranges:
            mm = re.fullmatch(r"\s*([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)\s*", str(r))
            need(mm, f"'{r}' is not a time range like 08:00-17:00")
            s, e = int(mm[1]) * 60 + int(mm[2]), int(mm[3]) * 60 + int(mm[4])
            need(e > s, f"'{r}' ends before it starts")
            parsed.append((s, e))
        for i in idxs:
            out.setdefault(i, []).extend(parsed)
    return out


def validate_office(d: dict) -> dict:
    out = {"name": text_field(d, "name", max_len=120), "location": text_field(d, "location", max_len=200, required=False), "email": text_field(d, "email", max_len=120, required=False),
           "phone": text_field(d, "phone", max_len=40, required=False), "head": text_field(d, "head", max_len=120, required=False), "responsibilities": [clip(x, 200) for x in as_list(d.get("responsibilities"), "responsibilities")],
           "hours": d.get("hours") or {}, "closed_on_holidays": bool(d.get("closed_on_holidays", True)), "aliases": [a.strip() for a in as_list(d.get("aliases"), "aliases")]}
    need(not out["email"] or re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", out["email"]), "email address is not valid")
    parse_hours(out["hours"])
    return out


def validate_service(d: dict) -> dict:
    out = {"name": text_field(d, "name", max_len=160), "office": text_field(d, "office", max_len=120), "steps": [clip(x, 400) for x in as_list(d.get("steps"), "steps")],
           "documents": [clip(x, 160) for x in as_list(d.get("documents"), "documents")], "prerequisites": [x.strip() for x in as_list(d.get("prerequisites"), "prerequisites")],
           "keywords": [x.strip().lower() for x in as_list(d.get("keywords"), "keywords")], "fee_key": text_field(d, "fee_key", max_len=80, required=False), "sla_days": int(d.get("sla_days") or 0),
           "online_url": text_field(d, "online_url", max_len=300, required=False), "roles": [r for r in as_list(d.get("roles"), "roles") if r in ("student", "trainer", "staff", "registrar", "admin")],
           "required_details": [x.strip() for x in as_list(d.get("required_details"), "required_details")], "description": text_field(d, "description", max_len=800, required=False),
           "minutes": int(d.get("minutes") or 0)}
    need(out["steps"], "a service needs at least one step")
    need(0 <= out["sla_days"] <= 120 and 0 <= out["minutes"] <= 2000, "sla_days and minutes are out of range")
    need(not out["online_url"] or re.match(r"https?://", out["online_url"]), "online_url must start with http:// or https://")
    return out


class NavigationService:
    def __init__(self, app, store: RecordStore, calendar):
        self.app, self.store, self.calendar = app, store, calendar
        store.register_kind(KindSpec("office", "Office", validate_office, search_fields=("responsibilities", "location", "aliases"),
                                     description="An office: where it is, how to reach it and when it is open.",
                                     example={"name": "Registrar", "location": "Admin block, ground floor", "email": "registrar@mau.example", "phone": "+254700000000", "hours": {"mon-fri": "08:00-17:00", "sat": "09:00-13:00"}}))
        store.register_kind(KindSpec("service", "Student service", validate_service, search_fields=("name", "keywords", "steps", "documents", "description"),
                                     description="A service students can ask for, with steps, documents, fee, office and dependencies on other services.",
                                     example={"name": "Replacement student ID", "office": "Registrar", "steps": ["Report the loss to the Registrar", "Pay the replacement fee", "Collect the new ID"], "documents": ["Police abstract"],
                                              "prerequisites": [], "keywords": ["lost id", "replace id"], "sla_days": 3}))

    # ------------------------------------------------------------------ offices
    def offices(self, tenant_id: str) -> list[Rec]:
        return self.store.live(tenant_id, "office")

    def office(self, tenant_id: str, name: str) -> Rec | None:
        n = norm(name)
        for r in self.offices(tenant_id):
            if norm(r.title) == n or n in [norm(a) for a in r.data["aliases"]] or r.key.lower() == name.lower():
                return r
        hits = self.store.find(tenant_id, "office", name, limit=1, min_score=0.6)
        return hits[0][0] if hits else None

    def office_info(self, tenant_id: str, name: str) -> dict | None:
        r = self.office(tenant_id, name)
        if r is None:
            return None
        d = r.data
        contact = ", ".join(x for x in (d["phone"], d["email"]) if x) or None
        return {"name": r.title, "contact": contact, "location": d["location"] or None, "phone": d["phone"] or None, "email": d["email"] or None}

    def is_open(self, tenant_id: str, office_name: str, at: float | None = None) -> dict:
        r = self.office(tenant_id, office_name)
        if r is None:
            return {"office": office_name, "known": False, "open": None, "message": f"No hours are recorded for {office_name}."}
        t = to_dt(at if at is not None else now())
        hours = parse_hours(r.data["hours"])
        if not hours:
            return {"office": r.title, "known": True, "open": None, "message": f"No opening hours are recorded for {r.title}."}
        if r.data["closed_on_holidays"]:
            h = self.calendar.is_holiday(tenant_id, t.timestamp())
            if h:
                nxt = self._next_open(r, t + dt.timedelta(days=1), tenant_id)
                return {"office": r.title, "known": True, "open": False, "reason": h["title"], "next_open": nxt, "message": f"{r.title} is closed today ({h['title']})." + (f" It opens again {nxt}." if nxt else "")}
        minutes = t.hour * 60 + t.minute
        for s, e in hours.get(t.weekday(), []):
            if s <= minutes < e:
                return {"office": r.title, "known": True, "open": True, "closes": f"{e // 60:02d}:{e % 60:02d}", "message": f"{r.title} is open now until {e // 60:02d}:{e % 60:02d}."}
        nxt = self._next_open(r, t, tenant_id, after_minutes=minutes)
        return {"office": r.title, "known": True, "open": False, "next_open": nxt, "message": f"{r.title} is closed now." + (f" It opens {nxt}." if nxt else "")}

    def _next_open(self, rec: Rec, t: dt.datetime, tenant_id: str, after_minutes: int | None = None) -> str | None:
        hours = parse_hours(rec.data["hours"])
        for i in range(0, 15):
            d = t + dt.timedelta(days=i)
            if rec.data["closed_on_holidays"] and i > 0 and self.calendar.is_holiday(tenant_id, d.replace(hour=12).timestamp()):
                continue
            for s, e in sorted(hours.get(d.weekday(), [])):
                if i == 0 and after_minutes is not None and s <= after_minutes:
                    continue
                if i == 0 and after_minutes is None:
                    pass
                day = "today" if i == 0 and (t.date() == to_dt(now()).date()) else d.strftime("%A")
                return f"{day} at {s // 60:02d}:{s % 60:02d}"
        return None

    # ------------------------------------------------------------------ services
    def _public(self, r: Rec) -> dict:
        d = r.data
        return {"key": r.key, "name": r.title, "office": d["office"], "steps": d["steps"], "documents": d["documents"], "prerequisites": d["prerequisites"], "keywords": d["keywords"], "fee_key": d["fee_key"] or None,
                "sla_days": d["sla_days"] or None, "online_url": d["online_url"] or None, "roles": d["roles"], "required_details": d["required_details"], "description": d["description"] or None, "minutes": d["minutes"] or None, "version": r.version}

    def services(self, tenant_id: str, role: str | None = None) -> list[dict]:
        return [self._public(r) for r in self.store.live(tenant_id, "service") if not role or not r.data["roles"] or role in r.data["roles"]]

    def service(self, tenant_id: str, key: str) -> dict:
        r = self.store.live_one(tenant_id, "service", key)
        if r is None:
            hits = self.store.find(tenant_id, "service", key, limit=1, min_score=0.6)
            if not hits:
                raise NotFound(f"no service '{key[:60]}'")
            r = hits[0][0]
        return self._public(r)

    def match_services(self, tenant_id: str, text: str, limit: int = 3, role: str | None = None) -> list[tuple[dict, float]]:
        qt, n = set(toks(text)), norm(text)
        scored = []
        for s in self.services(tenant_id, role):
            kw = max((1.0 if k in n else len(qt & set(toks(k))) / max(1, len(set(toks(k)))) for k in s["keywords"]), default=0.0)
            title = len(qt & set(toks(s["name"]))) / max(1, len(qt))
            body = len(qt & set(toks(" ".join(s["steps"] + [s["description"] or ""])))) / max(1, len(qt))
            score = 0.5 * kw + 0.35 * title + 0.15 * body
            if score >= 0.3:
                scored.append((s, round(score, 3)))
        scored.sort(key=lambda x: -x[1])
        return scored[:limit]

    def path(self, p: Principal, goal: str, *, completed: list[str] | None = None, at: float | None = None) -> dict:
        goal_svc = self.service(p.tenant_id, goal)
        done = {norm(c) for c in as_list(completed, "completed")}
        by_key = {s["key"].lower(): s for s in self.services(p.tenant_id)}
        order: list[dict] = []
        state: dict[str, int] = {}
        cycle: list[str] | None = None
        stack: list[str] = []
        missing: list[str] = []

        def visit(key: str):
            nonlocal cycle
            k = key.lower()
            if state.get(k) == 2:
                return
            if state.get(k) == 1:
                cycle = stack[stack.index(k):] + [k] if k in stack else [k]
                return
            svc = by_key.get(k)
            if svc is None:
                missing.append(key)
                state[k] = 2
                return
            state[k] = 1
            stack.append(k)
            for pre in svc["prerequisites"]:
                visit(pre)
            stack.pop()
            state[k] = 2
            order.append(svc)
        visit(goal_svc["key"])
        steps, total_min, total_fee = [], 0, 0.0
        for i, s in enumerate((x for x in order), 1):
            skipped = norm(s["key"]) in done or norm(s["name"]) in done
            fee = None
            if s["fee_key"]:
                item = self.store.live_one(p.tenant_id, "fee_item", s["fee_key"])
                if item:
                    fee = {"name": item.title, "amount": item.data["amount"], "formatted": money(item.data["amount"], item.data["currency"])}
                    if not skipped:
                        total_fee += item.data["amount"]
            status = self.is_open(p.tenant_id, s["office"], at)
            if not skipped:
                total_min += s["minutes"] or 0
            steps.append({"order": i, "service": s["key"], "name": s["name"], "office": s["office"], "already_done": skipped, "steps": s["steps"], "documents": s["documents"], "fee": fee, "expected_days": s["sla_days"],
                          "office_open_now": status.get("open"), "office_status": status["message"], "online_url": s["online_url"]})
        return {"goal": goal_svc["name"], "steps": steps, "remaining_steps": sum(not s["already_done"] for s in steps), "total_fee": total_fee or None, "estimated_minutes": total_min or None,
                "cycle": cycle, "missing_services": missing, "documents_to_bring": sorted({d for s in steps if not s["already_done"] for d in s["documents"]})}

    def check_graph(self, p: Principal) -> dict:
        p.require("ins.manage")
        svcs = self.services(p.tenant_id)
        keys = {s["key"].lower() for s in svcs}
        offices = {norm(o.title) for o in self.offices(p.tenant_id)} | {norm(a) for o in self.offices(p.tenant_id) for a in o.data["aliases"]}
        issues = []
        for s in svcs:
            for pre in s["prerequisites"]:
                if pre.lower() not in keys:
                    issues.append({"severity": "error", "kind": "missing_prerequisite", "service": s["key"], "message": f"{s['key']} depends on '{pre}', which is not a service"})
            if offices and norm(s["office"]) not in offices:
                issues.append({"severity": "warning", "kind": "unknown_office", "service": s["key"], "message": f"{s['key']} names office '{s['office']}', which has no office record"})
            if s["fee_key"] and not self.store.live_one(p.tenant_id, "fee_item", s["fee_key"]):
                issues.append({"severity": "warning", "kind": "unknown_fee", "service": s["key"], "message": f"{s['key']} refers to fee item '{s['fee_key']}', which does not exist"})
            res = self.path(p, s["key"])
            if res["cycle"]:
                issues.append({"severity": "error", "kind": "cycle", "service": s["key"], "message": "circular dependency: " + " -> ".join(res["cycle"])})
        seen, uniq = set(), []
        for i in issues:
            k = (i["kind"], i["message"])
            if k not in seen:
                seen.add(k)
                uniq.append(i)
        return {"services": len(svcs), "offices": len(offices), "ok": not any(i["severity"] == "error" for i in uniq), "issues": uniq}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        if re.search(r"\b(open now|opening hours|office hours|is the .{2,40} open|what time (?:does|do) .{2,40} (?:open|close)|open today)\b", n):
            for o in self.offices(p.tenant_id):
                names = [norm(o.title)] + [norm(a) for a in o.data["aliases"]]
                if any(x and x in n for x in names):
                    s = self.is_open(p.tenant_id, o.title)
                    hrs = "; ".join(f"{k}: " + ", ".join(f"{a // 60:02d}:{a % 60:02d}-{b // 60:02d}:{b % 60:02d}" for a, b in v) for k, v in sorted({DAY_KEYS[d]: r for d, r in parse_hours(o.data["hours"]).items()}.items(), key=lambda kv: DAY_KEYS.index(kv[0]))) if o.data["hours"] else ""
                    out.append(Finding("navigation", "hours", s["message"] + (f" Hours: {hrs}." if hrs else ""), s, record_source(o), confidence=0.9 if s["known"] and s["open"] is not None else 0.5))
            if out:
                return out
        m = re.search(r"\b(?:which|what) (?:office|department)\b|\bwho (?:handles|deals with|do i (?:see|ask))\b|\bwhere (?:do|can|is|are)\b", n)
        matches = self.match_services(p.tenant_id, question, limit=2, role=p.role)
        if matches and (m or matches[0][1] >= 0.45 or re.search(r"\b(how do i|how to|steps|process|procedure|get a|apply for)\b", n)):
            s, score = matches[0]
            res = self.path(p, s["key"])
            src = {"type": "record", "kind": "service", "key": s["key"], "version": s["version"], "title": s["name"]}
            out.append(Finding("navigation", "office", f"{s['name']} is handled by the {s['office']}" + (f" ({self.office_info(p.tenant_id, s['office'])['location']})" if (self.office_info(p.tenant_id, s['office']) or {}).get("location") else "") + ".", {"office": s["office"]}, src, confidence=min(0.95, 0.5 + score / 2)))
            for st in res["steps"]:
                if st["already_done"]:
                    continue
                out.append(Finding("navigation", "step", f"Step {st['order']} - {st['name']} ({st['office']}): " + " ".join(f"{i}. {x}" for i, x in enumerate(st["steps"], 1)) + (f" Bring: {', '.join(st['documents'])}." if st["documents"] else "") +
                                   (f" Fee: {st['fee']['formatted']}." if st["fee"] else ""), {"service": st["service"]}, {"type": "record", "kind": "service", "key": st["service"], "version": None, "title": st["name"]}, confidence=min(0.95, 0.5 + score / 2)))
            if res["total_fee"]:
                out.append(Finding("navigation", "total", f"Fees for the whole process: {money(res['total_fee'])}.", {"total_fee": res["total_fee"]}, src, confidence=0.8))
        elif re.search(r"\b(office|contact|phone|email|reach)\b", n):
            for o in self.offices(p.tenant_id):
                if any(x and x in n for x in [norm(o.title)] + [norm(a) for a in o.data["aliases"]]):
                    info = self.office_info(p.tenant_id, o.title)
                    out.append(Finding("navigation", "office_contact", f"{o.title}: " + "; ".join(x for x in (info["location"], info["phone"], info["email"]) if x) + ".", info, record_source(o), confidence=0.9))
        return out
