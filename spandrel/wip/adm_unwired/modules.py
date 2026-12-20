"""ADM009 AI Module Management, ADM010 AI Feature Activation, ADM011 AI Feature Deactivation.

A *module* is one of the platform's services (chat, knowledge, edu, ins, sec, intg ...); a *feature* is a switch inside it.  The administrator sees every module with how many of its features are
on, and can switch features on or off with a reason.  Rules:

* a feature cannot be switched on while one it needs is off (the platform's prerequisite map), and the error names what to switch on first
* a feature cannot be switched off while other enabled features need it, unless ``cascade`` is chosen (the dependents are switched off too, and listed)
* protected switches (the platform core and the security audit) cannot be turned off
* every change is logged with who, when and why; a partial roll-out percentage can be set for gradual activation
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..core.service_descriptor import ALL_SERVICES
from ..errors import Conflict, NotFound, ValidationError

PROTECTED = {"platform.core", "sec.audit", "sec.authn", "sec.rbac"}


class ModuleAdmin:
    def __init__(self, app):
        self.app = app
        self.db = app.db

    def _features(self, tenant_id: str) -> dict[str, bool]:
        return {f: self.app.features.is_enabled(f, tenant_id) for f in self.app.features.known()}

    def modules(self, tenant_id: str) -> list[dict]:
        flags = self._features(tenant_id)
        out = []
        for svc in ALL_SERVICES:
            prefix = svc.name + "."
            own = {f: v for f, v in flags.items() if f.startswith(prefix)}
            out.append({
                "name": svc.name, "kind": svc.kind, "capabilities": list(svc.capabilities), "depends_on": list(svc.depends_on), "catalogue_features": len(svc.features),
                "switches": len(own), "enabled": sum(own.values()), "disabled": sorted(f for f, v in own.items() if not v),
                "state": "off" if own and not any(own.values()) else "partial" if own and not all(own.values()) else "on",
            })
        return out

    def summary(self, tenant_id: str) -> dict:
        mods = self.modules(tenant_id)
        return {"total": len(mods), "on": sum(m["state"] == "on" for m in mods), "partial": [m["name"] for m in mods if m["state"] == "partial"], "off": [m["name"] for m in mods if m["state"] == "off"]}

    def module(self, tenant_id: str, name: str) -> dict:
        for m in self.modules(tenant_id):
            if m["name"] == name:
                flags = {f: v for f, v in self._features(tenant_id).items() if f.startswith(name + ".")}
                prereq = self._prereqs()
                return {**m, "features": [{"feature": f, "enabled": v, "needs": prereq.get(f, []), "protected": f in PROTECTED} for f, v in sorted(flags.items())]}
        raise NotFound(f"module '{name}' not found")

    def _prereqs(self) -> dict[str, list[str]]:
        return getattr(self.app.features, "prereq", None) or {}

    def dependents(self, tenant_id: str, feature: str) -> list[str]:
        flags = self._features(tenant_id)
        return sorted(f for f, needs in self._prereqs().items() if feature in needs and flags.get(f))

    def _log(self, tenant_id: str, feature: str, action: str, actor: str, reason: str, rollout: float | None = None) -> None:
        self.db.insert("adm_feature_log", {"tenant_id": tenant_id, "feature": feature, "action": action, "rollout": rollout, "reason": reason[:300], "actor": actor, "created_at": now()})

    def activate(self, p: Principal, feature: str, *, reason: str, rollout: float = 1.0) -> dict:
        self._check(feature, reason)
        if not 0 < rollout <= 1:
            raise ValidationError("rollout must be above 0 and at most 1")
        flags = self._features(p.tenant_id)
        missing = [n for n in self._prereqs().get(feature, []) if not flags.get(n)]
        if missing:
            raise Conflict(f"switch on {missing} first", detail={"needs": missing})
        self.app.features.set(feature, True, tenant_id=p.tenant_id, rollout=rollout, actor=p.user_id)
        self._log(p.tenant_id, feature, "activate", p.user_id, reason, rollout)
        self.app.audit.record("adm.feature.activate", actor=p.user_id, tenant_id=p.tenant_id, target=feature, detail={"rollout": rollout})
        return {"feature": feature, "enabled": True, "rollout": rollout}

    def deactivate(self, p: Principal, feature: str, *, reason: str, cascade: bool = False) -> dict:
        self._check(feature, reason)
        if feature in PROTECTED:
            raise Conflict(f"'{feature}' is a protected switch and cannot be turned off")
        deps = self.dependents(p.tenant_id, feature)
        if deps and not cascade:
            raise Conflict(f"{len(deps)} enabled feature(s) need this one", detail={"dependents": deps, "hint": "pass cascade=true to switch them off as well"})
        off = [feature]
        for d in deps:
            if d in PROTECTED:
                raise Conflict(f"'{d}' is protected and depends on this feature")
            self.app.features.set(d, False, tenant_id=p.tenant_id, actor=p.user_id)
            self._log(p.tenant_id, d, "deactivate", p.user_id, f"cascade from {feature}: {reason}")
            off.append(d)
        self.app.features.set(feature, False, tenant_id=p.tenant_id, actor=p.user_id)
        self._log(p.tenant_id, feature, "deactivate", p.user_id, reason)
        self.app.audit.record("adm.feature.deactivate", actor=p.user_id, tenant_id=p.tenant_id, target=feature, detail={"cascade": deps})
        return {"switched_off": off}

    def _check(self, feature: str, reason: str) -> None:
        if feature not in self.app.features.known():
            raise NotFound(f"feature '{feature}' is not known")
        if len((reason or "").strip()) < 5:
            raise ValidationError("a reason is required (it is kept in the change log)")

    def set_module(self, p: Principal, name: str, enabled: bool, *, reason: str) -> dict:
        """Switches every switch of a module; protected switches are left on and reported."""
        mod = self.module(p.tenant_id, name)
        changed, kept = [], []
        for f in mod["features"]:
            if f["enabled"] == enabled:
                continue
            if not enabled and f["protected"]:
                kept.append(f["feature"])
                continue
            try:
                (self.activate(p, f["feature"], reason=reason) if enabled else self.deactivate(p, f["feature"], reason=reason, cascade=True))
                changed.append(f["feature"])
            except Conflict as exc:
                kept.append(f"{f['feature']} ({exc.message})")
        return {"module": name, "enabled": enabled, "changed": changed, "left_unchanged": kept}

    def history(self, tenant_id: str, feature: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT feature, action, rollout, reason, actor, created_at FROM adm_feature_log WHERE tenant_id=?", [tenant_id]
        if feature:
            sql, params = sql + " AND feature=?", params + [feature]
        return self.db.query(sql + " ORDER BY id DESC LIMIT ?", params + [min(limit, 500)])
