"""SIL007 AI Request Gateway and SIL008 AI Response Gateway.

Every inbound call is admitted here: authentication, tenant status, maintenance mode, feature flag, rate limit, payload
limits, schema validation and idempotency.  Every outbound payload is shaped, redacted and measured here.
"""
from __future__ import annotations
import re, time, uuid
from dataclasses import dataclass, field
from typing import Any, Callable
from ..errors import (AuthError, Forbidden, MaintenanceMode, RateLimited, SilasError, ValidationError)
from .db import now
from .ratelimit import SlidingWindowLimiter
from .security import Principal

SECRET_PATTERNS = [
    (re.compile(r"\b(sk-[A-Za-z0-9_\-]{16,})"), "sk-***"),
    (re.compile(r"\b(hf_[A-Za-z0-9]{20,})"), "hf_***"),
    (re.compile(r"\b(AIza[0-9A-Za-z_\-]{30,})"), "AIza***"),
    (re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._\-]{16,}"), r"\1***"),
    (re.compile(r"(?i)(api[_-]?key[\"']?\s*[:=]\s*[\"']?)[A-Za-z0-9._\-]{12,}"), r"\1***"),
]


def redact_secrets(text: str) -> str:
    for pat, rep in SECRET_PATTERNS:
        text = pat.sub(rep, text)
    return text


ISSUED_KEYS = frozenset({"access_token", "client_secret", "signing_secret"})   # credentials deliberately issued once to their owner (SEC001, INTG021); never listed afterwards


def redact_obj(o: Any) -> Any:
    if isinstance(o, str):
        return redact_secrets(o)
    if isinstance(o, dict):
        return {k: (v if k in ISSUED_KEYS else "***" if re.search(r"(?i)secret|password|api_?key|token|ciphertext", str(k)) and isinstance(v, str) else redact_obj(v)) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [redact_obj(x) for x in o]
    return o


@dataclass
class RequestContext:
    request_id: str
    principal: Principal
    operation: str
    body: dict
    started: float = field(default_factory=time.perf_counter)
    idempotency_key: str | None = None
    client_ip: str = ""
    meta: dict = field(default_factory=dict)


Schema = dict[str, tuple]   # field -> (type, required, extra) e.g. {"message": (str, True, {"max": 8000})}


def validate_body(body: Any, schema: Schema) -> dict:
    if not isinstance(body, dict):
        raise ValidationError("JSON object body required")
    out, errors = {}, {}
    for name, spec in schema.items():
        typ, required = spec[0], spec[1]
        extra = spec[2] if len(spec) > 2 else {}
        if name not in body or body[name] is None:
            if required:
                errors[name] = "required"
            elif "default" in extra:
                out[name] = extra["default"]
            continue
        v = body[name]
        types = typ if isinstance(typ, tuple) else (typ,)
        if bool not in types and isinstance(v, bool):
            errors[name] = f"expected {types[0].__name__}"; continue
        if float in types and isinstance(v, int) and not isinstance(v, bool):
            v = float(v)
        if not isinstance(v, types):
            errors[name] = f"expected {'/'.join(t.__name__ for t in types)}"; continue
        if isinstance(v, str):
            if len(v) > extra.get("max", 100_000):
                errors[name] = f"longer than {extra.get('max', 100_000)} characters"; continue
            if len(v) < extra.get("min", 0):
                errors[name] = f"shorter than {extra['min']} characters"; continue
            if "pattern" in extra and not re.fullmatch(extra["pattern"], v):
                errors[name] = "invalid format"; continue
            if "choices" in extra and v not in extra["choices"]:
                errors[name] = f"must be one of {sorted(extra['choices'])}"; continue
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            if "min" in extra and v < extra["min"]:
                errors[name] = f"must be >= {extra['min']}"; continue
            if "max" in extra and v > extra["max"]:
                errors[name] = f"must be <= {extra['max']}"; continue
        if isinstance(v, list) and len(v) > extra.get("max_items", 1000):
            errors[name] = "too many items"; continue
        out[name] = v
    if errors:
        raise ValidationError("invalid request", detail={"fields": errors})
    return out


class RequestGateway:
    def __init__(self, app, *, per_user_per_min: int = 120, per_ip_per_min: int = 600, max_body_bytes: int = 5_000_000):
        self.app = app
        self.user_limiter = SlidingWindowLimiter(per_user_per_min, 60)
        self.ip_limiter = SlidingWindowLimiter(per_ip_per_min, 60)
        self.max_body = max_body_bytes
        self.exempt_users: set[str] = set()      # "tenant:user" keys the per-user limiter skips (set only by an in-process load test, for the length of the run)
        self.exempt_ips: set[str] = set()
        self._idem: dict[str, tuple[float, dict]] = {}

    def admit(self, principal: Principal, operation: str, body: dict | None = None, *, permission: str | None = None, feature: str | None = None,
              schema: Schema | None = None, client_ip: str = "", idempotency_key: str | None = None, raw_size: int = 0,
              allow_in_maintenance: bool = False) -> RequestContext:
        if raw_size > self.max_body:
            raise ValidationError("request body too large", detail={"max_bytes": self.max_body})
        if client_ip and client_ip not in self.exempt_ips:
            ok, retry = self.ip_limiter.check(client_ip)
            if not ok:
                raise RateLimited("too many requests from this address", detail={"retry_after": round(retry, 1)})
        self.app.tenants.assert_active(principal.tenant_id)
        if self.app.maintenance.active() and not allow_in_maintenance and principal.role != "admin":
            raise MaintenanceMode(self.app.maintenance.message())
        if permission:
            principal.require(permission)
        if feature:
            self.app.features.require(feature, principal.tenant_id, principal.user_id)
        ukey = f"{principal.tenant_id}:{principal.user_id}"
        ok, retry = (True, 0.0) if ukey in self.exempt_users else self.user_limiter.check(ukey)
        if not ok:
            raise RateLimited("rate limit exceeded", detail={"retry_after": round(retry, 1)})
        clean = validate_body(body if body is not None else {}, schema) if schema is not None else (body or {})
        return RequestContext(request_id="req_" + uuid.uuid4().hex[:16], principal=principal, operation=operation, body=clean,
                              idempotency_key=idempotency_key, client_ip=client_ip)

    def idempotent(self, ctx: RequestContext, fn: Callable[[], dict], ttl: float = 600) -> dict:
        if not ctx.idempotency_key:
            return fn()
        key = f"{ctx.principal.tenant_id}:{ctx.principal.user_id}:{ctx.operation}:{ctx.idempotency_key}"
        t = time.time()
        for k in [k for k, (ts, _) in self._idem.items() if ts < t - ttl]:
            del self._idem[k]
        if key in self._idem:
            return {**self._idem[key][1], "idempotent_replay": True}
        res = fn()
        self._idem[key] = (t, res)
        return res


class ResponseGateway:
    @staticmethod
    def ok(ctx: RequestContext | None, data: Any, *, status: int = 200, meta: dict | None = None) -> tuple[int, dict]:
        m = {"request_id": ctx.request_id if ctx else None, "elapsed_ms": round((time.perf_counter() - ctx.started) * 1000, 2) if ctx else None,
             "server_time": now()}
        if meta:
            m.update(meta)
        return status, {"data": redact_obj(data), "meta": m}

    @staticmethod
    def error(exc: Exception, ctx: RequestContext | None = None) -> tuple[int, dict]:
        if isinstance(exc, SilasError):
            status, body = exc.status, exc.to_dict()
        else:
            status, body = 500, {"error": {"code": "internal_error", "message": "unexpected server error", "detail": {}}}
        body["error"]["request_id"] = ctx.request_id if ctx else None
        body["error"]["message"] = redact_secrets(body["error"]["message"])
        return status, body

    @staticmethod
    def paginate(items: list, *, page: int = 1, per_page: int = 25) -> dict:
        per_page = max(1, min(per_page, 200))
        page = max(1, page)
        return {"items": items[(page - 1) * per_page: page * per_page], "page": page, "per_page": per_page, "total": len(items),
                "pages": max(1, -(-len(items) // per_page))}
