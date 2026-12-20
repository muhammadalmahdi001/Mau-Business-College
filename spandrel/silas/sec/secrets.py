"""SEC014 API Key Encryption, SEC015 Secrets Management.

``KeyRing`` holds versioned data-encryption keys, themselves encrypted under the platform master key (``SILAS_FERNET_KEY``).  New data is encrypted with the active key; old data stays readable with
its recorded key id; ``rotate`` makes a new key active and ``reencrypt`` moves old data (provider API keys and vault secrets) onto it without ever writing a plaintext.

``SecretVault`` stores named secrets (portal client secrets, webhook signing keys, SMTP passwords) encrypted with the ring.  Reading requires a purpose, is logged with the actor, and values are
never returned by listings.  Secrets can carry a rotation interval and an expiry; ``due`` lists what needs attention.
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError

NAME_RX = re.compile(r"^[a-z0-9][a-z0-9._-]{1,78}$")


class KeyRing:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self._cache: dict[str, object] = {}

    def _fernet(self, key_id: str):
        from cryptography.fernet import Fernet
        if key_id not in self._cache:
            row = self.db.one("SELECT key_ct FROM sec_keyring WHERE id=?", [key_id])
            if not row:
                raise NotFound(f"encryption key {key_id} not found")
            self._cache[key_id] = Fernet(self.app.secret_box.decrypt(row["key_ct"]).encode())
        return self._cache[key_id]

    def ensure(self) -> str:
        row = self.db.one("SELECT id FROM sec_keyring WHERE status='active' AND purpose='data' ORDER BY created_at DESC LIMIT 1")
        return row["id"] if row else self.rotate(actor="system", reason="initial key")["key_id"]

    def active_id(self) -> str:
        return self.ensure()

    def rotate(self, *, actor: str | None, reason: str = "") -> dict:
        from cryptography.fernet import Fernet
        kid = "k" + new_id()[:10]
        key = Fernet.generate_key().decode()
        prev = self.db.query("SELECT id FROM sec_keyring WHERE status='active' AND purpose='data'")
        self.db.insert("sec_keyring", {"id": kid, "key_ct": self.app.secret_box.encrypt(key), "status": "active", "purpose": "data", "created_at": now()})
        for r in prev:
            self.db.update("sec_keyring", {"status": "retired", "retired_at": now()}, "id=?", [r["id"]])
        self.app.audit.record("sec.keyring.rotate", actor=actor, detail={"new_key": kid, "reason": reason[:100]})
        return {"key_id": kid, "retired": [r["id"] for r in prev]}

    def encrypt(self, plaintext: str) -> tuple[str, str]:
        kid = self.active_id()
        return self._fernet(kid).encrypt(plaintext.encode()).decode(), kid

    def decrypt(self, ciphertext: str, key_id: str) -> str:
        from cryptography.fernet import InvalidToken
        try:
            return self._fernet(key_id).decrypt(ciphertext.encode()).decode()
        except InvalidToken as exc:
            raise ValidationError("ciphertext cannot be decrypted with the recorded key") from exc

    def keys(self) -> list[dict]:
        rows = self.db.query("SELECT id,status,purpose,created_at,retired_at FROM sec_keyring ORDER BY created_at DESC")
        for r in rows:
            r["secrets_using"] = self.db.scalar("SELECT COUNT(*) FROM sec_secrets WHERE key_id=?", [r["id"]], default=0)
            r["prompts_using"] = 0
        return rows

    def reencrypt(self, actor: str | None) -> dict:
        """Moves every vault secret onto the active key.  Provider API keys use the platform master key directly and are re-wrapped when it changes (see rotate_master)."""
        active = self.active_id()
        moved = 0
        for r in self.db.query("SELECT id, ciphertext, key_id FROM sec_secrets WHERE key_id<>? OR key_id IS NULL", [active]):
            plain = self.decrypt(r["ciphertext"], r["key_id"])
            ct, kid = self.encrypt(plain)
            self.db.update("sec_secrets", {"ciphertext": ct, "key_id": kid, "updated_at": now()}, "id=?", [r["id"]])
            moved += 1
        remaining = self.db.scalar("SELECT COUNT(*) FROM sec_secrets WHERE key_id<>?", [active], default=0)
        self.app.audit.record("sec.keyring.reencrypt", actor=actor, detail={"moved": moved, "remaining": remaining})
        return {"moved": moved, "remaining": remaining, "active_key": active}

    def provider_key_audit(self) -> dict:
        """SEC014 evidence: every stored provider key must be ciphertext that the master key can open, and none may look like plaintext."""
        rows = self.db.query("SELECT id, tenant_id, provider_id, ciphertext, fingerprint FROM provider_keys") if "provider_keys" in self.db.tables() else []
        bad, plain = [], []
        for r in rows:
            ct = r.get("ciphertext") or ""
            if re.match(r"^(sk-|hf_|AIza|Bearer )", ct):
                plain.append(r["id"])
                continue
            try:
                self.app.secret_box.decrypt(ct)
            except Exception:  # noqa: BLE001 - undecryptable means the master key changed or the row is damaged
                bad.append(r["id"])
        return {"keys": len(rows), "plaintext_rows": plain, "undecryptable_rows": bad, "master_key_is_ephemeral": bool(getattr(self.app.secret_box, "ephemeral", False)), "ok": not plain and not bad}


class SecretVault:
    def __init__(self, app, ring: KeyRing):
        self.app, self.db, self.ring = app, app.db, ring

    def _log(self, tenant_id: str, name: str, actor: str | None, action: str, ok: bool = True):
        self.db.insert("sec_secret_access", {"tenant_id": tenant_id, "secret_name": name, "actor": actor, "action": action, "ok": int(ok), "created_at": now()})

    def put(self, p: Principal, name: str, value: str, *, purpose: str = "", rotation_days: int | None = None, expires_at: float | None = None, owner: str | None = None) -> dict:
        if not NAME_RX.match(name or ""):
            raise ValidationError("secret name: 2-79 characters of a-z 0-9 . _ - starting with a letter or digit")
        if not value or len(value) > 8192:
            raise ValidationError("value is required (8,192 characters at most)")
        if rotation_days is not None and not 1 <= rotation_days <= 3650:
            raise ValidationError("rotation_days must be between 1 and 3650")
        ct, kid = self.ring.encrypt(value)
        t = now()
        row = self.db.one("SELECT * FROM sec_secrets WHERE tenant_id=? AND name=?", [p.tenant_id, name])
        if row:
            self.db.update("sec_secrets", {"ciphertext": ct, "key_id": kid, "version": row["version"] + 1, "last_rotated_at": t, "updated_at": t, "status": "active",
                                           "purpose": purpose or row["purpose"], "rotation_days": rotation_days if rotation_days is not None else row["rotation_days"], "expires_at": expires_at if expires_at is not None else row["expires_at"]}, "id=?", [row["id"]])
            action = "rotate"
        else:
            self.db.insert("sec_secrets", {"id": new_id("sct"), "tenant_id": p.tenant_id, "name": name, "ciphertext": ct, "key_id": kid, "owner": owner or p.user_id, "purpose": purpose[:200], "rotation_days": rotation_days,
                                           "expires_at": expires_at, "last_rotated_at": t, "created_by": p.user_id, "created_at": t, "updated_at": t})
            action = "create"
        self._log(p.tenant_id, name, p.user_id, action)
        self.app.audit.record(f"sec.secret.{action}", actor=p.user_id, tenant_id=p.tenant_id, target=name)
        return self.describe(p.tenant_id, name)

    def get(self, tenant_id: str, name: str, *, actor: str | None, purpose: str) -> str:
        if not purpose or len(purpose.strip()) < 3:
            raise ValidationError("state the purpose of reading this secret")
        row = self.db.one("SELECT * FROM sec_secrets WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not row or row["status"] != "active":
            self._log(tenant_id, name, actor, "read", ok=False)
            raise NotFound("secret not found")
        if row["expires_at"] and row["expires_at"] < now():
            self._log(tenant_id, name, actor, "read", ok=False)
            raise ValidationError("secret has expired; rotate it")
        value = self.ring.decrypt(row["ciphertext"], row["key_id"])
        self.db.update("sec_secrets", {"last_accessed_at": now()}, "id=?", [row["id"]])
        self._log(tenant_id, name, actor, f"read:{purpose[:60]}")
        return value

    def describe(self, tenant_id: str, name: str) -> dict:
        r = self.db.one("SELECT id,name,version,owner,purpose,rotation_days,expires_at,last_rotated_at,last_accessed_at,status,key_id,created_at FROM sec_secrets WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not r:
            raise NotFound("secret not found")
        return self._status(r)

    @staticmethod
    def _status(r: dict) -> dict:
        t = now()
        due = r["rotation_days"] and r["last_rotated_at"] and t - r["last_rotated_at"] > r["rotation_days"] * 86400
        return {**r, "rotation_due": bool(due), "expired": bool(r["expires_at"] and r["expires_at"] < t), "age_days": round((t - (r["last_rotated_at"] or r["created_at"])) / 86400, 1)}

    def list(self, tenant_id: str) -> list[dict]:
        return [self._status(r) for r in self.db.query("SELECT id,name,version,owner,purpose,rotation_days,expires_at,last_rotated_at,last_accessed_at,status,key_id,created_at FROM sec_secrets WHERE tenant_id=? ORDER BY name", [tenant_id])]

    def revoke(self, p: Principal, name: str) -> dict:
        if not self.db.execute("UPDATE sec_secrets SET status='revoked', updated_at=? WHERE tenant_id=? AND name=?", [now(), p.tenant_id, name]):
            raise NotFound("secret not found")
        self._log(p.tenant_id, name, p.user_id, "revoke")
        self.app.audit.record("sec.secret.revoke", actor=p.user_id, tenant_id=p.tenant_id, target=name)
        return {"revoked": name}

    def due(self, tenant_id: str, within_days: int = 14) -> dict:
        t = now()
        rows = self.list(tenant_id)
        return {"rotation_due": [r["name"] for r in rows if r["rotation_due"] and r["status"] == "active"], "expired": [r["name"] for r in rows if r["expired"] and r["status"] == "active"],
                "expiring": [r["name"] for r in rows if r["expires_at"] and 0 < r["expires_at"] - t < within_days * 86400 and r["status"] == "active"],
                "on_old_key": [r["name"] for r in rows if r["key_id"] != self.ring.active_id() and r["status"] == "active"]}

    def access_log(self, tenant_id: str, name: str | None = None, limit: int = 100) -> list[dict]:
        return self.db.query("SELECT secret_name, actor, action, ok, created_at FROM sec_secret_access WHERE tenant_id=?" + (" AND secret_name=?" if name else "") + " ORDER BY id DESC LIMIT ?", [tenant_id] + ([name] if name else []) + [min(limit, 500)])

    def scan_config_for_secrets(self, tenant_id: str) -> dict:
        """Finds secrets stored in plain configuration values, where they would appear in exports and backups."""
        from .detect import SensitiveScanner
        sc = SensitiveScanner()
        hits = []
        for k, v in self.app.config.export(tenant_id).items():
            if sc.summarise(jdumps(v))["has_credentials"] or re.search(r"(?i)(secret|password|token|api_?key)", k) and isinstance(v, str) and len(v) > 6:
                hits.append({"key": k, "action": "move to the secret vault and store only its name in configuration"})
        return {"checked_keys": len(self.app.config.export(tenant_id)), "plaintext_secrets": hits, "ok": not hits}
