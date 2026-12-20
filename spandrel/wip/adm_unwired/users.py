"""ADM003 AI User Management, ADM004 AI Role Management, ADM005 AI Permission Management.

An administrator's view of the people who use SILAS, the roles they hold and what each permission allows.  Changes that could lock the institution out or raise someone's reach are guarded:

* nobody changes their own role or status, and the last active administrator cannot be demoted or deactivated
* lowering a role or deactivating a person ends their sessions at once (their tokens stop working)
* a role change can be *previewed*: the permissions gained and lost are listed before anything is applied
* bulk changes accept at most 200 people and support a dry run
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import PERMISSIONS, ROLES, Principal
from ..core.util import jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import bounded

STATUSES = ("active", "inactive", "suspended")
EMAIL_RX = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
SORTS = {"name": "display_name", "role": "role", "last_seen": "last_seen DESC", "created": "created_at DESC", "status": "status"}


def role_permissions(role: str) -> set[str]:
    return {perm for perm, roles in PERMISSIONS.items() if role in roles}


class UserAdmin:
    def __init__(self, app):
        self.app = app
        self.db = app.db

    # ------------------------------------------------------------------ reading
    def list(self, p: Principal, *, q: str | None = None, role: str | None = None, status: str | None = None, sort: str = "name", limit: int = 50, offset: int = 0) -> dict:
        where, params = "tenant_id=?", [p.tenant_id]
        if role:
            where, params = where + " AND role=?", params + [role]
        if status:
            where, params = where + " AND status=?", params + [status]
        if q:
            where += " AND (LOWER(display_name) LIKE ? OR LOWER(email) LIKE ? OR external_id LIKE ?)"
            like = f"%{q.lower()}%"
            params += [like, like, f"%{q}%"]
        order = SORTS.get(sort, "display_name")
        total = self.db.scalar(f"SELECT COUNT(*) FROM users WHERE {where}", params, default=0)
        rows = self.db.query(
            f"SELECT id, external_id, email, display_name, role, status, created_at, last_seen FROM users WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?",
            params + [bounded(limit, 1, 200), max(0, offset)],
        )
        return {"total": total, "users": rows, "limit": limit, "offset": offset}

    def get(self, p: Principal, user_id: str) -> dict:
        row = self.db.one("SELECT id, external_id, email, display_name, role, status, preferences, created_at, last_seen FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id])
        if not row:
            raise NotFound("user not found")
        row["preferences"] = jloads(row["preferences"], {})
        month = now() - 30 * 86400
        access = self.app.sec.rbac.effective(p.tenant_id, user_id) if getattr(self.app, "sec", None) else {"effective": sorted(role_permissions(row["role"]))}
        profiles = self.db.query("SELECT kind, external_id, status, synced_at FROM intg_profiles WHERE tenant_id=? AND user_id=?", [p.tenant_id, user_id]) if "intg_profiles" in self.db.tables() else []
        return {
            **row,
            "access": {"effective": access["effective"], "granted": access.get("granted", []), "denied": access.get("denied", []), "assignments": access.get("assignments", [])},
            "activity_30d": {
                "requests": self.db.scalar("SELECT COUNT(*) FROM usage_meter WHERE tenant_id=? AND user_id=? AND created_at>=?", [p.tenant_id, user_id, month], default=0),
                "conversations": self.db.scalar("SELECT COUNT(*) FROM conversations WHERE tenant_id=? AND user_id=? AND created_at>=?", [p.tenant_id, user_id, month], default=0),
            },
            "open_sessions": self.db.scalar("SELECT COUNT(*) FROM ai_sessions WHERE tenant_id=? AND user_id=? AND state='active' AND expires_at>?", [p.tenant_id, user_id, now()], default=0),
            "portal_profiles": profiles,
            "notes": self.notes(p, user_id),
        }

    def stats(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT role, status, COUNT(*) n FROM users WHERE tenant_id=? GROUP BY role, status", [tenant_id])
        never = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND status='active' AND last_seen IS NULL", [tenant_id], default=0)
        dormant = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND status='active' AND last_seen IS NOT NULL AND last_seen<?", [tenant_id, now() - 90 * 86400], default=0)
        recent = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND created_at>=?", [tenant_id, now() - 7 * 86400], default=0)
        return {"by_role_status": rows, "never_signed_in": never, "dormant_90d": dormant, "created_last_7d": recent,
                "administrators": self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND role='admin' AND status='active'", [tenant_id], default=0)}

    def dormant(self, tenant_id: str, days: int = 90, limit: int = 100) -> list[dict]:
        return self.db.query(
            "SELECT id, display_name, email, role, last_seen FROM users WHERE tenant_id=? AND status='active' AND (last_seen IS NULL OR last_seen<?) ORDER BY last_seen LIMIT ?",
            [tenant_id, now() - days * 86400, limit],
        )

    # ------------------------------------------------------------------ writing
    def create(self, p: Principal, *, email: str, name: str, role: str = "student", external_id: str | None = None) -> dict:
        if role not in ROLES:
            raise ValidationError(f"role must be one of {list(ROLES)}")
        if role == "admin" and p.role != "admin":
            raise Forbidden("only an administrator can create an administrator")
        if not EMAIL_RX.fullmatch((email or "").strip()):
            raise ValidationError("a valid email address is required")
        if not (name or "").strip():
            raise ValidationError("name is required")
        ext = external_id or f"local-{new_id()[:10]}"
        if self.db.one("SELECT 1 FROM users WHERE tenant_id=? AND external_id=?", [p.tenant_id, ext]):
            raise Conflict("a person with that external id already exists")
        user = self.app.users.upsert_external(p.tenant_id, ext, role=role, email=email.strip().lower(), display_name=name.strip()[:120])
        self.app.audit.record("adm.user.create", actor=p.user_id, tenant_id=p.tenant_id, target=user["id"], detail={"role": role})
        return self.get(p, user["id"])

    def _last_admin(self, tenant_id: str, user_id: str) -> bool:
        others = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND role='admin' AND status='active' AND id<>?", [tenant_id, user_id], default=0)
        return others == 0

    def preview_role(self, p: Principal, user_id: str, new_role: str) -> dict:
        if new_role not in ROLES:
            raise ValidationError(f"role must be one of {list(ROLES)}")
        user = self.db.one("SELECT role FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id])
        if not user:
            raise NotFound("user not found")
        before, after = role_permissions(user["role"]), role_permissions(new_role)
        return {"from": user["role"], "to": new_role, "gains": sorted(after - before), "loses": sorted(before - after), "raises_privilege": ROLES.index(new_role) > ROLES.index(user["role"])}

    def update(self, p: Principal, user_id: str, *, name: str | None = None, email: str | None = None, role: str | None = None, status: str | None = None, reason: str = "") -> dict:
        user = self.db.one("SELECT * FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id])
        if not user:
            raise NotFound("user not found")
        changes: dict = {}
        if name is not None:
            if not name.strip():
                raise ValidationError("name cannot be empty")
            changes["display_name"] = name.strip()[:120]
        if email is not None:
            if not EMAIL_RX.fullmatch(email.strip()):
                raise ValidationError("a valid email address is required")
            changes["email"] = email.strip().lower()
        end_sessions = False
        if role is not None and role != user["role"]:
            if role not in ROLES:
                raise ValidationError(f"role must be one of {list(ROLES)}")
            if user_id == p.user_id:
                raise Forbidden("you cannot change your own role")
            if (role == "admin" or user["role"] == "admin") and p.role != "admin":
                raise Forbidden("only an administrator can grant or remove the administrator role")
            if user["role"] == "admin" and self._last_admin(p.tenant_id, user_id):
                raise Conflict("the last administrator cannot be demoted")
            if len((reason or "").strip()) < 5:
                raise ValidationError("a reason is required to change a role")
            changes["role"] = role
            end_sessions = ROLES.index(role) < ROLES.index(user["role"])
        if status is not None and status != user["status"]:
            if status not in STATUSES:
                raise ValidationError(f"status must be one of {list(STATUSES)}")
            if user_id == p.user_id:
                raise Forbidden("you cannot change your own status")
            if status != "active" and user["role"] == "admin" and self._last_admin(p.tenant_id, user_id):
                raise Conflict("the last administrator cannot be deactivated")
            changes["status"] = status
            end_sessions = end_sessions or status != "active"
        if not changes:
            return self.get(p, user_id)
        self.db.update("users", changes, "id=?", [user_id])
        if end_sessions and getattr(self.app, "sec", None):
            self.app.sec.authn.revoke_user(p.tenant_id, user_id, actor=p.user_id, reason=reason or "account change")
        self.app.audit.record("adm.user.update", actor=p.user_id, tenant_id=p.tenant_id, target=user_id, detail={k: v for k, v in changes.items() if k != "email"} | {"reason": reason[:100]})
        return self.get(p, user_id)

    def bulk(self, p: Principal, user_ids: list[str], *, action: str, value: str, reason: str, dry_run: bool = True) -> dict:
        if action not in ("role", "status"):
            raise ValidationError("action must be role or status")
        ids = list(dict.fromkeys(user_ids))
        if not ids or len(ids) > 200:
            raise ValidationError("give between 1 and 200 people")
        results = {"applied": [], "skipped": []}
        for uid in ids:
            try:
                if dry_run:
                    if action == "role":
                        self.preview_role(p, uid, value)
                    results["applied"].append(uid)
                else:
                    self.update(p, uid, **{action: value}, reason=reason)
                    results["applied"].append(uid)
            except (NotFound, Forbidden, Conflict, ValidationError) as exc:
                results["skipped"].append({"user_id": uid, "reason": exc.message})
        if not dry_run:
            self.app.audit.record("adm.user.bulk", actor=p.user_id, tenant_id=p.tenant_id, detail={"action": action, "value": value, "applied": len(results["applied"]), "skipped": len(results["skipped"])})
        return {"dry_run": dry_run, **results}

    def add_note(self, p: Principal, user_id: str, note: str) -> dict:
        if not self.db.one("SELECT 1 FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id]):
            raise NotFound("user not found")
        if not (note or "").strip():
            raise ValidationError("a note cannot be empty")
        nid = new_id("unt")
        self.db.insert("adm_user_notes", {"id": nid, "tenant_id": p.tenant_id, "user_id": user_id, "note": note.strip()[:1000], "author": p.user_id, "created_at": now()})
        return {"id": nid}

    def notes(self, p: Principal, user_id: str) -> list[dict]:
        return self.db.query("SELECT id, note, author, created_at FROM adm_user_notes WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 50", [p.tenant_id, user_id])


class RoleAdmin:
    def __init__(self, app):
        self.app = app
        self.db = app.db

    def roles(self, tenant_id: str) -> dict:
        counts = {r["role"]: r["n"] for r in self.db.query("SELECT role, COUNT(*) n FROM users WHERE tenant_id=? AND status='active' GROUP BY role", [tenant_id])}
        builtin = [{"name": r, "kind": "built-in", "people": counts.get(r, 0), "permissions": len(role_permissions(r))} for r in ROLES]
        custom = []
        if getattr(self.app, "sec", None):
            for role in self.app.sec.rbac.roles(tenant_id):
                holders = self.db.scalar("SELECT COUNT(DISTINCT user_id) FROM sec_assignments WHERE tenant_id=? AND role_name=? AND revoked_at IS NULL", [tenant_id, role["name"]], default=0)
                custom.append({"name": role["name"], "kind": "custom", "base_role": role["base_role"], "people": holders, "permissions": len(role["effective"])})
        return {"roles": builtin + custom}

    def matrix(self) -> dict:
        perms = sorted(PERMISSIONS)
        return {"roles": list(ROLES), "permissions": [{"permission": p, **{r: r in PERMISSIONS[p] for r in ROLES}} for p in perms]}

    def compare(self, a: str, b: str) -> dict:
        for role in (a, b):
            if role not in ROLES:
                raise ValidationError(f"'{role}' is not a built-in role")
        pa, pb = role_permissions(a), role_permissions(b)
        return {"a": a, "b": b, "only_a": sorted(pa - pb), "only_b": sorted(pb - pa), "shared": len(pa & pb)}


HIGH_RISK_PREFIXES = ("sec.admin", "sec.officer", "sec.prompts", "platform.admin", "adm.admin", "intg.admin", "ins.admin", "agt.admin", "models.admin", "knowledge.admin", "privacy")


class PermissionAdmin:
    def __init__(self, app):
        self.app = app
        self.db = app.db

    @staticmethod
    def risk(permission: str) -> str:
        if permission.startswith(HIGH_RISK_PREFIXES) or permission.endswith(".admin"):
            return "high"
        return "elevated" if any(permission.endswith(s) for s in (".approve", ".manage", ".write", ".sync", ".officer")) else "standard"

    def catalogue(self) -> dict:
        items = [{"permission": p, "roles": sorted(PERMISSIONS[p], key=ROLES.index), "area": p.split(".")[0], "risk": self.risk(p)} for p in sorted(PERMISSIONS)]
        areas: dict[str, int] = {}
        for item in items:
            areas[item["area"]] = areas.get(item["area"], 0) + 1
        return {"permissions": items, "by_area": areas, "high_risk": [i["permission"] for i in items if i["risk"] == "high"]}

    def who_can(self, tenant_id: str, permission: str, limit: int = 500) -> dict:
        if permission not in PERMISSIONS:
            raise ValidationError("unknown permission")
        users = self.db.query("SELECT id, display_name, role FROM users WHERE tenant_id=? AND status='active' LIMIT ?", [tenant_id, limit])
        holders = []
        for u in users:
            if getattr(self.app, "sec", None):
                effective = permission in self.app.sec.rbac.effective(tenant_id, u["id"])["effective"]
            else:
                effective = u["role"] in PERMISSIONS[permission]
            if effective:
                holders.append({"user_id": u["id"], "name": u["display_name"], "role": u["role"], "via": "role" if u["role"] in PERMISSIONS[permission] else "grant"})
        return {"permission": permission, "risk": self.risk(permission), "holders": holders, "count": len(holders), "granted_beyond_role": sum(h["via"] == "grant" for h in holders)}

    def high_risk_holders(self, tenant_id: str) -> dict:
        out = {}
        for perm in self.catalogue()["high_risk"]:
            who = self.who_can(tenant_id, perm)
            out[perm] = {"count": who["count"], "people": [h["name"] for h in who["holders"][:10]]}
        return out
