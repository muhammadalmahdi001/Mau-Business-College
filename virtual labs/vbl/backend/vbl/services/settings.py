"""Batch 21: institution-level configuration, feature flags, API keys (auth + scope authorization), rate limiting,
error log and health/job monitoring. Admin operations need `user.manage`."""

import datetime as dt
import hashlib
import re
import secrets
import time
import zlib
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import (
    AuthFailed,
    Conflict,
    Forbidden,
    NotFound,
    RateLimited,
    ValidationFailed,
)
from ..security import require, require_institution

NAMESPACES = ("ai", "notification", "system", "environment")
KEY_RE = re.compile(r"^[a-z][a-z0-9_.]{0,63}$")
FLAG_RE = re.compile(r"^[a-z][a-z0-9_]{0,47}$")
MASK = re.compile(r"secret|token|password|key")
DOMAINS = (
    "student",
    "company",
    "accounting",
    "sales",
    "procurement",
    "inventory",
    "hr",
    "competency",
    "evidence",
    "assessment",
    "attachment",
    "scenario",
    "ai",
    "analytics",
    "webhook",
)
AI_KEYS = {
    "enabled": bool,
    "provider": str,
    "model": str,
    "max_tokens": int,
    "daily_budget_minor": int,
}


class SettingsService:
    def __init__(self, db):
        self.db = db

    def _admin(self, actor):
        require(actor, "user.manage")
        return require_institution(actor)

    # ---- PA010 / PA011 / PA012 / PA014: namespaced configuration -----------------------------------------------
    def set_config(self, actor, namespace, key, value):
        inst = self._admin(actor)
        if namespace not in NAMESPACES:
            raise ValidationFailed("namespace must be one of " + ", ".join(NAMESPACES))
        if not isinstance(key, str) or not KEY_RE.match(key):
            raise ValidationFailed(
                "key must be lower-case letters, digits, '_' or '.' (max 64)"
            )
        if (
            namespace == "ai"
            and key in AI_KEYS
            and (
                not isinstance(value, AI_KEYS[key])
                or (AI_KEYS[key] is int and isinstance(value, bool))
            )
        ):
            raise ValidationFailed(f"ai.{key} must be {AI_KEYS[key].__name__}")
        try:
            blob = dumps(value)
        except TypeError:
            raise ValidationFailed("value must be JSON-serialisable")
        if len(blob) > 4000:
            raise ValidationFailed("value too large (max 4000 chars)")
        with self.db.tx():
            old = self.db.one(
                "SELECT value FROM sys_config WHERE institution_id=? AND namespace=? AND key=?",
                (inst, namespace, key),
            )
            self.db.run(
                "INSERT INTO sys_config(institution_id,namespace,key,value,updated_by,updated_at) VALUES(?,?,?,?,?,?)"
                " ON CONFLICT(institution_id,namespace,key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (inst, namespace, key, blob, actor.user_id, now()),
            )
            record(
                self.db,
                actor,
                "config.set",
                "config",
                f"{namespace}.{key}",
                {"changed": old is not None, "secret": bool(MASK.search(key))},
            )

    def get_config(self, actor, namespace, key, default=None):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT value FROM sys_config WHERE institution_id=? AND namespace=? AND key=?",
            (inst, namespace, key),
        )
        return loads(r["value"]) if r else default

    def list_config(self, actor, namespace=None):
        inst = self._admin(actor)
        rows = self.db.all(
            "SELECT namespace,key,value,updated_by,updated_at FROM sys_config WHERE institution_id=?"
            + (" AND namespace=?" if namespace else "")
            + " ORDER BY namespace,key",
            (inst,) + ((namespace,) if namespace else ()),
        )
        for r in rows:
            r["value"] = "********" if MASK.search(r["key"]) else loads(r["value"])
        return rows

    def ai_enabled(self, institution_id):
        """AI060: the institution-wide kill switch (default on until switched off)."""
        r = self.db.one(
            "SELECT value FROM sys_config WHERE institution_id=? AND namespace='ai' AND key='enabled'",
            (institution_id,),
        )
        return True if r is None else bool(loads(r["value"]))

    # ---- PA013: feature flags ------------------------------------------------------------------------------------
    def set_flag(self, actor, name, enabled, rollout_pct=100):
        inst = self._admin(actor)
        if not isinstance(name, str) or not FLAG_RE.match(name):
            raise ValidationFailed("flag name must be lower_snake_case")
        if (
            not isinstance(enabled, bool)
            or isinstance(rollout_pct, bool)
            or not isinstance(rollout_pct, int)
            or not 0 <= rollout_pct <= 100
        ):
            raise ValidationFailed("enabled must be a boolean and rollout_pct 0-100")
        with self.db.tx():
            self.db.run(
                "INSERT INTO feature_flags(institution_id,name,enabled,rollout_pct,updated_by,updated_at) VALUES(?,?,?,?,?,?)"
                " ON CONFLICT(institution_id,name) DO UPDATE SET enabled=excluded.enabled,rollout_pct=excluded.rollout_pct,"
                "updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (inst, name, int(enabled), rollout_pct, actor.user_id, now()),
            )
            record(
                self.db,
                actor,
                "flag.set",
                "feature_flag",
                name,
                {"enabled": enabled, "rollout_pct": rollout_pct},
            )

    def is_enabled(self, actor, name, default=False):
        """Any signed-in user of the institution may ask; percentage rollouts are stable per user."""
        inst = require_institution(actor)
        f = self.db.one(
            "SELECT enabled,rollout_pct FROM feature_flags WHERE institution_id=? AND name=?",
            (inst, name),
        )
        if not f:
            return default
        return (
            bool(f["enabled"])
            and zlib.crc32(f"{name}:{actor.user_id}".encode()) % 100 < f["rollout_pct"]
        )

    def list_flags(self, actor):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT name,enabled,rollout_pct,updated_at FROM feature_flags WHERE institution_id=? ORDER BY name",
            (inst,),
        )

    # ---- PA016 / SXSEC006 / SXSEC007: API keys -------------------------------------------------------------------
    @staticmethod
    def _hash(secret):
        return hashlib.sha256(secret.encode()).hexdigest()

    def create_api_key(self, actor, name, scopes, expires_in_days=None):
        """Returns the secret ONCE; only its SHA-256 is stored."""
        inst = self._admin(actor)
        if not isinstance(name, str) or not name.strip():
            raise ValidationFailed("name required")
        if not isinstance(scopes, list) or not scopes:
            raise ValidationFailed("scopes required")
        for s in scopes:
            d, _, m = str(s).partition(":")
            if d not in DOMAINS or m not in ("read", "write"):
                raise ValidationFailed(
                    f"bad scope {s!r}; use <domain>:read|write with domain in {', '.join(DOMAINS)}"
                )
        if expires_in_days is not None and (
            isinstance(expires_in_days, bool)
            or not isinstance(expires_in_days, int)
            or expires_in_days <= 0
        ):
            raise ValidationFailed("expires_in_days must be a positive integer")
        secret = "vbl_" + secrets.token_urlsafe(32)
        exp = (
            (
                dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=expires_in_days)
            ).isoformat()
            if expires_in_days
            else None
        )
        with self.db.tx():
            kid = self.db.insert(
                "api_keys",
                institution_id=inst,
                name=name.strip(),
                prefix=secret[:8],
                key_hash=self._hash(secret),
                scopes=dumps(sorted(set(scopes))),
                created_by=actor.user_id,
                created_at=now(),
                expires_at=exp,
            )
            record(
                self.db,
                actor,
                "api_key.create",
                "api_key",
                kid,
                {"scopes": sorted(set(scopes))},
            )
        return {"id": kid, "secret": secret}

    def list_api_keys(self, actor):
        inst = self._admin(actor)
        rows = self.db.all(
            "SELECT id,name,prefix,scopes,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE institution_id=? ORDER BY created_at",
            (inst,),
        )
        for r in rows:
            r["scopes"] = loads(r["scopes"])
        return rows

    def revoke_api_key(self, actor, key_id):
        inst = self._admin(actor)
        k = self.db.one(
            "SELECT revoked_at FROM api_keys WHERE id=? AND institution_id=?",
            (key_id, inst),
        )
        if not k:
            raise NotFound("api key")
        if k["revoked_at"]:
            raise Conflict("already revoked")
        with self.db.tx():
            self.db.run("UPDATE api_keys SET revoked_at=? WHERE id=?", (now(), key_id))
            record(self.db, actor, "api_key.revoke", "api_key", key_id, {})

    def authenticate_api_key(self, secret):
        """SXSEC006: resolve a presented secret to {key_id, institution_id, scopes}; revoked/expired/unknown all look the same."""
        k = (
            self.db.one(
                "SELECT * FROM api_keys WHERE key_hash=?", (self._hash(secret or ""),)
            )
            if isinstance(secret, str)
            else None
        )
        if not k or k["revoked_at"] or (k["expires_at"] and k["expires_at"] <= now()):
            raise AuthFailed("invalid API key")
        self.db.run("UPDATE api_keys SET last_used_at=? WHERE id=?", (now(), k["id"]))
        return {
            "key_id": k["id"],
            "institution_id": k["institution_id"],
            "scopes": loads(k["scopes"]),
        }

    def authorize_api_key(self, secret, scope):
        """SXSEC007: authenticated AND holds the scope (`write` implies `read` for the same domain)."""
        p = self.authenticate_api_key(secret)
        d, _, m = scope.partition(":")
        if scope not in p["scopes"] and not (
            m == "read" and f"{d}:write" in p["scopes"]
        ):
            raise Forbidden(f"API key lacks scope {scope}")
        return p

    # ---- API019 / SXSEC013: rate limiting ------------------------------------------------------------------------
    def check_rate_limit(self, bucket, limit, window_seconds=60, now_ts=None):
        """Fixed-window counter; raises RateLimited when the window's budget is spent."""
        if not isinstance(bucket, str) or not bucket or limit < 1 or window_seconds < 1:
            raise ValidationFailed(
                "bucket, limit >= 1 and window_seconds >= 1 required"
            )
        ts = int(now_ts if now_ts is not None else time.time())
        w = ts - ts % window_seconds
        with self.db.tx():
            self.db.run(
                "DELETE FROM rate_limits WHERE bucket=? AND window_start<?", (bucket, w)
            )
            self.db.run(
                "INSERT INTO rate_limits(bucket,window_start,hits) VALUES(?,?,1) ON CONFLICT(bucket,window_start) DO UPDATE SET hits=hits+1",
                (bucket, w),
            )
            hits = self.db.one(
                "SELECT hits FROM rate_limits WHERE bucket=? AND window_start=?",
                (bucket, w),
            )["hits"]
        if hits > limit:
            raise RateLimited(
                f"rate limit exceeded; retry in {w + window_seconds - ts}s"
            )
        return {"remaining": limit - hits, "resets_in": w + window_seconds - ts}

    # ---- PA019: error monitoring -----------------------------------------------------------------------------------
    def log_error(self, institution_id, source, message, detail=None, severity="ERROR"):
        if (
            severity not in ("WARNING", "ERROR", "CRITICAL")
            or not source
            or not message
        ):
            raise ValidationFailed("source, message and a valid severity are required")
        return self.db.insert(
            "error_log",
            institution_id=institution_id,
            source=source,
            severity=severity,
            message=str(message)[:1000],
            detail=(str(detail)[:4000] if detail else None),
            created_at=now(),
        )

    def list_errors(self, actor, unresolved_only=True, limit=100):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT * FROM error_log WHERE institution_id=?"
            + (" AND resolved_at IS NULL" if unresolved_only else "")
            + " ORDER BY created_at DESC LIMIT ?",
            (inst, limit),
        )

    def resolve_error(self, actor, error_id):
        inst = self._admin(actor)
        e = self.db.one(
            "SELECT resolved_at FROM error_log WHERE id=? AND institution_id=?",
            (error_id, inst),
        )
        if not e:
            raise NotFound("error")
        if e["resolved_at"]:
            raise Conflict("already resolved")
        self.db.run(
            "UPDATE error_log SET resolved_by=?,resolved_at=? WHERE id=?",
            (actor.user_id, now(), error_id),
        )

    def error_summary(self, actor):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT source,severity,COUNT(*) n,MAX(created_at) last_seen FROM error_log WHERE institution_id=? AND resolved_at IS NULL GROUP BY source,severity ORDER BY n DESC",
            (inst,),
        )

    # ---- PA017 / PA018: health and background jobs ---------------------------------------------------------------
    def job_monitor(self, actor):
        """Integration event delivery (the platform's background work): counts by direction/status, stuck and dead-lettered items."""
        self._admin(actor)
        rows = self.db.all(
            "SELECT direction,status,COUNT(*) n FROM integration_events GROUP BY direction,status"
        )
        oldest = self.db.one(
            "SELECT MIN(created_at) t FROM integration_events WHERE direction='OUT' AND status IN ('PENDING','FAILED')"
        )["t"]
        return {
            "by_status": rows,
            "oldest_undelivered": oldest,
            "dead_letters": self.db.one(
                "SELECT COUNT(*) n FROM integration_events WHERE status='DEAD_LETTER'"
            )["n"],
            "retrying": self.db.one(
                "SELECT COUNT(*) n FROM integration_events WHERE status='FAILED'"
            )["n"],
        }

    def health(self, actor):
        inst = self._admin(actor)
        one = lambda q, a=(): self.db.one(q, a)["n"]
        jm = self.job_monitor(actor)
        status = "OK"
        crit = one(
            "SELECT COUNT(*) n FROM error_log WHERE institution_id=? AND severity='CRITICAL' AND resolved_at IS NULL",
            (inst,),
        )
        if crit or jm["dead_letters"]:
            status = "DEGRADED"
        return {
            "status": status,
            "database": one("SELECT 1 n") == 1,
            "users": one(
                "SELECT COUNT(*) n FROM users WHERE institution_id=?", (inst,)
            ),
            "companies": one(
                "SELECT COUNT(*) n FROM companies WHERE institution_id=?", (inst,)
            ),
            "unresolved_errors": one(
                "SELECT COUNT(*) n FROM error_log WHERE institution_id=? AND resolved_at IS NULL",
                (inst,),
            ),
            "critical_errors": crit,
            "dead_letters": jm["dead_letters"],
            "undelivered_events": jm["retrying"],
            "active_api_keys": one(
                "SELECT COUNT(*) n FROM api_keys WHERE institution_id=? AND revoked_at IS NULL",
                (inst,),
            ),
            "checked_at": now(),
        }
