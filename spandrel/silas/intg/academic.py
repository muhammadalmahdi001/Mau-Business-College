"""INTG009 Course Information Sync, INTG010 Programme Sync, INTG011 Academic Content Integration, INTG012 Learning Resource Integration, INTG013 Academic Calendar Integration,
INTG014 Timetable Integration.

Course, programme and calendar changes arrive as **drafts submitted for approval** in the institutional record store: the portal is the source of the facts, but a registrar still decides what the
assistant will say (the same rule as for any other change).  LMS lessons become documents in the knowledge base (scanned for prompt injection first; hostile content is held, not ingested).
Learning resources are indexed for search.  Timetable entries are stored with clash detection (venue, trainer, class group) and can be exported as iCalendar.
"""
from __future__ import annotations

import html
import re
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import checksum, hhmm_to_min, min_to_hhmm, norm_code, pick, slug, to_ts
from .sync import SyncBase

LEVEL_ALIASES = {"cert": "certificate", "certificate": "certificate", "dip": "diploma", "diploma": "diploma", "advanced diploma": "advanced diploma", "higher diploma": "advanced diploma", "degree": "degree",
                 "bachelor": "degree", "bachelors": "degree", "masters": "masters", "msc": "masters", "short course": "short course", "short": "short course", "artisan": "artisan", "craft": "craft"}
CAL_CATEGORY_WORDS = [("exam", ("exam", "cat ", "assessment week", "supplementary")), ("registration", ("registration", "enrol")), ("term", ("term", "semester", "opening", "closing")), ("holiday", ("holiday", "public")),
                      ("break", ("break", "recess", "midterm")), ("deadline", ("deadline", "due", "last day")), ("graduation", ("graduation", "convocation")), ("orientation", ("orientation", "induction")),
                      ("marks", ("marks", "results")), ("fees", ("fee",)), ("intake", ("intake",))]


def parse_duration(v) -> int:
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(v)
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(year|yr|month|mo|week|wk)s?\s*", str(v or ""), re.I)
    if not m:
        raise ValidationError(f"'{v}' is not a duration (for example '2 years' or '18 months')")
    n, unit = float(m.group(1)), m.group(2).lower()
    return round(n * (12 if unit.startswith("y") else 1 if unit.startswith("mo") else 0.23))


def level_of(v) -> str:
    key = str(v or "").strip().lower().replace("-", " ")
    if key not in LEVEL_ALIASES:
        raise ValidationError(f"level '{v}' is not recognised")
    return LEVEL_ALIASES[key]


class RecordSync(SyncBase):
    """Shared by course, programme and calendar sync: map -> compare checksum -> put as a draft submitted for approval."""
    record_kind = ""
    connector_kind = "portal"

    def to_record(self, raw: dict) -> tuple[str, str, dict]:
        raise NotImplementedError

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        key, title, data = self.to_record(raw)
        cs = checksum(data)
        link = self.link(t, conn.name, ext)
        if link and link["checksum"] == cs:
            return "unchanged", {}
        existing = self.hub.records.live_one(t, self.record_kind, key)
        if existing and checksum(existing.data) == cs:
            self.save_link(t, conn.name, ext, key, cs) if not dry_run else None
            return "unchanged", {}
        if dry_run:
            return ("updated" if existing else "created"), {"code": key, "title": title, "changes": self._diff(existing.data if existing else {}, data)}
        self.hub.records.store.put(p, self.record_kind, key, data, title=title, note=f"Synced from {conn.name}", submit=True)
        self.save_link(t, conn.name, ext, key, cs)
        return ("updated" if existing else "created"), {"code": key, "title": title, "changes": self._diff(existing.data if existing else {}, data)}

    @staticmethod
    def _diff(old: dict, new: dict) -> list[str]:
        return sorted(k for k in set(old) | set(new) if old.get(k) != new.get(k))[:10]

    def finish(self, p, conn, seen, dry_run, full, counts, confirm_large):
        return {"missing_from_portal": len(self._guard_missing(p.tenant_id, conn.name, seen, f"{self.record_kind} records", True))} if full else {}


class CourseSync(RecordSync):
    kind, endpoint, item_kind, link_kind, record_kind = "courses", "courses", "course", "course", "course"

    def ident(self, raw):
        return norm_code(pick(raw, "code", "course_code", "unit_code", "id", default=""))

    def to_record(self, raw):
        code = self.ident(raw)
        title = str(pick(raw, "title", "name", "unit_title", default="")).strip()
        if not title:
            raise ValidationError("course has no title")
        data = {"title": title, "credits": pick(raw, "credits", "credit_hours", "credit", default=None), "level": None, "department": pick(raw, "department", "dept", "school", default=""),
                "description": pick(raw, "description", "summary", default=""), "prerequisites": pick(raw, "prerequisites", "prereq", default=[]), "corequisites": pick(raw, "corequisites", default=[]),
                "learning_outcomes": pick(raw, "learning_outcomes", "outcomes", default=[]), "delivery": pick(raw, "delivery", "delivery_mode", default=[]), "contact_hours": pick(raw, "contact_hours", "hours", default=0),
                "offered_terms": pick(raw, "offered_terms", "terms", default=[])}
        if data["credits"] is None:
            raise ValidationError(f"{code}: credits are missing")
        if raw.get("level"):
            data["level"] = level_of(raw["level"])
        for k in ("prerequisites", "corequisites", "learning_outcomes", "delivery", "offered_terms"):
            if isinstance(data[k], str):
                data[k] = [x.strip() for x in re.split(r"[;,\n]", data[k]) if x.strip()]
        data["offered_terms"] = [int(x) for x in data["offered_terms"] if str(x).isdigit()]
        data = {k: v for k, v in data.items() if v not in (None, "")}
        return code, title, data


class ProgrammeSync(RecordSync):
    kind, endpoint, item_kind, link_kind, record_kind = "programmes", "programmes", "programme", "programme", "programme"

    def ident(self, raw):
        return norm_code(pick(raw, "code", "programme_code", "id", default=""))

    def to_record(self, raw):
        code = self.ident(raw)
        name = str(pick(raw, "name", "title", "programme_name", default="")).strip()
        if not name:
            raise ValidationError("programme has no name")
        units = []
        for u in pick(raw, "units", "courses", default=[]) or []:
            units.append({"code": norm_code(u if isinstance(u, str) else pick(u, "code", "unit_code", "course_code", default="")), "term": int(u.get("term", 1)) if isinstance(u, dict) else 1, "core": bool(u.get("core", True)) if isinstance(u, dict) else True})
        data = {"name": name, "level": level_of(pick(raw, "level", "award_level", "type")), "department": pick(raw, "department", "school", default=""), "award": pick(raw, "award", default=""),
                "description": pick(raw, "description", "summary", default=""), "duration_months": parse_duration(pick(raw, "duration_months", "duration", "length")),
                "mode": [m.strip().lower() for m in (pick(raw, "mode", "study_mode", default=["full-time"]) if isinstance(pick(raw, "mode", "study_mode", default=["full-time"]), list) else str(pick(raw, "mode", "study_mode")).split(","))],
                "intakes": pick(raw, "intakes", "intake_months", default=[]), "accreditation": pick(raw, "accreditation", default=""), "units": units}
        credits = pick(raw, "credits_required", "total_credits")
        if credits is not None:
            data["credits_required"] = credits
        return slug(code), name, {k: v for k, v in data.items() if v not in (None, "")}


class CalendarSync(RecordSync):
    kind, endpoint, item_kind, link_kind, record_kind = "calendar", "calendar", "calendar_event", "calendar", "calendar_event"

    def ident(self, raw):
        return str(pick(raw, "id", "event_id", default="") or slug(f"{pick(raw, 'title', 'name', default='')}-{pick(raw, 'start', 'start_date', default='')}"))

    def to_record(self, raw):
        title = str(pick(raw, "title", "name", "event", default="")).strip()
        if not title:
            raise ValidationError("calendar entry has no title")
        cat = str(pick(raw, "category", "type", default="")).lower()
        if cat not in {c for c, _ in CAL_CATEGORY_WORDS} | {"event"}:
            low = title.lower() + " "
            cat = next((c for c, ws in CAL_CATEGORY_WORDS if any(w in low for w in ws)), "event")
        start, end = to_ts(pick(raw, "start", "start_date", "date", "from")), to_ts(pick(raw, "end", "end_date", "to"))
        if start is None:
            raise ValidationError(f"'{title}' has no start date")
        data = {"category": cat, "start": start, "end": end, "start_time": pick(raw, "start_time"), "end_time": pick(raw, "end_time"), "term": pick(raw, "term"), "academic_year": pick(raw, "academic_year", "year"),
                "programmes": pick(raw, "programmes", default=[]), "levels": pick(raw, "levels", default=[]), "audience": pick(raw, "audience", default=[]), "location": pick(raw, "location", "venue", default=""), "notes": pick(raw, "notes", "description", default="")}
        if data["term"] is not None:
            data["term"] = int(data["term"])
        return slug(self.ident(raw)), title, {k: v for k, v in data.items() if v not in (None, "", [])}


# --------------------------------------------------------------------------- INTG011 content
TAG_RX = re.compile(r"(?is)<(script|style|iframe|object|embed)\b.*?</\1\s*>|<!--.*?-->")


def html_to_text(src: str) -> str:
    s = TAG_RX.sub(" ", src or "")
    s = re.sub(r"(?i)<br\s*/?>|</(p|div|li|h[1-6]|tr)>", "\n", s)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", s)).strip()


class ContentSync(SyncBase):
    kind, endpoint, item_kind, link_kind, connector_kind = "content", "courses", "course", "content", "lms"
    SOURCE = "LMS course content"

    def _source(self, p: Principal) -> str:
        row = self.db.one("SELECT id FROM knowledge_sources WHERE tenant_id=? AND name=?", [p.tenant_id, self.SOURCE])
        if row:
            return row["id"]
        return self.hub.knowledge.repo.register_source(p, self.SOURCE, "document_set", classification="internal", owner="LMS")["id"]

    def ident(self, raw):
        return norm_code(pick(raw, "code", "course_code", "id", default=""))

    def process(self, p, conn, raw, dry_run):
        t, course = p.tenant_id, self.ident(raw)
        resp = conn.get("content", path_args={"course": pick(raw, "id", "code", "course_code")}, operation="sync.content.items", actor=p.user_id)
        items = resp.data.get("items", []) if isinstance(resp.data, dict) else resp.data or []
        done: Counter = Counter()
        for it in items:
            ext = f"{course}:{pick(it, 'id', 'slug', default=slug(it.get('title', '')))}"
            body = html_to_text(str(pick(it, "body", "content", "text", default="")))
            title = str(pick(it, "title", "name", default=ext))[:200]
            if len(body) < 40:
                done["skipped_short"] += 1
                continue
            scan = self.hub.sec_injection(body)
            if scan and scan["verdict"] == "injection":
                done["held_hostile"] += 1
                if not dry_run:
                    self.hub.hold(t, "lms", ext, "prompt injection in LMS content", scan)
                continue
            cs = checksum({"title": title, "body": body})
            link, row = self.link(t, conn.name, ext), None
            if link and link["checksum"] == cs:
                done["unchanged"] += 1
                continue
            row = self.db.one("SELECT * FROM intg_content WHERE tenant_id=? AND external_id=?", [t, ext])
            if dry_run:
                done["updated" if row else "created"] += 1
                continue
            res = self.hub.knowledge.repo.ingest(p, self._source(p), f"{slug(ext)}.txt", f"{title}\n\n{body}".encode(), title=f"{course}: {title}", doc_type="syllabus", category="course content", classification="internal",
                                                 change_note=f"Synced from {conn.name}", replace_document_id=row["document_id"] if row and row["document_id"] else None, allow_duplicate=True)
            rec = {"course_code": course, "title": title, "checksum": cs, "document_id": res.document_id, "status": "ingested", "synced_at": now()}
            if row:
                self.db.update("intg_content", rec, "id=?", [row["id"]])
            else:
                self.db.insert("intg_content", {"id": new_id("icn"), "tenant_id": t, "external_id": ext, **rec})
            self.save_link(t, conn.name, ext, res.document_id, cs)
            done["updated" if row else "created"] += 1
        if not items:
            return "unchanged", {}
        if done["created"] or done["updated"]:
            return ("updated" if done["updated"] else "created"), {"code": course, "changes": [f"{k}:{v}" for k, v in done.items()]}
        return ("skipped" if done["held_hostile"] else "unchanged"), {"code": course, "changes": [f"{k}:{v}" for k, v in done.items()]}


# --------------------------------------------------------------------------- INTG012 resources
class ResourceSync(SyncBase):
    kind, endpoint, item_kind, link_kind, connector_kind = "resources", "resources", "resource", "resource", "lms"
    URL_OK = re.compile(r"^https?://[^\s<>\"']+$", re.I)

    def ident(self, raw):
        return str(pick(raw, "id", "resource_id", default=""))

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        title = str(pick(raw, "title", "name", default="")).strip()
        url = str(pick(raw, "url", "link", default="")).strip()
        if not title:
            raise ValidationError("resource has no title")
        if url and not self.URL_OK.match(url):
            raise ValidationError("resource link must be an http(s) address")
        tags = pick(raw, "tags", default=[])
        data = {"course_code": norm_code(pick(raw, "course", "course_code", default="")) or None, "title": title[:200], "kind": str(pick(raw, "kind", "type", default="reading")).lower()[:30], "url": url or None,
                "summary": str(pick(raw, "summary", "description", default=""))[:600], "tags": tags if isinstance(tags, list) else [x.strip() for x in str(tags).split(",") if x.strip()]}
        cs = checksum(data)
        row = self.db.one("SELECT id, checksum FROM intg_resources WHERE tenant_id=? AND external_id=?", [t, ext])
        if row and row["checksum"] == cs:
            return "unchanged", {}
        if dry_run:
            return ("updated" if row else "created"), {"title": title}
        rec = {**data, "tags": jdumps(data["tags"]), "checksum": cs, "status": "active", "updated_at": now()}
        if row:
            self.db.update("intg_resources", rec, "id=?", [row["id"]])
        else:
            self.db.insert("intg_resources", {"id": new_id("irs"), "tenant_id": t, "external_id": ext, **rec})
        return ("updated" if row else "created"), {"title": title}

    def finish(self, p, conn, seen, dry_run, full, counts, confirm_large):
        if full and not dry_run and seen:
            n = self.db.execute("UPDATE intg_resources SET status='retired' WHERE tenant_id=? AND status='active' AND external_id NOT IN (" + ",".join("?" * len(seen)) + ")", [p.tenant_id, *seen])
            return {"retired": n}
        return {}


class ResourceService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def search(self, p: Principal, *, q: str | None = None, course: str | None = None, kind: str | None = None, limit: int = 30) -> dict:
        sql, params = "FROM intg_resources WHERE tenant_id=? AND status='active'", [p.tenant_id]
        if course:
            sql, params = sql + " AND course_code=?", params + [norm_code(course)]
        if kind:
            sql, params = sql + " AND kind=?", params + [kind]
        if q:
            for w in re.findall(r"\w{3,}", q.lower())[:6]:
                sql, params = sql + " AND (LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(tags) LIKE ?)", params + [f"%{w}%"] * 3
        rows = self.db.query("SELECT id, course_code, title, kind, url, summary, tags " + sql + " ORDER BY course_code, title LIMIT ?", params + [min(limit, 100)])
        for r in rows:
            r["tags"] = jloads(r["tags"], [])
        return {"resources": rows, "count": len(rows)}

    def for_my_courses(self, p: Principal) -> dict:
        prof = self.db.one("SELECT data FROM intg_profiles WHERE tenant_id=? AND user_id=? AND kind='student' AND status='active'", [p.tenant_id, p.user_id])
        units = jloads(prof["data"], {}).get("completed_units", []) if prof else []
        rows = self.db.query("SELECT DISTINCT course_code FROM intg_resources WHERE tenant_id=? AND status='active' AND course_code IS NOT NULL", [p.tenant_id])
        return {"courses_with_resources": sorted(r["course_code"] for r in rows), "completed_units": units}


# --------------------------------------------------------------------------- INTG014 timetable
DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
ICAL_DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]


class TimetableSync(SyncBase):
    kind, endpoint, item_kind, link_kind = "timetable", "timetable", "timetable", "timetable"

    def ident(self, raw):
        return str(pick(raw, "id", "entry_id", default="") or slug(f"{pick(raw, 'course_code', 'unit', default='')}-{pick(raw, 'class_group', 'group', default='')}-{pick(raw, 'day', default='')}-{pick(raw, 'start', 'start_time', default='')}"))

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        day = pick(raw, "day", "weekday")
        if isinstance(day, str) and not day.isdigit():
            raise ValidationError(f"day '{day}' must be 0-6 (Monday=0); older payloads are converted by the API version adapter")
        day = int(day) if day is not None else -1
        if not 0 <= day <= 6:
            raise ValidationError("day must be 0-6")
        s, e = hhmm_to_min(pick(raw, "start", "start_time")), hhmm_to_min(pick(raw, "end", "end_time"))
        if e <= s:
            raise ValidationError("the class ends before it starts")
        if e - s > 8 * 60:
            raise ValidationError("a single timetable entry cannot be longer than 8 hours")
        code = norm_code(pick(raw, "course_code", "unit", "unit_code", default=""))
        if not code:
            raise ValidationError("entry has no unit code")
        data = {"course_code": code, "programme": norm_code(pick(raw, "programme", default="")) or None, "class_group": str(pick(raw, "class_group", "group", "cohort", default="")).strip().upper() or None, "day": day, "start_min": s, "end_min": e,
                "venue": str(pick(raw, "venue", "room", default="")).strip() or None, "trainer_ext": str(pick(raw, "trainer", "trainer_id", "lecturer", default="")).strip() or None, "term": pick(raw, "term"),
                "valid_from": to_ts(pick(raw, "valid_from", "from")), "valid_to": to_ts(pick(raw, "valid_to", "to"))}
        cs = checksum(data)
        row = self.db.one("SELECT id, checksum FROM intg_timetable WHERE tenant_id=? AND external_id=?", [t, ext])
        if row and row["checksum"] == cs:
            return "unchanged", {}
        if dry_run:
            return ("updated" if row else "created"), {"code": code, "changes": [f"{DAY_NAMES[day]} {min_to_hhmm(s)}-{min_to_hhmm(e)}"]}
        rec = {**data, "status": "active", "checksum": cs, "updated_at": now()}
        if row:
            self.db.update("intg_timetable", rec, "id=?", [row["id"]])
        else:
            self.db.insert("intg_timetable", {"id": new_id("itt"), "tenant_id": t, "external_id": ext, **rec})
        return ("updated" if row else "created"), {"code": code, "changes": [f"{DAY_NAMES[day]} {min_to_hhmm(s)}-{min_to_hhmm(e)}"]}

    def finish(self, p, conn, seen, dry_run, full, counts, confirm_large):
        if full and not dry_run and seen:
            return {"cancelled": self.db.execute("UPDATE intg_timetable SET status='cancelled', updated_at=? WHERE tenant_id=? AND status='active' AND external_id NOT IN (" + ",".join("?" * len(seen)) + ")", [now(), p.tenant_id, *seen])}
        return {}


class TimetableService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def _fmt(self, r: dict) -> dict:
        return {"id": r["id"], "course_code": r["course_code"], "class_group": r["class_group"], "programme": r["programme"], "day": r["day"], "day_name": DAY_NAMES[r["day"]], "start": min_to_hhmm(r["start_min"]), "end": min_to_hhmm(r["end_min"]),
                "venue": r["venue"], "trainer": r["trainer_ext"]}

    def entries(self, tenant_id: str, *, group: str | None = None, programme: str | None = None, course: str | None = None, venue: str | None = None, trainer: str | None = None, day: int | None = None, at: float | None = None) -> list[dict]:
        sql, params = "SELECT * FROM intg_timetable WHERE tenant_id=? AND status='active'", [tenant_id]
        for col, v in (("class_group", group and group.upper()), ("programme", programme and norm_code(programme)), ("course_code", course and norm_code(course)), ("venue", venue), ("trainer_ext", trainer), ("day", day)):
            if v is not None:
                sql, params = sql + f" AND {col}=?", params + [v]
        if at:
            sql, params = sql + " AND (valid_from IS NULL OR valid_from<=?) AND (valid_to IS NULL OR valid_to>=?)", params + [at, at]
        return [self._fmt(r) for r in self.db.query(sql + " ORDER BY day, start_min", params)]

    def _my_groups(self, p: Principal) -> tuple[list[str], list[str], str | None]:
        rows = self.db.query("SELECT kind, external_id, data FROM intg_profiles WHERE tenant_id=? AND user_id=? AND status='active'", [p.tenant_id, p.user_id])
        groups, progs, trainer = [], [], None
        for r in rows:
            d = jloads(r["data"], {})
            if r["kind"] == "student":
                progs.append(norm_code(d.get("programme", ""))) if d.get("programme") else None
                if d.get("class_group"):
                    groups.append(str(d["class_group"]).upper())
            elif r["kind"] == "trainer":
                trainer = r["external_id"]
        return groups, [x for x in progs if x], trainer

    def mine(self, p: Principal, at: float | None = None) -> dict:
        groups, progs, trainer = self._my_groups(p)
        out: list[dict] = []
        for g in groups:
            out += self.entries(p.tenant_id, group=g, at=at)
        if not out:
            for pr in progs:
                out += self.entries(p.tenant_id, programme=pr, at=at)
        if trainer:
            out += self.entries(p.tenant_id, trainer=trainer, at=at)
        seen, uniq = set(), []
        for e in sorted(out, key=lambda e: (e["day"], e["start"])):
            if e["id"] not in seen:
                seen.add(e["id"])
                uniq.append(e)
        by_day = defaultdict(list)
        for e in uniq:
            by_day[e["day_name"]].append(e)
        return {"entries": uniq, "by_day": dict(by_day), "linked": bool(groups or progs or trainer), "note": None if (groups or progs or trainer) else "No portal profile is linked to you yet, so no timetable can be shown."}

    def next_class(self, p: Principal, when: float | None = None) -> dict:
        import datetime as dt
        eat = dt.timezone(dt.timedelta(hours=3))
        d = dt.datetime.fromtimestamp(when or now(), eat)
        mins, today = d.hour * 60 + d.minute, d.weekday()
        mine = self.mine(p, at=d.timestamp())["entries"]
        if not mine:
            return {"next": None}
        best = min(mine, key=lambda e: (((e["day"] - today) % 7) * 1440 + hhmm_to_min(e["start"]) - mins) % (7 * 1440))
        delta = (((best["day"] - today) % 7) * 1440 + hhmm_to_min(best["start"]) - mins) % (7 * 1440)
        return {"next": best, "starts_in_minutes": delta}

    def conflicts(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT * FROM intg_timetable WHERE tenant_id=? AND status='active' ORDER BY day, start_min", [tenant_id])
        out = {"venue": [], "trainer": [], "class_group": []}
        for i, a in enumerate(rows):
            for b in rows[i + 1:]:
                if b["day"] != a["day"] or b["start_min"] >= a["end_min"]:
                    if b["day"] != a["day"]:
                        continue
                    break
                if not (a["valid_to"] is None or b["valid_from"] is None or b["valid_from"] <= a["valid_to"]) or not (b["valid_to"] is None or a["valid_from"] is None or a["valid_from"] <= b["valid_to"]):
                    continue
                for field, key in (("venue", "venue"), ("trainer_ext", "trainer"), ("class_group", "class_group")):
                    if a[field] and a[field] == b[field] and a["external_id"] != b["external_id"]:
                        out[key].append({"between": [a["course_code"], b["course_code"]], field: a[field], "day": DAY_NAMES[a["day"]], "overlap": f"{min_to_hhmm(max(a['start_min'], b['start_min']))}-{min_to_hhmm(min(a['end_min'], b['end_min']))}"})
        return {**out, "total": sum(len(v) for v in out.values())}

    def free_venues(self, tenant_id: str, day: int, start: str, end: str) -> dict:
        s, e = hhmm_to_min(start), hhmm_to_min(end)
        venues = {r["venue"] for r in self.db.query("SELECT DISTINCT venue FROM intg_timetable WHERE tenant_id=? AND venue IS NOT NULL AND status='active'", [tenant_id])}
        busy = {r["venue"] for r in self.db.query("SELECT venue FROM intg_timetable WHERE tenant_id=? AND status='active' AND day=? AND start_min<? AND end_min>?", [tenant_id, day, e, s])}
        return {"day": DAY_NAMES[day], "window": f"{start}-{end}", "free": sorted(venues - busy), "busy": sorted(busy)}

    def ical(self, tenant_id: str, *, group: str | None = None, trainer: str | None = None, until: str | None = None) -> str:
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SILAS//Timetable//EN", "CALSCALE:GREGORIAN"]
        import datetime as dt
        base = dt.date.today()
        for e in self.entries(tenant_id, group=group, trainer=trainer):
            first = base + dt.timedelta(days=(e["day"] - base.weekday()) % 7)
            ds, de = hhmm_to_min(e["start"]), hhmm_to_min(e["end"])
            fmt = lambda m: f"{first.strftime('%Y%m%d')}T{m // 60:02d}{m % 60:02d}00"
            esc = lambda s: str(s or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", " ")
            lines += ["BEGIN:VEVENT", f"UID:{e['id']}@silas", f"DTSTAMP:{dt.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ')}", f"DTSTART;TZID=Africa/Nairobi:{fmt(ds)}", f"DTEND;TZID=Africa/Nairobi:{fmt(de)}",
                      f"RRULE:FREQ=WEEKLY;BYDAY={ICAL_DAYS[e['day']]}" + (f";UNTIL={until}T235959Z" if until else ""), f"SUMMARY:{esc(e['course_code'])}", f"LOCATION:{esc(e['venue'])}", "END:VEVENT"]
        return "\r\n".join(lines + ["END:VCALENDAR"]) + "\r\n"
