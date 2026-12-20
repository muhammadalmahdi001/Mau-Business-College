"""Authentication primitives used by the SILAS platform (SEC is a later batch; this is the minimum required so every
batch-1 endpoint is authenticated + authorised).  Also: portal SSO (INTG003 foundation), API-key encryption (MOD028)."""
from __future__ import annotations
import base64, hashlib, hmac, json, time, uuid
from dataclasses import dataclass, field
from ..errors import AuthError, DependencyMissing, Forbidden, ValidationError

ROLES = ("student", "trainer", "staff", "registrar", "admin")

PERMISSIONS: dict[str, set[str]] = {
    "chat.use": set(ROLES),
    "chat.moderate": {"admin", "registrar"},
    "knowledge.read": set(ROLES),
    "knowledge.write": {"staff", "registrar", "admin", "trainer"},
    "knowledge.approve": {"registrar", "admin"},
    "knowledge.admin": {"admin"},
    "edu.use": set(ROLES),
    "edu.teach": {"trainer", "staff", "registrar", "admin"},
    "edu.analytics": {"trainer", "staff", "registrar", "admin"},
    "doc.use": set(ROLES),
    "doc.admin": {"admin"},
    "ana.use": set(ROLES),
    "ana.admin": {"admin", "registrar"},
    "web.use": set(ROLES),
    "web.admin": {"admin", "registrar"},
    "agt.use": set(ROLES),
    "agt.build": {"trainer", "staff", "registrar", "admin"},
    "agt.approve": {"staff", "registrar", "admin"},
    "agt.admin": {"admin"},
    "ins.use": set(ROLES),
    "ins.trainer": {"trainer", "staff", "registrar", "admin"},
    "ins.manage": {"staff", "registrar", "admin"},
    "ins.desk": {"staff", "registrar", "admin"},
    "ins.approve": {"registrar", "admin"},
    "ins.analytics": {"staff", "registrar", "admin"},
    "ins.admin": {"admin"},
    "res.use": set(ROLES),
    "res.admin": {"admin", "registrar"},
    "res.archive.publish": {"trainer", "staff", "registrar", "admin"},
    "models.use": set(ROLES),
    "models.admin": {"admin"},
    "platform.admin": {"admin"},
    "platform.read": {"admin", "staff", "registrar"},
    "audit.read": {"admin"},
    "memory.institutional.write": {"admin", "registrar"},
    "sec.use": set(ROLES),
    "sec.officer": {"registrar", "admin"},
    "sec.audit": {"registrar", "admin"},
    "sec.prompts.read": {"admin"},
    "sec.admin": {"admin"},
    "intg.use": set(ROLES),
    "intg.read": {"staff", "registrar", "admin"},
    "intg.sync": {"registrar", "admin"},
    "intg.admin": {"admin"},
    "adm.report": set(ROLES),
    "ops.read": {"staff", "registrar", "admin"},
    "ops.admin": {"admin"},
    "adm.use": {"staff", "registrar", "admin"},
    "adm.moderate": {"registrar", "admin"},
    "adm.admin": {"admin"},
}


@dataclass
class Principal:
    user_id: str
    tenant_id: str
    role: str = "student"
    email: str = ""
    display_name: str = ""
    scopes: set[str] = field(default_factory=set)
    via: str = "token"
    denied: set[str] = field(default_factory=set)      # SEC003: explicit per-user denies always win

    def can(self, permission: str) -> bool:
        if permission in self.denied:
            return False
        return self.role in PERMISSIONS.get(permission, set()) or permission in self.scopes

    def require(self, permission: str):
        if not self.can(permission):
            raise Forbidden(f"Role '{self.role}' lacks permission '{permission}'")


def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class TokenService:
    """HS256 JWT issue/verify using only the standard library."""

    def __init__(self, secret: str, ttl_s: int = 8 * 3600, issuer: str = "silas"):
        if not secret or len(secret) < 16:
            raise ValidationError("token secret must be at least 16 characters")
        self.secret = secret.encode()
        self.ttl = ttl_s
        self.issuer = issuer
        self.check = None          # SEC001: optional callable(claims) that raises AuthError for revoked tokens

    def issue(self, principal: Principal, ttl_s: int | None = None) -> str:
        now_ = int(time.time())
        claims = {"iss": self.issuer, "sub": principal.user_id, "tid": principal.tenant_id, "role": principal.role,
                  "email": principal.email, "name": principal.display_name, "scp": sorted(principal.scopes),
                  "iat": now_, "exp": now_ + (ttl_s or self.ttl), "jti": uuid.uuid4().hex[:24]}
        return sign_hs256(claims, self.secret)

    def verify(self, token: str) -> Principal:
        claims = verify_hs256(token, self.secret)
        if claims.get("iss") != self.issuer:
            raise AuthError("wrong token issuer")
        if self.check is not None:
            self.check(claims)
        return Principal(user_id=claims["sub"], tenant_id=claims["tid"], role=claims.get("role", "student"),
                         email=claims.get("email", ""), display_name=claims.get("name", ""), scopes=set(claims.get("scp", [])))


def sign_hs256(claims: dict, secret: bytes) -> str:
    head = _b64e(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = _b64e(json.dumps(claims, separators=(",", ":")).encode())
    sig = hmac.new(secret, f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{_b64e(sig)}"


def _split(token: str):
    parts = (token or "").split(".")
    if len(parts) != 3:
        raise AuthError("malformed token")
    try:
        return json.loads(_b64d(parts[0])), json.loads(_b64d(parts[1])), parts
    except Exception as exc:
        raise AuthError("malformed token") from exc


def _check_times(claims: dict, leeway: int = 30):
    t = time.time()
    if "exp" in claims and t > float(claims["exp"]) + leeway:
        raise AuthError("token expired")
    if "nbf" in claims and t + leeway < float(claims["nbf"]):
        raise AuthError("token not yet valid")


def verify_hs256(token: str, secret: bytes) -> dict:
    head, claims, parts = _split(token)
    if head.get("alg") != "HS256":
        raise AuthError("unsupported algorithm")
    expect = hmac.new(secret, f"{parts[0]}.{parts[1]}".encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(expect, _b64d(parts[2])):
        raise AuthError("bad token signature")
    _check_times(claims)
    return claims


def verify_rs256(token: str, public_key_pem: str) -> dict:
    try:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding
    except ImportError as exc:  # pragma: no cover
        raise DependencyMissing("cryptography", "RS256 portal SSO") from exc
    head, claims, parts = _split(token)
    if head.get("alg") != "RS256":
        raise AuthError("unsupported algorithm")
    key = serialization.load_pem_public_key(public_key_pem.encode())
    try:
        key.verify(_b64d(parts[2]), f"{parts[0]}.{parts[1]}".encode(), padding.PKCS1v15(), hashes.SHA256())
    except Exception as exc:
        raise AuthError("bad token signature") from exc
    _check_times(claims)
    return claims


class PortalSSO:
    """Single sign-on with the MAU BUSINESS COLLEGE portal (INTG003 foundation).

    The portal issues a short-lived signed assertion (HS256 shared secret or RS256 public key). SILAS verifies issuer,
    audience and expiry, maps the portal role to a SILAS role, and returns a Principal. Unknown roles are denied.
    """
    ROLE_MAP = {"student": "student", "learner": "student", "trainer": "trainer", "lecturer": "trainer", "instructor": "trainer",
                "staff": "staff", "registrar": "registrar", "admin": "admin", "administrator": "admin", "superadmin": "admin"}

    def __init__(self, *, secret: str = "", public_key_pem: str = "", issuer: str = "mau-portal", audience: str = "silas",
                 tenant_id: str = "mau-business-college"):
        if not secret and not public_key_pem:
            raise ValidationError("portal SSO needs a shared secret or public key")
        self.secret, self.pem, self.issuer, self.audience, self.tenant_id = secret.encode(), public_key_pem, issuer, audience, tenant_id

    def authenticate(self, assertion: str) -> Principal:
        head, _, _ = _split(assertion)
        claims = verify_rs256(assertion, self.pem) if head.get("alg") == "RS256" and self.pem else (
            verify_hs256(assertion, self.secret) if self.secret else (_ for _ in ()).throw(AuthError("no verifier for algorithm")))
        if claims.get("iss") != self.issuer:
            raise AuthError("portal assertion issuer mismatch")
        aud = claims.get("aud")
        if (aud if isinstance(aud, str) else None) != self.audience and not (isinstance(aud, list) and self.audience in aud):
            raise AuthError("portal assertion audience mismatch")
        role = self.ROLE_MAP.get(str(claims.get("role", "")).lower())
        if not role:
            raise Forbidden(f"portal role '{claims.get('role')}' is not permitted to use SILAS")
        sub = str(claims.get("sub") or "")
        if not sub:
            raise AuthError("portal assertion missing subject")
        return Principal(user_id="", tenant_id=self.tenant_id, role=role, email=claims.get("email", ""),
                         display_name=claims.get("name", ""), via="portal_sso", scopes={f"portal:{sub}"})

    @staticmethod
    def external_id(p: Principal) -> str:
        for s in p.scopes:
            if s.startswith("portal:"):
                return s[7:]
        return ""


class SecretBox:
    """MOD028 / SEC014 foundation: authenticated encryption for provider API keys (Fernet from `cryptography`)."""

    def __init__(self, key: str = ""):
        try:
            from cryptography.fernet import Fernet
        except ImportError as exc:  # pragma: no cover
            raise DependencyMissing("cryptography", "API key encryption") from exc
        self._Fernet = Fernet
        self.key = key or Fernet.generate_key().decode()
        self._f = Fernet(self.key.encode())
        self.ephemeral = not key

    def encrypt(self, plaintext: str) -> str:
        return self._f.encrypt(plaintext.encode()).decode()

    def decrypt(self, ciphertext: str) -> str:
        from cryptography.fernet import InvalidToken
        try:
            return self._f.decrypt(ciphertext.encode()).decode()
        except InvalidToken as exc:
            raise ValidationError("cannot decrypt secret - wrong SILAS_FERNET_KEY?") from exc

    @staticmethod
    def fingerprint(secret: str) -> str:
        return "sha256:" + hashlib.sha256(secret.encode()).hexdigest()[:12]

    @staticmethod
    def mask(secret: str) -> str:
        return (secret[:3] + "…" + secret[-2:]) if len(secret) > 8 else "••••"
