"""SEC002 Role-Based Access Control, SEC003 Permission-Based AI Access.

The platform ships five fixed roles.  This layer lets the institution shape access without touching code:

* custom roles  - a name, a base role it inherits from, extra permissions and permissions taken away
* assignments   - give a person a custom role and/or individual grants or denies, optionally until a date (cover for leave, a project)
* denies always win, then grants, then the base role
* separation of duties - pairs of permissions one person must not hold together (for example approving and importing the same records)
* access review - who holds anything beyond their base role, since when, whether it was used, and what is about to expire

``decorate`` is called by the API framework right after a token is verified: it adds the person's grants to ``principal.scopes`` and their denies to ``principal.denied``.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import PERMISSIONS, ROLES, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError


class AccessControl:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self._cache: dict[str, tuple[float, set, set]] = {}

    # ---------------------------------------------------------------- catalogue
    @staticmethod
    def catalogue() -> dict:
        return {"permissions": {k: sorted(v) for k, v in sorted(PERMISSIONS.items())}, "roles": list(ROLES)}

    @staticmethod
    def _perms(items: list[str] | None, what: str) -> list[str]:
        bad = [x for x in (items or []) if x not in PERMISSIONS]
        if bad:
            raise ValidationError(f"unknown permissions in {what}: {bad}", detail={"known": sorted(PERMISSIONS)[:10]})
        return sorted(set(items or []))

    # ---------------------------------------------------------------- custom roles
    def create_role(self, p: Principal, name: str, base_role: str, *, description: str = "", grants: list[str] | None = None, denies: list[str] | None = None) -> dict:
        if not name or not name.replace("-", "").replace("_", "").isalnum() or name in ROLES:
            raise ValidationError("role name must be letters, digits, - or _ and must not equal a built-in role")
        if base_role not in ROLES:
            raise ValidationError(f"base_role must be one of {list(ROLES)}")
        grants, denies = self._perms(grants, "grants"), self._perms(denies, "denies")
        if set(grants) & set(denies):
            raise ValidationError("a permission cannot be both granted and denied")
        self._escalation_check(p, base_role, grants)
        if self.db.one("SELECT 1 FROM sec_roles WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise Conflict(f"role '{name}' exists")
        t = now()
        self.db.insert("sec_roles", {"id": new_id("rol"), "tenant_id": p.tenant_id, "name": name, "base_role": base_role, "description": description[:300], "grants": jdumps(grants), "denies": jdumps(denies),
                                     "created_by": p.user_id, "created_at": t, "updated_at": t})
        self.app.audit.record("sec.role.create", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"base": base_role, "grants": grants, "denies": denies})
        return self.get_role(p.tenant_id, name)

    def _escalation_check(self, p: Principal, base_role: str, grants: list[str]) -> None:
        """Nobody can hand out more than they hold: grants and the base role must be within the caller's own permissions (admins are unrestricted)."""
        if p.role == "admin":
            return
        for g in grants:
            if not p.can(g):
                raise Forbidden(f"you cannot grant '{g}' because you do not hold it")
        if ROLES.index(base_role) > ROLES.index(p.role):
            raise Forbidden(f"you cannot create a role based on '{base_role}'")

    def get_role(self, tenant_id: str, name: str) -> dict:
        r = self.db.one("SELECT * FROM sec_roles WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not r:
            raise NotFound(f"role '{name}' not found")
        return {**r, "grants": jloads(r["grants"], []), "denies": jloads(r["denies"], []), "effective": sorted(self._role_permissions(r))}

    def roles(self, tenant_id: str) -> list[dict]:
        return [self.get_role(tenant_id, r["name"]) for r in self.db.query("SELECT name FROM sec_roles WHERE tenant_id=? AND status='active' ORDER BY name", [tenant_id])]

    @staticmethod
    def _role_permissions(r: dict) -> set:
        base = {perm for perm, roles in PERMISSIONS.items() if r["base_role"] in roles}
        return (base | set(jloads(r["grants"], []))) - set(jloads(r["denies"], []))

    def update_role(self, p: Principal, name: str, *, grants: list[str] | None = None, denies: list[str] | None = None, description: str | None = None) -> dict:
        cur = self.get_role(p.tenant_id, name)
        g = self._perms(grants, "grants") if grants is not None else cur["grants"]
        d = self._perms(denies, "denies") if denies is not None else cur["denies"]
        if set(g) & set(d):
            raise ValidationError("a permission cannot be both granted and denied")
        self._escalation_check(p, cur["base_role"], g)
        self.db.update("sec_roles", {"grants": jdumps(g), "denies": jdumps(d), "description": cur["description"] if description is None else description[:300], "updated_at": now()}, "id=?", [cur["id"]])
        self._cache.clear()
        self.app.audit.record("sec.role.update", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"grants": g, "denies": d})
        return self.get_role(p.tenant_id, name)

    def retire_role(self, p: Principal, name: str) -> dict:
        cur = self.get_role(p.tenant_id, name)
        n = self.db.scalar("SELECT COUNT(*) FROM sec_assignments WHERE tenant_id=? AND role_name=? AND revoked_at IS NULL", [p.tenant_id, name], default=0)
        if n:
            raise Conflict(f"{n} active assignment(s) still use this role; revoke them first")
        self.db.update("sec_roles", {"status": "retired", "updated_at": now()}, "id=?", [cur["id"]])
        self.app.audit.record("sec.role.retire", actor=p.user_id, tenant_id=p.tenant_id, target=name)
        return {"retired": name}

    # ---------------------------------------------------------------- assignments (SEC003)
    def assign(self, p: Principal, user_id: str, *, role_name: str | None = None, grants: list[str] | None = None, denies: list[str] | None = None, reason: str, expires_at: float | None = None) -> dict:
        u = self.db.one("SELECT id, role FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id])
        if not u:
            raise NotFound("user not found")
        if not (role_name or grants or denies):
            raise ValidationError("give a role, grants or denies")
        if not reason or len(reason.strip()) < 5:
            raise ValidationError("a reason is required (it is shown in access reviews)")
        if expires_at and expires_at <= now():
            raise ValidationError("expires_at must be in the future")
        g, d = self._perms(grants, "grants"), self._perms(denies, "denies")
        risky = self.app.sec.oversight.risky_permissions(g) if hasattr(self.app, "sec") and getattr(self.app, "sec", None) else []
        if risky:
            import hashlib
            self.app.sec.oversight.gate(p, "sec", "role.grant", "role_grant", f"{user_id}:{hashlib.sha256(','.join(risky).encode()).hexdigest()[:12]}", {"permissions": risky}, risk="high", what="granting these powers")
        if role_name:
            role = self.get_role(p.tenant_id, role_name)
            g_all = role["grants"]
            self._escalation_check(p, role["base_role"], g_all)
        self._escalation_check(p, "student", g)
        if user_id == p.user_id and (g or role_name) and p.role != "admin":
            raise Forbidden("you cannot grant yourself access")
        aid = new_id("asg")
        self.db.insert("sec_assignments", {"id": aid, "tenant_id": p.tenant_id, "user_id": user_id, "role_name": role_name, "grants": jdumps(g), "denies": jdumps(d), "reason": reason[:300], "granted_by": p.user_id,
                                           "expires_at": expires_at, "created_at": now()})
        self._cache.pop(user_id, None)
        conflicts = self.sod_conflicts(p.tenant_id, user_id)
        self.app.audit.record("sec.assignment.create", actor=p.user_id, tenant_id=p.tenant_id, target=user_id, detail={"role": role_name, "grants": g, "denies": d, "expires_at": expires_at, "sod_conflicts": len(conflicts)})
        return {"id": aid, "user_id": user_id, "role_name": role_name, "grants": g, "denies": d, "expires_at": expires_at, "separation_of_duties_conflicts": conflicts}

    def revoke_assignment(self, p: Principal, aid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_assignments WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("assignment not found")
        self.db.update("sec_assignments", {"revoked_at": now()}, "id=?", [aid])
        self._cache.pop(r["user_id"], None)
        self.app.audit.record("sec.assignment.revoke", actor=p.user_id, tenant_id=p.tenant_id, target=r["user_id"])
        return {"revoked": aid}

    def assignments(self, tenant_id: str, user_id: str | None = None, *, include_inactive: bool = False) -> list[dict]:
        sql, params = "SELECT * FROM sec_assignments WHERE tenant_id=?", [tenant_id]
        if user_id:
            sql, params = sql + " AND user_id=?", params + [user_id]
        if not include_inactive:
            sql, params = sql + " AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)", params + [now()]
        rows = self.db.query(sql + " ORDER BY created_at DESC LIMIT 500", params)
        for r in rows:
            r["grants"], r["denies"] = jloads(r["grants"], []), jloads(r["denies"], [])
        return rows

    # ---------------------------------------------------------------- evaluation
    def overlay(self, tenant_id: str, user_id: str) -> tuple[set, set]:
        hit = self._cache.get(user_id)
        if hit and hit[0] > now():
            return hit[1], hit[2]
        grants, denies = set(), set()
        for a in self.assignments(tenant_id, user_id):
            grants |= set(a["grants"])
            denies |= set(a["denies"])
            if a["role_name"]:
                try:
                    r = self.get_role(tenant_id, a["role_name"])
                except NotFound:
                    continue
                if r["status"] == "active":
                    grants |= set(r["effective"])
                    denies |= set(r["denies"])
        self._cache[user_id] = (now() + 5.0, grants, denies)
        return grants, denies

    def decorate(self, p: Principal) -> Principal:
        if not p.user_id or p.via == "service_account":
            return p
        grants, denies = self.overlay(p.tenant_id, p.user_id)
        if grants:
            p.scopes |= {g for g in grants if g in PERMISSIONS}
        p.denied |= denies
        return p

    def effective(self, tenant_id: str, user_id: str) -> dict:
        u = self.db.one("SELECT id, role, display_name, email FROM users WHERE id=? AND tenant_id=?", [user_id, tenant_id])
        if not u:
            raise NotFound("user not found")
        base = {perm for perm, roles in PERMISSIONS.items() if u["role"] in roles}
        grants, denies = self.overlay(tenant_id, user_id)
        eff = (base | grants) - denies
        return {"user_id": user_id, "role": u["role"], "base_permissions": sorted(base), "granted": sorted(grants - base), "denied": sorted(denies & (base | grants)), "effective": sorted(eff),
                "assignments": self.assignments(tenant_id, user_id)}

    def explain(self, tenant_id: str, user_id: str, permission: str) -> dict:
        e = self.effective(tenant_id, user_id)
        if permission not in PERMISSIONS:
            raise ValidationError("unknown permission")
        why = ("denied by an assignment" if permission in e["denied"] else "granted by an assignment or custom role" if permission in e["granted"] else
               f"allowed by the built-in role '{e['role']}'" if permission in e["base_permissions"] else f"role '{e['role']}' does not include it")
        return {"permission": permission, "allowed": permission in e["effective"], "because": why, "roles_with_permission": sorted(PERMISSIONS[permission])}

    # ---------------------------------------------------------------- separation of duties
    def add_sod(self, p: Principal, name: str, perm_a: str, perm_b: str, description: str = "") -> dict:
        self._perms([perm_a, perm_b], "perm_a/perm_b")
        if perm_a == perm_b:
            raise ValidationError("the two permissions must differ")
        sid = new_id("sod")
        self.db.insert("sec_sod", {"id": sid, "tenant_id": p.tenant_id, "name": name[:80], "perm_a": perm_a, "perm_b": perm_b, "description": description[:300], "created_at": now()})
        self.app.audit.record("sec.sod.add", actor=p.user_id, tenant_id=p.tenant_id, target=sid, detail={"a": perm_a, "b": perm_b})
        return {"id": sid, "name": name, "perm_a": perm_a, "perm_b": perm_b}

    def sod_rules(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT * FROM sec_sod WHERE tenant_id=? ORDER BY name", [tenant_id])

    def delete_sod(self, p: Principal, sid: str) -> dict:
        if not self.db.execute("DELETE FROM sec_sod WHERE id=? AND tenant_id=?", [sid, p.tenant_id]):
            raise NotFound("rule not found")
        return {"deleted": sid}

    def sod_conflicts(self, tenant_id: str, user_id: str | None = None) -> list[dict]:
        rules = self.sod_rules(tenant_id)
        users = [user_id] if user_id else [r["id"] for r in self.db.query("SELECT id FROM users WHERE tenant_id=? AND status='active'", [tenant_id])]
        out = []
        for uid in users:
            eff = set(self.effective(tenant_id, uid)["effective"])
            for r in rules:
                if r["perm_a"] in eff and r["perm_b"] in eff:
                    out.append({"user_id": uid, "rule": r["name"], "permissions": [r["perm_a"], r["perm_b"]]})
        return out

    # ---------------------------------------------------------------- review
    def review(self, tenant_id: str, *, expiring_days: int = 14, idle_days: int = 90) -> dict:
        t = now()
        active = self.assignments(tenant_id)
        expiring = [a for a in active if a["expires_at"] and a["expires_at"] - t < expiring_days * 86400]
        permanent = [a for a in active if not a["expires_at"]]
        high = {"sec.admin", "sec.officer", "platform.admin", "ins.admin", "agt.admin", "models.admin", "knowledge.admin", "intg.admin"}
        elevated = [a for a in active if set(a["grants"]) & high or (a["role_name"] and set(self.get_role(tenant_id, a["role_name"])["effective"]) & high)]
        admins = self.db.query("SELECT id, display_name, email, last_seen FROM users WHERE tenant_id=? AND role='admin' AND status='active'", [tenant_id])
        idle = [x for x in admins if not x["last_seen"] or t - x["last_seen"] > idle_days * 86400]
        return {"active_assignments": len(active), "permanent_assignments": len(permanent), "expiring_soon": expiring, "elevated": elevated, "admin_accounts": len(admins), "idle_admins": idle,
                "sod_conflicts": self.sod_conflicts(tenant_id),
                "recommendations": (["Give temporary assignments an end date"] if len(permanent) > 3 else []) + (["Disable or review idle administrator accounts"] if idle else []) + (["Keep administrator accounts to the fewest people who need them"] if len(admins) > 3 else [])}
