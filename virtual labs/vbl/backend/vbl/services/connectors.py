"""Batch 52 - the one place the Lab talks to an outside system.

Outbound      every call to another system goes through here: https only (http for tests via VBL_WEBHOOK_ALLOW_HTTP), no private addresses,
              no redirects, a size cap, a timeout, and a transport that tests replace. Secrets never appear in an error message.
ConnectorSettings   per-institution configuration for each kind of connection; secrets are sealed with the data key and never read back.
ModelGateway  Anthropic Messages and OpenAI-compatible chat adapters, registered as AI providers (`anthropic:<model>`, `openai:<model>`), plus
              `complete()` for the role-plays and assistants. A model answer is only ever a suggestion: the existing output checks still apply and
              every caller has a rule-based fallback.
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request

from .. import crypto
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed, VBLError
from ..security import require, require_institution
from .webhooks import check_url, _NoRedirect

MAX_RESPONSE = 2_000_000


class ExternalError(VBLError):
    """The other system failed, was unreachable, or answered something unusable. Carries no secrets."""

    status = 502


class Response:
    def __init__(self, status, headers, body):
        self.status, self.headers, self.body = (
            status,
            {k.lower(): v for k, v in headers.items()},
            body,
        )

    def text(self):
        return self.body.decode("utf-8", "replace")

    def json(self):
        try:
            return json.loads(self.body.decode("utf-8"))
        except ValueError:
            raise ExternalError("the other system did not answer with JSON")

    @property
    def ok(self):
        return 200 <= self.status < 300


def default_transport(method, url, headers, body, timeout):
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, dict(r.headers.items()), r.read(MAX_RESPONSE + 1)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers.items()), e.read(MAX_RESPONSE + 1)
    except Exception as e:  # noqa: BLE001 - timeouts, resets, TLS errors
        raise ExternalError(f"could not reach the other system ({type(e).__name__})")


class Outbound:
    def __init__(self):
        self.transport = default_transport

    def request(
        self,
        method,
        url,
        headers=None,
        body=None,
        json_body=None,
        form=None,
        timeout=15,
        resolve=True,
        allow_http=False,
    ):
        if allow_http and url.startswith(
            "http://"
        ):  # a deployment-level choice (private object store); never a per-request one
            u = urllib.parse.urlparse(url)
            if not u.hostname or u.username or u.password:
                raise ValidationFailed(
                    "url must have a host and must not contain credentials"
                )
        else:
            check_url(url, resolve=resolve)
        h = dict(headers or {})
        if json_body is not None:
            body = json.dumps(json_body).encode()
            h.setdefault("Content-Type", "application/json")
        elif form is not None:
            body = urllib.parse.urlencode(form).encode()
            h.setdefault("Content-Type", "application/x-www-form-urlencoded")
        h.setdefault("Accept", "application/json")
        h.setdefault("User-Agent", "VirtualBusinessLab/52")
        status, rh, data = self.transport(method, url, h, body, timeout)
        if len(data) > MAX_RESPONSE:
            raise ExternalError("the other system's answer was too large")
        return Response(status, rh, data)


# ===================================================================================================== connector settings
KINDS = {
    "MODEL": {
        "config": ("provider", "base_url", "model", "max_tokens", "timeout"),
        "secrets": ("api_key",),
    },
    "OIDC": {
        "config": (
            "issuer",
            "client_id",
            "redirect_uri",
            "scopes",
            "email_claim",
            "role_claim",
            "role_map",
            "default_role",
            "allowed_domains",
            "mfa_amr",
            "auto_create",
            "authorization_endpoint",
            "token_endpoint",
            "jwks_uri",
        ),
        "secrets": ("client_secret",),
    },
    "LTI": {
        "config": (
            "issuer",
            "client_id",
            "deployment_id",
            "auth_url",
            "token_url",
            "jwks_uri",
            "kid",
        ),
        "secrets": ("private_key_pem",),
    },
    "ONEROSTER": {
        "config": ("base_url", "token_url", "client_id", "org_sourced_id", "page_size"),
        "secrets": ("client_secret",),
    },
    "ZOOM": {
        "config": ("api_base", "token_url", "account_id", "client_id"),
        "secrets": ("client_secret",),
    },
    "ISBN": {"config": ("url_template", "format"), "secrets": ()},
    "PAYMENT": {
        "config": (
            "provider",
            "base_url",
            "shortcode",
            "callback_url",
            "consumer_key",
            "environment",
        ),
        "secrets": ("consumer_secret", "passkey", "callback_token"),
    },
}


class ConnectorSettings:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _admin(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in administrators only")
        require(actor, "user.manage")
        return require_institution(actor)

    def put(self, actor, kind, config=None, secrets=None, enabled=True):
        inst = self._admin(actor)
        spec = KINDS.get(kind)
        if not spec:
            raise ValidationFailed("kind must be one of " + ", ".join(sorted(KINDS)))
        config, secrets = config or {}, secrets or {}
        if not isinstance(config, dict) or not isinstance(secrets, dict):
            raise ValidationFailed("config and secrets must be objects")
        bad = [k for k in list(config) if k not in spec["config"]] + [
            k for k in secrets if k not in spec["secrets"]
        ]
        if bad:
            raise ValidationFailed(f"not settings of {kind}: {', '.join(bad)}")
        for k, val in {**config, **secrets}.items():
            if not isinstance(val, (str, int, bool, list, dict)) or (
                isinstance(val, str) and len(val) > 8000
            ):
                raise ValidationFailed(f"{k} has an unusable value")
        for k in (
            "base_url",
            "issuer",
            "token_url",
            "endpoint",
            "api_base",
            "jwks_uri",
            "auth_url",
            "authorization_endpoint",
            "callback_url",
            "redirect_uri",
        ):
            if config.get(k):
                check_url(config[k], resolve=False)
        old = self.db.one(
            "SELECT * FROM connector_settings WHERE institution_id=? AND kind=?",
            (inst, kind),
        )
        merged = {**(loads(old["config"]) if old else {}), **config}
        sealed = loads(old["secrets"]) if old else {}
        for k, val in secrets.items():
            if val in (None, ""):
                sealed.pop(k, None)
            else:
                sealed[k] = crypto.seal(str(val))
        with self.db.tx():
            self.db.run(
                "INSERT INTO connector_settings(institution_id,kind,config,secrets,enabled,updated_by,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(institution_id,kind) DO UPDATE SET "
                "config=excluded.config,secrets=excluded.secrets,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (
                    inst,
                    kind,
                    dumps(merged),
                    dumps(sealed),
                    1 if enabled else 0,
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "connector.put",
                "connector",
                kind,
                {
                    "config_keys": sorted(config),
                    "secrets_set": sorted(secrets),
                    "enabled": bool(enabled),
                },
            )
        return self.view(actor, kind)

    def view(self, actor, kind):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM connector_settings WHERE institution_id=? AND kind=?",
            (inst, kind),
        )
        if not r:
            raise NotFound("connector " + str(kind))
        return {
            "kind": kind,
            "enabled": bool(r["enabled"]),
            "config": loads(r["config"]),
            "secrets_set": sorted(loads(r["secrets"])),
            "updated_at": r["updated_at"],
        }

    def list(self, actor):
        inst = self._admin(actor)
        have = {
            r["kind"]: r
            for r in self.db.all(
                "SELECT * FROM connector_settings WHERE institution_id=?", (inst,)
            )
        }
        return [
            {
                "kind": k,
                "configured": k in have,
                "enabled": bool(have[k]["enabled"]) if k in have else False,
                "secrets_set": sorted(loads(have[k]["secrets"])) if k in have else [],
            }
            for k in sorted(KINDS)
        ]

    def delete(self, actor, kind):
        inst = self._admin(actor)
        with self.db.tx():
            n = self.db.run(
                "DELETE FROM connector_settings WHERE institution_id=? AND kind=?",
                (inst, kind),
            ).rowcount
            if not n:
                raise NotFound("connector " + str(kind))
            record(self.db, actor, "connector.delete", "connector", kind, {})

    def load(self, inst, kind, required=True):
        """Internal: (config, secrets in clear) for a connector that is configured and switched on."""
        r = self.db.one(
            "SELECT * FROM connector_settings WHERE institution_id=? AND kind=?",
            (inst, kind),
        )
        if not r or not r["enabled"]:
            if required:
                raise Conflict(
                    f"the {kind} connection is not set up (an administrator sets it in Connections)"
                )
            return None, None
        return loads(r["config"]), {
            k: crypto.unseal(v) for k, v in loads(r["secrets"]).items()
        }


# ===================================================================================================== model adapters
def _env_model():
    p = os.environ.get("VBL_AI_PROVIDER", "").strip().lower()
    if not p:
        return None
    return {
        "provider": p,
        "base_url": os.environ.get("VBL_AI_BASE_URL", ""),
        "model": os.environ.get("VBL_AI_MODEL", ""),
        "max_tokens": int(os.environ.get("VBL_AI_MAX_TOKENS", "600")),
    }, {"api_key": os.environ.get("VBL_AI_API_KEY", "")}


class ModelGateway:
    """No model is bundled. An administrator (or the environment) points a provider name at an endpoint and a key; until then every caller uses its rules."""

    DEFAULT_BASE = {
        "anthropic": "https://api.anthropic.com",
        "openai": "https://api.openai.com",
    }

    def __init__(self, v):
        self.v, self.db = v, v.db

    def _cfg(self, inst, provider):
        cfg, sec = self.v.connectors.load(inst, "MODEL", required=False)
        if cfg is None:
            env = _env_model()
            cfg, sec = env if env else (None, None)
        if not cfg or cfg.get("provider") != provider or not (sec or {}).get("api_key"):
            raise ExternalError(f"no {provider} connection is configured")
        return cfg, sec

    def available(self, inst):
        cfg, sec = self.v.connectors.load(inst, "MODEL", required=False)
        if cfg is None:
            env = _env_model()
            cfg, sec = env if env else (None, None)
        return bool(
            cfg
            and (sec or {}).get("api_key")
            and cfg.get("provider") in ("anthropic", "openai")
        )

    def call(self, inst, provider, model, system, user_text, max_tokens=None):
        cfg, sec = self._cfg(inst, provider)
        base = (cfg.get("base_url") or self.DEFAULT_BASE[provider]).rstrip("/")
        model = model if model and model != "default" else cfg.get("model")
        if not model:
            raise ExternalError("no model name is configured")
        mt = int(max_tokens or cfg.get("max_tokens") or 600)
        timeout = int(cfg.get("timeout") or 20)
        if provider == "anthropic":
            r = self.v.outbound.request(
                "POST",
                base + "/v1/messages",
                {"x-api-key": sec["api_key"], "anthropic-version": "2023-06-01"},
                json_body={
                    "model": model,
                    "max_tokens": mt,
                    "system": system,
                    "messages": [{"role": "user", "content": user_text}],
                },
                timeout=timeout,
            )
            if not r.ok:
                raise ExternalError(f"the model service answered {r.status}")
            d = r.json()
            text = "".join(
                b.get("text", "")
                for b in d.get("content", [])
                if isinstance(b, dict) and b.get("type") == "text"
            )
            u = d.get("usage") or {}
            return {
                "text": text,
                "tokens_in": int(u.get("input_tokens", 0)),
                "tokens_out": int(u.get("output_tokens", 0)),
                "proposals": [],
            }
        r = self.v.outbound.request(
            "POST",
            base + "/v1/chat/completions",
            {"Authorization": "Bearer " + sec["api_key"]},
            json_body={
                "model": model,
                "max_tokens": mt,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_text},
                ],
            },
            timeout=timeout,
        )
        if not r.ok:
            raise ExternalError(f"the model service answered {r.status}")
        d = r.json()
        try:
            text = d["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError):
            raise ExternalError("the model service answered in an unexpected shape")
        u = d.get("usage") or {}
        return {
            "text": text,
            "tokens_in": int(u.get("prompt_tokens", 0)),
            "tokens_out": int(u.get("completion_tokens", 0)),
            "proposals": [],
        }

    def provider(self, name):
        """A function for AiGovernanceService.register_provider(name, fn). The institution comes in the context."""

        def fn(model, system, user_text, context):
            return self.call(
                (context or {}).get("institution_id"), name, model, system, user_text
            )

        return fn

    def complete(self, actor, task, system, user_text, max_tokens=None):
        """For role-plays and assistants: the institution's route for `task` (falling back to `chat`), the first real model that works. Returns
        {'text','model'} or None when no real model is set up or every one failed - the caller then uses its rules. Cost is logged and counts
        against the institution's AI budget."""
        inst = require_institution(actor)
        if not self.v.settings.ai_enabled(inst) or not self.available(inst):
            return None
        b = self.db.one("SELECT * FROM ai_budgets WHERE institution_id=?", (inst,))
        if b and self.v.ai.spend(inst) + self.spend(inst) >= b["monthly_cap_micro"]:
            return None
        cfg, _ = self.v.connectors.load(inst, "MODEL", required=False) or (None, None)
        cfg = cfg or (_env_model() or ({},))[0]
        routes = [
            m
            for m in self.v.ai.route_for(inst, task) + self.v.ai.route_for(inst, "chat")
            if m.split(":", 1)[0] in ("anthropic", "openai")
        ]
        routes = routes or [f"{cfg.get('provider', 'anthropic')}:default"]
        for m in routes:
            prov, model = m.split(":", 1)
            try:
                res = self.call(inst, prov, model, system, user_text, max_tokens)
            except ExternalError as e:
                self._log(inst, actor.user_id, task, m, 0, 0, False, str(e))
                continue
            if self.v.ai.validate_output(res["text"], system):
                self._log(
                    inst,
                    actor.user_id,
                    task,
                    m,
                    res["tokens_in"],
                    res["tokens_out"],
                    False,
                    "output failed the checks",
                )
                continue
            self._log(
                inst,
                actor.user_id,
                task,
                m,
                res["tokens_in"],
                res["tokens_out"],
                True,
                None,
            )
            return {"text": res["text"], "model": m}
        return None

    def _log(self, inst, user_id, task, model, tin, tout, ok, err):
        from .ai_governance import COST_PER_1K

        pin, pout = COST_PER_1K.get(model, (0, 0))
        self.db.insert(
            "model_calls",
            id=new_id(),
            institution_id=inst,
            user_id=user_id,
            task=task,
            model=model,
            tokens_in=tin,
            tokens_out=tout,
            cost_micro=(tin * pin + tout * pout) // 1000,
            ok=1 if ok else 0,
            error=err,
            created_at=now(),
        )

    def spend(self, inst, month=None):
        month = month or now()[:7]
        return self.db.one(
            "SELECT COALESCE(SUM(cost_micro),0) s FROM model_calls WHERE institution_id=? AND created_at LIKE ?",
            (inst, month + "%"),
        )["s"]

    def test(self, actor):
        inst = require_institution(actor)
        require(actor, "user.manage")
        cfg, _ = self.v.connectors.load(inst, "MODEL", required=False)
        cfg = cfg or (_env_model() or ({},))[0]
        if not cfg:
            raise Conflict("no model connection is set up")
        try:
            r = self.call(
                inst,
                cfg["provider"],
                cfg.get("model") or "default",
                "Reply with the single word OK.",
                "ping",
                16,
            )
        except ExternalError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True, "reply_chars": len(r["text"])}


def parse_json_object(text):
    """A model was asked for one JSON object; accept it with or without a code fence. None when it is not one."""
    t = (text or "").strip()
    if t.startswith("```"):
        t = t.strip("`")
        t = t[t.find("{") :] if "{" in t else t
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b < a:
        return None
    try:
        d = json.loads(t[a : b + 1])
    except ValueError:
        return None
    return d if isinstance(d, dict) else None
