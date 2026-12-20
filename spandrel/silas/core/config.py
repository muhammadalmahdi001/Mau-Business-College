"""SIL003 Central AI Configuration Manager + SIL018 AI Configuration Versioning."""
from __future__ import annotations
import os
from dataclasses import dataclass, field
from typing import Any
from ..errors import NotFound, ValidationError
from .db import Database, now
from .util import jdumps, jloads


@dataclass
class Settings:
    """Process-level settings (environment). Runtime/tenant settings live in ConfigManager."""
    database_url: str = "sqlite:///data/silas.db"
    secret_key: str = ""
    fernet_key: str = ""
    environment: str = "development"
    portal_base_url: str = ""
    portal_sso_secret: str = ""
    portal_sso_public_key_pem: str = ""
    portal_sso_issuer: str = "mau-portal"
    portal_sso_audience: str = "silas"
    portal_api_token: str = ""
    token_ttl_s: int = 8 * 3600
    document_dir: str = "data/documents"
    backup_dir: str = "data/backups"
    hf_home: str = ""
    hf_token: str = ""
    hf_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    hf_chat_model: str = ""
    hf_reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    hf_device: str = "auto"
    ollama_url: str = "http://localhost:11434"
    default_tenant: str = "mau-business-college"
    default_tenant_name: str = "MAU BUSINESS COLLEGE"
    redis_url: str = ""
    worker_count: int = 2
    bind_host: str = "0.0.0.0"
    bind_port: int = 8800

    @classmethod
    def from_env(cls, env: dict | None = None) -> "Settings":
        env = os.environ if env is None else env
        kw = {}
        for f in cls.__dataclass_fields__.values():
            raw = env.get("SILAS_" + f.name.upper())
            if raw is None:
                continue
            kw[f.name] = int(raw) if f.type in (int, "int") else raw
        s = cls(**kw)
        s.validate()
        return s

    def validate(self):
        if self.environment == "production":
            problems = []
            if len(self.secret_key) < 32:
                problems.append("SILAS_SECRET_KEY must be at least 32 characters in production")
            if not self.fernet_key:
                problems.append("SILAS_FERNET_KEY is required in production (API key encryption)")
            if self.database_url.startswith("sqlite"):
                problems.append("Use PostgreSQL in production (SILAS_DATABASE_URL)")
            if problems:
                raise ValidationError("; ".join(problems))


class ConfigManager:
    """Versioned key/value configuration scoped per tenant, with history, diff, rollback and export."""

    def __init__(self, db: Database, defaults: dict[str, Any] | None = None):
        self.db = db
        self.defaults = defaults or {}
        self._cache: dict[tuple, Any] = {}

    def get(self, key: str, tenant_id: str = "*", default: Any = None) -> Any:
        ck = (tenant_id, key)
        if ck in self._cache:
            return self._cache[ck]
        for t in (tenant_id, "*"):
            row = self.db.one("SELECT value FROM config_versions WHERE tenant_id=? AND key=? ORDER BY version DESC LIMIT 1", [t, key])
            if row is not None:
                v = jloads(row["value"])
                self._cache[ck] = v
                return v
        return self.defaults.get(key, default)

    def set(self, key: str, value: Any, *, tenant_id: str = "*", actor: str = "system", reason: str = "") -> int:
        if not key or not all(c.isalnum() or c in "._-" for c in key):
            raise ValidationError("config key must be alphanumeric with . _ -")
        cur = self.db.scalar("SELECT MAX(version) FROM config_versions WHERE tenant_id=? AND key=?", [tenant_id, key], default=0)
        ver = cur + 1
        self.db.insert("config_versions", {"tenant_id": tenant_id, "key": key, "value": jdumps(value), "version": ver,
                                           "actor": actor, "reason": reason, "created_at": now()})
        self._cache.pop((tenant_id, key), None)
        return ver

    def history(self, key: str, tenant_id: str = "*") -> list[dict]:
        rows = self.db.query("SELECT version,value,actor,reason,created_at FROM config_versions WHERE tenant_id=? AND key=? ORDER BY version DESC", [tenant_id, key])
        for r in rows:
            r["value"] = jloads(r["value"])
        return rows

    def rollback(self, key: str, to_version: int, *, tenant_id: str = "*", actor: str = "system") -> int:
        row = self.db.one("SELECT value FROM config_versions WHERE tenant_id=? AND key=? AND version=?", [tenant_id, key, to_version])
        if not row:
            raise NotFound(f"No version {to_version} for {key}")
        return self.set(key, jloads(row["value"]), tenant_id=tenant_id, actor=actor, reason=f"rollback to v{to_version}")

    def diff(self, key: str, v1: int, v2: int, tenant_id: str = "*") -> dict:
        a = self.db.one("SELECT value FROM config_versions WHERE tenant_id=? AND key=? AND version=?", [tenant_id, key, v1])
        b = self.db.one("SELECT value FROM config_versions WHERE tenant_id=? AND key=? AND version=?", [tenant_id, key, v2])
        if not a or not b:
            raise NotFound("version not found")
        va, vb = jloads(a["value"]), jloads(b["value"])
        if isinstance(va, dict) and isinstance(vb, dict):
            keys = set(va) | set(vb)
            return {"changed": {k: [va.get(k), vb.get(k)] for k in keys if va.get(k) != vb.get(k)}}
        return {"changed": {"value": [va, vb]}} if va != vb else {"changed": {}}

    def export(self, tenant_id: str = "*") -> dict:
        keys = [r["key"] for r in self.db.query("SELECT DISTINCT key FROM config_versions WHERE tenant_id=?", [tenant_id])]
        return {k: self.get(k, tenant_id) for k in sorted(keys)}

    def import_(self, data: dict, *, tenant_id: str = "*", actor: str = "system") -> int:
        n = 0
        for k, v in data.items():
            if self.get(k, tenant_id) != v:
                self.set(k, v, tenant_id=tenant_id, actor=actor, reason="import")
                n += 1
        return n
