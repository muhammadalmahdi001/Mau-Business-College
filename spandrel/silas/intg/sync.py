"""INTG004 Institutional User Sync, INTG005 Student Profile Sync, INTG006 Trainer Profile Sync, INTG007 Staff Profile Sync, INTG008 Role Sync.

``SyncBase`` is the engine every sync uses.  A run pulls one list from a connector (incrementally from a stored cursor, or in full), normalises each record to the current API shape, compares its
checksum with what was last applied, and classifies it: created, updated, unchanged, skipped, blocked or error.  A **dry run** does the same without writing, so the registrar can see the effect
first.  Safety rules built into the engine:

* one run per sync at a time; a stuck run older than 30 minutes no longer blocks
* a bad record is reported and skipped - it never stops the run
* the cursor only advances after a clean apply run
* a full run that would deactivate more than 10% of linked records (or more than 5), or any when the portal's list is empty, is refused unless ``confirm_large`` is passed, so an empty or truncated portal answer cannot wipe accounts
* people are never deleted: records that vanish are deactivated or archived, and can come back
* the portal can never grant ``admin`` by sync; roles above ``intg.role_sync_max_role`` are blocked and logged
"""
from __future__ import annotations

import re
from collections import Counter

from ..core.db import now
from ..core.security import ROLES, PortalSSO, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ServiceUnavailable, SilasError, ValidationError
from .common import checksum, norm_code, pick, to_ts

SYSTEM = lambda tenant: Principal(user_id="system:intg", tenant_id=tenant, role="admin", display_name="Integration")
INACTIVE_WORDS = {"inactive", "disabled", "left", "withdrawn", "terminated", "resigned", "expelled", "deleted", "archived"}


class SyncBase:
    kind = "base"
    connector_kind = "portal"
    endpoint = "users"
    item_kind = "user"
    link_kind = "user"

    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    # ---------------------------------------------------------------- hooks
    def ident(self, raw: dict) -> str:
        return str(pick(raw, "id", "user_id", "userid", "external_id", default=""))

    def process(self, p: Principal, conn, raw: dict, dry_run: bool) -> tuple[str, dict]:
        raise NotImplementedError

    def finish(self, p: Principal, conn, seen: set, dry_run: bool, full: bool, counts: Counter, confirm_large: bool) -> dict:
        return {}

    # ---------------------------------------------------------------- links (what was last applied)
    def link(self, tenant_id: str, system: str, external_id: str) -> dict | None:
        return self.db.one("SELECT * FROM intg_links WHERE tenant_id=? AND system=? AND kind=? AND external_id=?", [tenant_id, system, self.link_kind, external_id])

    def save_link(self, tenant_id: str, system: str, external_id: str, local_id: str | None, cs: str, status: str = "linked") -> None:
        data = {"local_id": local_id, "checksum": cs, "last_synced_at": now(), "status": status}
        if self.link(tenant_id, system, external_id):
            self.db.update("intg_links", data, "tenant_id=? AND system=? AND kind=? AND external_id=?", [tenant_id, system, self.link_kind, external_id])
        else:
            self.db.insert("intg_links", {"tenant_id": tenant_id, "system": system, "kind": self.link_kind, "external_id": external_id, **data})

    # ---------------------------------------------------------------- run bookkeeping
    def _cursor(self, tenant_id: str) -> str | None:
        r = self.db.one("SELECT cursor FROM intg_cursors WHERE tenant_id=? AND sync_kind=?", [tenant_id, self.kind])
        return r["cursor"] if r else None

    def _set_cursor(self, tenant_id: str, cursor: str) -> None:
        if self.db.one("SELECT 1 FROM intg_cursors WHERE tenant_id=? AND sync_kind=?", [tenant_id, self.kind]):
            self.db.update("intg_cursors", {"cursor": cursor, "updated_at": now()}, "tenant_id=? AND sync_kind=?", [tenant_id, self.kind])
        else:
            self.db.insert("intg_cursors", {"tenant_id": tenant_id, "sync_kind": self.kind, "cursor": cursor, "updated_at": now()})

    def reset_cursor(self, tenant_id: str) -> dict:
        return {"reset": bool(self.db.execute("DELETE FROM intg_cursors WHERE tenant_id=? AND sync_kind=?", [tenant_id, self.kind])), "sync": self.kind}

    def run(self, p: Principal, *, connector: str | None = None, dry_run: bool = True, full: bool = False, limit: int | None = None, confirm_large: bool = False) -> dict:
        t = p.tenant_id
        busy = self.db.one("SELECT id FROM intg_runs WHERE tenant_id=? AND sync_kind=? AND status='running' AND started_at>?", [t, self.kind, now() - 1800])
        if busy:
            raise Conflict(f"a {self.kind} sync is already running", detail={"run_id": busy["id"]})
        reg = self.hub.registry
        conn = reg.client(t, connector) if connector else reg.by_kind(t, self.connector_kind)
        rid, started = new_id("run"), now()
        cursor_before = None if full else self._cursor(t)
        self.db.insert("intg_runs", {"id": rid, "tenant_id": t, "sync_kind": self.kind, "connector": conn.name, "mode": "dry" if dry_run else "apply", "status": "running", "started_at": started,
                                     "cursor_before": cursor_before, "started_by": p.user_id})
        counts: Counter = Counter()
        errors: list[dict] = []
        sample: list[dict] = []
        seen: set = set()
        try:
            version = self.hub.versions.negotiate({"Silas-API-Version": conn.opts.get("api_version", "v2")}) if conn.opts.get("api_version") else "v2"
            params = {"updated_since": cursor_before} if cursor_before else {}
            for raw in conn.paginate(self.endpoint, params=params, operation=f"sync.{self.kind}", actor=p.user_id):
                if limit and sum(counts.values()) >= limit:
                    break
                ident = self.ident(raw) if isinstance(raw, dict) else ""
                try:
                    if not isinstance(raw, dict) or not ident:
                        raise ValidationError("record has no id")
                    seen.add(ident)
                    action, detail = self.process(p, conn, self.hub.versions.adapt(version, self.item_kind, raw), dry_run)
                except SilasError as exc:
                    counts["blocked" if isinstance(exc, Forbidden) else "errors"] += 1
                    errors.append({"id": ident or "?", "error": exc.message[:200]})
                    continue
                counts[action] += 1
                if action in ("created", "updated") and len(sample) < 10:
                    sample.append({"id": ident, "action": action, **{k: v for k, v in detail.items() if k in ("changes", "name", "role", "programme", "code", "title")}})
            counts.update(self.finish(p, conn, seen, dry_run, full, counts, confirm_large))
            status = "completed" if not counts["errors"] else "completed_with_errors"
            if not dry_run and status == "completed":
                self._set_cursor(t, time_iso(started - 60))
        except SilasError as exc:
            self.db.update("intg_runs", {"status": "failed", "finished_at": now(), "counts": jdumps(dict(counts)), "errors": jdumps(errors[:50] + [{"id": "-", "error": exc.message[:200]}])}, "id=?", [rid])
            self.hub.audit.record(t, system=conn.name, direction="internal", operation=f"sync.{self.kind}", ok=False, actor=p.user_id, note=f"failed: {exc.message[:120]}")
            raise
        self.db.update("intg_runs", {"status": status, "finished_at": now(), "counts": jdumps(dict(counts)), "errors": jdumps(errors[:50]), "cursor_after": None if dry_run else time_iso(started - 60)}, "id=?", [rid])
        self.hub.audit.record(t, system=conn.name, direction="internal", operation=f"sync.{self.kind}", ok=status == "completed", actor=p.user_id, note=f"{'dry run' if dry_run else 'applied'}: {dict(counts)}")
        if not dry_run:
            self.app.audit.record(f"intg.sync.{self.kind}", actor=p.user_id, tenant_id=t, detail=dict(counts))
        return {"run_id": rid, "sync": self.kind, "mode": "dry" if dry_run else "apply", "status": status, "counts": dict(counts), "errors": errors[:20], "sample": sample, "incremental": bool(cursor_before)}

    def _guard_missing(self, tenant_id: str, system: str, seen: set, counts_name: str, confirm_large: bool) -> list[str]:
        """External ids that were linked before but are absent from a complete list; refuses implausibly large losses."""
        linked = [r["external_id"] for r in self.db.query("SELECT external_id FROM intg_links WHERE tenant_id=? AND system=? AND kind=? AND status='linked'", [tenant_id, system, self.link_kind])]
        missing = [x for x in linked if x not in seen]
        if missing and not confirm_large and (not seen or len(missing) > max(5, len(linked) // 10)):
            raise Conflict(f"the portal's list is missing {len(missing)} of {len(linked)} known {counts_name}; refusing to deactivate them without confirm_large", detail={"missing": len(missing), "known": len(linked)})
        return missing


def time_iso(ts: float) -> str:
    import datetime as dt
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_role(db, tenant_id: str, raw_role) -> tuple[str, str | None]:
    key = str(raw_role or "").strip().lower()
    row = db.one("SELECT silas_role, custom_role FROM intg_role_map WHERE tenant_id=? AND portal_role=? AND enabled=1", [tenant_id, key])
    if row:
        return row["silas_role"], row["custom_role"]
    role = PortalSSO.ROLE_MAP.get(key)
    if not role:
        raise ValidationError(f"portal role '{raw_role}' is not mapped to a SILAS role")
    return role, None


class UserSync(SyncBase):
    kind, endpoint, item_kind, link_kind = "users", "users", "user", "user"

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        role, custom = resolve_role(self.db, t, pick(raw, "role", "type", "user_type"))
        if role == "admin" and not self.app.config.get("intg.sync_allow_admin", t, False):
            raise Forbidden("the portal cannot create administrators by sync")
        email = str(pick(raw, "email", "mail", default="")).strip().lower()
        if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise ValidationError(f"'{email}' is not an email address")
        name = str(pick(raw, "name", "full_name", "display_name", default="")).strip()[:120]
        status = "inactive" if str(pick(raw, "status", "state", default="active")).lower() in INACTIVE_WORDS else "active"
        cs = checksum({"role": role, "email": email, "name": name, "status": status, "custom": custom})
        link, existing = self.link(t, conn.name, ext), self.db.one("SELECT id, status FROM users WHERE tenant_id=? AND external_id=?", [t, ext])
        if link and link["checksum"] == cs and existing:
            return "unchanged", {}
        if dry_run:
            return ("updated" if existing else "created"), {"name": name, "role": role, "changes": ["new person"] if not existing else ["details changed"]}
        user = self.app.users.upsert_external(t, ext, role=role, email=email, display_name=name)
        self.db.execute("UPDATE users SET status=? WHERE id=?", [status, user["id"]])
        if status == "inactive" and getattr(self.app, "sec", None):
            self.app.sec.authn.revoke_user(t, user["id"], actor="system:intg", reason="deactivated by portal sync")
        if custom and getattr(self.app, "sec", None):
            self.hub.sso._grant_custom(t, user["id"], custom)
        self.save_link(t, conn.name, ext, user["id"], cs)
        self.hub.profiles.link_pending(t)
        return ("updated" if existing else "created"), {"name": name, "role": role}

    def finish(self, p, conn, seen, dry_run, full, counts, confirm_large):
        if not full:
            return {}
        missing = self._guard_missing(p.tenant_id, conn.name, seen, "people", confirm_large)
        if not dry_run:
            for ext in missing:
                link = self.link(p.tenant_id, conn.name, ext)
                if link and link["local_id"]:
                    self.db.execute("UPDATE users SET status='inactive' WHERE id=?", [link["local_id"]])
                    if getattr(self.app, "sec", None):
                        self.app.sec.authn.revoke_user(p.tenant_id, link["local_id"], actor="system:intg", reason="absent from portal list")
                self.save_link(p.tenant_id, conn.name, ext, link and link["local_id"], link["checksum"] if link else "", "missing")
        return {"deactivated": len(missing)}


# --------------------------------------------------------------------------- profiles
PROFILE_SPECS = {
    "student": {"endpoint": "students", "required": ("admission_no",), "fields": ("admission_no", "programme", "level", "intake", "term", "year", "status", "campus", "study_mode", "student_type", "department", "completed_units"),
                "status": ("active", "deferred", "graduated", "withdrawn", "suspended", "alumni", "dormant")},
    "trainer": {"endpoint": "trainers", "required": ("staff_no",), "fields": ("staff_no", "department", "units", "qualifications", "office", "campus", "status", "employment"), "status": ("active", "on_leave", "left", "suspended")},
    "staff": {"endpoint": "staff", "required": ("staff_no",), "fields": ("staff_no", "department", "job_title", "office", "campus", "supervisor", "status", "employment"), "status": ("active", "on_leave", "left", "suspended")},
}
PROFILE_ALIASES = {"admission_no": ("admission_no", "admission_number", "reg_no", "registration_number", "student_no"), "staff_no": ("staff_no", "staff_number", "employee_no", "payroll_no", "tsc_no"),
                   "programme": ("programme", "program", "course_of_study", "programme_code"), "term": ("term", "semester", "trimester"), "department": ("department", "dept", "faculty", "school"),
                   "job_title": ("job_title", "title", "designation", "position"), "study_mode": ("study_mode", "mode", "mode_of_study"), "status": ("status", "state", "enrolment_status")}
DROPPED = ("national_id", "id_number", "id_no", "phone", "mobile", "dob", "date_of_birth", "address", "kra_pin", "nhif", "nssf", "bank", "salary", "religion", "tribe", "next_of_kin", "disability", "medical")


class ProfileSync(SyncBase):
    """One class serves INTG005 (student), INTG006 (trainer) and INTG007 (staff); only the specification differs."""

    def __init__(self, app, hub, profile_kind: str):
        super().__init__(app, hub)
        self.pkind, self.spec = profile_kind, PROFILE_SPECS[profile_kind]
        self.kind, self.endpoint, self.item_kind, self.link_kind = f"{profile_kind}_profiles", self.spec["endpoint"], profile_kind, f"profile_{profile_kind}"

    def normalise(self, raw: dict) -> tuple[dict, list[str]]:
        data: dict = {}
        for f in self.spec["fields"]:
            v = pick(raw, *PROFILE_ALIASES.get(f, (f,)))
            if v is not None:
                data[f] = v
        dropped = sorted(k for k in raw if k.lower() in DROPPED)
        for f in self.spec["required"]:
            if not data.get(f):
                raise ValidationError(f"{self.pkind} record is missing '{f}'")
        status = str(data.get("status", "active")).lower().replace("-", "_").replace(" ", "_")
        if status not in self.spec["status"]:
            raise ValidationError(f"status '{status}' is not one of {list(self.spec['status'])}")
        data["status"] = status
        if self.pkind == "student":
            pat = self.app.config.get("sec.admission_number_pattern", self.app.settings.default_tenant, "")
            data["admission_no"] = str(data["admission_no"]).strip().upper()
            if pat and not re.fullmatch(pat.replace(r"\b", ""), data["admission_no"]):
                raise ValidationError(f"admission number '{data['admission_no']}' does not match the college format")
            if data.get("programme"):
                data["programme"] = norm_code(data["programme"])
            if data.get("term") is not None:
                try:
                    data["term"] = int(data["term"])
                except (TypeError, ValueError):
                    raise ValidationError("term must be a whole number") from None
            if data.get("completed_units"):
                data["completed_units"] = sorted({norm_code(c) for c in (data["completed_units"] if isinstance(data["completed_units"], list) else str(data["completed_units"]).split(","))})
        if self.pkind == "trainer" and data.get("units"):
            data["units"] = sorted({norm_code(c) for c in (data["units"] if isinstance(data["units"], list) else str(data["units"]).split(","))})
        for k, v in list(data.items()):
            if isinstance(v, str):
                data[k] = v.strip()[:200]
        return data, dropped

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        data, dropped = self.normalise(raw)
        cs = checksum(data)
        row = self.db.one("SELECT * FROM intg_profiles WHERE tenant_id=? AND kind=? AND external_id=?", [t, self.pkind, ext])
        if row and row["checksum"] == cs:
            return "unchanged", {}
        before = jloads(row["data"], {}) if row else {}
        changes = sorted(k for k in set(before) | set(data) if before.get(k) != data.get(k))
        if dry_run:
            return ("updated" if row else "created"), {"changes": changes[:8], "name": ext, "dropped_fields": dropped}
        user = self.db.one("SELECT id FROM users WHERE tenant_id=? AND external_id=?", [t, ext])
        rec = {"user_id": user["id"] if user else None, "data": jdumps(data), "status": "active" if data["status"] in ("active", "on_leave") else "inactive", "checksum": cs, "synced_at": now(), "updated_at": now()}
        if row:
            self.db.update("intg_profiles", rec, "id=?", [row["id"]])
        else:
            self.db.insert("intg_profiles", {"id": new_id("prf"), "tenant_id": t, "kind": self.pkind, "external_id": ext, **rec})
        self.save_link(t, conn.name, ext, rec["user_id"], cs)
        if self.pkind == "student" and user:
            self.hub.profiles.push_to_ins(t, user["id"], data)
        return ("updated" if row else "created"), {"changes": changes[:8], "name": ext, "dropped_fields": dropped}

    def finish(self, p, conn, seen, dry_run, full, counts, confirm_large):
        if not full:
            return {}
        missing = self._guard_missing(p.tenant_id, conn.name, seen, f"{self.pkind} profiles", confirm_large)
        if not dry_run:
            for ext in missing:
                self.db.execute("UPDATE intg_profiles SET status='archived', updated_at=? WHERE tenant_id=? AND kind=? AND external_id=?", [now(), p.tenant_id, self.pkind, ext])
                self.save_link(p.tenant_id, conn.name, ext, None, "", "missing")
        return {"archived": len(missing)}


class ProfileService:
    """Read side of the profile sync: who is this person according to the portal, and the bridge to the INS declared profile."""

    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    def link_pending(self, tenant_id: str) -> int:
        rows = self.db.query("SELECT p.id, u.id uid FROM intg_profiles p JOIN users u ON u.tenant_id=p.tenant_id AND u.external_id=p.external_id WHERE p.tenant_id=? AND p.user_id IS NULL", [tenant_id])
        for r in rows:
            self.db.update("intg_profiles", {"user_id": r["uid"]}, "id=?", [r["id"]])
            prof = self.db.one("SELECT kind, data FROM intg_profiles WHERE id=?", [r["id"]])
            if prof["kind"] == "student":
                self.push_to_ins(tenant_id, r["uid"], jloads(prof["data"], {}))
        return len(rows)

    def push_to_ins(self, tenant_id: str, user_id: str, data: dict) -> dict:
        """Portal values are authoritative for programme, level, term, intake and completed units; a programme SILAS does not know is left out and reported, not guessed."""
        if not getattr(self.app, "ins", None):
            return {"updated": False}
        sp = self.app.users.principal(user_id)
        want = {"programme": data.get("programme"), "level": data.get("level"), "term": data.get("term"), "intake": data.get("intake"), "completed_units": data.get("completed_units")}
        stype = {"deferred": "deferred", "active": None}.get(data.get("status"))
        if data.get("student_type") in ("new", "continuing", "returning", "transfer", "deferred"):
            stype = data["student_type"]
        if stype:
            want["student_type"] = stype
        want = {k: v for k, v in want.items() if v not in (None, "", [])}
        skipped = []
        for attempt in range(2):
            try:
                self.app.ins.registration.set_profile(sp, want)
                return {"updated": True, "skipped": skipped}
            except (ValidationError, NotFound):
                if "programme" in want and attempt == 0:
                    skipped.append("programme")
                    want.pop("programme")
                    continue
                return {"updated": False, "skipped": skipped}
        return {"updated": False, "skipped": skipped}

    def mine(self, p: Principal) -> dict:
        rows = self.db.query("SELECT kind, external_id, data, status, synced_at FROM intg_profiles WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id])
        return {"profiles": [{**r, "data": jloads(r["data"], {})} for r in rows]}

    def get(self, p: Principal, user_id: str) -> dict:
        if user_id != p.user_id and not p.can("intg.read"):
            raise NotFound("profile not found")
        out = self.db.query("SELECT kind, external_id, data, status, synced_at FROM intg_profiles WHERE tenant_id=? AND user_id=?", [p.tenant_id, user_id])
        if not out:
            raise NotFound("no portal profile is linked to this person")
        return {"profiles": [{**r, "data": jloads(r["data"], {})} for r in out]}

    def search(self, p: Principal, *, kind: str | None = None, q: str | None = None, status: str | None = None, limit: int = 50, offset: int = 0) -> dict:
        sql, params = "FROM intg_profiles WHERE tenant_id=?", [p.tenant_id]
        for col, v in (("kind", kind), ("status", status)):
            if v:
                sql, params = sql + f" AND {col}=?", params + [v]
        if q:
            sql, params = sql + " AND (external_id LIKE ? OR data LIKE ?)", params + [f"%{q}%", f"%{q}%"]
        total = self.db.scalar("SELECT COUNT(*) " + sql, params, default=0)
        rows = self.db.query("SELECT id, kind, external_id, user_id, data, status, synced_at " + sql + " ORDER BY external_id LIMIT ? OFFSET ?", params + [min(limit, 200), offset])
        return {"total": total, "profiles": [{**r, "data": jloads(r["data"], {})} for r in rows]}

    def stats(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT kind, status, COUNT(*) n FROM intg_profiles WHERE tenant_id=? GROUP BY kind, status", [tenant_id])
        unlinked = self.db.scalar("SELECT COUNT(*) FROM intg_profiles WHERE tenant_id=? AND user_id IS NULL AND status='active'", [tenant_id], default=0)
        students = self.db.query("SELECT data FROM intg_profiles WHERE tenant_id=? AND kind='student' AND status='active'", [tenant_id])
        by_prog = Counter(jloads(r["data"], {}).get("programme", "unknown") for r in students)
        return {"by_kind_status": rows, "active_profiles_without_account": unlinked, "students_by_programme": dict(by_prog.most_common(20))}


class RoleSync(SyncBase):
    kind, endpoint, item_kind, link_kind = "roles", "roles", "role", "role"

    def ident(self, raw):
        return str(pick(raw, "user_id", "id", "external_id", default=""))

    def process(self, p, conn, raw, dry_run):
        t, ext = p.tenant_id, self.ident(raw)
        roles = raw.get("roles") if isinstance(raw.get("roles"), list) else [pick(raw, "role", "type")]
        mapped = []
        for r in roles:
            try:
                mapped.append(resolve_role(self.db, t, r))
            except ValidationError:
                continue
        if not mapped:
            raise ValidationError(f"none of the portal roles {roles} map to a SILAS role")
        target, custom = max(mapped, key=lambda x: ROLES.index(x[0]))
        user = self.db.one("SELECT id, role FROM users WHERE tenant_id=? AND external_id=?", [t, ext])
        if not user:
            raise NotFound("person is not in SILAS yet; run the user sync first")
        ceiling = self.app.config.get("intg.role_sync_max_role", t, "registrar")
        if target == "admin" or ROLES.index(target) > ROLES.index(ceiling):
            self._log(t, user["id"], user["role"], target, True, f"role '{target}' is above the role sync ceiling '{ceiling}'", dry_run)
            raise Forbidden(f"role '{target}' cannot be granted by sync")
        if target == user["role"] and not custom:
            return "unchanged", {}
        if user["role"] == "admin" and self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND role='admin' AND status='active'", [t], default=0) <= 1:
            self._log(t, user["id"], user["role"], target, True, "would remove the last administrator", dry_run)
            raise Forbidden("the last administrator cannot be changed by sync")
        if user["role"] == "admin":
            self._log(t, user["id"], user["role"], target, True, "administrators are managed in SILAS, not by sync", dry_run)
            raise Forbidden("administrators are managed in SILAS")
        if dry_run:
            return "updated", {"role": target, "changes": [f"{user['role']} -> {target}"]}
        self.db.execute("UPDATE users SET role=? WHERE id=?", [target, user["id"]])
        if ROLES.index(target) < ROLES.index(user["role"]) and getattr(self.app, "sec", None):
            self.app.sec.authn.revoke_user(t, user["id"], actor="system:intg", reason="role lowered by portal sync")
        if custom and getattr(self.app, "sec", None):
            self.hub.sso._grant_custom(t, user["id"], custom)
        self._log(t, user["id"], user["role"], target, False, "", False)
        return "updated", {"role": target, "changes": [f"{user['role']} -> {target}"]}

    def _log(self, t, uid, before, after, blocked, note, dry_run=False):
        if dry_run:
            return
        self.db.insert("intg_role_changes", {"tenant_id": t, "user_id": uid, "before_role": before, "after_role": after, "source": "portal_sync", "blocked": int(blocked), "note": note[:200], "created_at": now()})

    def changes(self, tenant_id: str, *, blocked: bool | None = None, limit: int = 100) -> list[dict]:
        return self.db.query("SELECT user_id, before_role, after_role, source, blocked, note, created_at FROM intg_role_changes WHERE tenant_id=?" + (" AND blocked=?" if blocked is not None else "") + " ORDER BY id DESC LIMIT ?",
                             [tenant_id] + ([int(blocked)] if blocked is not None else []) + [min(limit, 500)])


class SyncControl:
    """Run history and status across all syncs."""

    def __init__(self, app):
        self.app, self.db = app, app.db

    def runs(self, tenant_id: str, sync: str | None = None, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT * FROM intg_runs WHERE tenant_id=?" + (" AND sync_kind=?" if sync else "") + " ORDER BY started_at DESC LIMIT ?", [tenant_id] + ([sync] if sync else []) + [min(limit, 200)])
        for r in rows:
            r["counts"], r["errors"] = jloads(r["counts"], {}), jloads(r["errors"], [])
        return rows

    def status(self, tenant_id: str) -> list[dict]:
        out = []
        for kind in {r["sync_kind"] for r in self.db.query("SELECT DISTINCT sync_kind FROM intg_runs WHERE tenant_id=?", [tenant_id])}:
            last = self.db.one("SELECT id, mode, status, started_at, finished_at, counts FROM intg_runs WHERE tenant_id=? AND sync_kind=? AND mode='apply' ORDER BY started_at DESC LIMIT 1", [tenant_id, kind])
            cur = self.db.one("SELECT cursor, updated_at FROM intg_cursors WHERE tenant_id=? AND sync_kind=?", [tenant_id, kind])
            out.append({"sync": kind, "last_apply": last and {**last, "counts": jloads(last["counts"], {})}, "cursor": cur and cur["cursor"], "stale": bool(last and now() - last["started_at"] > 2 * 86400)})
        return sorted(out, key=lambda x: x["sync"])
