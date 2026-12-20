"""Bulk loading of institutional records from spreadsheets (CSV).

A registrar does not type three hundred units one by one.  This importer reads a CSV exported from a spreadsheet, maps its columns to the fields of a record kind, validates **every row with the
same validator the API uses**, compares each row with what is already live, and reports - before anything is written - which rows are new, which change an existing record (and which fields),
which are unchanged and which are wrong, with the row number and the reason.  Applying the import then writes the valid rows as ordinary drafts (or submits them for approval): imported data is
never live until a registrar approves it.

Cell conventions: lists are separated by ``;`` or ``|``; true/false accept yes/no/1/0; dates are ISO or ``12 March 2026``; money may contain commas; units of a programme are written
``BUS101:1:core;BUS201:2`` (code:term:core|elective); office hours ``mon-fri=08:00-17:00;sat=09:00-12:00``.  Column headers are matched ignoring case, spaces and punctuation, with common aliases
("unit code" for code), and an explicit ``mapping`` overrides everything.
"""
from __future__ import annotations

import csv
import io
import re
from typing import Any, Callable

from ..core.security import Principal
from ..errors import ValidationError
from .common import clip, norm, parse_date
from .records import RecordStore, diff_data

MAX_BYTES = 2_000_000
MAX_ROWS = 5000
TRUE = {"yes", "y", "true", "1", "t"}
FALSE = {"no", "n", "false", "0", "f", ""}


def canon(header: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (header or "").lower().strip().lstrip("\ufeff")).strip("_")


def split_list(cell: str) -> list[str]:
    return [x.strip() for x in re.split(r"[;|]", cell or "") if x.strip()]


def to_bool(cell: str) -> bool:
    v = (cell or "").strip().lower()
    if v in TRUE:
        return True
    if v in FALSE:
        return False
    raise ValidationError(f"'{cell}' is not yes or no")


def to_num(cell: str):
    v = (cell or "").replace(",", "").strip()
    if v == "":
        return None
    try:
        f = float(v)
    except ValueError as exc:
        raise ValidationError(f"'{cell}' is not a number") from exc
    return int(f) if f.is_integer() and "." not in v else f


def to_date(cell: str) -> str | None:
    v = (cell or "").strip()
    if not v:
        return None
    ts = parse_date(v)
    if ts is None:
        raise ValidationError(f"'{cell}' is not a date")
    import datetime as dt
    from .common import EAT
    return dt.datetime.fromtimestamp(ts, EAT).strftime("%Y-%m-%d")


def pick(row: dict, *names: str) -> str:
    for n in names:
        if row.get(n) not in (None, ""):
            return str(row[n]).strip()
    return ""


def drop_empty(d: dict) -> dict:
    return {k: v for k, v in d.items() if v not in (None, "", [])}


# --------------------------------------------------------------------------- per-kind row builders: (row) -> (key, title, data, effective_from, effective_to)
def b_course(r: dict):
    code = pick(r, "code", "unit_code", "course_code")
    data = drop_empty({"title": pick(r, "title", "unit_title", "name"), "credits": to_num(pick(r, "credits", "credit_hours", "credit")), "level": pick(r, "level").lower(), "department": pick(r, "department"),
                       "description": pick(r, "description"), "prerequisites": split_list(pick(r, "prerequisites", "prerequisite")), "corequisites": split_list(pick(r, "corequisites", "corequisite")),
                       "learning_outcomes": split_list(pick(r, "learning_outcomes", "outcomes")), "assessment_scheme": pick(r, "assessment_scheme"), "contact_hours": to_num(pick(r, "contact_hours")),
                       "offered_terms": [int(x) for x in split_list(pick(r, "offered_terms", "terms")) if x.isdigit()]})
    return code.upper().replace(" ", ""), data.get("title"), data


def b_programme(r: dict):
    key = pick(r, "code", "programme_code", "key")
    units = []
    for part in split_list(pick(r, "units", "unit_list")):
        bits = [b.strip() for b in part.split(":")]
        units.append({"code": bits[0], "term": int(bits[1]) if len(bits) > 1 and bits[1].isdigit() else 1, "core": not (len(bits) > 2 and bits[2].lower().startswith("elec"))})
    data = drop_empty({"name": pick(r, "name", "title", "programme"), "level": pick(r, "level").lower(), "duration_months": to_num(pick(r, "duration_months", "duration")), "mode": [m.lower() for m in split_list(pick(r, "mode", "modes"))],
                       "intakes": split_list(pick(r, "intakes", "intake")), "department": pick(r, "department"), "award": pick(r, "award"), "description": pick(r, "description"),
                       "career_paths": split_list(pick(r, "career_paths", "careers")), "credits_required": to_num(pick(r, "credits_required")), "accreditation": pick(r, "accreditation"), "units": units,
                       "aliases": split_list(pick(r, "aliases"))})
    return key, data.get("name"), data


def b_calendar(r: dict):
    key = pick(r, "key", "id") or re.sub(r"[^A-Za-z0-9]+", "-", f"{pick(r, 'title', 'event')}-{pick(r, 'start', 'date')}").strip("-")[:60]
    data = drop_empty({"category": pick(r, "category", "type").lower(), "start": to_date(pick(r, "start", "date", "start_date")), "end": to_date(pick(r, "end", "end_date")), "term": to_num(pick(r, "term")),
                       "academic_year": pick(r, "academic_year"), "programmes": split_list(pick(r, "programmes")), "levels": split_list(pick(r, "levels")), "start_time": pick(r, "start_time"),
                       "end_time": pick(r, "end_time"), "location": pick(r, "location", "venue"), "notes": pick(r, "notes")})
    return key, pick(r, "title", "event", "name"), data


def b_fee(r: dict):
    key = pick(r, "key", "code") or re.sub(r"[^A-Za-z0-9]+", "-", pick(r, "name", "item"))[:60].strip("-")
    data = drop_empty({"name": pick(r, "name", "item", "title"), "category": pick(r, "category").lower(), "amount": to_num(pick(r, "amount", "fee")), "currency": pick(r, "currency") or "KES", "per": pick(r, "per", "period").lower() or "term",
                       "mandatory": to_bool(pick(r, "mandatory") or "yes"), "programme_codes": split_list(pick(r, "programme_codes", "programmes", "programme")), "levels": split_list(pick(r, "levels")),
                       "academic_year": pick(r, "academic_year", "year"), "notes": pick(r, "notes")})
    return key, data.get("name"), data


def b_library(r: dict):
    key = pick(r, "key", "accession", "id") or pick(r, "isbn").replace("-", "")
    data = drop_empty({"title": pick(r, "title"), "authors": split_list(pick(r, "authors", "author")), "isbn": pick(r, "isbn"), "subjects": split_list(pick(r, "subjects", "subject")),
                       "course_codes": split_list(pick(r, "course_codes", "courses")), "format": pick(r, "format").lower() or "book", "tier": pick(r, "tier").lower() or "recommended", "location": pick(r, "location"),
                       "call_number": pick(r, "call_number"), "copies": to_num(pick(r, "copies")), "available": to_num(pick(r, "available")), "url": pick(r, "url"), "edition": pick(r, "edition"),
                       "year": pick(r, "year"), "publisher": pick(r, "publisher"), "access": pick(r, "access").lower() or "none"})
    return key, data.get("title"), data


def b_exam_slot(r: dict):
    code = pick(r, "course_code", "code", "unit")
    date = to_date(pick(r, "date"))
    data = drop_empty({"course_code": code, "paper": pick(r, "paper"), "date": date, "start_time": pick(r, "start_time", "start"), "end_time": pick(r, "end_time", "end"), "venue": pick(r, "venue"),
                       "programme_codes": split_list(pick(r, "programme_codes", "programmes")), "term": to_num(pick(r, "term"))})
    return f"{code.upper().replace(' ', '')}-{date}-{pick(r, 'paper') or 'P1'}", f"Exam {code}", data


def b_glossary(r: dict):
    term = pick(r, "term", "word")
    return re.sub(r"[^A-Za-z0-9]+", "-", term)[:60].strip("-"), term, drop_empty({"term": term, "meaning": pick(r, "meaning", "definition"), "aliases": split_list(pick(r, "aliases"))})


def b_office(r: dict):
    hours = {}
    for part in split_list(pick(r, "hours")):
        days, _, rng = part.partition("=")
        hours[days.strip().lower()] = [x.strip() for x in rng.split(",") if x.strip()] if "," in rng else rng.strip()
    name = pick(r, "name", "office")
    return re.sub(r"[^A-Za-z0-9]+", "-", name)[:60].strip("-").lower(), name, drop_empty({"name": name, "location": pick(r, "location"), "email": pick(r, "email"), "phone": pick(r, "phone"), "head": pick(r, "head"),
                                                                                          "responsibilities": split_list(pick(r, "responsibilities")), "hours": hours, "aliases": split_list(pick(r, "aliases"))})


def b_service(r: dict):
    name = pick(r, "name", "service")
    key = pick(r, "key", "code") or re.sub(r"[^A-Za-z0-9]+", "-", name)[:60].strip("-").lower()
    return key, name, drop_empty({"name": name, "office": pick(r, "office"), "steps": split_list(pick(r, "steps")), "documents": split_list(pick(r, "documents")), "prerequisites": split_list(pick(r, "prerequisites")),
                                  "keywords": split_list(pick(r, "keywords")), "fee_key": pick(r, "fee_key"), "sla_days": to_num(pick(r, "sla_days")), "minutes": to_num(pick(r, "minutes")), "online_url": pick(r, "online_url"),
                                  "required_details": split_list(pick(r, "required_details")), "description": pick(r, "description")})


BUILDERS: dict[str, tuple[Callable, list[str], dict]] = {
    "course": (b_course, ["code", "title", "credits", "prerequisites", "corequisites", "offered_terms", "learning_outcomes", "description"], {"code": "BUS101", "title": "Principles of Management", "credits": "3", "prerequisites": "", "offered_terms": "1;3", "learning_outcomes": "Explain the functions of management;Apply planning tools"}),
    "programme": (b_programme, ["code", "name", "level", "duration_months", "mode", "intakes", "department", "units", "credits_required"], {"code": "DBM", "name": "Diploma in Business Management", "level": "diploma", "duration_months": "24", "mode": "full-time;evening", "intakes": "January;September", "units": "BUS101:1;BUS201:2:core"}),
    "calendar_event": (b_calendar, ["title", "category", "start", "end", "term", "academic_year", "programmes", "notes"], {"title": "Term 1", "category": "term", "start": "2027-01-11", "end": "2027-04-02", "term": "1"}),
    "fee_item": (b_fee, ["name", "category", "amount", "per", "mandatory", "programme_codes", "academic_year"], {"name": "Tuition - DBM", "category": "tuition", "amount": "45,000", "per": "term", "mandatory": "yes", "programme_codes": "DBM"}),
    "library_resource": (b_library, ["title", "authors", "isbn", "subjects", "course_codes", "format", "tier", "copies", "available", "call_number", "location"], {"title": "Management Basics", "authors": "Doe, Jane", "isbn": "9781260088250", "course_codes": "BUS101", "copies": "5", "available": "5", "call_number": "658 DOE"}),
    "exam_slot": (b_exam_slot, ["course_code", "date", "start_time", "end_time", "venue", "paper", "programme_codes"], {"course_code": "BUS101", "date": "2026-12-01", "start_time": "09:00", "end_time": "11:00", "venue": "Main Hall"}),
    "glossary": (b_glossary, ["term", "meaning", "aliases"], {"term": "Supplementary examination", "meaning": "A second chance to sit an examination you narrowly failed.", "aliases": "supp"}),
    "office": (b_office, ["name", "location", "phone", "email", "hours", "responsibilities"], {"name": "Registrar", "location": "Admin block", "phone": "+254700000001", "hours": "mon-fri=08:00-17:00;sat=09:00-12:00"}),
    "service": (b_service, ["name", "office", "steps", "documents", "prerequisites", "keywords", "fee_key", "sla_days"], {"name": "Official transcript", "office": "Registrar", "steps": "Fill the form;Pay the fee;Collect", "documents": "Student ID", "keywords": "transcript", "sla_days": "5"}),
}
ALIASES = {"unit": "code", "unit_name": "title", "course_title": "title", "credit_units": "credits", "pre_requisites": "prerequisites", "date_from": "start", "from": "start", "to": "end", "until": "end"}


def parse_csv(text: str, delimiter: str | None = None) -> tuple[list[str], list[dict]]:
    if not isinstance(text, str) or not text.strip():
        raise ValidationError("the file is empty")
    if len(text.encode("utf-8", "ignore")) > MAX_BYTES:
        raise ValidationError(f"the file is larger than {MAX_BYTES // 1_000_000} MB; split it")
    text = text.lstrip("\ufeff")
    if delimiter is None:
        first = text.splitlines()[0]
        delimiter = max((";", "\t", ","), key=lambda d: first.count(d)) if any(d in first for d in (",", ";", "\t")) else ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows = [r for r in reader if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise ValidationError("the file needs a header row and at least one data row")
    headers = [canon(h) for h in rows[0]]
    if len(set(h for h in headers if h)) != len([h for h in headers if h]):
        dup = sorted({h for h in headers if headers.count(h) > 1 and h})
        raise ValidationError(f"duplicate column(s) {dup}")
    if len(rows) - 1 > MAX_ROWS:
        raise ValidationError(f"at most {MAX_ROWS} rows per import")
    out = []
    for i, r in enumerate(rows[1:], start=2):
        cells = {h: (r[j].strip() if j < len(r) else "") for j, h in enumerate(headers) if h}
        cells["__row__"] = i
        out.append(cells)
    return headers, out


class RecordImporter:
    def __init__(self, app, store: RecordStore):
        self.app, self.store = app, store

    def kinds(self) -> list[str]:
        return sorted(BUILDERS)

    def template(self, kind: str) -> dict:
        if kind not in BUILDERS:
            raise ValidationError(f"importing is available for {self.kinds()}")
        _, cols, example = BUILDERS[kind]
        header = ",".join(cols)
        row = ",".join('"' + str(example.get(c, "")).replace('"', '""') + '"' for c in cols)
        return {"kind": kind, "columns": cols, "csv": f"{header}\n{row}\n", "notes": "Separate list items with ; and use yes/no for true/false. The first row is the header."}

    def plan(self, p: Principal, kind: str, text: str, *, mapping: dict | None = None, delimiter: str | None = None, limit_report: int = 200) -> dict:
        p.require(self.store.spec(kind).write_permission)
        if kind not in BUILDERS:
            raise ValidationError(f"importing is available for {self.kinds()}")
        builder, expected, _ = BUILDERS[kind]
        headers, rows = parse_csv(text, delimiter)
        mapping = {canon(k): canon(v) for k, v in (mapping or {}).items()}
        spec = self.store.spec(kind)
        live = {r.key.lower(): r for r in self.store.live(p.tenant_id, kind, any_date=True)}
        results, seen = [], {}
        known = set(expected) | set(ALIASES.values()) | {"key", "id", "notes", "department", "description", "aliases"}
        unmapped = [h for h in headers if h and mapping.get(h, ALIASES.get(h, h)) not in known and h not in expected]
        for r in rows:
            n = r.pop("__row__")
            r = {mapping.get(k, ALIASES.get(k, k)): v for k, v in r.items()}
            try:
                key, title, data = builder(r)
                if not key:
                    raise ValidationError("the row has no key (code, name or title column is empty)")
                clean = spec.validate(data)
                if key.lower() in seen:
                    raise ValidationError(f"duplicate of row {seen[key.lower()]} (same key '{key}')")
                seen[key.lower()] = n
                cur = live.get(key.lower())
                if cur is None:
                    results.append({"row": n, "key": key, "action": "create"})
                else:
                    changes = [c for c in diff_data(cur.data, clean) if not c["path"].endswith("_ts")]
                    results.append({"row": n, "key": key, "action": "update" if changes else "unchanged", "changed_fields": sorted({c["path"].split("[")[0].split(".")[0] for c in changes})})
                results[-1]["_args"] = (key, clean, title)
            except ValidationError as exc:
                results.append({"row": n, "key": r.get("code") or r.get("name") or r.get("title") or None, "action": "error", "error": exc.message, **({"field": exc.detail.get("field")} if exc.detail and exc.detail.get("field") else {})})
        counts = {a: sum(1 for x in results if x["action"] == a) for a in ("create", "update", "unchanged", "error")}
        return {"kind": kind, "rows": len(rows), "counts": counts, "columns_not_recognised": unmapped, "results": results}

    def apply(self, p: Principal, kind: str, text: str, *, mapping: dict | None = None, delimiter: str | None = None, submit: bool = False, skip_errors: bool = False) -> dict:
        plan = self.plan(p, kind, text, mapping=mapping, delimiter=delimiter)
        if plan["counts"]["error"] and not skip_errors:
            return {"applied": False, "reason": "some rows have errors; fix them or pass skip_errors", "counts": plan["counts"], "errors": [{k: v for k, v in r.items() if k != "_args"} for r in plan["results"] if r["action"] == "error"][:50]}
        written, failed = [], []
        for r in plan["results"]:
            if r["action"] not in ("create", "update"):
                continue
            key, clean, title = r["_args"]
            try:
                rec = self.store.put(p, kind, key, clean, title=title, note="imported from spreadsheet", submit=submit)
                written.append({"row": r["row"], "key": key, "version": rec["version"], "status": rec["status"]})
            except Exception as exc:  # noqa: BLE001 - one bad row (for example a record pending review) must not stop the rest
                failed.append({"row": r["row"], "key": key, "error": getattr(exc, "message", str(exc))})
        self.app.audit.record("ins.import", actor=p.user_id, tenant_id=p.tenant_id, target=kind, detail={"written": len(written), "failed": len(failed), "skipped": plan["counts"]["unchanged"], "submitted": submit})
        return {"applied": True, "kind": kind, "written": written, "failed": failed, "unchanged": plan["counts"]["unchanged"], "errors_skipped": plan["counts"]["error"],
                "next": "Review the drafts and submit them for approval." if not submit else "The records are waiting for a registrar's approval."}


def public_plan(plan: dict, limit: int = 200) -> dict:
    out = {**plan, "results": [{k: v for k, v in r.items() if k != "_args"} for r in plan["results"][:limit]]}
    out["truncated"] = len(plan["results"]) > limit
    return out
