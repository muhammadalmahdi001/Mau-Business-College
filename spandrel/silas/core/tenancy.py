"""SIL011 Multi-tenant Institutional Architecture - tenants, users and tenant-scoped access guards."""
from __future__ import annotations
import re
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .db import Database, now
from .security import ROLES, Principal
from .util import jdumps, jloads, new_id

_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")


class TenantService:
    def __init__(self, db: Database):
        self.db = db

    def create(self, tenant_id: str, name: str, settings: dict | None = None) -> dict:
        if not _SLUG.match(tenant_id):
            raise ValidationError("tenant id must be a lowercase slug")
        if self.db.one("SELECT id FROM tenants WHERE id=?", [tenant_id]):
            raise Conflict(f"tenant {tenant_id} exists")
        self.db.insert("tenants", {"id": tenant_id, "name": name, "status": "active", "settings": jdumps(settings or {}), "created_at": now()})
        return self.get(tenant_id)

    def ensure(self, tenant_id: str, name: str) -> dict:
        try:
            return self.get(tenant_id)
        except NotFound:
            try:
                return self.create(tenant_id, name)
            except Exception:                       # another service process created it first (parallel start-up on a fresh database)
                return self.get(tenant_id)

    def get(self, tenant_id: str) -> dict:
        r = self.db.one("SELECT * FROM tenants WHERE id=?", [tenant_id])
        if not r:
            raise NotFound(f"tenant {tenant_id} not found")
        r["settings"] = jloads(r["settings"], {})
        return r

    def list(self) -> list[dict]:
        return [dict(r, settings=jloads(r["settings"], {})) for r in self.db.query("SELECT * FROM tenants ORDER BY id")]

    def set_status(self, tenant_id: str, status: str) -> None:
        if status not in ("active", "suspended"):
            raise ValidationError("status must be active|suspended")
        if not self.db.execute("UPDATE tenants SET status=? WHERE id=?", [status, tenant_id]):
            raise NotFound(tenant_id)

    def assert_active(self, tenant_id: str) -> dict:
        t = self.get(tenant_id)
        if t["status"] != "active":
            raise Forbidden(f"tenant {tenant_id} is {t['status']}")
        return t


class UserService:
    def __init__(self, db: Database):
        self.db = db

    def upsert_external(self, tenant_id: str, external_id: str, *, role: str, email: str = "", display_name: str = "") -> dict:
        """Used by portal SSO / INTG user sync: stable local id per (tenant, portal id)."""
        if role not in ROLES:
            raise ValidationError(f"unknown role {role}")
        row = self.db.one("SELECT * FROM users WHERE tenant_id=? AND external_id=?", [tenant_id, external_id])
        if row:
            self.db.update("users", {"role": role, "email": email or row["email"], "display_name": display_name or row["display_name"], "last_seen": now()},
                           "id=?", [row["id"]])
            return self.get(row["id"])
        uid = new_id("usr")
        self.db.insert("users", {"id": uid, "tenant_id": tenant_id, "external_id": external_id, "email": email, "display_name": display_name,
                                 "role": role, "created_at": now(), "last_seen": now()})
        return self.get(uid)

    def get(self, user_id: str) -> dict:
        r = self.db.one("SELECT * FROM users WHERE id=?", [user_id])
        if not r:
            raise NotFound(f"user {user_id} not found")
        r["preferences"] = jloads(r["preferences"], {})
        return r

    def set_preferences(self, user_id: str, prefs: dict) -> dict:
        cur = self.get(user_id)["preferences"]
        cur.update(prefs)
        self.db.execute("UPDATE users SET preferences=? WHERE id=?", [jdumps(cur), user_id])
        return cur

    def deactivate(self, user_id: str) -> None:
        self.db.execute("UPDATE users SET status='disabled' WHERE id=?", [user_id])

    def principal(self, user_id: str) -> Principal:
        u = self.get(user_id)
        if u["status"] != "active":
            raise Forbidden("user disabled")
        return Principal(user_id=u["id"], tenant_id=u["tenant_id"], role=u["role"], email=u["email"] or "", display_name=u["display_name"] or "")

    def list(self, tenant_id: str, role: str | None = None) -> list[dict]:
        return self.db.query("SELECT id,external_id,email,display_name,role,status,last_seen FROM users WHERE tenant_id=?" + (" AND role=?" if role else ""),
                             [tenant_id] + ([role] if role else []))


def assert_same_tenant(principal: Principal, tenant_id: str) -> None:
    """Hard isolation guard: every cross-object access runs through this."""
    if principal.tenant_id != tenant_id:
        raise Forbidden("cross-tenant access denied")
