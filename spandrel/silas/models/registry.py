"""MOD009 Model Registration, MOD010 Model Discovery, MOD011 Model Configuration, MOD012 Model Version Management,
MOD013 Model Capability Registry, MOD017 Model Availability Detection, MOD028 Model API Key Management,
MOD029 Institutional API Key Configuration."""
from __future__ import annotations
import os
import re
import threading
import time
from ..core.db import Database, now
from ..core.security import SecretBox
from ..core.service_descriptor import SERVICE_MODELS as SERVICE  # noqa: F401  (discovery marker)
from ..core.util import jdumps, jloads, new_id, row_json
from ..errors import Conflict, DependencyMissing, ForbiddenPolicy, NotFound, ValidationError
from .base import CAPABILITIES, ProviderAdapter, ProviderConfig
from .factory import ADAPTERS, DEFAULT_DATA_POLICY, build_adapter

DATA_LEVELS = {"public": 0, "internal": 1, "confidential": 2, "restricted": 3}
POLICY_MAX_LEVEL = {"local_only": 3, "institutional": 2, "external": 1}   # highest classification each policy may receive


def infer_capabilities(name: str) -> tuple[str, list[str]]:
    """MOD013: derive task + capabilities from a model id when the provider does not say."""
    n = name.lower()
    if re.search(r"rerank|cross-encoder|ms-marco", n):
        return "rerank", ["rerank"]
    if re.search(r"embed|minilm|bge-|e5-|gte-|mpnet|nomic|sentence-transformers", n):
        return "embedding", ["embeddings"]
    caps = ["chat", "stream"]
    if re.search(r"vision|llava|-vl|pixtral|gemini|gpt-4o|claude|paligemma|qwen2\.5-vl", n):
        caps.append("vision")
    if re.search(r"gpt|claude|gemini|qwen|llama-3|mistral|deepseek|command-r", n):
        caps += ["json_mode", "tools"]
    return "chat", caps


class KeyManager:
    """Encrypted provider API keys.  scope='institutional' keys are set by administrators and shared by the whole college
    (MOD029); no key material is ever returned by list/get APIs - only a masked fingerprint."""

    def __init__(self, db: Database, box: SecretBox, audit=None):
        self.db, self.box, self.audit = db, box, audit

    def store(self, tenant_id: str, provider_id: str, secret: str, *, label: str = "", scope: str = "institutional",
              created_by: str = "system", expires_at: float | None = None) -> str:
        if not secret or len(secret) < 8:
            raise ValidationError("API key looks too short")
        if scope not in ("institutional", "personal"):
            raise ValidationError("scope must be institutional|personal")
        self.db.execute("UPDATE provider_keys SET active=0,rotated_at=? WHERE tenant_id=? AND provider_id=? AND scope=? AND active=1", [now(), tenant_id, provider_id, scope])
        kid = new_id("key")
        self.db.insert("provider_keys", {"id": kid, "tenant_id": tenant_id, "provider_id": provider_id, "label": label, "ciphertext": self.box.encrypt(secret),
                                         "fingerprint": self.box.fingerprint(secret), "scope": scope, "active": 1, "created_by": created_by,
                                         "created_at": now(), "expires_at": expires_at})
        if self.audit:
            self.audit.record("model.key.store", actor=created_by, tenant_id=tenant_id, target=provider_id, detail={"fingerprint": self.box.fingerprint(secret), "scope": scope})
        return kid

    def get_secret(self, tenant_id: str, provider_id: str, scope: str = "institutional") -> str | None:
        row = self.db.one("SELECT ciphertext,expires_at FROM provider_keys WHERE tenant_id=? AND provider_id=? AND scope=? AND active=1 ORDER BY created_at DESC LIMIT 1",
                          [tenant_id, provider_id, scope])
        if row:
            if row["expires_at"] and row["expires_at"] < now():
                return None
            return self.box.decrypt(row["ciphertext"])
        env = os.environ.get("SILAS_KEY_" + re.sub(r"\W", "_", provider_id).upper())
        return env or None

    def revoke(self, tenant_id: str, provider_id: str, actor: str = "system") -> int:
        n = self.db.execute("UPDATE provider_keys SET active=0 WHERE tenant_id=? AND provider_id=? AND active=1", [tenant_id, provider_id])
        if self.audit:
            self.audit.record("model.key.revoke", actor=actor, tenant_id=tenant_id, target=provider_id, detail={"count": n})
        return n

    def list(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT id,provider_id,label,fingerprint,scope,active,created_by,created_at,rotated_at,expires_at FROM provider_keys WHERE tenant_id=? ORDER BY created_at DESC", [tenant_id])

    def expiring(self, tenant_id: str, within_s: float = 7 * 86400) -> list[dict]:
        return self.db.query("SELECT id,provider_id,fingerprint,expires_at FROM provider_keys WHERE tenant_id=? AND active=1 AND expires_at IS NOT NULL AND expires_at<?",
                             [tenant_id, now() + within_s])


class CircuitBreaker:
    def __init__(self, threshold: int = 3, cooldown_s: float = 30.0, clock=time.monotonic):
        self.threshold, self.cooldown, self.clock = threshold, cooldown_s, clock
        self.failures = 0
        self.opened_at: float | None = None

    @property
    def state(self) -> str:
        if self.opened_at is None:
            return "closed"
        return "half_open" if self.clock() - self.opened_at >= self.cooldown else "open"

    def allow(self) -> bool:
        return self.state != "open"

    def success(self):
        self.failures, self.opened_at = 0, None

    def failure(self):
        self.failures += 1
        if self.failures >= self.threshold or self.opened_at is not None:
            self.opened_at = self.clock()


class ModelRegistry:
    def __init__(self, db: Database, keys: KeyManager, config=None, audit=None, events=None, probe_ttl_s: float = 30.0):
        self.db, self.keys, self.config, self.audit, self.events = db, keys, config, audit, events
        self._adapters: dict[str, ProviderAdapter] = {}
        self._breakers: dict[str, CircuitBreaker] = {}
        self._probe: dict[str, tuple[float, dict]] = {}
        self.probe_ttl = probe_ttl_s
        self._lock = threading.RLock()

    # ---------- providers (MOD009/MOD011)
    def register_provider(self, tenant_id: str, kind: str, name: str, *, base_url: str = "", api_key: str = "", options: dict | None = None,
                          data_policy: str | None = None, priority: int = 50, actor: str = "system", provider_id: str | None = None) -> dict:
        if kind not in ADAPTERS:
            raise ValidationError(f"unknown provider kind '{kind}'", detail={"supported": sorted(ADAPTERS)})
        policy = data_policy or DEFAULT_DATA_POLICY.get(kind, "external")
        if policy not in POLICY_MAX_LEVEL:
            raise ValidationError("data_policy must be local_only|institutional|external")
        if base_url and not re.match(r"^https?://", base_url):
            raise ValidationError("base_url must start with http:// or https://")
        pid = provider_id or new_id("prv")
        if self.db.one("SELECT id FROM model_providers WHERE id=?", [pid]):
            raise Conflict(f"provider {pid} exists")
        self.db.insert("model_providers", {"id": pid, "tenant_id": tenant_id, "kind": kind, "name": name, "base_url": base_url or None,
                                           "enabled": 1, "data_policy": policy, "options": jdumps(options or {}), "priority": priority, "created_at": now()})
        if api_key:
            self.keys.store(tenant_id, pid, api_key, created_by=actor)
        if self.audit:
            self.audit.record("model.provider.register", actor=actor, tenant_id=tenant_id, target=pid, detail={"kind": kind, "policy": policy})
        return self.get_provider(pid)

    def get_provider(self, pid: str) -> dict:
        r = self.db.one("SELECT * FROM model_providers WHERE id=?", [pid])
        if not r:
            raise NotFound(f"provider {pid} not found")
        return row_json(r, "options")

    def list_providers(self, tenant_id: str) -> list[dict]:
        return [row_json(r, "options") for r in self.db.query("SELECT * FROM model_providers WHERE tenant_id=? ORDER BY priority,name", [tenant_id])]

    def configure_provider(self, pid: str, *, actor: str = "system", **changes) -> dict:
        allowed = {"name", "base_url", "enabled", "data_policy", "options", "priority"}
        bad = set(changes) - allowed
        if bad:
            raise ValidationError(f"cannot change {sorted(bad)}")
        if "data_policy" in changes and changes["data_policy"] not in POLICY_MAX_LEVEL:
            raise ValidationError("invalid data_policy")
        if "options" in changes:
            changes["options"] = jdumps(changes["options"])
        if changes:
            self.db.update("model_providers", changes, "id=?", [pid])
        with self._lock:
            self._adapters.pop(pid, None)
            self._probe.pop(pid, None)
        p = self.get_provider(pid)
        if self.audit:
            self.audit.record("model.provider.configure", actor=actor, tenant_id=p["tenant_id"], target=pid, detail={"fields": sorted(changes)})
        return p

    def adapter(self, pid: str) -> ProviderAdapter:
        with self._lock:
            if pid in self._adapters:
                return self._adapters[pid]
        p = self.get_provider(pid)
        key = self.keys.get_secret(p["tenant_id"], pid) or ""
        cfg = ProviderConfig(id=pid, kind=p["kind"], base_url=p["base_url"] or "", api_key=key, options=p["options"],
                             timeout_s=float(p["options"].get("timeout_s", 120)))
        if p["kind"] == "ollama" and not cfg.base_url and self.config:
            cfg.base_url = self.config.get("ollama.url", p["tenant_id"], "http://localhost:11434")
        ad = build_adapter(cfg)
        with self._lock:
            self._adapters[pid] = ad
        return ad

    def invalidate(self, pid: str | None = None):
        with self._lock:
            if pid:
                self._adapters.pop(pid, None)
            else:
                self._adapters.clear()

    # ---------- models (MOD009/MOD012/MOD013)
    def register_model(self, tenant_id: str, provider_id: str, model_name: str, *, display_name: str | None = None, version: str | None = None,
                       task: str | None = None, capabilities: list[str] | None = None, context_window: int = 4096, max_output: int = 1024,
                       cost_in_per_1k: float = 0.0, cost_out_per_1k: float = 0.0, params: dict | None = None, status: str = "active",
                       actor: str = "system") -> dict:
        p = self.get_provider(provider_id)
        if p["tenant_id"] != tenant_id:
            raise ValidationError("provider belongs to another tenant")
        inferred_task, inferred_caps = infer_capabilities(model_name)
        caps = capabilities if capabilities is not None else inferred_caps
        bad = [c for c in caps if c not in CAPABILITIES]
        if bad:
            raise ValidationError(f"unknown capabilities {bad}", detail={"valid": list(CAPABILITIES)})
        if context_window < 128 or max_output < 1:
            raise ValidationError("context_window/max_output out of range")
        existing = self.db.one("SELECT id FROM models WHERE tenant_id=? AND provider_id=? AND model_name=? AND COALESCE(version,'')=?",
                               [tenant_id, provider_id, model_name, version or ""])
        if existing:
            raise Conflict(f"model {model_name} {version or ''} already registered")
        mid = new_id("mdl")
        self.db.insert("models", {"id": mid, "tenant_id": tenant_id, "provider_id": provider_id, "model_name": model_name,
                                  "display_name": display_name or model_name, "version": version, "task": task or inferred_task,
                                  "capabilities": jdumps(caps), "context_window": context_window, "max_output": max_output,
                                  "cost_in_per_1k": cost_in_per_1k, "cost_out_per_1k": cost_out_per_1k, "params": jdumps(params or {}),
                                  "status": status, "enabled": int(status == "active"), "created_at": now()})
        if self.audit:
            self.audit.record("model.register", actor=actor, tenant_id=tenant_id, target=mid, detail={"model": model_name, "provider": provider_id})
        if self.events:
            self.events.publish("model.registered", {"model_id": mid, "name": model_name}, tenant_id=tenant_id)
        return self.get_model(mid)

    def get_model(self, mid: str) -> dict:
        r = self.db.one("SELECT * FROM models WHERE id=?", [mid])
        if not r:
            raise NotFound(f"model {mid} not found")
        return row_json(r, "capabilities", "params")

    def list_models(self, tenant_id: str, *, task: str | None = None, enabled_only: bool = False, capability: str | None = None) -> list[dict]:
        sql, p = "SELECT * FROM models WHERE tenant_id=?", [tenant_id]
        if task:
            sql += " AND task=?"; p.append(task)
        if enabled_only:
            sql += " AND enabled=1"
        rows = [row_json(r, "capabilities", "params") for r in self.db.query(sql + " ORDER BY model_name,version", p)]
        return [r for r in rows if capability in r["capabilities"]] if capability else rows

    def set_enabled(self, mid: str, enabled: bool, actor: str = "system") -> dict:
        self.db.execute("UPDATE models SET enabled=?,status=CASE WHEN ?=1 THEN 'active' ELSE 'disabled' END WHERE id=?", [int(enabled), int(enabled), mid])
        m = self.get_model(mid)
        if self.audit:
            self.audit.record("model.enable" if enabled else "model.disable", actor=actor, tenant_id=m["tenant_id"], target=mid)
        return m

    def update_model(self, mid: str, **changes) -> dict:
        allowed = {"display_name", "capabilities", "context_window", "max_output", "cost_in_per_1k", "cost_out_per_1k", "params", "task"}
        bad = set(changes) - allowed
        if bad:
            raise ValidationError(f"cannot change {sorted(bad)}")
        if "capabilities" in changes:
            if [c for c in changes["capabilities"] if c not in CAPABILITIES]:
                raise ValidationError("unknown capability")
            changes["capabilities"] = jdumps(changes["capabilities"])
        if "params" in changes:
            changes["params"] = jdumps(changes["params"])
        if changes:
            self.db.update("models", changes, "id=?", [mid])
        return self.get_model(mid)

    def capability_matrix(self, tenant_id: str) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {c: [] for c in CAPABILITIES}
        for m in self.list_models(tenant_id, enabled_only=True):
            for c in m["capabilities"]:
                out[c].append(m["display_name"] or m["model_name"])
        return out

    def new_version(self, mid: str, version: str, *, actor: str = "system", **overrides) -> dict:
        """MOD012: register a new version of an existing model; the previous active version is kept as `deprecated`
        so it can be rolled back to."""
        old = self.get_model(mid)
        if self.db.one("SELECT id FROM models WHERE tenant_id=? AND provider_id=? AND model_name=? AND COALESCE(version,'')=?",
                       [old["tenant_id"], old["provider_id"], old["model_name"], version]):
            raise Conflict(f"version {version} exists")
        base = {k: old[k] for k in ("display_name", "task", "capabilities", "context_window", "max_output", "cost_in_per_1k", "cost_out_per_1k", "params")}
        base.update(overrides)
        new = self.register_model(old["tenant_id"], old["provider_id"], old["model_name"], version=version, actor=actor, **base)
        self.db.execute("UPDATE models SET status='deprecated',enabled=0 WHERE id=?", [mid])
        return new

    def rollback_version(self, tenant_id: str, model_name: str, to_version: str, actor: str = "system") -> dict:
        rows = self.db.query("SELECT id,version FROM models WHERE tenant_id=? AND model_name=?", [tenant_id, model_name])
        target = next((r for r in rows if (r["version"] or "") == to_version), None)
        if not target:
            raise NotFound(f"no version {to_version} of {model_name}")
        self.db.execute("UPDATE models SET enabled=0,status='deprecated' WHERE tenant_id=? AND model_name=? AND enabled=1", [tenant_id, model_name])
        return self.set_enabled(target["id"], True, actor)

    def versions(self, tenant_id: str, model_name: str) -> list[dict]:
        return [row_json(r, "capabilities", "params") for r in self.db.query("SELECT * FROM models WHERE tenant_id=? AND model_name=? ORDER BY created_at DESC", [tenant_id, model_name])]

    # ---------- discovery (MOD010)
    def discover(self, provider_id: str, actor: str = "system", auto_enable: bool = False) -> list[dict]:
        p = self.get_provider(provider_id)
        found = self.adapter(provider_id).list_models()
        known = {r["model_name"] for r in self.db.query("SELECT model_name FROM models WHERE provider_id=?", [provider_id])}
        new = []
        for m in found:
            name = m.get("name")
            if not name or name in known:
                continue
            task, caps = infer_capabilities(name)
            ctx = self._ctx_hint(m.get("raw") or {})
            new.append(self.register_model(p["tenant_id"], provider_id, name, task=task, capabilities=caps, context_window=ctx,
                                           status="active" if auto_enable else "discovered", actor=actor))
        return new

    @staticmethod
    def _ctx_hint(raw: dict) -> int:
        for k in ("context_length", "context_window", "max_model_len", "inputTokenLimit"):
            if isinstance(raw.get(k), int) and raw[k] > 0:
                return raw[k]
        return 4096

    # ---------- availability (MOD017) + data policy
    def breaker(self, provider_id: str) -> CircuitBreaker:
        with self._lock:
            return self._breakers.setdefault(provider_id, CircuitBreaker())

    def probe(self, provider_id: str, force: bool = False) -> dict:
        with self._lock:
            hit = self._probe.get(provider_id)
        if hit and not force and time.monotonic() - hit[0] < self.probe_ttl:
            return hit[1]
        try:
            res = self.adapter(provider_id).health()
        except Exception as exc:
            res = {"status": "unhealthy", "error": f"{type(exc).__name__}: {exc}"}
        (self.breaker(provider_id).success if res["status"] == "healthy" else self.breaker(provider_id).failure)()
        with self._lock:
            self._probe[provider_id] = (time.monotonic(), res)
        return res

    def provider_available(self, provider_id: str, *, probe: bool = False) -> bool:
        p = self.get_provider(provider_id)
        if not p["enabled"] or not self.breaker(provider_id).allow():
            return False
        if p["kind"] in ("openai", "openai_compatible", "anthropic", "gemini", "deepseek") and not self.keys.get_secret(p["tenant_id"], provider_id) and not p["base_url"]:
            return False   # cloud provider with no key configured: unavailable (never errors at call time)
        return self.probe(provider_id)["status"] != "unhealthy" if probe else True

    def policy_allows(self, provider: dict, classification: str) -> bool:
        """Never send confidential data to an external provider without an explicit authorised data-handling policy."""
        level = DATA_LEVELS.get(classification, 3)
        max_level = POLICY_MAX_LEVEL[provider["data_policy"]]
        if provider["data_policy"] == "external" and self.config and self.config.get("ai.external.allow_confidential", provider["tenant_id"], False) is True:
            max_level = 2
        return level <= max_level

    def list_available_models(self, tenant_id: str | None = None, task: str | None = None, probe: bool = False) -> list[dict]:
        sql, p = "SELECT m.* FROM models m JOIN model_providers pr ON pr.id=m.provider_id WHERE m.enabled=1 AND pr.enabled=1", []
        if tenant_id:
            sql += " AND m.tenant_id=?"; p.append(tenant_id)
        if task:
            sql += " AND m.task=?"; p.append(task)
        out = []
        for r in self.db.query(sql, p):
            if self.provider_available(r["provider_id"], probe=probe):
                out.append(row_json(r, "capabilities", "params"))
        return out
