"""INS004 Academic Calendar Assistant.

Answers "when does term two start?", "what is happening next week?", "how many days until the exam period?" and "what deadlines are coming up?" from the calendar events the
registrar has approved.  Dates are never taken from documents or guessed: an event that is not in the approved calendar is reported as unknown, with the office to ask.

Also provides an iCalendar export, the number of working days between dates (used by the fee, library and service-level calculators) and a calendar integrity check that finds
overlapping terms, examinations outside any term, registration after the term has started, duplicates and unknown programme codes before students see them.
"""
from __future__ import annotations

import datetime as dt
import re
import textwrap

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import (DAY_S, EAT, Finding, MONTHS, WEEKDAYS, academic_year, as_list, choice_field, date_field, day_start, find_dates, fmt_date, fmt_range, need, norm, record_source, text_field, to_date,
                     to_dt, toks)
from .records import KindSpec, Rec, RecordStore

CATEGORIES = ("term", "registration", "exam", "holiday", "break", "deadline", "graduation", "orientation", "event", "marks", "fees", "intake")
CATEGORY_WORDS = {"exam": ("exam", "exams", "examination", "examinations", "cat", "test"), "registration": ("register", "registration", "enrol", "enrolment", "reporting"), "holiday": ("holiday", "holidays", "public holiday"),
                  "break": ("break", "recess", "half term", "half-term", "midterm", "mid-term"), "deadline": ("deadline", "due", "last day", "cut-off", "cutoff"), "graduation": ("graduation", "convocation", "commencement"),
                  "orientation": ("orientation", "induction"), "term": ("term", "semester", "trimester", "opening", "closing", "start", "begin", "open", "close", "end"), "marks": ("marks submission", "results release", "marks"),
                  "fees": ("fee payment", "fees deadline", "fees"), "intake": ("intake", "admission", "application")}


def validate_event(d: dict) -> dict:
    out = {"category": choice_field(d, "category", CATEGORIES)}
    start = date_field(d, "start")
    end = date_field(d, "end", required=False)
    need(end is None or end >= start, "the end date is before the start date")
    out["start"], out["end"] = dt.datetime.fromtimestamp(start, EAT).strftime("%Y-%m-%d"), (dt.datetime.fromtimestamp(end, EAT).strftime("%Y-%m-%d") if end is not None else None)
    out["start_ts"], out["end_ts"] = start, end
    for f in ("start_time", "end_time"):
        v = d.get(f)
        if v:
            need(isinstance(v, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v), f"'{f}' must be HH:MM (24-hour)")
            out[f] = v
    out["all_day"] = not (out.get("start_time") or out.get("end_time"))
    if d.get("term") is not None:
        need(isinstance(d["term"], int) and 1 <= d["term"] <= 4, "'term' must be a whole number from 1 to 4")
        out["term"] = d["term"]
    ay = d.get("academic_year")
    if ay:
        need(isinstance(ay, str) and re.fullmatch(r"20\d{2}/20\d{2}", ay) and int(ay[5:]) == int(ay[:4]) + 1, "'academic_year' looks like 2026/2027")
        out["academic_year"] = ay
    else:
        out["academic_year"] = academic_year(start)
    out["programmes"] = [c.strip() for c in as_list(d.get("programmes"), "programmes")]
    out["levels"] = [c.strip().lower() for c in as_list(d.get("levels"), "levels")]
    out["audience"] = [c for c in as_list(d.get("audience"), "audience") if c in ("student", "trainer", "staff", "registrar", "admin")]
    out["location"] = text_field(d, "location", max_len=200, required=False)
    out["notes"] = text_field(d, "notes", max_len=1000, required=False)
    return out


def ics_escape(s: str) -> str:
    return str(s).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")


def ics_fold(line: str) -> list[str]:
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return [line]
    out, cur = [], ""
    for ch in line:
        if len((cur + ch).encode("utf-8")) > (75 if not out else 74):
            out.append(cur if not out else " " + cur)
            cur = ch
        else:
            cur += ch
    out.append(cur if not out else " " + cur)
    return out


class CalendarService:
    def __init__(self, app, store: RecordStore):
        self.app, self.store = app, store
        store.register_kind(KindSpec("calendar_event", "Academic calendar event", validate_event, search_fields=("category", "notes", "location", "programmes"),
                                     description="Term dates, registration, examinations, holidays, deadlines and other dated events.",
                                     example={"category": "term", "start": "2026-09-07", "end": "2026-12-04", "term": 3, "academic_year": "2026/2027"}))

    # ------------------------------------------------------------------ queries
    def _events(self, tenant_id: str, at: float | None = None) -> list[Rec]:
        return self.store.live(tenant_id, "calendar_event", at=at if at is not None else now(), any_date=True)

    @staticmethod
    def _span(r: Rec) -> tuple[float, float]:
        s = r.data["start_ts"]
        return s, (r.data.get("end_ts") if r.data.get("end_ts") is not None else s)

    def _applies(self, r: Rec, programme: str | None, level: str | None, role: str | None) -> bool:
        d = r.data
        if programme and d["programmes"] and programme.lower() not in [x.lower() for x in d["programmes"]]:
            return False
        if level and d["levels"] and level.lower() not in d["levels"]:
            return False
        if role and d["audience"] and role not in d["audience"] and role not in ("staff", "registrar", "admin"):
            return False
        return True

    def events(self, p: Principal, *, start: float | None = None, end: float | None = None, category: str | None = None, programme: str | None = None, level: str | None = None,
               term: int | None = None, academic_year_: str | None = None, limit: int = 200) -> list[dict]:
        if category and category not in CATEGORIES:
            raise ValidationError(f"category must be one of {CATEGORIES}")
        out = []
        for r in self._events(p.tenant_id):
            s, e = self._span(r)
            if category and r.data["category"] != category:
                continue
            if start is not None and e < start:
                continue
            if end is not None and s > end:
                continue
            if term and r.data.get("term") != term:
                continue
            if academic_year_ and r.data["academic_year"] != academic_year_:
                continue
            if not self._applies(r, programme, level, p.role):
                continue
            out.append(self._public(r))
        out.sort(key=lambda x: (x["start_ts"], x["title"]))
        return out[:limit]

    @staticmethod
    def _public(r: Rec) -> dict:
        d = r.data
        return {"key": r.key, "title": r.title, "category": d["category"], "start": d["start"], "end": d.get("end"), "start_ts": d["start_ts"], "end_ts": d.get("end_ts"), "term": d.get("term"), "academic_year": d["academic_year"],
                "programmes": d["programmes"], "levels": d["levels"], "start_time": d.get("start_time"), "end_time": d.get("end_time"), "location": d.get("location") or None, "notes": d.get("notes") or None, "version": r.version}

    def upcoming(self, p: Principal, *, days: int = 30, category: str | None = None, programme: str | None = None, level: str | None = None, limit: int = 10, at: float | None = None) -> list[dict]:
        t0 = day_start(at if at is not None else now())
        out = self.events(p, start=t0, end=t0 + days * DAY_S, category=category, programme=programme, level=level, limit=limit)
        for e in out:
            e["days_until"] = max(0, round((e["start_ts"] - t0) / DAY_S)) if e["start_ts"] >= t0 else 0
            e["in_progress"] = e["start_ts"] < t0
        return out

    def holidays(self, tenant_id: str) -> set[dt.date]:
        days: set[dt.date] = set()
        for r in self._events(tenant_id):
            if r.data["category"] in ("holiday",):
                s, e = self._span(r)
                d = to_date(s)
                while day_start(d) <= e:
                    days.add(d)
                    d += dt.timedelta(days=1)
        return days

    def is_holiday(self, tenant_id: str, ts: float) -> dict | None:
        d = to_date(ts)
        for r in self._events(tenant_id):
            if r.data["category"] in ("holiday", "break"):
                s, e = self._span(r)
                if to_date(s) <= d <= to_date(e):
                    return {"title": r.title, "category": r.data["category"]}
        return None

    def term_status(self, p: Principal, *, at: float | None = None, programme: str | None = None) -> dict:
        t = day_start(at if at is not None else now())
        terms = [r for r in self._events(p.tenant_id) if r.data["category"] == "term" and r.data.get("end_ts") is not None and self._applies(r, programme, None, None)]
        terms.sort(key=lambda r: r.data["start_ts"])
        current = next((r for r in terms if r.data["start_ts"] <= t <= r.data["end_ts"]), None)
        nxt = next((r for r in terms if r.data["start_ts"] > t), None)
        prev = next((r for r in reversed(terms) if r.data["end_ts"] < t), None)
        out: dict = {"as_of": fmt_date(t), "in_term": current is not None, "academic_year": academic_year(t), "current_term": None, "next_term": None, "previous_term": None, "next_break": None}
        if current:
            s, e = current.data["start_ts"], current.data["end_ts"]
            total = max(1, round((e - s) / (7 * DAY_S)) + (0 if (e - s) % (7 * DAY_S) == 0 else 0))
            week = int((t - s) // (7 * DAY_S)) + 1
            out["current_term"] = {**self._public(current), "week": week, "weeks_total": max(total, week), "days_remaining": int((e - t) // DAY_S), "percent_complete": round(min(1.0, max(0.0, (t - s) / max(1, e - s))), 3)}
            br = [r for r in self._events(p.tenant_id) if r.data["category"] in ("break", "holiday") and r.data["start_ts"] >= t and r.data["start_ts"] <= e]
            br.sort(key=lambda r: r.data["start_ts"])
            if br:
                out["next_break"] = {**self._public(br[0]), "days_until": int((br[0].data["start_ts"] - t) // DAY_S)}
        if nxt:
            out["next_term"] = {**self._public(nxt), "days_until": int((nxt.data["start_ts"] - t) // DAY_S)}
        if prev:
            out["previous_term"] = self._public(prev)
        return out

    def deadlines(self, p: Principal, *, days: int = 30, programme: str | None = None, at: float | None = None) -> list[dict]:
        t0 = day_start(at if at is not None else now())
        out = []
        for r in self._events(p.tenant_id):
            if r.data["category"] not in ("deadline", "registration", "fees", "marks"):
                continue
            s, e = self._span(r)
            due = e
            if due < t0 or due > t0 + days * DAY_S or not self._applies(r, programme, None, p.role):
                continue
            left = round((due - t0) / DAY_S)
            out.append({**self._public(r), "due": fmt_date(due), "days_left": left, "urgency": "today" if left == 0 else "urgent" if left <= 3 else "soon" if left <= 7 else "upcoming"})
        out.sort(key=lambda x: x["days_left"])
        return out

    # ------------------------------------------------------------------ matching a question to events
    def find_events(self, p: Principal, text: str, *, category: str | None = None, programme: str | None = None, limit: int = 5) -> list[tuple[Rec, float]]:
        qt = set(toks(text)) - {"when", "start", "end", "date", "begin", "open", "close", "does", "next", "last", "day", "dates"}
        cands = []
        for r in self._events(p.tenant_id):
            if category and r.data["category"] != category:
                continue
            if not self._applies(r, programme, None, p.role):
                continue
            tt = set(toks(r.title + " " + " ".join(r.data["programmes"]) + " " + (r.data.get("notes") or "")))
            score = (len(qt & tt) / len(qt)) if qt else 0.0
            if r.data.get("term") and f"term {r.data['term']}" in norm(text):
                score += 0.5
            if category and not qt:
                score = 0.3
            if score > 0.2:
                cands.append((r, score))
        cands.sort(key=lambda x: (-x[1], x[0].data["start_ts"]))
        return cands[:limit]

    def window_for(self, text: str, ents, at: float) -> tuple[float, float, str] | None:
        n, t0 = norm(text), day_start(at)
        d0 = to_date(t0)
        if "today" in n:
            return t0, t0, "today"
        if "tomorrow" in n:
            return t0 + DAY_S, t0 + DAY_S, "tomorrow"
        if "this week" in n or "next week" in n:
            monday = d0 - dt.timedelta(days=d0.weekday()) + dt.timedelta(days=7 if "next week" in n else 0)
            return day_start(monday), day_start(monday + dt.timedelta(days=6)), "next week" if "next week" in n else "this week"
        if "this month" in n or "next month" in n:
            y, m = d0.year, d0.month + (1 if "next month" in n else 0)
            if m == 13:
                y, m = y + 1, 1
            first = dt.date(y, m, 1)
            last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1))
            return day_start(first), day_start(last), first.strftime("%B %Y")
        if ents.dates:
            a = min(ents.dates)
            return a, max(ents.dates), fmt_date(a, weekday=False)
        if ents.months:
            m = ents.months[0]
            y = int(ents.academic_years[0][:4]) if ents.academic_years and m >= 9 else (int(ents.academic_years[0][5:]) if ents.academic_years else d0.year)
            first = dt.date(y, m, 1)
            last = dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)
            return day_start(first), day_start(last), first.strftime("%B %Y")
        return None

    @staticmethod
    def _rel(days: int) -> str:
        if days == 0:
            return "That is today."
        if days == 1:
            return "That is tomorrow."
        if days > 0:
            return f"That is in {days} days."
        return f"That was {-days} day{'s' if days != -1 else ''} ago."

    def findings(self, p: Principal, question: str, ents, *, at: float | None = None) -> list[Finding]:
        t0 = day_start(at if at is not None else now())
        n = norm(question)
        programme = ents.programmes[0] if ents.programmes else None
        out: list[Finding] = []
        category = next((c for c in ("exam", "registration", "graduation", "orientation", "marks", "fees", "intake", "holiday", "break", "deadline")
                         if any(re.search(rf"\b{re.escape(w)}\b", n) for w in CATEGORY_WORDS[c])), None)
        if re.search(r"\b(which|what) (week|term|semester)\b|\bwhat week\b|\bam i in term\b|\bis the college in session\b|\bcurrent term\b", n):
            ts = self.term_status(p, at=t0, programme=programme)
            if ts["current_term"]:
                c = ts["current_term"]
                txt = f"Today ({fmt_date(t0)}) is week {c['week']} of {c['title']} ({fmt_range(c['start_ts'], c['end_ts'])}); {c['days_remaining']} days remain."
                out.append(Finding("calendar", "term_status", txt, {"week": c["week"], "days_remaining": c["days_remaining"]}, {"type": "record", "kind": "calendar_event", "key": c["key"], "version": c["version"], "title": c["title"]}))
                if ts["next_break"]:
                    b = ts["next_break"]
                    out.append(Finding("calendar", "next_break", f"The next break is {b['title']}: {fmt_range(b['start_ts'], b['end_ts'])} (in {b['days_until']} days).", {"days_until": b["days_until"]},
                                       {"type": "record", "kind": "calendar_event", "key": b["key"], "version": b["version"], "title": b["title"]}))
            elif ts["next_term"]:
                nt = ts["next_term"]
                out.append(Finding("calendar", "term_status", f"The college is between terms. {nt['title']} begins on {fmt_date(nt['start_ts'])}, in {nt['days_until']} days.", {"days_until": nt["days_until"]},
                                   {"type": "record", "kind": "calendar_event", "key": nt["key"], "version": nt["version"], "title": nt["title"]}))
            return out
        if re.search(r"\b(deadlines?|due)\b", n) and not re.search(r"\bwhen is the\b", n):
            for d in self.deadlines(p, days=45, programme=programme, at=t0)[:6]:
                out.append(Finding("calendar", "deadline", f"{d['title']}: due {d['due']} ({d['days_left']} days left).", {"days_left": d["days_left"]}, {"type": "record", "kind": "calendar_event", "key": d["key"], "version": d["version"], "title": d["title"]}))
            if not out:
                out.append(Finding("calendar", "no_events", "The approved calendar lists no deadlines for the next 45 days.", {"days": 45}, None, confidence=0.55))
            return out
        if re.search(r"\bis (?:today|tomorrow|[a-z]+day|\d)[^?]*\b(holiday|break|public holiday)\b", n) or re.search(r"\bis the college (?:open|closed)\b", n):
            win = self.window_for(question, ents, t0) or (t0, t0, "today")
            h = self.is_holiday(p.tenant_id, win[0])
            out.append(Finding("calendar", "holiday_check", f"{fmt_date(win[0])} is {('a ' + h['category'] + ' (' + h['title'] + ')') if h else 'not a holiday or break in the approved calendar'}.", {"holiday": bool(h)}, None))
            return out
        win = self.window_for(question, ents, t0)
        asks_when = bool(re.search(r"\b(when|what date|which date|start|begin|end|close|open|due|last day)\b", n))
        matches = self.find_events(p, question, category=category if category in ("exam", "graduation", "orientation", "marks", "fees", "intake", "registration") else None, programme=programme)
        if matches and (asks_when or not win) and matches[0][1] >= 0.45:
            best_score = matches[0][1]
            for r, score in matches[:3]:
                if score < 0.45 or score < 0.75 * best_score:
                    break
                s, e = self._span(r)
                scope = f" (for {', '.join(r.data['programmes'])})" if r.data["programmes"] else ""
                days = round((s - t0) / DAY_S)
                txt = f"{r.title}{scope}: {fmt_range(s, e if e != s else None)}."
                if re.search(r"\b(end|close|closing|last day|due|deadline)\b", n) and e != s:
                    txt = f"{r.title}{scope} ends on {fmt_date(e)} (it begins on {fmt_date(s, weekday=False)})."
                    days = round((e - t0) / DAY_S)
                elif re.search(r"\b(start|begin|open|opening|report)\b", n):
                    txt = f"{r.title}{scope} begins on {fmt_date(s)}" + (f" and ends on {fmt_date(e, weekday=False)}." if e != s else ".")
                if r.data.get("start_time"):
                    txt += f" Time: {r.data['start_time']}" + (f"–{r.data['end_time']}" if r.data.get("end_time") else "") + "."
                if r.data.get("location"):
                    txt += f" Venue: {r.data['location']}."
                out.append(Finding("calendar", "event", f"{txt} {self._rel(days)}", {"start": r.data["start"], "end": r.data.get("end"), "days_until": days, "category": r.data["category"]}, record_source(r), confidence=min(0.95, 0.6 + score / 2)))
            return out
        if win:
            evs = self.events(p, start=win[0], end=win[1], programme=programme, category=category if category in ("exam", "registration", "holiday", "break", "deadline", "graduation") else None)
            if evs:
                for e in evs[:8]:
                    out.append(Finding("calendar", "event", f"{e['title']}: {fmt_range(e['start_ts'], e['end_ts'])}.", {"start": e["start"], "category": e["category"]}, {"type": "record", "kind": "calendar_event", "key": e["key"], "version": e["version"], "title": e["title"]}))
            else:
                out.append(Finding("calendar", "no_events", f"The approved calendar lists no events for {win[2]}.", {"window": win[2]}, None, confidence=0.55))
            return out
        if category:
            for e in self.upcoming(p, days=180, category=category, programme=programme, limit=4, at=t0):
                out.append(Finding("calendar", "event", f"{e['title']}: {fmt_range(e['start_ts'], e['end_ts'])}.", {"start": e["start"], "days_until": e["days_until"]}, {"type": "record", "kind": "calendar_event", "key": e["key"], "version": e["version"], "title": e["title"]}))
        return out

    # ------------------------------------------------------------------ iCalendar export
    def ics(self, p: Principal, *, start: float | None = None, end: float | None = None, category: str | None = None, programme: str | None = None, name: str = "MAU Business College calendar") -> str:
        events = self.events(p, start=start, end=end, category=category, programme=programme, limit=1000)
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SILAS//Academic calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:{ics_escape(name)}"]
        for e in events:
            s = to_date(e["start_ts"])
            last = to_date(e["end_ts"]) if e["end_ts"] is not None else s
            lines += ["BEGIN:VEVENT", f"UID:{e['key'].replace(' ', '-')}-v{e['version']}@silas.local", f"DTSTAMP:{stamp}", f"SUMMARY:{ics_escape(e['title'])}", f"CATEGORIES:{ics_escape(e['category'].upper())}"]
            if e["start_time"]:
                lines.append(f"DTSTART;TZID=Africa/Nairobi:{s.strftime('%Y%m%d')}T{e['start_time'].replace(':', '')}00")
                lines.append(f"DTEND;TZID=Africa/Nairobi:{last.strftime('%Y%m%d')}T{(e['end_time'] or e['start_time']).replace(':', '')}00")
            else:
                lines.append(f"DTSTART;VALUE=DATE:{s.strftime('%Y%m%d')}")
                lines.append(f"DTEND;VALUE=DATE:{(last + dt.timedelta(days=1)).strftime('%Y%m%d')}")
            if e["location"]:
                lines.append(f"LOCATION:{ics_escape(e['location'])}")
            if e["notes"]:
                lines.append(f"DESCRIPTION:{ics_escape(e['notes'])}")
            lines.append("END:VEVENT")
        lines.append("END:VCALENDAR")
        folded = [part for line in lines for part in ics_fold(line)]
        return "\r\n".join(folded) + "\r\n"

    # ------------------------------------------------------------------ integrity
    def integrity(self, p: Principal, academic_year_: str | None = None) -> dict:
        p.require("ins.manage")
        recs = [r for r in self._events(p.tenant_id) if not academic_year_ or r.data["academic_year"] == academic_year_]
        issues: list[dict] = []

        def issue(sev, kind, msg, *keys):
            issues.append({"severity": sev, "kind": kind, "message": msg, "records": list(keys)})
        programmes = {r.key.lower() for r in self.store.live(p.tenant_id, "programme")}
        terms = sorted([r for r in recs if r.data["category"] == "term"], key=lambda r: r.data["start_ts"])
        for a, b in zip(terms, terms[1:]):
            if a.data.get("end_ts") is not None and b.data["start_ts"] <= a.data["end_ts"] and set(a.data["programmes"]) == set(b.data["programmes"]):
                issue("error", "overlap", f"'{a.title}' and '{b.title}' overlap", a.key, b.key)
        for t in terms:
            if t.data.get("end_ts") is None:
                issue("error", "term_without_end", f"term '{t.title}' has no end date", t.key)
        seen: dict[tuple, str] = {}
        for r in recs:
            k = (r.title.lower(), r.data["start"], tuple(sorted(r.data["programmes"])))
            if k in seen:
                issue("warning", "duplicate", f"'{r.title}' appears twice on {r.data['start']}", seen[k], r.key)
            seen[k] = r.key
            for c in r.data["programmes"]:
                if programmes and c.lower() not in programmes:
                    issue("warning", "unknown_programme", f"'{r.title}' refers to programme '{c}', which is not in the approved programmes", r.key)
        for r in recs:
            s, e = self._span(r)
            if r.data["category"] == "exam" and terms and not any(t.data["start_ts"] - 14 * DAY_S <= s <= (t.data.get("end_ts") or t.data["start_ts"]) + 21 * DAY_S for t in terms):
                issue("warning", "exam_outside_term", f"examination '{r.title}' ({r.data['start']}) is not within or near any term", r.key)
            if r.data["category"] == "registration":
                nxt = next((t for t in terms if t.data["start_ts"] >= s - 60 * DAY_S and (not r.data["programmes"] or set(t.data["programmes"]) & set(r.data["programmes"]) or not t.data["programmes"])), None)
                if nxt and e > (nxt.data.get("end_ts") or e):
                    issue("warning", "registration_after_term", f"registration '{r.title}' ends after '{nxt.title}' has finished", r.key, nxt.key)
        have = {r.data["category"] for r in recs}
        for need_cat in ("term", "exam", "registration"):
            if recs and need_cat not in have:
                issue("info", "missing_category", f"no '{need_cat}' events for {academic_year_ or 'the live calendar'}")
        return {"checked": len(recs), "academic_year": academic_year_, "ok": not any(i["severity"] == "error" for i in issues), "errors": sum(i["severity"] == "error" for i in issues),
                "warnings": sum(i["severity"] == "warning" for i in issues), "issues": issues}

    def working_days(self, p: Principal, a: float, b: float) -> int:
        from .common import working_days_between
        return working_days_between(a, b, self.holidays(p.tenant_id))
