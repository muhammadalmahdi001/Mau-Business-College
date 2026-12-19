"""Batch 24: framework-neutral API gateway (API001, API019, SXSEC006, SXSEC007, SXSEC013, PA019, AI060 consumer).

The HTTP adapter (vbl/api/app.py, FastAPI, still unverified in this sandbox) delegates all request admission to this
class, so the behaviour that matters - who is calling, with which scope, how often, and what gets logged when the
service layer fails unexpectedly - is plain Python and is covered by tests/test_batch24_gateway.py.

  authenticate(headers, scope)   Bearer session token -> Principal(actor) | X-API-Key -> Principal(key, institution, scopes)
                                 Both are rate limited per principal; API keys must hold the requested scope.
  throttle_login(ip, email)      per-IP and per-account windows in front of the existing account lockout
  require_ai(institution_id)     refuses when the institution's AI kill switch is off (consumed by every AI route)
  record_exception(...)          unexpected (non-VBLError) failures go to the error log, never to the client
"""

import dataclasses
import os
from .errors import AuthFailed, Forbidden, RateLimited, ValidationFailed, VBLError

USER_LIMIT = int(
    os.environ.get("VBL_USER_RATE", "300")
)  # requests per window per signed-in user
KEY_LIMIT = int(
    os.environ.get("VBL_KEY_RATE", "120")
)  # requests per window per API key
LOGIN_IP_LIMIT = int(os.environ.get("VBL_LOGIN_IP_RATE", "20"))
LOGIN_ACCOUNT_LIMIT = int(os.environ.get("VBL_LOGIN_ACCOUNT_RATE", "10"))
WINDOW = int(os.environ.get("VBL_RATE_WINDOW", "60"))
RESET_IP_LIMIT = int(os.environ.get("VBL_RESET_IP_RATE", "10"))
RESET_ACCOUNT_LIMIT = int(os.environ.get("VBL_RESET_ACCOUNT_RATE", "5"))


_BAD_ARGUMENT = __import__("re").compile(
    r"got an unexpected keyword argument '(\w+)'|got multiple values for argument '(\w+)'"
)


@dataclasses.dataclass(frozen=True)
class Principal:
    kind: str  # 'user' | 'api_key'
    institution_id: str | None
    actor: object = (
        None  # security.Actor for users; None for API keys (keys never act as a person)
    )
    key_id: str | None = None
    scopes: tuple = ()
    remaining: int | None = None


class Gateway:
    def __init__(self, vbl, user_limit=None, key_limit=None, window=None):
        self.v = vbl
        self.user_limit, self.key_limit, self.window = (
            user_limit or USER_LIMIT,
            key_limit or KEY_LIMIT,
            window or WINDOW,
        )

    @staticmethod
    def _header(headers, name):
        for k, v in (headers or {}).items():
            if k.lower() == name:
                return v
        return None

    def authenticate(self, headers, scope=None, now_ts=None):
        auth, key = (
            self._header(headers, "authorization"),
            self._header(headers, "x-api-key"),
        )
        if auth and key:
            raise AuthFailed("send either a bearer token or an API key, not both")
        if auth:
            if not auth.startswith("Bearer "):
                raise AuthFailed("missing bearer token")
            actor = self.v.platform.actor_from_token(auth[7:])
            rl = self.v.settings.check_rate_limit(
                f"user:{actor.user_id}", self.user_limit, self.window, now_ts
            )
            return Principal(
                "user", actor.institution_id, actor=actor, remaining=rl["remaining"]
            )
        if key:
            if not scope:
                raise ValidationFailed("a scope is required for API-key routes")
            p = self.v.settings.authorize_api_key(key, scope)
            rl = self.v.settings.check_rate_limit(
                f"key:{p['key_id']}", self.key_limit, self.window, now_ts
            )
            return Principal(
                "api_key",
                p["institution_id"],
                key_id=p["key_id"],
                scopes=tuple(p["scopes"]),
                remaining=rl["remaining"],
            )
        raise AuthFailed("missing credentials")

    def throttle_login(self, ip, email, now_ts=None):
        """Checked before the password is verified so a guessing run is cut off even for non-existent accounts."""
        self.v.settings.check_rate_limit(
            f"login-ip:{ip or 'unknown'}", LOGIN_IP_LIMIT, self.window, now_ts
        )
        self.v.settings.check_rate_limit(
            f"login-acct:{(email or '').strip().lower()}",
            LOGIN_ACCOUNT_LIMIT,
            self.window,
            now_ts,
        )

    def throttle_reset(self, ip, email, now_ts=None):
        """Batch 41: forgot-password and reset-link attempts, per address and per account, in front of the service's own hourly cap."""
        self.v.settings.check_rate_limit(
            f"reset-ip:{ip or 'unknown'}", RESET_IP_LIMIT, self.window, now_ts
        )
        if email:
            self.v.settings.check_rate_limit(
                f"reset-acct:{str(email).strip().lower()}",
                RESET_ACCOUNT_LIMIT,
                self.window,
                now_ts,
            )

    def require_ai(self, institution_id):
        if not institution_id or not self.v.settings.ai_enabled(institution_id):
            raise Forbidden("AI features are switched off for this institution")

    def record_exception(self, institution_id, source, exc):
        """Returns the generic body to send; VBLErrors are expected outcomes and are not logged as faults."""
        if isinstance(exc, VBLError):
            return {"error": type(exc).__name__, "detail": str(exc)}, exc.status
        if isinstance(exc, TypeError):
            # Several handlers hand the request body to a service as keyword arguments. A client that sends a field the operation does not take (or repeats one
            # the server supplies itself) used to cause HTTP 500; that is the client's mistake, so say so and name the field.
            m = _BAD_ARGUMENT.search(str(exc))
            if m:
                return {
                    "error": "ValidationFailed",
                    "detail": f"the request body has a field this operation does not accept: {m.group(1) or m.group(2)}",
                }, 422
        if institution_id:
            self.v.settings.log_error(
                institution_id, source, f"{type(exc).__name__}: {exc}", severity="ERROR"
            )
        return {
            "error": "InternalError",
            "detail": "unexpected error; it has been logged",
        }, 500
