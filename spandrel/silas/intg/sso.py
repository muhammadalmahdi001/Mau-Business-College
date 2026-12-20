"""INTG003 SSO Integration.

Builds on the platform's portal assertion check (issuer, audience, expiry, role mapping).  This layer adds what a production sign-in needs:

* replay protection  - an assertion's ``jti`` can be used once; assertions without one must be younger than five minutes
* key rotation       - several shared secrets can be accepted at once (config ``intg.sso_secrets``) so the portal can change its key without an outage
* role mapping       - portal roles map to SILAS roles, and optionally to a custom role (SEC002) granted on sign-in
* sessions           - each sign-in is recorded; the portal can end a person's sessions (back-channel logout), which also invalidates their SILAS tokens
* hardening          - an assertion for an inactive or suspended person is refused; a portal role that would give ``admin`` is refused unless explicitly allowed
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import PortalSSO, Principal, _split, verify_hs256, verify_rs256
from ..core.util import new_id
from .common import insert_once
from ..errors import AuthError, Forbidden, NotFound, ValidationError


class SsoManager:
    def __init__(self, app, audit):
        self.app, self.db, self.audit = app, app.db, audit

    def _keys(self, tenant_id: str) -> list[tuple[str, str]]:
        """(shared secret, public key PEM) pairs the portal may sign with: the platform setting plus any configured rotation keys."""
        keys = [(k["secret"], "") for k in (self.app.config.get("intg.sso_secrets", tenant_id, []) or []) if k.get("secret")]
        if self.app.sso is not None:
            keys.insert(0, (self.app.sso.secret.decode(), self.app.sso.pem or ""))
        if not keys:
            raise ValidationError("portal SSO is not configured (set SILAS_PORTAL_SSO_SECRET or config intg.sso_secrets)")
        return keys

    def _authenticate(self, tenant_id: str, assertion: str) -> tuple[Principal, dict]:
        s = self.app.settings
        head = _split(assertion)[0]
        last: Exception = AuthError("invalid assertion")
        for secret, pem in self._keys(tenant_id):
            try:
                claims = verify_rs256(assertion, pem) if head.get("alg") == "RS256" and pem else verify_hs256(assertion, secret.encode())
            except AuthError as exc:
                last = exc
                continue
            aud = claims.get("aud")
            if claims.get("iss") != s.portal_sso_issuer or not (aud == s.portal_sso_audience or (isinstance(aud, list) and s.portal_sso_audience in aud)):
                raise AuthError("portal assertion issuer or audience mismatch")
            sub = str(claims.get("sub") or "")
            if not sub:
                raise AuthError("portal assertion missing subject")
            row = self.db.one("SELECT silas_role FROM intg_role_map WHERE tenant_id=? AND portal_role=? AND enabled=1", [tenant_id, str(claims.get("role", "")).lower()])
            role = row["silas_role"] if row else PortalSSO.ROLE_MAP.get(str(claims.get("role", "")).lower())
            if not role:
                raise Forbidden(f"portal role '{claims.get('role')}' is not permitted to use SILAS")
            return Principal(user_id="", tenant_id=tenant_id, role=role, email=claims.get("email", ""), display_name=claims.get("name", ""), via="portal_sso", scopes={f"portal:{sub}"}), claims
        raise last

    def login(self, assertion: str, *, ip: str = "", tenant_id: str | None = None) -> dict:
        tenant = tenant_id or self.app.settings.default_tenant
        p, claims = self._authenticate(tenant, assertion)
        sub = str(claims.get("sub"))
        jti, iat = claims.get("jti"), float(claims.get("iat", 0) or 0)
        if jti:
            if not insert_once(self.db, "intg_nonces", {"nonce": f"sso:{jti}", "tenant_id": tenant, "seen_at": now()}):
                self.audit.record(tenant, system="portal", direction="inbound", operation="sso.replay", ok=False, actor=sub, note="assertion reused")
                raise AuthError("this sign-in assertion was already used")
        elif not iat or now() - iat > 300:
            raise AuthError("assertions without a jti must carry a recent iat (under five minutes old)")
        if p.role == "admin" and not self.app.config.get("intg.sso_allow_admin", tenant, False):
            self.audit.record(tenant, system="portal", direction="inbound", operation="sso.admin_refused", ok=False, actor=sub)
            raise Forbidden("administrator sign-in through the portal is not enabled; sign in directly")
        ext = PortalSSO.external_id(p)
        existing = self.db.one("SELECT id, status FROM users WHERE tenant_id=? AND external_id=?", [tenant, ext])
        if existing and existing["status"] != "active":
            raise Forbidden("this account is not active")
        mapped = self._map_role(tenant, claims.get("role"), p.role)
        user = self.app.users.upsert_external(tenant, ext, role=mapped["silas_role"], email=p.email, display_name=p.display_name)
        principal = self.app.users.principal(user["id"])
        principal.via = "portal_sso"
        if mapped["custom_role"] and getattr(self.app, "sec", None):
            self._grant_custom(tenant, user["id"], mapped["custom_role"])
        sid = new_id("sso")
        exp = float(claims.get("exp", now() + 3600))
        self.db.insert("intg_sso_sessions", {"id": sid, "tenant_id": tenant, "user_id": user["id"], "portal_sub": sub, "jti": jti, "issued_at": now(), "expires_at": exp, "ip": ip})
        self.app.audit.record("auth.portal_sso", actor=user["id"], tenant_id=tenant, detail={"role": mapped["silas_role"], "session": sid})
        self.audit.record(tenant, system="portal", direction="inbound", operation="sso.login", ok=True, actor=user["id"], note=f"role {mapped['silas_role']}")
        return {"access_token": self.app.tokens.issue(principal), "session_id": sid, "user": {"id": user["id"], "role": mapped["silas_role"], "display_name": user["display_name"]}, "expires_in": self.app.tokens.ttl}

    def _map_role(self, tenant_id: str, portal_role, resolved: str) -> dict:
        row = self.db.one("SELECT silas_role, custom_role FROM intg_role_map WHERE tenant_id=? AND portal_role=? AND enabled=1", [tenant_id, str(portal_role or "").lower()])
        return {"silas_role": row["silas_role"] if row else resolved, "custom_role": row["custom_role"] if row else None}

    def _grant_custom(self, tenant_id: str, user_id: str, role_name: str) -> None:
        rbac = self.app.sec.rbac
        if any(a["role_name"] == role_name for a in rbac.assignments(tenant_id, user_id)):
            return
        sysp = Principal(user_id="system:sso", tenant_id=tenant_id, role="admin")
        try:
            rbac.assign(sysp, user_id, role_name=role_name, reason="granted by portal role mapping on sign-in")
        except NotFound:
            self.audit.record(tenant_id, system="portal", direction="internal", operation="sso.custom_role_missing", ok=False, note=role_name)

    def logout(self, tenant_id: str, *, portal_sub: str | None = None, user_id: str | None = None, actor: str | None = None) -> dict:
        """Back-channel logout: the portal tells SILAS a person signed out or was disabled."""
        if not (portal_sub or user_id):
            raise ValidationError("give portal_sub or user_id")
        sql, params = "SELECT DISTINCT user_id FROM intg_sso_sessions WHERE tenant_id=? AND ended_at IS NULL AND ", [tenant_id]
        rows = self.db.query(sql + ("portal_sub=?" if portal_sub else "user_id=?"), params + [portal_sub or user_id])
        ended = 0
        for r in rows:
            ended += self.db.execute("UPDATE intg_sso_sessions SET ended_at=? WHERE tenant_id=? AND user_id=? AND ended_at IS NULL", [now(), tenant_id, r["user_id"]])
            if getattr(self.app, "sec", None) and r["user_id"]:
                self.app.sec.authn.revoke_user(tenant_id, r["user_id"], actor=actor, reason="portal back-channel logout")
        self.audit.record(tenant_id, system="portal", direction="inbound", operation="sso.logout", ok=True, actor=actor, note=f"{ended} session(s) ended")
        return {"sessions_ended": ended}

    def sessions(self, tenant_id: str, *, user_id: str | None = None, active_only: bool = True, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, user_id, portal_sub, issued_at, expires_at, ended_at, ip FROM intg_sso_sessions WHERE tenant_id=?", [tenant_id]
        if user_id:
            sql, params = sql + " AND user_id=?", params + [user_id]
        if active_only:
            sql, params = sql + " AND ended_at IS NULL AND expires_at>?", params + [now()]
        return self.db.query(sql + " ORDER BY issued_at DESC LIMIT ?", params + [limit])

    def role_map_set(self, p: Principal, portal_role: str, silas_role: str, custom_role: str | None = None, enabled: bool = True) -> dict:
        from ..core.security import ROLES
        if silas_role not in ROLES:
            raise ValidationError(f"silas_role must be one of {list(ROLES)}")
        if silas_role == "admin" and not self.app.config.get("intg.sso_allow_admin", p.tenant_id, False):
            raise ValidationError("mapping a portal role to admin needs config intg.sso_allow_admin")
        if custom_role:
            self.app.sec.rbac.get_role(p.tenant_id, custom_role)
        key = portal_role.strip().lower()
        row = self.db.one("SELECT id FROM intg_role_map WHERE tenant_id=? AND portal_role=?", [p.tenant_id, key])
        data = {"silas_role": silas_role, "custom_role": custom_role, "enabled": int(enabled)}
        if row:
            self.db.update("intg_role_map", data, "id=?", [row["id"]])
        else:
            self.db.insert("intg_role_map", {"id": new_id("rmp"), "tenant_id": p.tenant_id, "portal_role": key, "created_at": now(), **data})
        self.app.audit.record("intg.role_map.set", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail=data)
        return self.role_map(p.tenant_id)

    def role_map(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT portal_role, silas_role, custom_role, enabled FROM intg_role_map WHERE tenant_id=? ORDER BY portal_role", [tenant_id])
