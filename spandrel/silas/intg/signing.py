"""INTG021 API Authentication (portal <-> SILAS).

Two ways for the portal to call SILAS, both audited: a **service-account token** (SEC001: client id and secret exchanged for a short-lived bearer token) or a **signed request**: the portal signs
``METHOD \n path \n timestamp \n nonce \n sha256(body)`` with a shared secret and sends ``X-Silas-Timestamp``, ``X-Silas-Nonce`` and ``X-Silas-Signature``.  SILAS rejects requests whose timestamp is
more than five minutes off, whose nonce it has already seen (replay) or whose signature differs - compared in constant time.  The same scheme signs SILAS's own calls to portals that ask for it.
"""
from __future__ import annotations

import hashlib
import hmac

from ..core.db import now
from ..errors import AuthError, ValidationError
from .common import Clock, insert_once

MAX_SKEW_S = 300


def string_to_sign(method: str, path: str, timestamp: str, nonce: str, body: bytes) -> str:
    return "\n".join([method.upper(), path, timestamp, nonce, hashlib.sha256(body or b"").hexdigest()])


def sign(secret: str, method: str, path: str, body: bytes = b"", *, timestamp: str | None = None, nonce: str | None = None) -> dict:
    import secrets as _s
    ts, nn = timestamp or str(int(Clock.now())), nonce or _s.token_hex(8)
    sig = hmac.new(secret.encode(), string_to_sign(method, path, ts, nn, body).encode(), hashlib.sha256).hexdigest()
    return {"X-Silas-Timestamp": ts, "X-Silas-Nonce": nn, "X-Silas-Signature": sig}


class SignedRequests:
    def __init__(self, app, registry):
        self.app, self.db, self.registry = app, app.db, registry

    def verify(self, tenant_id: str, connector: str, method: str, path: str, body: bytes, headers: dict) -> dict:
        h = {k.lower(): v for k, v in headers.items()}
        ts, nonce, sig = h.get("x-silas-timestamp"), h.get("x-silas-nonce"), h.get("x-silas-signature")
        if not (ts and nonce and sig):
            raise AuthError("signed request headers are missing (X-Silas-Timestamp, X-Silas-Nonce, X-Silas-Signature)")
        try:
            skew = abs(Clock.now() - int(ts))
        except ValueError:
            raise AuthError("timestamp is not a number") from None
        if skew > MAX_SKEW_S:
            raise AuthError(f"timestamp is {int(skew)} seconds off; the limit is {MAX_SKEW_S}")
        if not 8 <= len(nonce) <= 64:
            raise AuthError("nonce must be 8-64 characters")
        row = self.db.one("SELECT secret_ct FROM intg_connectors WHERE tenant_id=? AND name=? AND enabled=1", [tenant_id, connector])
        if not row or not row["secret_ct"]:
            raise AuthError("unknown connector or no signing secret")
        secret = self.app.secret_box.decrypt(row["secret_ct"])
        good = hmac.new(secret.encode(), string_to_sign(method, path, ts, nonce, body).encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(good, sig.lower()):
            self.app.audit.record("intg.signature.bad", tenant_id=tenant_id, target=connector, outcome="denied")
            raise AuthError("signature does not match")
        if not insert_once(self.db, "intg_nonces", {"nonce": f"{connector}:{nonce}", "tenant_id": tenant_id, "seen_at": now()}):
            self.app.audit.record("intg.signature.replay", tenant_id=tenant_id, target=connector, outcome="denied")
            raise AuthError("this request was already received (replay)")
        self.purge_nonces()
        return {"verified": True, "connector": connector, "skew_s": round(skew, 1)}

    def purge_nonces(self) -> int:
        return self.db.execute("DELETE FROM intg_nonces WHERE seen_at<?", [now() - 2 * MAX_SKEW_S])

    def sign_for_connector(self, tenant_id: str, connector: str, method: str, path: str, body: bytes = b"") -> dict:
        row = self.db.one("SELECT secret_ct FROM intg_connectors WHERE tenant_id=? AND name=?", [tenant_id, connector])
        if not row or not row["secret_ct"]:
            raise ValidationError("connector has no secret")
        return sign(self.app.secret_box.decrypt(row["secret_ct"]), method, path, body)
