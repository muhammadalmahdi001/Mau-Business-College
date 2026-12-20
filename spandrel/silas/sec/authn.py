"""SEC001 AI Authentication.

What the platform's token layer did not have: tokens that can be revoked (one, or every token a person holds), lockout after repeated failed credential checks, and service accounts for systems
(the portal, a report job) that sign in with a client id and secret instead of a person's login.

* revocation  - every token carries a ``jti``; ``revoke`` records it until it would have expired anyway, ``revoke_user`` raises the person's "valid after" mark so all earlier tokens die at once
* lockout     - failed attempts per subject inside a window lock the subject for a growing period; success clears the count
* service accounts - client secrets are shown once and stored as scrypt hashes; an account has scopes, a role ceiling, optional IP allow-list and expiry; tokens are short-lived
"""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import secrets
import time

from ..core.db import now
from ..core.security import Principal, ROLES
from ..core.util import jdumps, jloads, new_id
from ..errors import AuthError, Forbidden, NotFound, RateLimited, ValidationError

SCRYPT = dict(n=2 ** 14, r=8, p=1, dklen=32)


def hash_secret(secret: str, salt: bytes) -> str:
    return hashlib.scrypt(secret.encode(), salt=salt, **SCRYPT).hex()


class Authenticator:
    MAX_FAILS = 5
    WINDOW_S = 900
    BASE_LOCK_S = 60

    def __init__(self, app):
        self.app, self.db = app, app.db
        app.tokens.check = self._check_claims

    # ---------------------------------------------------------------- revocation
    def _check_claims(self, claims: dict) -> None:
        jti, sub, iat = claims.get("jti"), claims.get("sub"), claims.get("iat", 0)
        if jti and self.db.one("SELECT 1 FROM sec_revoked WHERE jti=?", [jti]):
            raise AuthError("this token has been revoked")
        st = self.db.one("SELECT tokens_valid_after, locked_until FROM sec_user_state WHERE user_id=?", [sub]) if sub else None
        if st and iat < st["tokens_valid_after"]:
            raise AuthError("this token was issued before the account's sessions were ended")
        if st and st["locked_until"] and st["locked_until"] > now():
            raise AuthError("this account is temporarily locked")

    def revoke(self, tenant_id: str, jti: str, *, user_id: str | None = None, reason: str = "", ttl_s: int = 86400, actor: str | None = None) -> dict:
        if not jti:
            raise ValidationError("token has no jti; it was issued before revocation was enabled and can only be ended with revoke_user")
        self.db.insert("sec_revoked", {"jti": jti, "tenant_id": tenant_id, "user_id": user_id, "reason": reason[:200], "revoked_at": now(), "expires_at": now() + ttl_s}, ignore=True)
        self.app.audit.record("sec.token.revoke", actor=actor, tenant_id=tenant_id, target=user_id, detail={"reason": reason[:100]})
        return {"revoked": True, "jti": jti}

    def revoke_token(self, p: Principal, token: str, reason: str = "") -> dict:
        """A person ends their own token (sign-out); an administrator may end anyone's."""
        from ..core.security import verify_hs256
        claims = verify_hs256(token, self.app.tokens.secret)
        if claims.get("sub") != p.user_id and not p.can("sec.admin"):
            raise Forbidden("you can only revoke your own tokens")
        return self.revoke(p.tenant_id, claims.get("jti", ""), user_id=claims.get("sub"), reason=reason or "sign out", ttl_s=max(60, int(claims.get("exp", now()) - now()) + 60), actor=p.user_id)

    def revoke_user(self, tenant_id: str, user_id: str, *, actor: str | None = None, reason: str = "") -> dict:
        u = self.db.one("SELECT id FROM users WHERE id=? AND tenant_id=?", [user_id, tenant_id])
        if not u:
            raise NotFound("user not found")
        t = now()
        if self.db.execute("UPDATE sec_user_state SET tokens_valid_after=?, updated_at=? WHERE user_id=?", [t, t, user_id]) == 0:
            self.db.insert("sec_user_state", {"user_id": user_id, "tenant_id": tenant_id, "tokens_valid_after": t, "updated_at": t})
        self.db.execute("UPDATE ai_sessions SET state='ended' WHERE tenant_id=? AND user_id=? AND state='active'", [tenant_id, user_id])
        self.app.audit.record("sec.sessions.end_all", actor=actor, tenant_id=tenant_id, target=user_id, detail={"reason": reason[:100]})
        return {"user_id": user_id, "tokens_invalid_before": t}

    def purge_revocations(self) -> int:
        return self.db.execute("DELETE FROM sec_revoked WHERE expires_at<?", [now()])

    # ---------------------------------------------------------------- lockout
    def _state(self, user_id: str, tenant_id: str) -> dict:
        row = self.db.one("SELECT * FROM sec_user_state WHERE user_id=?", [user_id])
        if row:
            return row
        self.db.insert("sec_user_state", {"user_id": user_id, "tenant_id": tenant_id, "updated_at": now()})
        return self.db.one("SELECT * FROM sec_user_state WHERE user_id=?", [user_id])

    def check_lock(self, tenant_id: str, subject: str) -> None:
        row = self.db.one("SELECT locked_until FROM sec_user_state WHERE user_id=? AND tenant_id=?", [subject, tenant_id])
        if row and row["locked_until"] and row["locked_until"] > now():
            raise RateLimited("too many failed attempts; try again later", detail={"retry_after": int(row["locked_until"] - now()) + 1})

    def record_attempt(self, tenant_id: str, subject: str, *, success: bool, ip: str = "", reason: str = "") -> dict:
        t = now()
        self.db.insert("sec_login_attempts", {"tenant_id": tenant_id, "subject": subject, "ip": ip, "success": int(success), "reason": reason[:100], "created_at": t})
        st = self._state(subject, tenant_id)
        if success:
            self.db.update("sec_user_state", {"failed_logins": 0, "locked_until": None, "updated_at": t}, "user_id=?", [subject])
            return {"locked": False}
        recent = self.db.scalar("SELECT COUNT(*) FROM sec_login_attempts WHERE tenant_id=? AND subject=? AND success=0 AND created_at>=?", [tenant_id, subject, t - self.WINDOW_S], default=0)
        locked_until = None
        if recent >= self.MAX_FAILS:
            strikes = recent - self.MAX_FAILS
            locked_until = t + min(3600, self.BASE_LOCK_S * (2 ** min(strikes, 6)))
            self.app.sec.monitor.raise_alert(tenant_id, "repeated_login_failures", "medium", subject, {"failures": recent, "ip": ip}, fingerprint=f"lock:{subject}")
        self.db.update("sec_user_state", {"failed_logins": recent, "locked_until": locked_until, "last_failed_at": t, "updated_at": t}, "user_id=?", [subject])
        return {"locked": bool(locked_until), "failures": recent, "locked_until": locked_until}

    def unlock(self, tenant_id: str, user_id: str, actor: str) -> dict:
        self.db.execute("UPDATE sec_user_state SET failed_logins=0, locked_until=NULL, updated_at=? WHERE user_id=? AND tenant_id=?", [now(), user_id, tenant_id])
        self.app.audit.record("sec.account.unlock", actor=actor, tenant_id=tenant_id, target=user_id)
        return {"unlocked": True}

    def attempts(self, tenant_id: str, *, subject: str | None = None, hours: int = 24) -> dict:
        rows = self.db.query("SELECT subject, ip, success, reason, created_at FROM sec_login_attempts WHERE tenant_id=? AND created_at>=?" + (" AND subject=?" if subject else "") + " ORDER BY id DESC LIMIT 200",
                             [tenant_id, now() - hours * 3600] + ([subject] if subject else []))
        return {"attempts": rows, "failed": sum(1 for r in rows if not r["success"]), "succeeded": sum(1 for r in rows if r["success"]), "distinct_ips": len({r["ip"] for r in rows if r["ip"]})}

    # ---------------------------------------------------------------- service accounts
    def create_service_account(self, p: Principal, name: str, *, role: str = "staff", scopes: list[str] | None = None, ip_allow: list[str] | None = None, expires_days: int | None = 365) -> dict:
        if role not in ROLES or role == "admin":
            raise ValidationError("a service account may hold student, trainer, staff or registrar, never admin")
        if role == "registrar" and p.role != "admin":
            raise Forbidden("only an administrator may create a registrar-level service account")
        for net in ip_allow or []:
            try:
                ipaddress.ip_network(net, strict=False)
            except ValueError as exc:
                raise ValidationError(f"'{net}' is not an IP address or network") from exc
        if not name or len(name) > 80:
            raise ValidationError("name is required (80 characters at most)")
        client_id = "svc_" + secrets.token_hex(8)
        secret = secrets.token_urlsafe(32)
        salt = secrets.token_bytes(16)
        sid = new_id("sva")
        self.db.insert("sec_credentials", {"id": sid, "tenant_id": p.tenant_id, "name": name, "client_id": client_id, "secret_hash": hash_secret(secret, salt), "salt": salt.hex(), "scopes": jdumps(sorted(set(scopes or []))),
                                           "role": role, "ip_allow": jdumps(ip_allow or []), "expires_at": now() + expires_days * 86400 if expires_days else None, "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("sec.service_account.create", actor=p.user_id, tenant_id=p.tenant_id, target=sid, detail={"name": name, "role": role})
        return {"id": sid, "client_id": client_id, "client_secret": secret, "note": "The secret is shown once and cannot be recovered; rotate it if lost.", **self._pub(self._row(p.tenant_id, sid))}

    def _row(self, tenant_id: str, sid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_credentials WHERE id=? AND tenant_id=?", [sid, tenant_id])
        if not r:
            raise NotFound("service account not found")
        return r

    @staticmethod
    def _pub(r: dict) -> dict:
        return {"id": r["id"], "name": r["name"], "client_id": r["client_id"], "role": r["role"], "scopes": jloads(r["scopes"], []), "ip_allow": jloads(r["ip_allow"], []), "status": r["status"],
                "expires_at": r["expires_at"], "last_used_at": r["last_used_at"], "created_at": r["created_at"], "revoked_at": r["revoked_at"]}

    def service_accounts(self, tenant_id: str) -> list[dict]:
        return [self._pub(r) for r in self.db.query("SELECT * FROM sec_credentials WHERE tenant_id=? ORDER BY created_at DESC", [tenant_id])]

    def rotate_service_secret(self, p: Principal, sid: str) -> dict:
        r = self._row(p.tenant_id, sid)
        if r["status"] != "active":
            raise ValidationError("the account is revoked")
        secret, salt = secrets.token_urlsafe(32), secrets.token_bytes(16)
        self.db.update("sec_credentials", {"secret_hash": hash_secret(secret, salt), "salt": salt.hex()}, "id=?", [sid])
        self.app.audit.record("sec.service_account.rotate", actor=p.user_id, tenant_id=p.tenant_id, target=sid)
        return {"client_id": r["client_id"], "client_secret": secret, "note": "The previous secret no longer works."}

    def revoke_service_account(self, p: Principal, sid: str) -> dict:
        self._row(p.tenant_id, sid)
        self.db.update("sec_credentials", {"status": "revoked", "revoked_at": now()}, "id=?", [sid])
        self.app.audit.record("sec.service_account.revoke", actor=p.user_id, tenant_id=p.tenant_id, target=sid)
        return {"revoked": True}

    def service_token(self, client_id: str, client_secret: str, *, ip: str = "", ttl_s: int = 900) -> dict:
        r = self.db.one("SELECT * FROM sec_credentials WHERE client_id=?", [client_id or ""])
        subject = f"svc:{client_id}"
        tenant = r["tenant_id"] if r else self.app.settings.default_tenant
        self.check_lock_subject(subject)
        ok = bool(r) and hmac.compare_digest(hash_secret(client_secret or "", bytes.fromhex(r["salt"])), r["secret_hash"]) if r else (hash_secret(client_secret or "", b"0" * 16) and False)
        reason = "" if ok else "unknown client" if not r else "bad secret"
        if ok and r["status"] != "active":
            ok, reason = False, "revoked"
        if ok and r["expires_at"] and r["expires_at"] < now():
            ok, reason = False, "expired"
        if ok and jloads(r["ip_allow"], []) and not self._ip_ok(ip, jloads(r["ip_allow"], [])):
            ok, reason = False, "address not allowed"
        self.db.insert("sec_login_attempts", {"tenant_id": tenant, "subject": subject, "ip": ip, "success": int(ok), "reason": reason, "created_at": now()})
        if not ok:
            fails = self.db.scalar("SELECT COUNT(*) FROM sec_login_attempts WHERE subject=? AND success=0 AND created_at>=?", [subject, now() - self.WINDOW_S], default=0)
            if fails >= self.MAX_FAILS:
                self.app.sec.monitor.raise_alert(tenant, "service_credential_guessing", "high", subject, {"failures": fails, "ip": ip}, fingerprint=f"svcfail:{client_id}")
            raise AuthError("invalid client credentials")
        self.db.update("sec_credentials", {"last_used_at": now()}, "id=?", [r["id"]])
        pr = Principal(user_id=f"svc-{r['id']}", tenant_id=r["tenant_id"], role=r["role"], display_name=r["name"], scopes=set(jloads(r["scopes"], [])), via="service_account")
        return {"access_token": self.app.tokens.issue(pr, ttl_s=min(ttl_s, 3600)), "token_type": "Bearer", "expires_in": min(ttl_s, 3600), "scopes": sorted(pr.scopes)}

    def check_lock_subject(self, subject: str) -> None:
        fails = self.db.scalar("SELECT COUNT(*) FROM sec_login_attempts WHERE subject=? AND success=0 AND created_at>=?", [subject, now() - 300], default=0)
        if fails >= self.MAX_FAILS * 2:
            raise RateLimited("too many failed attempts for this client", detail={"retry_after": 300})

    @staticmethod
    def _ip_ok(ip: str, allow: list[str]) -> bool:
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            return False
        return any(addr in ipaddress.ip_network(n, strict=False) for n in allow)

    def posture(self, tenant_id: str) -> dict:
        """One-page summary of the authentication state: who holds what kind of credential and what looks wrong."""
        accts = self.service_accounts(tenant_id)
        t = now()
        problems = []
        for a in accts:
            if a["status"] == "active" and not a["ip_allow"]:
                problems.append({"account": a["name"], "issue": "no IP allow-list"})
            if a["status"] == "active" and a["expires_at"] and a["expires_at"] - t < 14 * 86400:
                problems.append({"account": a["name"], "issue": "expires within 14 days"})
            if a["status"] == "active" and a["last_used_at"] and t - a["last_used_at"] > 90 * 86400:
                problems.append({"account": a["name"], "issue": "unused for 90 days - consider revoking"})
        locked = self.db.scalar("SELECT COUNT(*) FROM sec_user_state WHERE tenant_id=? AND locked_until>?", [tenant_id, t], default=0)
        return {"service_accounts": {"active": sum(a["status"] == "active" for a in accts), "revoked": sum(a["status"] == "revoked" for a in accts)}, "locked_accounts": locked,
                "revoked_tokens_live": self.db.scalar("SELECT COUNT(*) FROM sec_revoked WHERE tenant_id=? AND expires_at>?", [tenant_id, t], default=0), "problems": problems}
