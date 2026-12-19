"""Batch 45 - the backend rules the web app was blocked on.

  * Accounts      rename a ledger account (name only; the code never changes; control accounts are refused)         FE-ACC-02
  * Periods       OPEN -> CLOSED -> LOCKED; reopen cannot undo a lock, only `accounting.unlock` can                 FE-ACC-04
  * Users         change a role with a reason; never the last administrator; sessions end                           FE-ADM-01
  * Org chart     edit and delete departments and positions (re-parenting with cycle checks, delete refused while used) FE-CO-04
  * AI            flag an answer into the existing review queue; the kill switch as its own setting                 FE-AI-02, FE-AI-04
  * Reviews       reviewer sign-off on the automatic statement checks                                              FE-ACC-13
  * API keys      rotate (new secret, old key revoked in the same step)                                           FE-ADM-06
  * Shelf         change only the note on a saved item                                                             FE-LRN-02
  * Attachment    placement / attendance / logbook / feedback writes, supervisor inbox, supervisor account         FE-ATT-01, FE-ATT-02

Every method enforces permission, tenant isolation, status guards and audit itself; the route handlers only call one method.
"""

import datetime as dt
import math

from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import ROLES, require, require_institution
from .registers import KINDS as INST_KINDS, STAFF

UNSET = object()
PLACEMENT_KINDS = (
    "attendance_log",
    "logbook_entry",
    "placement_task",
    "workplace_evidence",
    "supervisor_assessment",
    "placement_incident",
    "employer_feedback",
    "placement_competency",
)
PLACEMENT_ACTIONS = {
    "approve": "APPROVED",
    "activate": "ACTIVE",
    "cancel": "CANCELLED",
    "complete": "COMPLETED",
}


def _text(v, label, n, required=True):
    if v is None or (isinstance(v, str) and not v.strip()):
        if required:
            raise ValidationFailed(f"{label} is required")
        return None
    if (
        not isinstance(v, str)
        or len(v.strip()) > n
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in v)
    ):
        raise ValidationFailed(
            f"{label}: plain text, at most {n} characters, no control characters"
        )
    return v.strip()


def _date(v, label):
    try:
        if not isinstance(v, str):
            raise ValueError
        return dt.date.fromisoformat(v).isoformat()
    except ValueError:
        raise ValidationFailed(f"{label} must be an ISO date (YYYY-MM-DD)")


class Batch45Service:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ====================================================================================== FE-ACC-02: rename an account
    def update_account(self, actor, company_id, account_id, name):
        """Name only. The code is the account's identity in journals, imports and reports, so it cannot change. A control account
        (receivables / payables) keeps its name because subledgers, statements and reconciliations quote it."""
        self.v.accounting._co(actor, company_id, write=True)
        require(actor, "accounting.post")
        new = _text(name, "name", 100)
        with self.db.tx():
            a = self.db.one(
                "SELECT * FROM accounts WHERE id=? AND company_id=?",
                (account_id, company_id),
            )
            if not a:
                raise NotFound("account")
            if a["control"]:
                raise Conflict(
                    f"{a['code']} is the {a['control']} control account and cannot be renamed"
                )
            if new == a["name"]:
                raise ValidationFailed("the name is unchanged")
            if self.db.one(
                "SELECT 1 x FROM accounts WHERE company_id=? AND lower(name)=lower(?) AND id!=?",
                (company_id, new, account_id),
            ):
                raise Conflict("another account already has that name")
            self.db.run("UPDATE accounts SET name=? WHERE id=?", (new, account_id))
            record(
                self.db,
                actor,
                "account.rename",
                "account",
                account_id,
                {"code": a["code"], "before": a["name"], "after": new},
            )
        return {"id": account_id, "code": a["code"], "name": new}

    # ====================================================================================== FE-ACC-04: period lock stage
    def _period(self, company_id, period_id):
        p = self.db.one(
            "SELECT * FROM periods WHERE id=? AND company_id=?", (period_id, company_id)
        )
        if not p:
            raise NotFound("period")
        return p

    def lock_period(self, actor, company_id, period_id, reason=None):
        """CLOSED -> LOCKED. A locked period cannot be reopened by `reopen`; the status column stays CLOSED so posting is refused as before."""
        self.v.accounting._co(actor, company_id, write=True)
        require(actor, "accounting.manage")
        if actor.kind != "human":
            raise Forbidden("only a person can lock a period")
        with self.db.tx():
            p = self._period(company_id, period_id)
            if p["status"] != "CLOSED":
                raise Conflict("close the period before locking it")
            if self.db.one(
                "SELECT 1 x FROM period_locks WHERE period_id=?", (period_id,)
            ):
                raise Conflict("period is already locked")
            ts = now()
            self.db.run(
                "INSERT INTO period_locks(period_id,institution_id,company_id,locked_by,locked_at,reason) VALUES (?,?,?,?,?,?)",
                (
                    period_id,
                    actor.institution_id,
                    company_id,
                    actor.user_id,
                    ts,
                    _text(reason, "reason", 300, False),
                ),
            )
            self.db.insert(
                "period_lock_log",
                institution_id=actor.institution_id,
                company_id=company_id,
                period_id=period_id,
                action="LOCK",
                by_user=actor.user_id,
                reason=_text(reason, "reason", 300, False),
                at=ts,
            )
            record(
                self.db, actor, "period.lock", "period", period_id, {"name": p["name"]}
            )
        return {"id": period_id, "stage": "LOCKED"}

    def lock_periods_through(self, actor, company_id, through_date):
        """Locks every CLOSED, unlocked period that ends on or before the date (the usual step after a year-end)."""
        d = _date(through_date, "through_date")
        self.v.accounting._co(actor, company_id, write=True)
        require(actor, "accounting.manage")
        with self.db.tx():
            rows = self.db.all(
                "SELECT p.id FROM periods p WHERE p.company_id=? AND p.status='CLOSED' AND p.end_date<=? "
                "AND NOT EXISTS (SELECT 1 FROM period_locks l WHERE l.period_id=p.id) ORDER BY p.start_date",
                (company_id, d),
            )
            for r in rows:
                self.lock_period(actor, company_id, r["id"], f"locked through {d}")
        return {"locked": [r["id"] for r in rows], "through_date": d}

    def unlock_period(self, actor, company_id, period_id, reason):
        """LOCKED -> CLOSED. Needs the higher `accounting.unlock` permission and a reason; the period stays closed until someone reopens it."""
        self.v.accounting._co(actor, company_id, write=True)
        require(actor, "accounting.unlock")
        if actor.kind != "human":
            raise Forbidden("only a person can unlock a period")
        why = _text(reason, "reason", 300)
        with self.db.tx():
            p = self._period(company_id, period_id)
            if not self.db.run(
                "DELETE FROM period_locks WHERE period_id=?", (period_id,)
            ).rowcount:
                raise Conflict("period is not locked")
            self.db.insert(
                "period_lock_log",
                institution_id=actor.institution_id,
                company_id=company_id,
                period_id=period_id,
                action="UNLOCK",
                by_user=actor.user_id,
                reason=why,
                at=now(),
            )
            record(
                self.db,
                actor,
                "period.unlock",
                "period",
                period_id,
                {"name": p["name"], "reason": why},
            )
        return {"id": period_id, "stage": "CLOSED"}

    def period_lock_history(self, actor, company_id, period_id=None):
        self.v.accounting._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM period_lock_log WHERE company_id=?"
            + (" AND period_id=?" if period_id else "")
            + " ORDER BY at, id",
            (company_id,) + ((period_id,) if period_id else ()),
        )

    # ====================================================================================== FE-ADM-01: change a user's role
    def change_user_role(self, actor, user_id, role, reason):
        require(actor, "user.manage")
        require(actor, "role.manage")
        why = _text(reason, "reason", 300)
        if role not in ROLES:
            raise ValidationFailed("unknown role")
        if role == "platform_admin":
            raise Forbidden("platform administrators are not made here")
        if user_id == actor.user_id:
            raise Forbidden("you cannot change your own role")
        with self.db.tx():
            if actor.role == "platform_admin":
                u = self.db.one("SELECT * FROM users WHERE id=?", (user_id,))
            else:
                u = self.db.one(
                    "SELECT * FROM users WHERE id=? AND institution_id=?",
                    (user_id, require_institution(actor)),
                )
            if not u:
                raise NotFound("user")
            if u["role"] == "platform_admin":
                raise Forbidden("platform administrators are not changed here")
            if u["role"] == role:
                raise ValidationFailed("the user already has that role")
            if role == "institution_admin" and actor.role != "platform_admin":
                raise Forbidden(
                    "only a platform administrator can make an institution administrator"
                )
            if u["role"] == "institution_admin":
                others = self.db.one(
                    "SELECT COUNT(*) n FROM users WHERE institution_id=? AND role='institution_admin' AND active=1 AND id!=?",
                    (u["institution_id"], user_id),
                )["n"]
                if not others:
                    raise Conflict(
                        "this is the last active institution administrator; make another one first"
                    )
            self.db.run("UPDATE users SET role=? WHERE id=?", (role, user_id))
            n = self.v.platform._revoke_all(user_id, actor.user_id, "role change")
            record(
                self.db,
                actor,
                "user.role_change",
                "user",
                user_id,
                {
                    "before": u["role"],
                    "after": role,
                    "reason": why,
                    "sessions_revoked": n,
                },
                institution_id=u["institution_id"],
            )
        return {
            "id": user_id,
            "role": role,
            "previous_role": u["role"],
            "sessions_revoked": n,
        }

    # ====================================================================================== FE-CO-04: departments and positions
    def _referenced(self, table, row_id):
        """Rows in any table whose foreign key points at this row: {table: count}. Works for tables added in later batches."""
        out = {}
        for t in self.db.all(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        ):
            for fk in self.db.all(f"PRAGMA foreign_key_list({t['name']})"):
                if fk["table"] == table:
                    n = self.db.one(
                        f"SELECT COUNT(*) n FROM {t['name']} WHERE {fk['from']}=?",
                        (row_id,),
                    )["n"]
                    if n:
                        out[t["name"]] = out.get(t["name"], 0) + n
        return out

    @staticmethod
    def _in_use(what, used):
        return Conflict(
            f"{what} is still used by "
            + ", ".join(f"{n} in {t}" for t, n in sorted(used.items()))
            + "; move or remove those first"
        )

    def update_department(
        self, actor, company_id, department_id, name=UNSET, parent_id=UNSET
    ):
        self.v.company._company(actor, company_id, write=True)
        if name is UNSET and parent_id is UNSET:
            raise ValidationFailed("nothing to update")
        with self.db.tx():
            d = self.db.one(
                "SELECT * FROM departments WHERE id=? AND company_id=?",
                (department_id, company_id),
            )
            if not d:
                raise NotFound("department")
            fields = {}
            if name is not UNSET:
                nm = _text(name, "name", 100)
                if self.db.one(
                    "SELECT 1 x FROM departments WHERE company_id=? AND name=? AND id!=?",
                    (company_id, nm, department_id),
                ):
                    raise Conflict("department already exists")
                fields["name"] = nm
            if parent_id is not UNSET:
                if parent_id is not None:
                    if parent_id == department_id:
                        raise ValidationFailed("a department cannot be its own parent")
                    if not self.db.one(
                        "SELECT 1 x FROM departments WHERE id=? AND company_id=?",
                        (parent_id, company_id),
                    ):
                        raise NotFound("parent department")
                    seen, cur = set(), parent_id
                    while cur:
                        if cur == department_id:
                            raise Conflict(
                                "that move would put the department under itself"
                            )
                        if cur in seen:
                            break
                        seen.add(cur)
                        cur = (
                            self.db.one(
                                "SELECT parent_id FROM departments WHERE id=?", (cur,)
                            )
                            or {}
                        ).get("parent_id")
                fields["parent_id"] = parent_id
            fields = {k: x for k, x in fields.items() if d[k] != x}
            if not fields:
                raise ValidationFailed("nothing changed")
            self.db.run(
                "UPDATE departments SET "
                + ",".join(f"{k}=?" for k in fields)
                + " WHERE id=?",
                (*fields.values(), department_id),
            )
            record(
                self.db,
                actor,
                "department.update",
                "department",
                department_id,
                {"before": {k: d[k] for k in fields}, "after": fields},
            )
        return {
            "id": department_id,
            **{k: (fields[k] if k in fields else d[k]) for k in ("name", "parent_id")},
        }

    def delete_department(self, actor, company_id, department_id):
        self.v.company._company(actor, company_id, write=True)
        with self.db.tx():
            d = self.db.one(
                "SELECT * FROM departments WHERE id=? AND company_id=?",
                (department_id, company_id),
            )
            if not d:
                raise NotFound("department")
            used = self._referenced("departments", department_id)
            if used:
                raise self._in_use("the department", used)
            self.db.run("DELETE FROM departments WHERE id=?", (department_id,))
            record(
                self.db,
                actor,
                "department.delete",
                "department",
                department_id,
                {"name": d["name"]},
            )
        return {"id": department_id, "deleted": True}

    def update_position(
        self,
        actor,
        company_id,
        position_id,
        title=UNSET,
        department_id=UNSET,
        reports_to=UNSET,
    ):
        self.v.company._company(actor, company_id, write=True)
        if title is UNSET and department_id is UNSET and reports_to is UNSET:
            raise ValidationFailed("nothing to update")
        with self.db.tx():
            p = self.db.one(
                "SELECT * FROM positions WHERE id=? AND company_id=?",
                (position_id, company_id),
            )
            if not p:
                raise NotFound("position")
            fields = {}
            if title is not UNSET:
                fields["title"] = _text(title, "title", 100)
            if department_id is not UNSET:
                if not department_id or not self.db.one(
                    "SELECT 1 x FROM departments WHERE id=? AND company_id=?",
                    (department_id, company_id),
                ):
                    raise NotFound("department")
                if department_id != p["department_id"] and self.db.one(
                    "SELECT 1 x FROM employees WHERE position_id=?", (position_id,)
                ):
                    raise Conflict(
                        "employees hold this position; move them before moving the position to another department"
                    )
                fields["department_id"] = department_id
            if reports_to is not UNSET:
                if reports_to is not None:
                    if reports_to == position_id:
                        raise ValidationFailed("a position cannot report to itself")
                    if not self.db.one(
                        "SELECT 1 x FROM positions WHERE id=? AND company_id=?",
                        (reports_to, company_id),
                    ):
                        raise NotFound("reporting position")
                    seen, cur = set(), reports_to
                    while cur:
                        if cur == position_id:
                            raise Conflict("that would make the reporting line a loop")
                        if cur in seen:
                            break
                        seen.add(cur)
                        cur = (
                            self.db.one(
                                "SELECT reports_to FROM positions WHERE id=?", (cur,)
                            )
                            or {}
                        ).get("reports_to")
                fields["reports_to"] = reports_to
            fields = {k: x for k, x in fields.items() if p[k] != x}
            if not fields:
                raise ValidationFailed("nothing changed")
            self.db.run(
                "UPDATE positions SET "
                + ",".join(f"{k}=?" for k in fields)
                + " WHERE id=?",
                (*fields.values(), position_id),
            )
            record(
                self.db,
                actor,
                "position.update",
                "position",
                position_id,
                {"before": {k: p[k] for k in fields}, "after": fields},
            )
        return {
            "id": position_id,
            **{
                k: (fields[k] if k in fields else p[k])
                for k in ("title", "department_id", "reports_to")
            },
        }

    def delete_position(self, actor, company_id, position_id):
        self.v.company._company(actor, company_id, write=True)
        with self.db.tx():
            p = self.db.one(
                "SELECT * FROM positions WHERE id=? AND company_id=?",
                (position_id, company_id),
            )
            if not p:
                raise NotFound("position")
            used = self._referenced("positions", position_id)
            if used:
                raise self._in_use("the position", used)
            self.db.run("DELETE FROM positions WHERE id=?", (position_id,))
            record(
                self.db,
                actor,
                "position.delete",
                "position",
                position_id,
                {"title": p["title"]},
            )
        return {"id": position_id, "deleted": True}

    # ====================================================================================== FE-AI-02 / FE-AI-04
    def flag_ai_turn(self, actor, turn_id, reason):
        """A person marks an AI answer they were shown as wrong or unsafe. It joins the human review queue (source USER_FLAG);
        the answer stays visible to the person unless a reviewer rejects it."""
        inst = self.v.ai._human(actor)
        why = _text(reason, "reason", 500)
        t = self.db.one(
            "SELECT id,conversation_id FROM ai_turns WHERE id=? AND institution_id=? AND speaker='ai'",
            (turn_id, inst),
        )
        if not t:
            raise NotFound("turn")
        self.v.ai._conv(actor, t["conversation_id"])
        with self.db.tx():
            if self.db.one(
                "SELECT 1 x FROM ai_reviews WHERE turn_id=? AND flagged_by=? AND status='PENDING'",
                (turn_id, actor.user_id),
            ):
                raise Conflict(
                    "you have already flagged this answer; it is waiting for review"
                )
            rid = self.db.insert(
                "ai_reviews",
                institution_id=inst,
                turn_id=turn_id,
                reason="USER_FLAG: " + why,
                status="PENDING",
                created_at=now(),
                source="USER_FLAG",
                flagged_by=actor.user_id,
            )
            record(self.db, actor, "ai.flag", "ai_turn", turn_id, {"review_id": rid})
        return {"review_id": rid, "status": "PENDING"}

    def ai_status(self, actor):
        inst = require_institution(actor)
        return {"enabled": self.v.settings.ai_enabled(inst)}

    def set_ai_enabled(self, actor, enabled, reason=None):
        """AI060 as its own switch (administrators). Switching off needs a reason; every call is checked per request by the AI service."""
        if not isinstance(enabled, bool):
            raise ValidationFailed("enabled must be true or false")
        why = _text(reason, "reason", 300, required=not enabled)
        with self.db.tx():
            self.v.settings.set_config(actor, "ai", "enabled", enabled)
            record(
                self.db,
                actor,
                "ai.kill_switch",
                "institution",
                actor.institution_id,
                {"enabled": enabled, "reason": why},
            )
        return {"enabled": enabled}

    # ====================================================================================== FE-ACC-13: reviewer sign-off
    def signoff_statements(
        self, actor, company_id, from_date, to_date, decision, note=None
    ):
        """A reviewer (not the preparer) records APPROVED or CHANGES_REQUESTED against a snapshot of the automatic statement checks."""
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        if f > t:
            raise ValidationFailed("from_date must not be after to_date")
        if decision not in ("APPROVED", "CHANGES_REQUESTED"):
            raise ValidationFailed("decision must be APPROVED or CHANGES_REQUESTED")
        if actor.kind != "human" or not (
            actor.can("accounting.manage") or actor.can("assessment.decide")
        ):
            raise Forbidden(
                "only a reviewing person (trainer, assessor or administrator) can sign statements off"
            )
        co = self.v.company._company(actor, company_id)
        if co["owner_id"] == actor.user_id or self.v.company.is_member(
            company_id, actor.user_id
        ):
            raise Forbidden(
                "segregation of duties: the preparer of the company's books cannot review them"
            )
        n = _text(note, "note", 1000, required=decision == "CHANGES_REQUESTED")
        res = self.v.enterprise.run_fs_review_checks(actor, company_id, f, t)
        if decision == "APPROVED" and not res["all_ok"]:
            raise Conflict(
                "the automatic checks do not all pass; request changes instead, or fix the books first"
            )
        with self.db.tx():
            sid = self.db.insert(
                "statement_signoffs",
                institution_id=actor.institution_id,
                company_id=company_id,
                from_date=f,
                to_date=t,
                decision=decision,
                note=n,
                checks=dumps(res["checks"]),
                all_ok=1 if res["all_ok"] else 0,
                reviewer_id=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "statements.signoff",
                "company",
                company_id,
                {"id": sid, "decision": decision, "from": f, "to": t},
            )
        return {
            "id": sid,
            "decision": decision,
            "all_ok": res["all_ok"],
            "checks": res["checks"],
        }

    def list_signoffs(self, actor, company_id, to_date=None):
        self.v.company._company(actor, company_id)
        rows = self.db.all(
            "SELECT id,from_date,to_date,decision,note,checks,all_ok,reviewer_id,created_at FROM statement_signoffs WHERE company_id=?"
            + (" AND to_date=?" if to_date else "")
            + " ORDER BY created_at DESC, id",
            (company_id,) + ((to_date,) if to_date else ()),
        )
        for r in rows:
            r["checks"], r["all_ok"] = loads(r["checks"]), bool(r["all_ok"])
        return rows

    # ====================================================================================== FE-ADM-06: rotate an API key
    def rotate_api_key(self, actor, key_id):
        """New secret with the same name, scopes and remaining lifetime; the old key is revoked in the same transaction. The secret is shown once."""
        inst = self.v.settings._admin(actor)
        k = self.db.one(
            "SELECT * FROM api_keys WHERE id=? AND institution_id=?", (key_id, inst)
        )
        if not k:
            raise NotFound("api key")
        if k["revoked_at"]:
            raise Conflict("the key is already revoked")
        days = None
        if k["expires_at"]:
            left = dt.datetime.fromisoformat(k["expires_at"]) - dt.datetime.now(
                dt.timezone.utc
            )
            if left.total_seconds() <= 0:
                raise Conflict("the key has expired; create a new one")
            days = max(1, math.ceil(left.total_seconds() / 86400))
        with self.db.tx():
            new = self.v.settings.create_api_key(
                actor, k["name"], loads(k["scopes"]), days
            )
            self.v.settings.revoke_api_key(actor, key_id)
            record(
                self.db,
                actor,
                "api_key.rotate",
                "api_key",
                key_id,
                {"replaced_by": new["id"]},
            )
        return {**new, "replaced": key_id}

    # ====================================================================================== FE-LRN-02: shelf note only
    def shelf_note(self, actor, item_id, note):
        inst = require_institution(actor)
        if actor.role != "student":
            raise Forbidden("the shelf is a student's")
        n = _text(note, "note", 300, False)
        with self.db.tx():
            if not self.db.run(
                "UPDATE library_shelf SET note=? WHERE student_id=? AND item_id=? AND institution_id=?",
                (n, actor.user_id, item_id, inst),
            ).rowcount:
                raise NotFound("shelf entry")
        return {"item_id": item_id, "note": n}


class AttachmentPortal:
    """FE-ATT-01 / FE-ATT-02. The register engine already knows who may create and move each record (students their own, an employer
    supervisor only the placements they supervise, staff everything); this class gives those rules named operations and adds the supervisor's
    inbox, placement completion (which the register guards) and a login for a supervisor record."""

    def __init__(self, v):
        self.v, self.db = v, v.db

    @property
    def reg(self):
        return self.v.registers

    # ---- placements --------------------------------------------------------------------------------------------------------------------
    def create_placement(self, actor, data):
        return {"id": self.reg.create(actor, "placement", data)}

    def placement_action(self, actor, placement_id, action, reason=None):
        if action not in PLACEMENT_ACTIONS:
            raise ValidationFailed(
                "action must be one of " + ", ".join(PLACEMENT_ACTIONS)
            )
        to = PLACEMENT_ACTIONS[action]
        self.reg._load(require_institution(actor), placement_id, "placement")
        if to == "COMPLETED":
            # the register guards COMPLETED behind a dedicated operation: this is it. Staff only; the register's own completion rules still run.
            if actor.kind != "human" or actor.role not in STAFF:
                raise Forbidden("only staff complete a placement")
            self.reg._visible(actor, placement_id, "placement")
            return self.reg.transition(
                actor, placement_id, "COMPLETED", reason, _internal=True
            )
        return self.reg.transition(actor, placement_id, to, reason)

    # ---- records on a placement -------------------------------------------------------------------------------------------------------
    def add_record(self, actor, placement_id, kind, data):
        if kind not in PLACEMENT_KINDS:
            raise ValidationFailed("kind must be one of " + ", ".join(PLACEMENT_KINDS))
        if not isinstance(data, dict):
            raise ValidationFailed("data must be an object")
        self.reg._visible(actor, placement_id, "placement")
        return {"id": self.reg.create(actor, kind, {**data, "placement": placement_id})}

    def record_action(self, actor, record_id, to_status, reason=None, expect_kind=None):
        r = self.reg._visible(actor, record_id)
        if r["kind"] not in PLACEMENT_KINDS or (
            expect_kind and r["kind"] != expect_kind
        ):
            raise NotFound("record")
        return self.reg.transition(actor, record_id, to_status, reason)

    # ---- employer side ---------------------------------------------------------------------------------------------------------------
    def inbox(self, actor):
        """What waits for this supervisor: placements they supervise and every record they may move forward. Staff see all of it."""
        if actor.role != "employer_supervisor" and actor.role not in STAFF:
            raise Forbidden("this is the employer supervisor's inbox")
        placements = self.reg.list(actor, "placement")
        pending = []
        for kind in PLACEMENT_KINDS:
            spec = INST_KINDS[kind]
            moves = tuple(spec.get("supervisor_transitions", ()))
            if not moves:
                continue
            for r in self.reg.list(actor, kind):
                to = [m for m in moves if m in spec["flow"].get(r["status"], ())]
                if to:
                    pending.append(
                        {
                            "id": r["id"],
                            "kind": kind,
                            "status": r["status"],
                            "placement": r["data"].get("placement"),
                            "date": r["data"].get("date"),
                            "can_move_to": to,
                        }
                    )
        return {"placements": placements, "pending": pending}

    def summary(self, actor, placement_id):
        p = self.reg._visible(actor, placement_id, "placement")
        w = {"placement": placement_id}
        att = self.reg.list(actor, "attendance_log", None, w)
        logs = self.reg.list(actor, "logbook_entry", None, w)
        tasks = self.reg.list(actor, "placement_task", None, w)
        inc = self.reg.list(actor, "placement_incident", None, w)

        def count(rows):
            out = {}
            for r in rows:
                out[r["status"]] = out.get(r["status"], 0) + 1
            return out

        return {
            "placement": p,
            "hours_logged": sum(r["data"]["hours"] for r in att),
            "hours_verified": sum(
                r["data"]["hours"] for r in att if r["status"] == "VERIFIED"
            ),
            "logbook": count(logs),
            "tasks": count(tasks),
            "incidents": count(inc),
            "assessment_submitted": bool(
                self.reg.list(actor, "supervisor_assessment", None, w)
            ),
            "feedback_submitted": bool(
                self.reg.list(actor, "employer_feedback", None, w)
            ),
        }

    def provision_supervisor_account(self, actor, supervisor_record_id, password):
        """Creates the sign-in for a registered supervisor (role employer_supervisor) and links it to the supervisor record, so the
        register engine scopes them to the placements that name them."""
        require(actor, "user.manage")
        inst = require_institution(actor)
        rec = self.reg._load(inst, supervisor_record_id, "supervisor")
        d = rec["data"]
        if d.get("user"):
            raise Conflict("this supervisor already has an account")
        with self.db.tx():
            uid = self.v.platform.create_user(
                actor, d["email"], d["name"], password, "employer_supervisor"
            )
            self.reg.update(
                actor, supervisor_record_id, {"user": uid}, "account provisioned"
            )
        return {"user_id": uid, "supervisor": supervisor_record_id}
