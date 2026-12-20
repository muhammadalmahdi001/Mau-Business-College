"""Standalone sign-in for Spandrel (works even when the main college portal is down).

One administrator is configured through the environment:
  SPANDREL_ADMIN_EMAIL          the sign-in email
  SPANDREL_ADMIN_PASSWORD_HASH  scrypt$<salt hex>$<hash hex>   (n=2**14, r=8, p=1, 32 bytes)
  SPANDREL_ADMIN_NAME           display name (optional)
The password itself is never stored or logged. Failed attempts are rate-limited per address and per email.

Optional: SPANDREL_GEMINI_API_KEY registers a Gemini provider (and model) on first sign-in so the assistant has a
language model without anyone pasting a key into the UI. The key lives only in the service environment.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import threading
import time

from ..errors import AuthError, RateLimited, ValidationError
from .framework import Response, Router

R = Router()
_lock = threading.Lock()
_fails: dict[str, list[float]] = {}
WINDOW_S, MAX_FAILS = 900, 8
_DUMMY = "scrypt$" + "00" * 16 + "$" + "00" * 32
_GEMINI_PROVIDER_ID = "prv_gemini_env"
_GEMINI_MODELS = ("gemini-2.5-flash",)


def _verify(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=2 ** 14, r=8, p=1, dklen=32)
        return hmac.compare_digest(got.hex(), hash_hex)
    except Exception:
        return False


def _recent(key: str) -> list[float]:
    t = time.time()
    with _lock:
        lst = [x for x in _fails.get(key, []) if t - x < WINDOW_S]
        _fails[key] = lst
        return lst


def _note_fail(*keys: str) -> None:
    with _lock:
        for k in keys:
            _fails.setdefault(k, []).append(time.time())


def _seed_gemini(app, tenant: str, actor: str) -> None:
    """Idempotently register the environment-supplied Gemini key. Never raises: sign-in must not depend on it."""
    key = os.environ.get("SPANDREL_GEMINI_API_KEY", "").strip()
    reg = getattr(app, "model_registry", None)
    if not key or reg is None:
        return
    try:
        if not reg.db.one("SELECT id FROM model_providers WHERE id=?", [_GEMINI_PROVIDER_ID]):
            reg.register_provider(tenant, "gemini", "Google Gemini (free tier)", api_key=key, provider_id=_GEMINI_PROVIDER_ID, actor=actor)
        for name in _GEMINI_MODELS:
            try:
                reg.register_model(tenant, _GEMINI_PROVIDER_ID, name, task="chat", capabilities=["chat", "stream"],
                                   context_window=1048576, max_output=8192, actor=actor)
            except Exception:
                pass  # already registered
    except Exception:
        pass


def _probe_gemini() -> None:
    """Log (never the key) how Google answers the configured key, so a failing model can be diagnosed."""
    import json
    import logging
    import re
    import urllib.error
    import urllib.request
    log = logging.getLogger("silas.gemini_probe")
    key = os.environ.get("SPANDREL_GEMINI_API_KEY", "").strip()
    if not key:
        log.info("gemini probe: no key configured")
        return
    base = "https://generativelanguage.googleapis.com/v1beta/"
    gen = json.dumps({"contents": [{"role": "user", "parts": [{"text": "Say OK"}]}]}).encode()
    tests = [("list_models", base + "models?pageSize=50", None)] + [
        ("gen_" + m, base + "models/" + m + ":generateContent", gen) for m in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest")]
    for name, url, data in tests:
        req = urllib.request.Request(url, data=data, headers={"x-goog-api-key": key, "Content-Type": "application/json"}, method="POST" if data else "GET")
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                txt = r.read().decode("utf-8", "replace")
                names = re.findall(r'"name": "models/([^"]+)"', txt)
                log.info("gemini probe %s: HTTP %s %s", name, r.status, ",".join(names[:40]) if names else re.sub(r"\s+", " ", txt)[:200])
        except urllib.error.HTTPError as e:
            log.info("gemini probe %s: HTTP %s %s", name, e.code, re.sub(r"\s+", " ", e.read().decode("utf-8", "replace")).replace(key, "***")[:300])
        except Exception as e:
            log.info("gemini probe %s: %s", name, str(e).replace(key, "***")[:200])


threading.Thread(target=_probe_gemini, daemon=True).start()


@R.add("POST", "/auth/login", auth=False)
def local_login(req, ctx):
    app = req.environ["silas.app"]
    data = req.json()
    email = str(data.get("email") or "").strip().lower()
    password = data.get("password")
    if not email or not isinstance(password, str) or not password:
        raise ValidationError("email and password are required")
    ip = (req.environ.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip() or req.environ.get("REMOTE_ADDR", ""))
    k_ip, k_email = "ip:" + ip, "em:" + email
    if len(_recent(k_ip)) >= MAX_FAILS * 2 or len(_recent(k_email)) >= MAX_FAILS:
        raise RateLimited("too many failed attempts; try again in a few minutes")
    cfg_email = os.environ.get("SPANDREL_ADMIN_EMAIL", "").strip().lower()
    cfg_hash = os.environ.get("SPANDREL_ADMIN_PASSWORD_HASH", "").strip()
    match = bool(cfg_email and cfg_hash) and hmac.compare_digest(email, cfg_email)
    ok = _verify(password, cfg_hash if match else _DUMMY) and match
    if not ok:
        _note_fail(k_ip, k_email)
        app.audit.record("auth.local_login_failed", tenant_id=app.settings.default_tenant, detail={"ip": ip})
        raise AuthError("Incorrect email or password.")
    name = os.environ.get("SPANDREL_ADMIN_NAME", "").strip() or "Administrator"
    tenant = app.settings.default_tenant
    user = app.users.upsert_external(tenant, "local:" + cfg_email, role="admin", email=cfg_email, display_name=name)
    principal = app.users.principal(user["id"])
    principal.via = "local_login"
    _seed_gemini(app, tenant, user["id"])
    app.audit.record("auth.local_login", actor=user["id"], tenant_id=tenant, detail={"role": "admin", "ip": ip})
    return Response(200, {"data": {"token": app.tokens.issue(principal), "user": {"id": user["id"], "role": "admin", "name": name, "tenant": tenant}}})
