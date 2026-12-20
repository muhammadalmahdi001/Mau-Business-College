"""ADM006 Model Provider Management, ADM007 Model Configuration Dashboard, ADM008 API Key Administration.

These are the administrator's views over the model layer.  They *compose* what the model registry, the key manager and the monitor already know - one place to see every provider with its keys,
data-handling record, recent reliability and spend, every model with its limits and prices, and every key with its age, expiry and use.  Key values are never shown: only a fingerprint.
"""
from __future__ import annotations

from collections import defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads
from ..errors import NotFound, ValidationError
from .common import ratio, since

TASKS = ("chat", "embedding", "rerank", "vision", "speech", "code")


class ProviderAdmin:
    """ADM006."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def overview(self, tenant_id: str, days: int = 7) -> dict:
        start = since(days=days)
        stats = {r["provider_id"]: r for r in self.db.query(
            "SELECT provider_id, COUNT(*) n, SUM(ok) ok, SUM(cost) cost, AVG(latency_ms) avg_ms FROM model_calls WHERE tenant_id=? AND created_at>=? GROUP BY provider_id", [tenant_id, start])}
        keys = defaultdict(list)
        for k in self.app.model_keys.list(tenant_id):
            keys[k["provider_id"]].append(k)
        models = defaultdict(list)
        for m in self.app.model_registry.list_models(tenant_id):
            models[m["provider_id"]].append(m)
        controls = {}
        if getattr(self.app, "sec", None):
            controls = {c["name"]: c for c in self.app.sec.providers.list(tenant_id)}
        out = []
        for prov in self.app.model_registry.list_providers(tenant_id):
            s = stats.get(prov["id"], {})
            active_keys = [k for k in keys.get(prov["id"], []) if k["active"]]
            control = controls.get(prov["name"])
            breaker = self.app.model_registry.breaker(prov["id"]).state if hasattr(self.app.model_registry, "breaker") else None
            out.append({
                "id": prov["id"], "name": prov["name"], "kind": prov["kind"], "base_url": prov["base_url"], "enabled": bool(prov["enabled"]), "priority": prov["priority"], "data_policy": prov["data_policy"],
                "models": len(models.get(prov["id"], [])), "models_enabled": sum(1 for m in models.get(prov["id"], []) if m["enabled"]),
                "keys": {"active": len(active_keys), "expiring_within_7d": sum(1 for k in active_keys if k["expires_at"] and k["expires_at"] < now() + 7 * 86400)},
                "last_7_days": {"calls": s.get("n", 0), "success_rate": ratio(s.get("ok") or 0, s.get("n") or 0), "avg_latency_ms": round(s["avg_ms"], 1) if s.get("avg_ms") else None, "cost": round(s.get("cost") or 0, 4)},
                "circuit": breaker, "data_handling": {"recorded": control is not None, "approved": bool(control and control["approved"]), "region": control and control["region"], "max_classification": control and control["max_classification"]},
                "warnings": self._warnings(prov, active_keys, control, s),
            })
        return {"providers": out, "totals": {"providers": len(out), "enabled": sum(p["enabled"] for p in out), "with_warnings": sum(bool(p["warnings"]) for p in out)}}

    @staticmethod
    def _warnings(prov: dict, keys: list[dict], control: dict | None, stats: dict) -> list[str]:
        w = []
        local = prov["kind"] in ("ollama", "huggingface_local", "local")
        if prov["enabled"] and not local and not keys and prov["kind"] not in ("custom",):
            w.append("enabled but has no active API key")
        if prov["enabled"] and not local and control is None:
            w.append("no data-handling record (see security > providers)")
        if stats.get("n", 0) >= 10 and (stats.get("ok") or 0) / stats["n"] < 0.8:
            w.append("success rate below 80% in the last 7 days")
        return w

    def update(self, p: Principal, provider_id: str, **changes) -> dict:
        prov = self.db.one("SELECT id, name FROM model_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id])
        if not prov:
            raise NotFound("provider not found")
        if changes.get("enabled") is False:
            only = self.db.scalar("SELECT COUNT(*) FROM model_providers WHERE tenant_id=? AND enabled=1 AND id<>?", [p.tenant_id, provider_id], default=0)
            if only == 0 and not changes.pop("allow_none", False):
                raise ValidationError("this is the only enabled provider; switching it off stops every AI feature (pass allow_none to confirm)")
        changes.pop("allow_none", None)
        res = self.app.model_registry.configure_provider(provider_id, actor=p.user_id, **changes)
        self.app.audit.record("adm.provider.update", actor=p.user_id, tenant_id=p.tenant_id, target=provider_id, detail={k: v for k, v in changes.items() if k != "options"})
        return res

    def discover(self, p: Principal, provider_id: str) -> list[dict]:
        if not self.db.one("SELECT 1 FROM model_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id]):
            raise NotFound("provider not found")
        return self.app.model_registry.discover(provider_id, actor=p.user_id, auto_enable=False)


class ModelConfig:
    """ADM007."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def dashboard(self, tenant_id: str, days: int = 7) -> dict:
        start = since(days=days)
        calls = {r["model_id"]: r for r in self.db.query(
            "SELECT model_id, COUNT(*) n, SUM(ok) ok, AVG(latency_ms) avg_ms, SUM(tokens_in+tokens_out) tokens FROM model_calls WHERE tenant_id=? AND created_at>=? GROUP BY model_id", [tenant_id, start])}
        providers = {p["id"]: p["name"] for p in self.app.model_registry.list_providers(tenant_id)}
        by_task: dict[str, list[dict]] = defaultdict(list)
        for m in self.app.model_registry.list_models(tenant_id):
            c = calls.get(m["id"], {})
            by_task[m["task"]].append({
                "id": m["id"], "name": m["model_name"], "display_name": m["display_name"], "provider": providers.get(m["provider_id"]), "version": m["version"], "enabled": bool(m["enabled"]),
                "capabilities": m["capabilities"] if isinstance(m["capabilities"], list) else jloads(m["capabilities"], []), "context_window": m["context_window"], "max_output": m["max_output"],
                "price_per_1k": {"in": m["cost_in_per_1k"], "out": m["cost_out_per_1k"]}, "calls": c.get("n", 0), "success_rate": ratio(c.get("ok") or 0, c.get("n") or 0),
                "avg_latency_ms": round(c["avg_ms"], 1) if c.get("avg_ms") else None, "tokens": int(c.get("tokens") or 0),
            })
        tasks = []
        for task, models in sorted(by_task.items()):
            enabled = [m for m in models if m["enabled"]]
            tasks.append({"task": task, "models": models, "enabled": len(enabled), "single_point_of_failure": len(enabled) == 1, "uncovered": len(enabled) == 0})
        missing = [t for t in ("chat", "embedding") if t not in by_task or not any(m["enabled"] for m in by_task[t])]
        return {"tasks": tasks, "missing_required_tasks": missing, "capability_matrix": self.app.model_registry.capability_matrix(tenant_id), "days": days}

    def update_model(self, p: Principal, model_id: str, **changes) -> dict:
        if not self.db.one("SELECT 1 FROM models WHERE id=? AND tenant_id=?", [model_id, p.tenant_id]):
            raise NotFound("model not found")
        for field in ("context_window", "max_output"):
            if field in changes and not 1 <= int(changes[field]) <= 2_000_000:
                raise ValidationError(f"{field} is out of range")
        for field in ("cost_in_per_1k", "cost_out_per_1k"):
            if field in changes and float(changes[field]) < 0:
                raise ValidationError(f"{field} cannot be negative")
        res = self.app.model_registry.update_model(model_id, **changes)
        self.app.audit.record("adm.model.update", actor=p.user_id, tenant_id=p.tenant_id, target=model_id, detail={k: v for k, v in changes.items() if k != "params"})
        return res

    def set_enabled(self, p: Principal, model_id: str, enabled: bool) -> dict:
        model = self.db.one("SELECT task FROM models WHERE id=? AND tenant_id=?", [model_id, p.tenant_id])
        if not model:
            raise NotFound("model not found")
        if not enabled:
            remaining = self.db.scalar("SELECT COUNT(*) FROM models WHERE tenant_id=? AND task=? AND enabled=1 AND id<>?", [p.tenant_id, model["task"], model_id], default=0)
            if remaining == 0 and model["task"] in ("chat", "embedding"):
                raise ValidationError(f"this is the only enabled {model['task']} model; disabling it would stop that feature")
        res = self.app.model_registry.set_enabled(model_id, enabled, actor=p.user_id)
        self.app.audit.record("adm.model.toggle", actor=p.user_id, tenant_id=p.tenant_id, target=model_id, detail={"enabled": enabled})
        return res

    def versions(self, tenant_id: str, model_name: str) -> list[dict]:
        return self.app.model_registry.versions(tenant_id, model_name)


class KeyAdmin:
    """ADM008. Values are write-only."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def list(self, tenant_id: str) -> dict:
        providers = {p["id"]: p["name"] for p in self.app.model_registry.list_providers(tenant_id)}
        last_used = {r["provider_id"]: r["t"] for r in self.db.query("SELECT provider_id, MAX(created_at) t FROM model_calls WHERE tenant_id=? AND ok=1 GROUP BY provider_id", [tenant_id])}
        rows = []
        for k in self.app.model_keys.list(tenant_id):
            age_days = round((now() - (k["rotated_at"] or k["created_at"])) / 86400, 1)
            rows.append({**k, "provider": providers.get(k["provider_id"]), "age_days": age_days, "last_used": last_used.get(k["provider_id"]),
                         "expires_in_days": round((k["expires_at"] - now()) / 86400, 1) if k["expires_at"] else None,
                         "needs_rotation": bool(k["active"] and age_days > 180), "expired": bool(k["expires_at"] and k["expires_at"] < now())})
        return {"keys": rows, "active": sum(1 for r in rows if r["active"]), "needs_rotation": [r["id"] for r in rows if r["needs_rotation"]], "expired": [r["id"] for r in rows if r["expired"] and r["active"]]}

    def store(self, p: Principal, provider_id: str, secret: str, *, label: str = "", expires_at: float | None = None) -> dict:
        if not self.db.one("SELECT 1 FROM model_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id]):
            raise NotFound("provider not found")
        if expires_at and expires_at <= now():
            raise ValidationError("expires_at must be in the future")
        kid = self.app.model_keys.store(p.tenant_id, provider_id, secret, label=label, created_by=p.user_id, expires_at=expires_at)
        self.app.model_registry.invalidate(provider_id)
        self.app.audit.record("adm.key.store", actor=p.user_id, tenant_id=p.tenant_id, target=provider_id, detail={"key": kid})
        return {"id": kid, "provider_id": provider_id, "note": "The key is stored encrypted and cannot be shown again. The previous key for this provider was deactivated."}

    def revoke(self, p: Principal, provider_id: str) -> dict:
        n = self.app.model_keys.revoke(p.tenant_id, provider_id, actor=p.user_id)
        if not n:
            raise NotFound("no active key for that provider")
        self.app.model_registry.invalidate(provider_id)
        self.app.audit.record("adm.key.revoke", actor=p.user_id, tenant_id=p.tenant_id, target=provider_id)
        return {"revoked": n}

    def expiring(self, tenant_id: str, days: int = 14) -> list[dict]:
        return self.app.model_keys.expiring(tenant_id, within_s=days * 86400)
