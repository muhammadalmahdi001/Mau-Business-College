"""Batch 20: generic company-scoped register engine + workflow/computed features (see enterprise_kinds.py).
Every record has validated fields, a status workflow, append-only revisions, threaded comments and audit events;
kinds add hooks: _v_<kind> (validate), _d_<kind> (derived fields), _t_<kind> (transition guard/effect)."""

import re
import datetime as dt
import random
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require_institution
from .accounting import _date
from .enterprise_kinds import KINDS

TABLES = {
    "emp": "employees",
    "dept": "departments",
    "cust": "customers",
    "supp": "suppliers",
    "prod": "products",
    "pos": "positions",
}
TERMINAL_OPP = ("WON", "LOST")
LEAVE_CAP = {
    "ANNUAL": 21,
    "MATERNITY": 90,
    "PATERNITY": 14,
}  # Employment Act (Kenya) statutory entitlements per year
CHANNEL = {
    "SOCIAL": (20, 3.0, 4.0),
    "EMAIL": (5, 2.5, 3.0),
    "RADIO": (40, 0.8, 2.0),
    "PRINT": (60, 0.6, 1.5),
    "SMS": (8, 4.0, 2.5),
    "EVENT": (200, 12.0, 8.0),
}  # (cost per person reached minor, engagement %, lead->customer %)


def _weekdays(a, b):
    return sum(
        1 for i in range((b - a).days + 1) if (a + dt.timedelta(days=i)).weekday() < 5
    )


def _rating(score, hi, mid):
    return "HIGH" if score >= hi else "MEDIUM" if score >= mid else "LOW"


class EnterpriseService:
    def __init__(self, db, company_service, accounting):
        self.db, self.companies, self.acct = db, company_service, accounting

    # ---- access ------------------------------------------------------------------------------------------
    def _write(self, actor, cid):
        return self.companies._company(actor, cid, write=True)

    def _read(self, actor, cid):
        return self.companies._company(actor, cid)

    def _spec(self, kind):
        if kind not in KINDS:
            raise ValidationFailed(f"unknown kind {kind!r}")
        return KINDS[kind]

    # ---- field validation --------------------------------------------------------------------------------
    def _coerce(self, cid, inst, name, spec, v):
        req, t = spec.endswith("!"), spec.rstrip("!")
        if v is None or (isinstance(v, (str, list)) and len(v) == 0):
            if req:
                raise ValidationFailed(f"{name} is required")
            return None
        num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
        bad = lambda m: ValidationFailed(f"{name}: {m}")
        if t == "text":
            if not isinstance(v, str) or not v.strip() or len(v) > 5000:
                raise bad("must be non-empty text (max 5000 chars)")
            return v.strip()
        if t in ("int", "money", "score15"):
            if (
                isinstance(v, bool)
                or not isinstance(v, int)
                or (t != "int" and v < 0)
                or (t == "score15" and not 1 <= v <= 5)
            ):
                raise bad(
                    {
                        "int": "must be an integer",
                        "money": "must be a non-negative integer (minor units)",
                        "score15": "must be an integer 1-5",
                    }[t]
                )
            return v
        if t == "pct":
            if not num(v) or not 0 <= v <= 100:
                raise bad("must be a number 0-100")
            return v
        if t == "num":
            if not num(v) or v < 0:
                raise bad("must be a non-negative number")
            return v
        if t == "bool":
            if not isinstance(v, bool):
                raise bad("must be true/false")
            return v
        if t == "date":
            return _date(v, name)
        if t == "dt":
            try:
                return dt.datetime.fromisoformat(v).isoformat(timespec="minutes")
            except (ValueError, TypeError):
                raise bad("must be an ISO datetime")
        if t.startswith("enum:"):
            if v not in t[5:].split("|"):
                raise bad("must be one of " + ", ".join(t[5:].split("|")))
            return v
        if t.startswith("ref:"):
            if not isinstance(v, str) or not self.db.one(
                "SELECT id FROM ent_records WHERE id=? AND company_id=? AND kind=?",
                (v, cid, t[4:]),
            ):
                raise NotFound(f"{name} ({t[4:]})")
            return v
        if t in TABLES:
            if not isinstance(v, str) or not self.db.one(
                f"SELECT id FROM {TABLES[t]} WHERE id=? AND company_id=?", (v, cid)
            ):
                raise NotFound(f"{name} ({t})")
            return v
        if t == "user":
            if not isinstance(v, str) or not self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=?", (v, inst)
            ):
                raise NotFound(name)
            return v
        if t == "textlist":
            if not isinstance(v, list) or not all(
                isinstance(x, str) and x.strip() for x in v
            ):
                raise bad("must be a list of non-empty text")
            return [x.strip() for x in v]
        if t == "json":
            if not isinstance(v, (dict, list)):
                raise bad("must be an object or list")
            return v
        raise ValidationFailed(f"bad field spec {spec}")

    def _clean(self, cid, inst, spec, data):
        unknown = set(data) - set(spec["fields"])
        if unknown:
            raise ValidationFailed("unknown field(s): " + ", ".join(sorted(unknown)))
        out = {}
        for name, fs in spec["fields"].items():
            v = data.get(name, spec["defaults"].get(name))
            v = self._coerce(cid, inst, name, fs, v)
            if v is not None:
                out[name] = v
        return out

    # ---- record plumbing ---------------------------------------------------------------------------------
    def _load(self, cid, rid, kind=None):
        r = self.db.one(
            "SELECT * FROM ent_records WHERE id=? AND company_id=?", (rid, cid)
        )
        if not r or (kind and r["kind"] != kind):
            raise NotFound("record")
        r["data"] = loads(r["data"])
        return r

    def _ref(self, spec, data):
        return "|".join(str(data.get(k)) for k in spec["key"]) if spec["key"] else None

    def _visible(self, actor, cid, r):
        d, k = r["data"], r["kind"]
        if k in ("message", "notification"):
            who = {r["created_by"], d.get("recipient") or d.get("user")}
            return actor.user_id in who or actor.can("company.manage")
        if k == "document" and d.get("restricted_to"):
            return (
                actor.user_id in d["restricted_to"]
                or actor.user_id == r["created_by"]
                or actor.can("company.manage")
            )
        return True

    def _view(self, r):
        return {
            k: r[k]
            for k in (
                "id",
                "kind",
                "status",
                "version",
                "created_by",
                "created_at",
                "updated_at",
                "data",
            )
        }

    def _insert(self, actor, cid, kind, data, status=None):
        spec = self._spec(kind)
        inst = actor.institution_id
        data = self._clean(cid, inst, spec, data or {})
        v = getattr(self, "_v_" + kind, None)
        if v:
            v(actor, cid, data, None)
        d = getattr(self, "_d_" + kind, None)
        if d:
            data.update(d(cid, data))
        ref = self._ref(spec, data)
        with self.db.tx():
            if ref is not None and self.db.one(
                "SELECT id FROM ent_records WHERE company_id=? AND kind=? AND ref=?",
                (cid, kind, ref),
            ):
                raise Conflict(f"{kind} already exists for this key")
            ts = now()
            rid = self.db.insert(
                "ent_records",
                institution_id=inst,
                company_id=cid,
                kind=kind,
                ref=ref,
                data=dumps(data),
                status=status or spec["initial"],
                version=1,
                created_by=actor.user_id,
                created_at=ts,
                updated_at=ts,
            )
            self.db.insert(
                "ent_revisions",
                record_id=rid,
                version=1,
                data=dumps(data),
                status=status or spec["initial"],
                changed_by=actor.user_id,
                reason="created",
                changed_at=ts,
            )
            record(self.db, actor, f"{kind}.create", "ent_record", rid, {"kind": kind})
            c = getattr(self, "_c_" + kind, None)
            if c:
                c(actor, cid, rid, data)
            return rid

    def _save(self, actor, r, data, status, reason, action):
        spec = KINDS[r["kind"]]
        ref = self._ref(spec, data)
        if (
            ref is not None
            and ref != r["ref"]
            and self.db.one(
                "SELECT id FROM ent_records WHERE company_id=? AND kind=? AND ref=? AND id<>?",
                (r["company_id"], r["kind"], ref, r["id"]),
            )
        ):
            raise Conflict(f"{r['kind']} already exists for this key")
        v, ts = r["version"] + 1, now()
        self.db.run(
            "UPDATE ent_records SET data=?,status=?,version=?,updated_at=?,ref=? WHERE id=?",
            (dumps(data), status, v, ts, ref, r["id"]),
        )
        self.db.insert(
            "ent_revisions",
            record_id=r["id"],
            version=v,
            data=dumps(data),
            status=status,
            changed_by=actor.user_id,
            reason=reason,
            changed_at=ts,
        )
        record(
            self.db,
            actor,
            action,
            "ent_record",
            r["id"],
            {"kind": r["kind"], "status": status, "version": v},
        )
        r.update(data=data, status=status, version=v, ref=ref)

    # ---- public CRUD -------------------------------------------------------------------------------------
    def create(self, actor, company_id, kind, data):
        self._write(actor, company_id)
        return self._insert(actor, company_id, kind, data)

    def get(self, actor, company_id, record_id):
        self._read(actor, company_id)
        r = self._load(company_id, record_id)
        if not self._visible(actor, company_id, r):
            raise NotFound("record")
        return self._view(r)

    def list(self, actor, company_id, kind, status=None, where=None):
        self._read(actor, company_id)
        self._spec(kind)
        rows = self.db.all(
            "SELECT * FROM ent_records WHERE company_id=? AND kind=?"
            + (" AND status=?" if status else "")
            + " ORDER BY created_at,id",
            (company_id, kind) + ((status,) if status else ()),
        )
        out = []
        for r in rows:
            r["data"] = loads(r["data"])
            if self._visible(actor, company_id, r) and all(
                r["data"].get(k) == v for k, v in (where or {}).items()
            ):
                out.append(self._view(r))
        return out

    def update(self, actor, company_id, record_id, changes, reason=""):
        self._write(actor, company_id)
        r = self._load(company_id, record_id)
        spec = self._spec(r["kind"])
        if not self._visible(actor, company_id, r):
            raise NotFound("record")
        if r["status"] not in spec["editable"]:
            raise Conflict(f"{r['kind']} cannot be edited while {r['status']}")
        if not isinstance(changes, dict) or not changes:
            raise ValidationFailed("changes required")
        fields = {k: v for k, v in r["data"].items() if k in spec["fields"]}
        fields.update(changes)
        for k, v in list(fields.items()):
            if v is None:
                del fields[k]
        clean = self._clean(company_id, actor.institution_id, spec, fields)
        v = getattr(self, "_v_" + r["kind"], None)
        if v:
            v(actor, company_id, clean, r)
        d = getattr(self, "_d_" + r["kind"], None)
        if d:
            clean.update(d(company_id, clean))
        clean.update(
            {
                k: x
                for k, x in r["data"].items()
                if k not in spec["fields"] and k not in clean
            }
        )
        status = (
            spec["edit_resets"].get(r["status"], r["status"])
            if spec["edit_resets"]
            else r["status"]
        )
        with self.db.tx():
            self._save(
                actor, r, clean, status, reason or "edited", f"{r['kind']}.update"
            )
        return self._view(r)

    def transition(
        self,
        actor,
        company_id,
        record_id,
        to_status,
        reason=None,
        effective_date=None,
        _internal=False,
    ):
        r = self._load(company_id, record_id)
        spec = self._spec(r["kind"])
        selfserve = (
            r["kind"] in ("message", "notification")
            and to_status == "READ"
            and actor.user_id == (r["data"].get("recipient") or r["data"].get("user"))
        )
        self._read(actor, company_id) if selfserve else self._write(actor, company_id)
        if not self._visible(actor, company_id, r):
            raise NotFound("record")
        if to_status not in spec["flow"].get(r["status"], ()):
            raise Conflict(f"{r['kind']} cannot move {r['status']} -> {to_status}")
        if to_status in spec["guarded"] and not _internal:
            raise Forbidden(f"{to_status} is set through its dedicated operation")
        if to_status in spec["reason"] and not (
            isinstance(reason, str) and reason.strip()
        ):
            raise ValidationFailed(f"a reason is required for {to_status}")
        if to_status in spec["sod"] and (
            actor.kind != "human" or actor.user_id == r["created_by"]
        ):
            raise Forbidden("segregation of duties: a different person must decide")
        data = dict(r["data"])
        with self.db.tx():
            t = getattr(self, "_t_" + r["kind"], None)
            if t:
                extra = t(actor, company_id, r, to_status, reason)
                if extra:
                    data.update(extra)
            if to_status in spec["stamp"]:
                data[to_status.lower() + "_on"] = (
                    _date(effective_date, "effective_date")
                    if effective_date
                    else now()[:10]
                )
            if reason and to_status in spec["reason"]:
                data["reason_" + to_status.lower()] = reason.strip()
            self._save(
                actor, r, data, to_status, reason, f"{r['kind']}.{to_status.lower()}"
            )
        return self._view(r)

    def add_comment(self, actor, company_id, record_id, body):
        """CO005/CO006: threaded comments on any record (tasks, documents, ...); readers may comment."""
        c = self._read(actor, company_id)
        r = self._load(company_id, record_id)
        if not self._visible(actor, company_id, r):
            raise NotFound("record")
        if c["status"] != "ACTIVE":
            raise Conflict("company is not active")
        if not isinstance(body, str) or not body.strip():
            raise ValidationFailed("comment body required")
        with self.db.tx():
            cid = self.db.insert(
                "ent_comments",
                institution_id=actor.institution_id,
                company_id=company_id,
                record_id=record_id,
                author_id=actor.user_id,
                body=body.strip(),
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "ent_record.comment",
                "ent_record",
                record_id,
                {"comment_id": cid},
            )
            return cid

    def list_comments(self, actor, company_id, record_id):
        self.get(actor, company_id, record_id)
        return self.db.all(
            "SELECT id,author_id,body,created_at FROM ent_comments WHERE record_id=? ORDER BY created_at,id",
            (record_id,),
        )

    def history(self, actor, company_id, record_id):
        """DM003/DM010: every version plus the audit events touching the record."""
        self.get(actor, company_id, record_id)
        revs = self.db.all(
            "SELECT version,status,changed_by,reason,changed_at,data FROM ent_revisions WHERE record_id=? ORDER BY version",
            (record_id,),
        )
        for x in revs:
            x["data"] = loads(x["data"])
        ev = self.db.all(
            "SELECT action,actor_id,ts FROM audit_events WHERE entity='ent_record' AND entity_id=? AND institution_id=? ORDER BY seq",
            (record_id, actor.institution_id),
        )
        return {"revisions": revs, "events": ev}

    def expiring(self, actor, company_id, kind, field, within_days, today=None):
        """SL016/PR007/DM005/WH007: live records whose date `field` is past or within N days."""
        t = dt.date.fromisoformat(_date(today, "today")) if today else dt.date.today()
        if (
            isinstance(within_days, bool)
            or not isinstance(within_days, int)
            or within_days < 0
        ):
            raise ValidationFailed("within_days must be a non-negative integer")
        dead = {
            "RENEWED",
            "EXPIRED",
            "TERMINATED",
            "ARCHIVED",
            "CONSUMED",
            "CANCELLED",
            "CLOSED",
            "INACTIVE",
        }
        out = []
        for r in self.list(actor, company_id, kind):
            v = r["data"].get(field)
            if v and r["status"] not in dead:
                left = (dt.date.fromisoformat(v) - t).days
                if left <= within_days:
                    out.append(
                        {
                            "id": r["id"],
                            "status": r["status"],
                            "date": v,
                            "days_left": left,
                            "expired": left < 0,
                        }
                    )
        return sorted(out, key=lambda x: x["days_left"])

    # ---- validation / derivation hooks -------------------------------------------------------------------
    def _v_approval_rule(self, actor, cid, d, cur):
        if d.get("max_minor") is not None and d["max_minor"] < d["min_minor"]:
            raise ValidationFailed("max_minor must be >= min_minor")
        for r in self.list(
            actor, cid, "approval_rule", "ACTIVE", {"document_type": d["document_type"]}
        ):
            if cur and r["id"] == cur["id"]:
                continue
            lo, hi = r["data"]["min_minor"], r["data"].get("max_minor")
            if d["min_minor"] <= (hi if hi is not None else float("inf")) and lo <= (
                d.get("max_minor") if d.get("max_minor") is not None else float("inf")
            ):
                raise Conflict(
                    "amount band overlaps an existing active rule for this document type"
                )

    def _v_delegation(self, actor, cid, d, cur):
        if d["from_employee"] == d["to_employee"]:
            raise ValidationFailed("cannot delegate to self")
        if d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date before start_date")

    def _v_service_request(self, actor, cid, d, cur):
        if d["from_department"] == d["to_department"]:
            raise ValidationFailed("request must go to a different department")

    def _d_risk(self, cid, d):
        s = d["likelihood"] * d["impact"]
        return {"score": s, "rating": _rating(s, 15, 8)}

    def _d_supplier_risk(self, cid, d):
        s = round(
            (d["financial_risk"] + d["delivery_risk"] + d["compliance_risk"]) / 3, 2
        )
        return {"score": s, "rating": _rating(s, 3.5, 2.5)}

    def _d_interview(self, cid, d):
        t = d["technical"] + d["communication"] + d["cultural_fit"]
        return {"total": t, "recommend": t >= 10}

    def _d_performance_review(self, cid, d):
        a = round((d["quality"] + d["productivity"] + d["teamwork"]) / 3, 2)
        return {
            "average": a,
            "rating": "EXCEEDS" if a >= 4.5 else "MEETS" if a >= 3 else "BELOW",
        }

    def _d_supplier_prequal(self, cid, d):
        return {
            "eligible": d["tax_compliance"]
            and d["registration_valid"]
            and d["references_count"] >= 2
            and d["experience_years"] >= 1
        }

    def _d_cycle_count(self, cid, d):
        p = self.db.one(
            "SELECT stock_qty,kind FROM products WHERE id=?", (d["product"],)
        )
        if p["kind"] != "PRODUCT":
            raise ValidationFailed("only stocked products can be counted")
        return {
            "system_qty": p["stock_qty"],
            "variance": d["counted_qty"] - p["stock_qty"],
        }

    def _d_leave_request(self, cid, d):
        return {
            "days": _weekdays(
                dt.date.fromisoformat(d["start_date"]),
                dt.date.fromisoformat(d["end_date"]),
            )
        }

    def _v_lead(self, actor, cid, d, cur):
        pass

    def _v_customer_contract(self, actor, cid, d, cur):
        if d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date before start_date")

    _v_supplier_contract = _v_customer_contract

    def _v_project(self, actor, cid, d, cur):
        if d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date before start_date")

    def _v_supplier_onboarding(self, actor, cid, d, cur):
        if not cur and not any(
            p["data"]["supplier"] == d["supplier"]
            for p in self.list(actor, cid, "supplier_prequal", "QUALIFIED")
        ):
            raise Conflict(
                "supplier must pass prequalification (PR003) before onboarding"
            )

    def _v_stock_reservation(self, actor, cid, d, cur):
        if d["qty"] <= 0:
            raise ValidationFailed("qty must be positive")
        p = self.db.one(
            "SELECT stock_qty,kind FROM products WHERE id=?", (d["product"],)
        )
        if p["kind"] != "PRODUCT":
            raise ValidationFailed("only stocked products can be reserved")
        held = sum(
            r["data"]["qty"]
            for r in self.list(
                actor, cid, "stock_reservation", "ACTIVE", {"product": d["product"]}
            )
        )
        if d["qty"] > p["stock_qty"] - held:
            raise Conflict(f"only {p['stock_qty'] - held} units available to reserve")

    def _v_batch(self, actor, cid, d, cur):
        if d["qty"] < 0:
            raise ValidationFailed("qty cannot be negative")

    def _v_overtime(self, actor, cid, d, cur):
        if not 0 < d["hours"] <= 12:
            raise ValidationFailed("overtime hours must be >0 and <=12 per day")

    def _v_expense_claim(self, actor, cid, d, cur):
        if d["amount_minor"] <= 0:
            raise ValidationFailed("amount must be positive")

    def _v_performance_review(self, actor, cid, d, cur):
        if d["employee"] == d["reviewer"]:
            raise Forbidden("reviewer must be different from the employee")

    def _v_leave_request(self, actor, cid, d, cur):
        a, b = (
            dt.date.fromisoformat(d["start_date"]),
            dt.date.fromisoformat(d["end_date"]),
        )
        if b < a:
            raise ValidationFailed("end_date before start_date")
        if a.year != b.year:
            raise ValidationFailed("leave must fall within one calendar year")
        live = [
            r
            for s in ("PENDING", "APPROVED")
            for r in self.list(
                actor, cid, "leave_request", s, {"employee": d["employee"]}
            )
            if not (cur and r["id"] == cur["id"])
        ]
        for r in live:
            if (
                a <= dt.date.fromisoformat(r["data"]["end_date"])
                and dt.date.fromisoformat(r["data"]["start_date"]) <= b
            ):
                raise Conflict("overlaps existing leave")
        cap = LEAVE_CAP.get(d["leave_type"])
        if cap is not None:
            used = sum(
                r["data"]["days"]
                for r in live
                if r["data"]["leave_type"] == d["leave_type"]
                and r["data"]["start_date"][:4] == str(a.year)
            )
            days = _weekdays(a, b)
            if used + days > cap:
                raise Conflict(
                    f"{d['leave_type']} entitlement is {cap} days/year; {used} already taken or pending, {days} requested"
                )

    def _v_project_task(self, actor, cid, d, cur):
        pr = self._load(cid, d["project"])
        if pr["status"] not in ("PLANNING", "ACTIVE", "ON_HOLD"):
            raise Conflict("project is closed")
        deps = d.get("depends_on", [])
        for x in deps:
            t = self.db.one(
                "SELECT data FROM ent_records WHERE id=? AND company_id=? AND kind='project_task'",
                (x, cid),
            )
            if not t or loads(t["data"])["project"] != d["project"]:
                raise NotFound("dependency task (same project)")
        if cur:  # cycle check: walking dependencies must never reach this task
            seen, stack = set(), list(deps)
            while stack:
                x = stack.pop()
                if x == cur["id"]:
                    raise ValidationFailed("dependency cycle")
                if x not in seen:
                    seen.add(x)
                    stack += loads(
                        self.db.one("SELECT data FROM ent_records WHERE id=?", (x,))[
                            "data"
                        ]
                    ).get("depends_on", [])

    def _v_project_expense(self, actor, cid, d, cur):
        if self._load(cid, d["project"])["status"] != "ACTIVE":
            raise Conflict("expenses can only be recorded against an ACTIVE project")
        if d["amount_minor"] <= 0:
            raise ValidationFailed("amount must be positive")

    def _v_document(self, actor, cid, d, cur):
        for u in d.get("restricted_to", []):
            if not self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=?",
                (u, actor.institution_id),
            ):
                raise NotFound("restricted_to user")

    def _v_message(self, actor, cid, d, cur):
        if d["recipient"] == actor.user_id:
            raise ValidationFailed("cannot message yourself")

    def _c_message(self, actor, cid, rid, d):
        self._insert(
            actor,
            cid,
            "notification",
            {
                "user": d["recipient"],
                "text": "New message: " + d["subject"],
                "link_ref": rid,
            },
        )

    def _v_meeting(self, actor, cid, d, cur):
        if d["end"] <= d["start"]:
            raise ValidationFailed("end must be after start")
        if d.get("room"):
            room = self._load(cid, d["room"])["data"]
            if len(d.get("attendees", [])) > room["capacity"]:
                raise Conflict(f"room capacity is {room['capacity']}")
            for m in self.list(actor, cid, "meeting", "SCHEDULED", {"room": d["room"]}):
                if cur and m["id"] == cur["id"]:
                    continue
                if d["start"] < m["data"]["end"] and m["data"]["start"] < d["end"]:
                    raise Conflict("room is already booked for that time")

    def _v_market_research(self, actor, cid, d, cur):
        if d["method"] in ("SURVEY", "INTERVIEW") and not d.get("sample_size"):
            raise ValidationFailed("sample_size is required for surveys and interviews")

    def _v_campaign(self, actor, cid, d, cur):
        if d["end_date"] < d["start_date"] or d["budget_minor"] <= 0:
            raise ValidationFailed("valid dates and a positive budget are required")

    def _v_business_email(self, actor, cid, d, cur):
        if len(d["subject"]) > 120 or len(d["body"]) < 20:
            raise ValidationFailed("subject max 120 chars; body at least 20 chars")

    def _v_management_problem(self, actor, cid, d, cur):
        o = d["options"]
        if not isinstance(o, list) or len(o) < 2:
            raise ValidationFailed("at least two options required")
        for x in o:
            if not (
                isinstance(x, dict)
                and isinstance(x.get("label"), str)
                and x["label"].strip()
                and isinstance(x.get("cash_effect_minor"), int)
                and isinstance(x.get("reputation_effect"), int)
                and isinstance(x.get("risk"), int)
                and 1 <= x["risk"] <= 5
            ):
                raise ValidationFailed(
                    "each option needs label, integer cash_effect_minor, integer reputation_effect, risk 1-5"
                )
        if len({x["label"] for x in o}) != len(o):
            raise ValidationFailed("option labels must be unique")

    @staticmethod
    def _utility(o):
        return (
            o["cash_effect_minor"]
            + 100_000 * o["reputation_effect"]
            - 50_000 * o["risk"]
        )

    def _v_decision(self, actor, cid, d, cur):
        p = self._load(cid, d["problem"])
        if p["status"] != "OPEN":
            raise Conflict("problem already decided")
        if d["chosen_option"] not in {x["label"] for x in p["data"]["options"]}:
            raise ValidationFailed("chosen_option must be one of the problem's options")
        if len(d["rationale"]) < 20:
            raise ValidationFailed("rationale must be at least 20 characters")

    def _d_decision(self, cid, d):
        opts = self._load(cid, d["problem"])["data"]["options"]
        ch = next(o for o in opts if o["label"] == d["chosen_option"])
        best = max(opts, key=self._utility)
        return {
            "consequence": {
                "cash_effect_minor": ch["cash_effect_minor"],
                "reputation_effect": ch["reputation_effect"],
                "risk": ch["risk"],
                "utility": self._utility(ch),
                "best_option": best["label"],
                "regret": self._utility(best) - self._utility(ch),
                "optimal": best["label"] == ch["label"],
            }
        }

    def _c_decision(self, actor, cid, rid, d):
        self.transition(actor, cid, d["problem"], "DECIDED", _internal=True)

    # ---- transition hooks --------------------------------------------------------------------------------
    def _t_supplier_prequal(self, actor, cid, r, to, reason):
        if to == "QUALIFIED" and not r["data"]["eligible"]:
            raise Conflict("supplier does not meet prequalification criteria")

    def _t_supplier_onboarding(self, actor, cid, r, to, reason):
        if to == "COMPLETED" and not r["data"].get("bank_verified"):
            raise Conflict("bank details must be verified before completing onboarding")

    def _t_market_research(self, actor, cid, r, to, reason):
        if to == "COMPLETED" and not r["data"].get("findings"):
            raise Conflict("record findings before completing research")

    def _t_cycle_count(self, actor, cid, r, to, reason):
        v = r["data"]["variance"]
        if to == "CLOSED" and r["status"] == "COUNTED" and v != 0:
            raise Conflict("a count with a variance must be investigated and resolved")
        if to == "INVESTIGATING" and v == 0:
            raise Conflict("no variance to investigate")

    def _t_onboarding(self, actor, cid, r, to, reason):
        if to == "COMPLETED" and set(r["data"]["steps"]) - set(
            r["data"].get("completed", [])
        ):
            raise Conflict("all onboarding steps must be completed first")

    def _t_project(self, actor, cid, r, to, reason):
        if to == "CLOSED":
            open_ = [
                t
                for t in self.list(
                    actor, cid, "project_task", None, {"project": r["id"]}
                )
                if t["status"] != "DONE"
            ]
            if open_:
                raise Conflict(f"{len(open_)} task(s) not done")

    def _t_project_task(self, actor, cid, r, to, reason):
        if to in ("IN_PROGRESS", "DONE"):
            for x in r["data"].get("depends_on", []):
                if self._load(cid, x)["status"] != "DONE":
                    raise Conflict("dependencies must be DONE first")

    def _t_offer(self, actor, cid, r, to, reason):
        if to != "ACCEPTED":
            return
        cand = self._load(cid, r["data"]["candidate"])
        vac = self._load(cid, cand["data"]["vacancy"])
        pos = vac["data"].get("position")
        dept = (
            self.db.one("SELECT department_id FROM positions WHERE id=?", (pos,))[
                "department_id"
            ]
            if pos
            else None
        )
        eid = self.companies.add_employee(
            actor, cid, cand["data"]["name"], r["data"]["salary_minor"], dept, pos
        )
        self.transition(actor, cid, cand["id"], "HIRED", _internal=True) if cand[
            "status"
        ] == "OFFERED" else None
        return {"employee_id": eid}

    def _t_employee_exit(self, actor, cid, r, to, reason):
        if to == "COMPLETED":
            self.companies.set_employee_status(
                actor, cid, r["data"]["employee"], "EXITED"
            )

    def _t_campaign(self, actor, cid, r, to, reason):
        pass

    # ---- dedicated operations ----------------------------------------------------------------------------
    def approver_for(self, actor, cid, document_type, amount_minor):
        """EO010: which approver role the active matrix requires for this document and amount."""
        self._read(actor, cid)
        for r in self.list(
            actor, cid, "approval_rule", "ACTIVE", {"document_type": document_type}
        ):
            d = r["data"]
            if d["min_minor"] <= amount_minor and (
                d.get("max_minor") is None or amount_minor <= d["max_minor"]
            ):
                return {"rule_id": r["id"], "approver_role": d["approver_role"]}
        return None

    def active_delegate(self, actor, cid, employee_id, on_date):
        """EO011: who currently holds this employee's authority (None if no live delegation)."""
        self._read(actor, cid)
        on = _date(on_date, "on_date")
        for r in self.list(
            actor, cid, "delegation", "ACTIVE", {"from_employee": employee_id}
        ):
            if r["data"]["start_date"] <= on <= r["data"]["end_date"]:
                return r["data"]["to_employee"]
        return None

    def qualify_lead(self, actor, cid, lead_id, budget, authority, need, timeline):
        """SL002: BANT scoring (0-5 each, max 20); >=12 qualifies."""
        self._write(actor, cid)
        r = self._load(cid, lead_id, "lead")
        for n, v in (
            ("budget", budget),
            ("authority", authority),
            ("need", need),
            ("timeline", timeline),
        ):
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 5:
                raise ValidationFailed(f"{n} must be an integer 0-5")
        score = budget + authority + need + timeline
        to = "QUALIFIED" if score >= 12 else "DISQUALIFIED"
        if r["status"] not in ("NEW", "CONTACTED"):
            raise Conflict("lead already qualified or closed")
        with self.db.tx():
            r["data"].update(
                bant={
                    "budget": budget,
                    "authority": authority,
                    "need": need,
                    "timeline": timeline,
                },
                score=score,
            )
            self._save(
                actor, r, r["data"], to, f"BANT score {score}/20", f"lead.{to.lower()}"
            )
        return {"status": to, "score": score}

    def assign_lead(self, actor, cid, lead_id, employee_id):
        """SL003."""
        self._write(actor, cid)
        r = self._load(cid, lead_id, "lead")
        if r["status"] in ("DISQUALIFIED", "CONVERTED"):
            raise Conflict("lead is closed")
        e = self.db.one(
            "SELECT status FROM employees WHERE id=? AND company_id=?",
            (employee_id, cid),
        )
        if not e:
            raise NotFound("employee")
        if e["status"] != "ACTIVE":
            raise Conflict("employee is not active")
        with self.db.tx():
            self._save(
                actor,
                r,
                {**r["data"], "assigned_to": employee_id},
                r["status"],
                "assigned",
                "lead.assign",
            )

    def pipeline_forecast(self, actor, cid):
        """SL005: weighted open pipeline by stage and expected-close month."""
        by_stage, by_month, tot, wtot = {}, {}, 0, 0
        for r in self.list(actor, cid, "opportunity"):
            if r["status"] in TERMINAL_OPP:
                continue
            d = r["data"]
            w = round(d["value_minor"] * d["probability"] / 100)
            for m, k in ((by_stage, r["status"]), (by_month, d["expected_close"][:7])):
                x = m.setdefault(k, {"count": 0, "value_minor": 0, "weighted_minor": 0})
                x["count"] += 1
                x["value_minor"] += d["value_minor"]
                x["weighted_minor"] += w
            tot += d["value_minor"]
            wtot += w
        return {
            "by_stage": by_stage,
            "by_month": dict(sorted(by_month.items())),
            "total_minor": tot,
            "weighted_minor": wtot,
        }

    def sales_forecast(self, actor, cid, as_of, history_months=3, horizon=3):
        """SL024: moving-average projection of posted revenue over the last N full months before as_of."""
        self._read(actor, cid)
        end = dt.date.fromisoformat(_date(as_of, "as_of")).replace(day=1)
        if not (
            isinstance(history_months, int)
            and 1 <= history_months <= 24
            and isinstance(horizon, int)
            and 1 <= horizon <= 12
        ):
            raise ValidationFailed("history_months 1-24, horizon 1-12")
        months = []
        y, m = end.year, end.month
        for _ in range(history_months):
            m -= 1
            if m == 0:
                y, m = y - 1, 12
            months.append(f"{y:04d}-{m:02d}")
        months.reverse()
        hist = {}
        for mo in months:
            row = self.db.one(
                "SELECT COALESCE(SUM(l.credit_minor-l.debit_minor),0) t FROM journal_lines l JOIN journals j ON j.id=l.journal_id "
                "JOIN accounts a ON a.id=l.account_id WHERE a.company_id=? AND a.type='REVENUE' AND substr(j.date,1,7)=?",
                (cid, mo),
            )
            hist[mo] = row["t"]
        avg = round(sum(hist.values()) / len(hist))
        proj, y, m = {}, end.year, end.month
        for _ in range(horizon):
            proj[f"{y:04d}-{m:02d}"] = avg
            m += 1
            if m == 13:
                y, m = y + 1, 1
        return {"history": hist, "monthly_average_minor": avg, "projection": proj}

    def target_attainment(self, actor, cid, period):
        """SL008: target vs value of opportunities WON in the period, per employee."""
        if not isinstance(period, str) or not re.fullmatch(
            r"\d{4}-(0[1-9]|1[0-2])", period
        ):
            raise ValidationFailed(
                "period must be a month written YYYY-MM"
            )  # batch 57: a typo used to give an empty list that looked like "no targets"
        out = []
        for t in self.list(actor, cid, "sales_target", None, {"period": period}):
            e = t["data"]["employee"]
            ach = sum(
                o["data"]["value_minor"]
                for o in self.list(actor, cid, "opportunity", "WON", {"owner": e})
                if o["data"].get("won_on", "")[:7] == period
            )
            tg = t["data"]["target_minor"]
            out.append(
                {
                    "employee": e,
                    "target_minor": tg,
                    "achieved_minor": ach,
                    "attainment_pct": round(ach * 100 / tg, 1) if tg else None,
                }
            )
        return out

    def simulate_commission(self, actor, sales_minor, tiers):
        """SL009: marginal tiered commission. tiers=[{"up_to_minor": int|None, "rate_pct": n}, ...] ascending, last open-ended."""
        require_institution(actor)
        if (
            isinstance(sales_minor, bool)
            or not isinstance(sales_minor, int)
            or sales_minor < 0
        ):
            raise ValidationFailed("sales_minor must be a non-negative integer")
        if not isinstance(tiers, list) or not tiers:
            raise ValidationFailed("tiers required")
        prev, total, lines = 0, 0, []
        for i, t in enumerate(tiers):
            up, rate = t.get("up_to_minor"), t.get("rate_pct")
            if (
                not isinstance(rate, (int, float))
                or isinstance(rate, bool)
                or not 0 <= rate <= 100
            ):
                raise ValidationFailed("rate_pct must be 0-100")
            if (
                up is None
                and i != len(tiers) - 1
                or up is not None
                and (not isinstance(up, int) or up <= prev)
            ):
                raise ValidationFailed(
                    "tiers must ascend and only the last may be open-ended"
                )
            top = sales_minor if up is None else min(sales_minor, up)
            amt = max(0, top - prev)
            c = round(amt * rate / 100)
            lines.append(
                {
                    "from_minor": prev,
                    "amount_minor": amt,
                    "rate_pct": rate,
                    "commission_minor": c,
                }
            )
            total += c
            prev = up if up is not None else prev
        return {"commission_minor": total, "lines": lines}

    def price_for(self, actor, cid, product_id, on_date):
        """SL022/SL023: price list price (latest valid list) then best active promotion."""
        self._read(actor, cid)
        on = _date(on_date, "on_date")
        p = self.db.one(
            "SELECT price_minor FROM products WHERE id=? AND company_id=?",
            (product_id, cid),
        )
        if not p:
            raise NotFound("product")
        best = None
        for it in self.list(
            actor, cid, "price_list_item", None, {"product": product_id}
        ):
            pl = self._load(cid, it["data"]["price_list"])
            d = pl["data"]
            if (
                pl["status"] == "ACTIVE"
                and d["valid_from"] <= on
                and (not d.get("valid_to") or on <= d["valid_to"])
            ):
                if best is None or d["valid_from"] > best[0]:
                    best = (d["valid_from"], it["data"]["price_minor"], d["name"])
        base = best[1] if best else p["price_minor"]
        promo = max(
            [
                r["data"]["discount_pct"]
                for r in self.list(
                    actor, cid, "promotion", "ACTIVE", {"product": product_id}
                )
                if r["data"]["start_date"] <= on <= r["data"]["end_date"]
            ],
            default=0,
        )
        return {
            "base_minor": p["price_minor"],
            "list_price_minor": base,
            "list": best[2] if best else None,
            "promo_pct": promo,
            "final_minor": round(base * (100 - promo) / 100),
        }

    def renew_contract(
        self,
        actor,
        cid,
        contract_id,
        new_end_date,
        value_minor=None,
        kind="customer_contract",
    ):
        """SL016: renew a contract - old becomes RENEWED, new ACTIVE contract starts the day after."""
        self._write(actor, cid)
        r = self._load(cid, contract_id, kind)
        if r["status"] not in ("ACTIVE", "EXPIRED"):
            raise Conflict("only ACTIVE or EXPIRED contracts can be renewed")
        end = _date(new_end_date, "new_end_date")
        start = (
            dt.date.fromisoformat(r["data"]["end_date"]) + dt.timedelta(days=1)
        ).isoformat()
        if end < start:
            raise ValidationFailed("new end date must be after the current end date")
        with self.db.tx():
            nd = {k: v for k, v in r["data"].items() if k in KINDS[kind]["fields"]}
            nd.update(start_date=start, end_date=end, renewed_from=contract_id)
            if value_minor is not None:
                nd["value_minor"] = value_minor
            nid = self._insert(actor, cid, kind, nd, status="ACTIVE")
            self._save(actor, r, r["data"], "RENEWED", "renewed", f"{kind}.renewed")
            return nid

    def annual_schedule(self, actor, cid, fiscal_year):
        """PR002: procurement plan rolled into a quarterly schedule."""
        sched = {
            q: {"count": 0, "est_cost_minor": 0, "items": []}
            for q in ("Q1", "Q2", "Q3", "Q4")
        }
        for r in self.list(
            actor, cid, "procurement_plan", None, {"fiscal_year": fiscal_year}
        ):
            if r["status"] != "CANCELLED":
                q = sched[r["data"]["quarter"]]
                q["count"] += 1
                q["est_cost_minor"] += r["data"]["est_cost_minor"]
                q["items"].append(r["data"]["item"])
        return {
            "fiscal_year": fiscal_year,
            "quarters": sched,
            "total_minor": sum(q["est_cost_minor"] for q in sched.values()),
        }

    def scorecard(self, actor, cid, supplier_id):
        """PR014: weighted score (quality 40%, delivery 40%, price 20%) across recorded periods."""
        rows = self.list(actor, cid, "supplier_score", None, {"supplier": supplier_id})
        if not rows:
            return {"periods": {}, "overall": None, "rating": None}
        per = {
            r["data"]["period"]: round(
                r["data"]["quality"] * 0.4
                + r["data"]["delivery"] * 0.4
                + r["data"]["price"] * 0.2,
                2,
            )
            for r in rows
        }
        o = round(sum(per.values()) / len(per), 2)
        return {
            "periods": per,
            "overall": o,
            "rating": "PREFERRED" if o >= 4 else "APPROVED" if o >= 3 else "WATCHLIST",
        }

    def complete_onboarding_step(self, actor, cid, onboarding_id, step):
        """BM051."""
        self._write(actor, cid)
        r = self._load(cid, onboarding_id, "onboarding")
        if r["status"] != "IN_PROGRESS":
            raise Conflict("onboarding already completed")
        if step not in r["data"]["steps"]:
            raise ValidationFailed("unknown onboarding step")
        done = r["data"].get("completed", [])
        if step in done:
            raise Conflict("step already completed")
        with self.db.tx():
            self._save(
                actor,
                r,
                {**r["data"], "completed": done + [step]},
                r["status"],
                f"step: {step}",
                "onboarding.step",
            )

    def pay_expense_claim(
        self, actor, cid, claim_id, date, expense_account, bank_account="1000"
    ):
        """AC016: pay an APPROVED claim - posts Dr expense / Cr bank and marks it PAID."""
        self.acct._co(actor, cid, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        r = self._load(cid, claim_id, "expense_claim")
        if r["status"] != "APPROVED":
            raise Conflict("claim must be APPROVED before payment")
        with self.db.tx():
            amt = r["data"]["amount_minor"]
            jid = self.acct._post(
                actor,
                cid,
                _date(date, "date"),
                "Expense claim: " + r["data"]["description"],
                [
                    {"account": expense_account, "debit": amt},
                    {"account": bank_account, "credit": amt},
                ],
                "MANUAL",
                claim_id,
                None,
            )
            self._save(
                actor,
                r,
                {**r["data"], "journal_id": jid, "paid_on": date},
                "PAID",
                "paid",
                "expense_claim.paid",
            )
            return jid

    def record_minutes(self, actor, cid, meeting_id, minutes):
        """CO009. Recording minutes for a SCHEDULED meeting also marks it HELD (a meeting cannot be HELD without minutes, so the
        two steps are one operation); for a meeting already HELD it amends the minutes."""
        self._write(actor, cid)
        r = self._load(cid, meeting_id, "meeting")
        if r["status"] not in ("SCHEDULED", "HELD"):
            raise Conflict(
                "minutes can only be recorded for a meeting that is scheduled or was held"
            )
        if not isinstance(minutes, str) or not minutes.strip():
            raise ValidationFailed("minutes required")
        with self.db.tx():
            self._save(
                actor,
                r,
                {**r["data"], "minutes": minutes.strip()},
                "HELD",
                "minutes recorded"
                if r["status"] == "HELD"
                else "minutes recorded; meeting held",
                "meeting.minutes",
            )

    def overdue_actions(self, actor, cid, today):
        """CO010."""
        t = _date(today, "today")
        return [
            r
            for r in self.list(actor, cid, "action_item", "OPEN")
            if r["data"]["due_date"] < t
        ]

    def my_notifications(self, actor, cid, unread_only=False):
        """CO004."""
        return [
            r
            for r in self.list(
                actor, cid, "notification", "UNREAD" if unread_only else None
            )
            if r["data"]["user"] == actor.user_id
        ]

    def calendar(self, actor, cid, from_date, to_date):
        """EO002: events plus accounting period end dates in a window."""
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        items = [
            {
                "date": r["data"]["date"],
                "title": r["data"]["title"],
                "type": r["data"]["category"],
                "id": r["id"],
            }
            for r in self.list(actor, cid, "calendar_event", "SCHEDULED")
            if f <= r["data"]["date"] <= t
        ]
        for p in self.db.all(
            "SELECT name,end_date FROM periods WHERE company_id=? AND end_date>=? AND end_date<=?",
            (cid, f, t),
        ):
            items.append(
                {
                    "date": p["end_date"],
                    "title": f"Period end: {p['name']}",
                    "type": "PERIOD_END",
                    "id": None,
                }
            )
        return sorted(items, key=lambda x: (x["date"], x["title"]))

    def search_documents(self, actor, cid, q):
        """DM006: case-insensitive search over title, content and tags (respects access restrictions)."""
        if not isinstance(q, str) or not q.strip():
            raise ValidationFailed("query required")
        n = q.strip().lower()
        return [
            r
            for r in self.list(actor, cid, "document")
            if n
            in (
                r["data"]["title"]
                + " "
                + r["data"].get("content", "")
                + " "
                + " ".join(r["data"].get("tags", []))
            ).lower()
        ]

    def retention_due(self, actor, cid, today):
        """DM009: non-archived documents older than their category's retention period."""
        t = dt.date.fromisoformat(_date(today, "today"))
        out = []
        for r in self.list(actor, cid, "document"):
            if r["status"] == "ARCHIVED":
                continue
            yrs = self._load(cid, r["data"]["category"])["data"].get("retention_years")
            if yrs is None:
                continue
            c = dt.date.fromisoformat(r["created_at"][:10])
            due = (
                c.replace(year=c.year + yrs)
                if not (c.month == 2 and c.day == 29)
                else c.replace(year=c.year + yrs, day=28)
            )
            if due <= t:
                out.append(
                    {
                        "id": r["id"],
                        "title": r["data"]["title"],
                        "retention_due": due.isoformat(),
                    }
                )
        return out

    def project_status_report(self, actor, cid, project_id, as_of, persist=False):
        """PM006/PM009: progress, milestones, budget vs spend and open high risks."""
        d0 = _date(as_of, "as_of")
        p = self._load(cid, project_id, "project")
        self._read(actor, cid)
        tasks = self.list(actor, cid, "project_task", None, {"project": project_id})
        ms = self.list(actor, cid, "milestone", None, {"project": project_id})
        spent = sum(
            e["data"]["amount_minor"]
            for e in self.list(
                actor, cid, "project_expense", None, {"project": project_id}
            )
        )
        b = p["data"]["budget_minor"]
        done = sum(1 for t in tasks if t["status"] == "DONE")
        rep = {
            "project_status": p["status"],
            "tasks_total": len(tasks),
            "tasks_done": done,
            "percent_complete": round(done * 100 / len(tasks), 1) if tasks else 0.0,
            "milestones": {
                s: sum(1 for m in ms if m["status"] == s)
                for s in ("PENDING", "ACHIEVED", "MISSED")
            },
            "milestones_overdue": sum(
                1 for m in ms if m["status"] == "PENDING" and m["data"]["due_date"] < d0
            ),
            "budget_minor": b,
            "spent_minor": spent,
            "remaining_minor": b - spent,
            "over_budget": spent > b,
            "open_high_risks": sum(
                1
                for r in self.list(actor, cid, "risk", None, {"project": project_id})
                if r["status"] in ("IDENTIFIED", "MITIGATING")
                and r["data"]["rating"] == "HIGH"
            ),
        }
        if persist:
            rep["report_id"] = self._insert(
                actor,
                cid,
                "project_status_report",
                {"project": project_id, "as_of": d0, "report": dict(rep)},
            )
        return rep

    def simulate_campaign(self, actor, cid, campaign_id, seed):
        """BM041: deterministic funnel simulation (reach -> engaged -> leads -> customers -> revenue) from budget, channel and seed."""
        self._write(actor, cid)
        r = self._load(cid, campaign_id, "campaign")
        if r["status"] not in ("APPROVED", "RUNNING", "COMPLETED"):
            raise Conflict("campaign must be approved before it can be simulated")
        if isinstance(seed, bool) or not isinstance(seed, int):
            raise ValidationFailed("seed must be an integer")
        rnd = random.Random(f"{campaign_id}:{seed}")
        cpr, eng, conv = CHANNEL[r["data"]["channel"]]
        j = lambda: rnd.uniform(0.85, 1.15)
        reach = int(r["data"]["budget_minor"] / cpr * j())
        engaged = int(reach * eng / 100 * j())
        leads = int(engaged * 0.5 * j())
        customers = int(leads * conv / 100 * j())
        rev = customers * r["data"].get("avg_order_minor", 0)
        b = r["data"]["budget_minor"]
        sim = {
            "seed": seed,
            "reach": reach,
            "engaged": engaged,
            "leads": leads,
            "customers": customers,
            "revenue_minor": rev,
            "cost_per_lead_minor": round(b / leads) if leads else None,
            "roi_pct": round((rev - b) * 100 / b, 1),
        }
        with self.db.tx():
            self._save(
                actor,
                r,
                {**r["data"], "simulation": sim},
                r["status"],
                f"simulated seed {seed}",
                "campaign.simulate",
            )
        return sim

    def marketing_report(self, actor, cid):
        """BM042: portfolio view of simulated campaigns."""
        rows = [
            r for r in self.list(actor, cid, "campaign") if "simulation" in r["data"]
        ]
        spend = sum(r["data"]["budget_minor"] for r in rows)
        s = lambda k: sum(r["data"]["simulation"][k] for r in rows)
        by = {}
        for r in rows:
            x = by.setdefault(
                r["data"]["channel"],
                {"campaigns": 0, "spend_minor": 0, "leads": 0, "revenue_minor": 0},
            )
            x["campaigns"] += 1
            x["spend_minor"] += r["data"]["budget_minor"]
            x["leads"] += r["data"]["simulation"]["leads"]
            x["revenue_minor"] += r["data"]["simulation"]["revenue_minor"]
        best = max(rows, key=lambda r: r["data"]["simulation"]["roi_pct"], default=None)
        return {
            "campaigns": len(rows),
            "spend_minor": spend,
            "leads": s("leads"),
            "customers": s("customers"),
            "revenue_minor": s("revenue_minor"),
            "roi_pct": round((s("revenue_minor") - spend) * 100 / spend, 1)
            if spend
            else None,
            "by_channel": by,
            "best_campaign": best["data"]["name"] if best else None,
        }

    def management_dashboard(self, actor, cid, today, year_start=None):
        """BM070: one-screen operational summary."""
        t = _date(today, "today")
        c = lambda kind, *st: sum(
            1 for r in self.list(actor, cid, kind) if not st or r["status"] in st
        )
        tasks = self.list(actor, cid, "task")
        dash = {
            "open_tasks": sum(
                1 for r in tasks if r["status"] in ("OPEN", "IN_PROGRESS")
            ),
            "overdue_tasks": sum(
                1
                for r in tasks
                if r["status"] in ("OPEN", "IN_PROGRESS")
                and r["data"].get("due_date")
                and r["data"]["due_date"] < t
            ),
            "high_risks_open": sum(
                1
                for r in self.list(actor, cid, "risk")
                if r["status"] in ("IDENTIFIED", "MITIGATING")
                and r["data"]["rating"] == "HIGH"
            ),
            "open_complaints": c("complaint", "RECEIVED", "INVESTIGATING"),
            "open_leads": c("lead", "NEW", "CONTACTED", "QUALIFIED"),
            "overdue_actions": len(self.overdue_actions(actor, cid, t)),
            "pending_approvals": sum(
                c(k, "PENDING")
                for k in ("discount_request", "overtime", "leave_request")
            )
            + c("expense_claim", "SUBMITTED"),
            "pipeline_weighted_minor": self.pipeline_forecast(actor, cid)[
                "weighted_minor"
            ],
            "active_projects": c("project", "ACTIVE"),
        }
        pl = self.acct.profit_and_loss(actor, cid, year_start or t[:4] + "-01-01", t)
        dash.update(
            revenue_ytd_minor=pl["total_revenue_minor"],
            net_profit_ytd_minor=pl["net_profit_minor"],
        )
        return dash
