"""SEC001 RBAC, SXSEC003 password policy, password hashing, signed session tokens.
SXSEC002: tokens carry a session id (jti) so PlatformService can track, list, refresh and revoke them."""

import base64, dataclasses, hashlib, hmac, json, os, re, secrets, time
from .errors import NotConfigured, AuthFailed, Forbidden, ValidationFailed

ROLES = (
    "platform_admin",
    "institution_admin",
    "trainer",
    "assessor",
    "qa",
    "student",
    "employer_supervisor",
)

ROLE_PERMISSIONS = {
    "platform_admin": {"*"},
    "institution_admin": {
        "user.manage",
        "programme.manage",
        "programme.read",
        "cohort.manage",
        "company.create",
        "company.manage",
        "company.read_all",
        "competency.manage",
        "competency.read",
        "rubric.manage",
        "rubric.read",
        "audit.read",
        "evidence.read_all",
        "assessment.read_all",
        "role.read",
        "role.manage",
        "webhook.manage",
        "accounting.post",
        "accounting.read",
        "accounting.manage",
        "accounting.unlock",
        "trade.approve",
        "assurance.perform",
        "assurance.manage",
        "assurance.read",
    },
    "trainer": {
        "programme.read",
        "company.create",
        "company.manage",
        "company.read_all",
        "competency.read",
        "rubric.read",
        "evidence.read_all",
        "assessment.read_all",
        "cohort.manage",
        "accounting.post",
        "accounting.read",
        "accounting.manage",
        "trade.approve",
        "assurance.perform",
        "assurance.manage",
        "assurance.read",
    },
    "assessor": {
        "programme.read",
        "company.read_all",
        "competency.read",
        "rubric.read",
        "evidence.read_all",
        "assessment.read_all",
        "assessment.decide",
        "accounting.read",
        "assurance.read",
    },
    "qa": {
        "programme.read",
        "company.read_all",
        "competency.read",
        "rubric.read",
        "evidence.read_all",
        "assessment.read_all",
        "audit.read",
        "accounting.read",
        "assurance.read",
    },
    "student": {
        "programme.read",
        "company.create",
        "competency.read",
        "rubric.read",
        "evidence.create",
        "assessment.submit",
        "accounting.post",
        "accounting.read",
        "assurance.perform",
        "assurance.read",
    },
    "employer_supervisor": {"competency.read"},
}


# PA002/PA003 (batch 26): an institution may grant or withhold individual permissions per role. These rails are not editable.
ALL_PERMISSIONS = frozenset(
    p for perms in ROLE_PERMISSIONS.values() for p in perms if p != "*"
)
LOCKOUT_PROTECTED = {
    "institution_admin": {"user.manage", "role.manage", "role.read"}
}  # an admin cannot remove its own way back in
FORBIDDEN_GRANTS = {  # separation of duties: never grantable to these roles
    "student": {
        "assessment.decide",
        "assessment.read_all",
        "evidence.read_all",
        "user.manage",
        "role.manage",
        "audit.read",
        "trade.approve",
    },
    "employer_supervisor": {
        "assessment.decide",
        "assessment.read_all",
        "evidence.read_all",
        "user.manage",
        "role.manage",
        "audit.read",
        "trade.approve",
    },
    "trainer": {
        "assessment.decide",
        "user.manage",
        "role.manage",
    },  # trainers teach, assessors decide, admins administer
    "qa": {"assessment.decide", "user.manage", "role.manage"},
    "assessor": {"user.manage", "role.manage"},
}
EDITABLE_ROLES = tuple(r for r in ROLES if r != "platform_admin")


@dataclasses.dataclass(frozen=True)
class Actor:
    user_id: str
    institution_id: str | None
    role: str
    kind: str = "human"  # 'human' | 'ai' | 'system'
    grants: frozenset = frozenset()  # PA003: institution-level extra permissions for this role (filled by actor_from_token)
    denies: frozenset = (
        frozenset()
    )  # PA003: institution-level withheld permissions for this role
    limited: str | None = (
        None  # SXSEC001: 'mfa_enroll' = password-only session that may do nothing except enrol MFA
    )

    def can(self, perm):
        if self.limited:
            return False
        perms = ROLE_PERMISSIONS.get(self.role, set())
        if "*" in perms:
            return True
        if perm in self.denies:
            return False
        return perm in perms or perm in self.grants


def require(actor, perm):
    if actor is None or not actor.can(perm):
        raise Forbidden(f"missing permission: {perm}")


def require_institution(actor):
    if getattr(actor, "limited", None):
        raise Forbidden(
            "this session is limited to MFA enrolment; sign in again with your MFA code"
        )
    if actor.institution_id is None:
        raise Forbidden("institution context required")
    return actor.institution_id


def check_password_policy(pw):
    problems = []
    if len(pw) < 10:
        problems.append("at least 10 characters")
    if not re.search(r"[a-z]", pw):
        problems.append("a lowercase letter")
    if not re.search(r"[A-Z]", pw):
        problems.append("an uppercase letter")
    if not re.search(r"\d", pw):
        problems.append("a digit")
    if problems:
        raise ValidationFailed("password needs " + ", ".join(problems))


def hash_password(pw):
    salt = os.urandom(16)
    dk = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(pw, stored):
    try:
        _, salt, dk = stored.split("$")
        cand = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
        return hmac.compare_digest(cand.hex(), dk)
    except Exception:
        return False


def _secret():
    s = os.environ.get("VBL_SECRET")
    if not s:
        raise RuntimeError("VBL_SECRET environment variable must be set")
    return s.encode()


def new_jti():
    return secrets.token_hex(8)


def issue_token(user, ttl=8 * 3600, now=None, jti=None, scope=None):
    """jti (SXSEC002) identifies the session this token belongs to, so it can be listed/revoked later
    without invalidating every token for the user. Callers that don't track sessions may omit it."""
    claims = {
        "uid": user["id"],
        "jti": jti or new_jti(),
        "exp": int((now or time.time()) + ttl),
    }
    if scope:
        claims["scp"] = scope  # SXSEC001: limited-purpose token (see Actor.limited)
    body = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode()
    sig = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def read_token(token, now=None):
    """Returns {'uid':..., 'jti':..., 'exp':...}. Signature and expiry are verified here; session-level
    revocation (SXSEC002) is checked by the caller, since only PlatformService knows about sessions."""
    try:
        body, sig = token.split(".")
        good = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, good):
            raise ValueError
        data = json.loads(base64.urlsafe_b64decode(body))
    except Exception:
        raise AuthFailed("invalid token")
    if data["exp"] < (now or time.time()):
        raise AuthFailed("token expired")
    return data


# ---- VBI009/013 — portal integration: verifying an SSO assertion issued by
# MAU, and signing/verifying webhook payloads exchanged with it. Two
# separate secrets from VBL_SECRET above, so a leak of the student-facing
# token secret never grants portal-integration trust, and vice versa. -----
def _log_missing(name):
    import logging

    logging.getLogger("vbl").warning(
        "%s is not set; the feature that needs it answers 503 until it is", name
    )


def _portal_sso_secret():
    s = os.environ.get("PORTAL_SSO_SECRET")
    if not s:
        _log_missing("PORTAL_SSO_SECRET")
        raise NotConfigured("portal single sign-on is not set up on this server")
    return s.encode()


def verify_portal_assertion(assertion, now=None):
    """Verifies a signed SSO assertion issued by the MAU portal (see
    signing.ts issueSsoAssertion — same base64url(JSON)+hex-HMAC-SHA256
    shape, deliberately, so either side can be read by a human debugging
    without a decoder ring). Returns the claims dict. Does NOT check the
    nonce for replay — call PlatformService.redeem_sso_nonce for that,
    since only it has the database."""
    secret = (
        _portal_sso_secret()
    )  # not set up is a 503, and must not be mistaken for a bad assertion below
    try:
        encoded, sig = assertion.split(".")
        good = hmac.new(secret, encoded.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, good):
            raise ValueError("bad signature")
        pad = "=" * (-len(encoded) % 4)
        claims = json.loads(base64.urlsafe_b64decode(encoded + pad))
    except Exception as exc:
        raise AuthFailed(f"invalid SSO assertion: {exc}")
    if (
        claims.get("iss") != "kvbdtc-portal"
        or claims.get("aud") != "virtual-business-lab"
    ):
        raise AuthFailed("SSO assertion has the wrong issuer/audience")
    if claims.get("expiresAt", 0) < (now or time.time()):
        raise AuthFailed("SSO assertion expired")
    return claims


def _portal_webhook_secret():
    s = os.environ.get("PORTAL_WEBHOOK_SECRET")
    if not s:
        _log_missing("PORTAL_WEBHOOK_SECRET")
        raise NotConfigured("portal webhooks are not set up on this server")
    return s.encode()


def verify_portal_webhook_signature(timestamp, raw_body, signature):
    """Verifies an inbound portal->VBL webhook (VBI011). Mirrors the
    "<timestamp>.<raw body>" HMAC-SHA256 scheme events.ts's signPayload
    uses for outbound VBL->portal webhooks, so both sides share one
    mental model even though the two directions use different secrets."""
    if not signature:
        return False
    expected = hmac.new(
        _portal_webhook_secret(), f"{timestamp}.{raw_body}".encode(), hashlib.sha256
    ).hexdigest()
    try:
        return hmac.compare_digest(expected, signature)
    except Exception:
        return False


def _vbl_webhook_secret():
    s = os.environ.get("VBL_WEBHOOK_SECRET")
    if not s:
        _log_missing("VBL_WEBHOOK_SECRET")
        raise NotConfigured("outbound portal webhooks are not set up on this server")
    return s.encode()


def sign_vbl_webhook(timestamp, raw_body):
    """Signs an outbound VBL->portal webhook delivery (VBI013)."""
    return hmac.new(
        _vbl_webhook_secret(), f"{timestamp}.{raw_body}".encode(), hashlib.sha256
    ).hexdigest()


def sign_with_secret(secret, timestamp, raw_body):
    """VBI010/045 — same '<timestamp>.<body>' HMAC scheme as sign_vbl_webhook/
    verify_portal_webhook_signature, but takes an explicit secret so
    IntegrationService can sign/verify against a rotating DB-backed
    credential instead of only the single static env-var secret."""
    return hmac.new(
        secret.encode(), f"{timestamp}.{raw_body}".encode(), hashlib.sha256
    ).hexdigest()


def verify_with_secret(secret, timestamp, raw_body, signature):
    if not signature:
        return False
    expected = hmac.new(
        secret.encode(), f"{timestamp}.{raw_body}".encode(), hashlib.sha256
    ).hexdigest()
    try:
        return hmac.compare_digest(expected, signature)
    except Exception:
        return False


def api_key_actor(key_id, institution_id):
    """The identity an API key acts as: a read-only actor for the key's institution. It holds exactly the `qa` role's static permissions (no
    write permission at all) and deliberately NONE of the institution's role overrides, so editing a role can never widen what a key can do.
    The user id is not a user: it cannot sign in and no user row carries it."""
    if not institution_id:
        raise Forbidden("API keys belong to an institution")
    return Actor(f"apikey:{key_id}", institution_id, "qa", kind="system")
