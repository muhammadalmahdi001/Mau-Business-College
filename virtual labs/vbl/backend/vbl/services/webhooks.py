"""Batch 27 - API017 Webhook Engine: signed, retried, idempotent outbound events to an institution's own systems.

How an event is born: nothing in the domain services calls this module. Every business action already writes a row to the append-only
audit trail, so `dispatch()` reads audit rows newer than its cursor and turns the business ones into deliveries for every subscription of
that institution that asked for that event type. One audit row therefore yields exactly one delivery per subscription (UNIQUE
(subscription_id, event_id)), re-running dispatch is harmless, and a new domain action is deliverable the day it starts being audited.
Security-sensitive actions (auth, MFA, secrets, API keys, roles, config, backups ...) are never delivered (DENY_PREFIXES).

Payloads are deliberately thin: {id, type, occurred_at, institution_id, entity, entity_id, api_version}. No amounts, names or free text leave
the system by push; the receiver fetches what it needs from the read API (/api/v1/...) with its own API key, so the receiver's access is
bounded by the key's scopes and not by what this module chose to serialise.

Delivery: POST JSON, signed  X-VBL-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>  (verify with verify_signature(); reject if t is
older than your tolerance to stop replays). 2xx = delivered. Anything else, a timeout, a redirect, or a connection error is retried with
backoff (1m, 5m, 30m, 2h, 12h); the 6th failure makes the delivery DEAD and an administrator can redeliver it. Ten dead deliveries in a row
disable the subscription (reason recorded) so a dead endpoint does not keep consuming the queue.

Receiver URLs: https only (http with VBL_WEBHOOK_ALLOW_HTTP=1), no credentials in the URL, and every address the host resolves to must be public
(no loopback / private / link-local / metadata addresses) unless VBL_WEBHOOK_ALLOW_PRIVATE=1. The check runs when the subscription is saved AND
again immediately before each delivery. Redirects are not followed. Known limit: the name is resolved a second time by the HTTP client, so a
hostile DNS server could answer differently between the check and the connect (DNS rebinding); egress firewalling is the real control.
"""

import hashlib
import hmac
import ipaddress
import json
import os
import secrets
import socket
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse
from .. import crypto
from ..audit import record
from ..db import new_id, now
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require, require_institution

BACKOFF = (60, 300, 1800, 7200, 43200)  # seconds before attempt 2..6
MAX_ATTEMPTS = len(BACKOFF) + 1
DISABLE_AFTER_DEAD = 10
MAX_SUBSCRIPTIONS = 20
TIMEOUT = 10
LEASE = 120  # seconds a worker owns a delivery it has claimed; a crashed worker's claim simply expires
DENY_PREFIXES = (
    "auth.",
    "mfa.",
    "secret.",
    "api_key.",
    "integration.credential",
    "user.reset_password",
    "device.",
    "security",
    "role.",
    "config.",
    "consent.",
    "backup.",
    "retention.",
    "upload.",
    "webhook.",
    "flag.",
    "print.",
    "export.",
    "financial_data.",
    "portfolio.",
)
TEST_EVENT = "webhook.test"


def event_deliverable(action):
    return (
        bool(action) and not action.startswith(DENY_PREFIXES) and action != TEST_EVENT
    )


def sign(secret, body, ts=None):
    ts = int(ts if ts is not None else time.time())
    mac = hmac.new(
        secret.encode(), f"{ts}.".encode() + body, hashlib.sha256
    ).hexdigest()
    return f"t={ts},v1={mac}"


def verify_signature(secret, body, header, tolerance=300, now_ts=None):
    """For receivers (and our tests): True only if the signature matches AND the timestamp is within tolerance seconds."""
    try:
        parts = dict(p.split("=", 1) for p in header.split(","))
        ts, mac = int(parts["t"]), parts["v1"]
    except (AttributeError, KeyError, ValueError):
        return False
    if abs((now_ts if now_ts is not None else time.time()) - ts) > tolerance:
        return False
    return hmac.compare_digest(
        mac,
        hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest(),
    )


def check_url(url, resolve=True):
    """Raises ValidationFailed unless the URL is an acceptable receiver. Returns the parsed URL."""
    if not isinstance(url, str) or not url.strip() or len(url) > 2000:
        raise ValidationFailed("url is required")
    u = urlparse(url.strip())
    allow_http = os.environ.get("VBL_WEBHOOK_ALLOW_HTTP") == "1"
    if u.scheme != "https" and not (allow_http and u.scheme == "http"):
        raise ValidationFailed("url must use https")
    if not u.hostname or u.username or u.password:
        raise ValidationFailed("url must have a host and must not contain credentials")
    if resolve and os.environ.get("VBL_WEBHOOK_ALLOW_PRIVATE") != "1":
        try:
            infos = socket.getaddrinfo(
                u.hostname,
                u.port or (443 if u.scheme == "https" else 80),
                type=socket.SOCK_STREAM,
            )
        except socket.gaierror:
            raise ValidationFailed("the host in url cannot be resolved")
        for info in infos:
            ip = ipaddress.ip_address(info[4][0].split("%")[0])
            if not ip.is_global:
                raise ValidationFailed(
                    "url resolves to a non-public address; receivers must be reachable on the public internet"
                )
    return u


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def http_send(url, body, headers, timeout=TIMEOUT):
    """Default transport. Returns (status_code, error_text|None). Never raises."""
    req = urllib.request.Request(url, data=body, method="POST", headers=headers)
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as r:
            r.read(256)
            return r.status, None
    except urllib.error.HTTPError as e:
        return e.code, f"HTTP {e.code}"
    except Exception as e:  # noqa: BLE001 - timeouts, resets, TLS errors ...
        return None, f"{type(e).__name__}: {e}"[:300]


def _events_ok(events):
    if not isinstance(events, list) or not events or len(events) > 50:
        raise ValidationFailed(
            'events must be a non-empty list (use ["*"] for every business event)'
        )
    out = []
    for e in events:
        if not isinstance(e, str) or not e.strip() or len(e) > 80:
            raise ValidationFailed(
                "each event must be a string such as 'journal.post', 'assessment.*' or '*'"
            )
        e = e.strip()
        if e != "*" and not all(c.isalnum() or c in "._*-" for c in e):
            raise ValidationFailed(f"bad event pattern {e!r}")
        out.append(e)
    return sorted(set(out))


def _matches(patterns, etype):
    for p in patterns:
        if p == "*" or p == etype or (p.endswith(".*") and etype.startswith(p[:-1])):
            return True
    return False


class WebhookService:
    def __init__(self, db, sender=None, clock=time.time):
        self.db, self.sender, self.clock = db, sender or http_send, clock

    # ---- subscriptions ----------------------------------------------------------------------------------------
    def _sub(self, inst, sid):
        s = self.db.one(
            "SELECT * FROM webhook_subscriptions WHERE id=? AND institution_id=? AND status<>'DELETED'",
            (sid, inst),
        )
        if not s:
            raise NotFound("webhook subscription")
        return s

    @staticmethod
    def _view(s):
        return {
            "id": s["id"],
            "url": s["url"],
            "events": json.loads(s["events"]),
            "description": s["description"],
            "status": s["status"],
            "disabled_reason": s["disabled_reason"],
            "consecutive_dead": s["consecutive_dead"],
            "created_at": s["created_at"],
            "updated_at": s["updated_at"],
        }

    def event_catalogue(self, actor):
        """Every event type seen in this institution's audit trail that can be subscribed to, with counts."""
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        rows = self.db.all(
            "SELECT action, COUNT(*) n FROM audit_events WHERE institution_id=? GROUP BY action ORDER BY action",
            (inst,),
        )
        return [
            {"type": r["action"], "seen": r["n"]}
            for r in rows
            if event_deliverable(r["action"])
        ]

    def create_subscription(self, actor, url, events, description=""):
        """Returns the signing secret ONCE (it is stored sealed and cannot be read back)."""
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        check_url(url)
        events = _events_ok(events)
        with self.db.tx():
            if (
                self.db.one(
                    "SELECT COUNT(*) n FROM webhook_subscriptions WHERE institution_id=? AND status<>'DELETED'",
                    (inst,),
                )["n"]
                >= MAX_SUBSCRIPTIONS
            ):
                raise Conflict(
                    f"at most {MAX_SUBSCRIPTIONS} webhook subscriptions per institution"
                )
            secret = "whsec_" + secrets.token_urlsafe(32)
            sid = new_id()
            last = self.db.one("SELECT COALESCE(MAX(seq),0) m FROM audit_events")["m"]
            self.db.run(
                "INSERT INTO webhook_subscriptions(id,institution_id,url,events,description,secret,status,from_seq,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,'ACTIVE',?,?,?,?)",
                (
                    sid,
                    inst,
                    url.strip(),
                    json.dumps(events),
                    (description or "")[:200],
                    crypto.seal(secret),
                    last,
                    actor.user_id,
                    now(),
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "webhook.subscription_create",
                "webhook",
                sid,
                {"url": url.strip(), "events": events},
            )
        return {"id": sid, "secret": secret, "events": events}

    def list_subscriptions(self, actor):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        return [
            self._view(s)
            for s in self.db.all(
                "SELECT * FROM webhook_subscriptions WHERE institution_id=? AND status<>'DELETED' ORDER BY created_at",
                (inst,),
            )
        ]

    def get_subscription(self, actor, sid):
        require(actor, "webhook.manage")
        return self._view(self._sub(require_institution(actor), sid))

    def update_subscription(
        self, actor, sid, url=None, events=None, description=None, status=None
    ):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        s = self._sub(inst, sid)
        sets, args, changes = [], [], {}
        if url is not None:
            check_url(url)
            sets.append("url=?")
            args.append(url.strip())
            changes["url"] = url.strip()
        if events is not None:
            ev = _events_ok(events)
            sets.append("events=?")
            args.append(json.dumps(ev))
            changes["events"] = ev
        if description is not None:
            sets.append("description=?")
            args.append(str(description)[:200])
        if status is not None:
            if status not in ("ACTIVE", "PAUSED"):
                raise ValidationFailed("status can be set to ACTIVE or PAUSED")
            sets += ["status=?", "disabled_reason=NULL"] + (
                [] if status == "PAUSED" else ["consecutive_dead=0"]
            )
            args.append(status)
            changes["status"] = status
            if status == "ACTIVE" and s["status"] in ("PAUSED", "DISABLED"):
                # events that happened while it was off are not replayed: move the start line to now (use redeliver for specific ones)
                sets.append("from_seq=?")
                args.append(
                    self.db.one("SELECT COALESCE(MAX(seq),0) m FROM audit_events")["m"]
                )
        if not sets:
            raise ValidationFailed("nothing to change")
        with self.db.tx():
            self.db.run(
                f"UPDATE webhook_subscriptions SET {','.join(sets)},updated_at=? WHERE id=?",
                (*args, now(), sid),
            )
            record(
                self.db, actor, "webhook.subscription_update", "webhook", sid, changes
            )
        return self._view(self._sub(inst, sid))

    def rotate_secret(self, actor, sid):
        """The old secret stops working immediately; deliveries already queued are signed with the new one when they are sent."""
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        self._sub(inst, sid)
        secret = "whsec_" + secrets.token_urlsafe(32)
        with self.db.tx():
            self.db.run(
                "UPDATE webhook_subscriptions SET secret=?,updated_at=? WHERE id=?",
                (crypto.seal(secret), now(), sid),
            )
            record(self.db, actor, "webhook.secret_rotate", "webhook", sid, {})
        return {"id": sid, "secret": secret}

    def delete_subscription(self, actor, sid):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        self._sub(inst, sid)
        with self.db.tx():
            self.db.run(
                "UPDATE webhook_subscriptions SET status='DELETED',updated_at=? WHERE id=?",
                (now(), sid),
            )
            self.db.run(
                "UPDATE webhook_deliveries SET status='DEAD', last_error='subscription deleted' WHERE subscription_id=? AND status='PENDING'",
                (sid,),
            )
            record(self.db, actor, "webhook.subscription_delete", "webhook", sid, {})

    # ---- deliveries -------------------------------------------------------------------------------------------
    def list_deliveries(self, actor, subscription_id=None, status=None, limit=100):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        if status and status not in ("PENDING", "DELIVERED", "DEAD"):
            raise ValidationFailed("status must be PENDING, DELIVERED or DEAD")
        q, a = (
            "SELECT id,subscription_id,event_id,event_type,status,attempts,next_attempt_at,last_status,last_error,created_at,delivered_at FROM webhook_deliveries WHERE institution_id=?",
            [inst],
        )
        if subscription_id:
            q, a = q + " AND subscription_id=?", a + [subscription_id]
        if status:
            q, a = q + " AND status=?", a + [status]
        return self.db.all(
            q + " ORDER BY created_at DESC, rowid DESC LIMIT ?",
            (*a, max(1, min(int(limit), 500))),
        )

    def _queue(self, inst, sid, event_id, etype, payload, due=None):
        body = json.dumps(payload, separators=(",", ":"), sort_keys=True)
        self.db.run(
            "INSERT OR IGNORE INTO webhook_deliveries(id,institution_id,subscription_id,event_id,event_type,payload,status,attempts,next_attempt_at,created_at) VALUES(?,?,?,?,?,?,'PENDING',0,?,?)",
            (
                new_id(),
                inst,
                sid,
                event_id,
                etype,
                body,
                int(due if due is not None else self.clock()),
                now(),
            ),
        )

    def send_test(self, actor, sid):
        """Queues a webhook.test event for one subscription (delivered by the next run, or call run_once)."""
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        s = self._sub(inst, sid)
        eid = "test-" + new_id()
        payload = {
            "id": eid,
            "type": TEST_EVENT,
            "occurred_at": now(),
            "institution_id": inst,
            "entity": "webhook",
            "entity_id": sid,
            "api_version": "v1",
        }
        with self.db.tx():
            self._queue(inst, sid, eid, TEST_EVENT, payload)
            record(self.db, actor, "webhook.test_sent", "webhook", sid, {})
        return {"event_id": eid}

    def redeliver(self, actor, delivery_id):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        d = self.db.one(
            "SELECT * FROM webhook_deliveries WHERE id=? AND institution_id=?",
            (delivery_id, inst),
        )
        if not d:
            raise NotFound("webhook delivery")
        if d["status"] == "PENDING":
            raise Conflict("delivery is already queued")
        s = self.db.one(
            "SELECT status FROM webhook_subscriptions WHERE id=?",
            (d["subscription_id"],),
        )
        if s["status"] == "DELETED":
            raise Conflict("the subscription was deleted")
        with self.db.tx():
            self.db.run(
                "UPDATE webhook_deliveries SET status='PENDING',attempts=0,next_attempt_at=?,last_error=NULL,delivered_at=NULL WHERE id=?",
                (int(self.clock()), delivery_id),
            )
            record(
                self.db, actor, "webhook.redeliver", "webhook_delivery", delivery_id, {}
            )

    # ---- the engine (called by the worker or by an administrator) --------------------------------------------------
    def dispatch(self, batch=1000):
        """Audit rows -> deliveries. Returns {'scanned': n, 'queued': n}."""
        scanned = queued = 0
        with self.db.tx():
            cur = self.db.one("SELECT last_seq FROM webhook_cursor WHERE id=1")[
                "last_seq"
            ]
            rows = self.db.all(
                "SELECT seq,id,institution_id,action,entity,entity_id,ts FROM audit_events WHERE seq>? ORDER BY seq LIMIT ?",
                (cur, batch),
            )
            subs = None
            for r in rows:
                scanned += 1
                cur = r["seq"]
                if not r["institution_id"] or not event_deliverable(r["action"]):
                    continue
                if subs is None:
                    subs = [
                        (s, json.loads(s["events"]))
                        for s in self.db.all(
                            "SELECT * FROM webhook_subscriptions WHERE status='ACTIVE'"
                        )
                    ]
                payload = {
                    "id": r["id"],
                    "type": r["action"],
                    "occurred_at": r["ts"],
                    "institution_id": r["institution_id"],
                    "entity": r["entity"],
                    "entity_id": r["entity_id"],
                    "api_version": "v1",
                }
                for s, pats in subs:
                    if (
                        s["institution_id"] == r["institution_id"]
                        and r["seq"] > s["from_seq"]
                        and _matches(pats, r["action"])
                    ):
                        self._queue(
                            r["institution_id"], s["id"], r["id"], r["action"], payload
                        )
                        queued += 1
            self.db.run("UPDATE webhook_cursor SET last_seq=? WHERE id=1", (cur,))
        return {"scanned": scanned, "queued": queued}

    def deliver_due(self, limit=100):
        """Sends everything whose time has come. Returns counts."""
        out = {"delivered": 0, "retry": 0, "dead": 0, "skipped": 0}
        due = self.db.all(
            "SELECT d.*, s.url, s.secret, s.status sub_status FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id=d.subscription_id "
            "WHERE d.status='PENDING' AND d.next_attempt_at<=? ORDER BY d.next_attempt_at, d.rowid LIMIT ?",
            (int(self.clock()), limit),
        )
        for d in due:
            if d["sub_status"] not in ("ACTIVE",) and d["event_type"] != TEST_EVENT:
                out["skipped"] += 1  # paused/disabled: leave queued, nothing is lost
                continue
            # claim: compare-and-set on next_attempt_at, so of several workers (or a worker and an administrator pressing "run") exactly one sends it
            if not self.db.run(
                "UPDATE webhook_deliveries SET next_attempt_at=? WHERE id=? AND status='PENDING' AND next_attempt_at=?",
                (int(self.clock()) + LEASE, d["id"], d["next_attempt_at"]),
            ).rowcount:
                continue
            body = d["payload"].encode()
            code, err = None, None
            try:
                check_url(d["url"])  # again, at send time
                ts = int(self.clock())
                hdr = {
                    "Content-Type": "application/json",
                    "User-Agent": "VBL-Webhooks/1",
                    "X-VBL-Event": d["event_type"],
                    "X-VBL-Event-Id": d["event_id"],
                    "X-VBL-Delivery": d["id"],
                    "X-VBL-Attempt": str(d["attempts"] + 1),
                    "X-VBL-Signature": sign(crypto.unseal(d["secret"]), body, ts),
                }
                code, err = self.sender(d["url"], body, hdr)
            except ValidationFailed as e:
                err = f"blocked: {e}"
            ok = code is not None and 200 <= code < 300
            attempts = d["attempts"] + 1
            with self.db.tx():
                if ok:
                    self.db.run(
                        "UPDATE webhook_deliveries SET status='DELIVERED',attempts=?,last_status=?,last_error=NULL,delivered_at=? WHERE id=?",
                        (attempts, code, now(), d["id"]),
                    )
                    self.db.run(
                        "UPDATE webhook_subscriptions SET consecutive_dead=0 WHERE id=?",
                        (d["subscription_id"],),
                    )
                    out["delivered"] += 1
                elif attempts >= MAX_ATTEMPTS or err.startswith("blocked"):
                    self.db.run(
                        "UPDATE webhook_deliveries SET status='DEAD',attempts=?,last_status=?,last_error=? WHERE id=?",
                        (attempts, code, err, d["id"]),
                    )
                    dead = self.db.one(
                        "UPDATE webhook_subscriptions SET consecutive_dead=consecutive_dead+1 WHERE id=? RETURNING consecutive_dead",
                        (d["subscription_id"],),
                    )["consecutive_dead"]
                    if dead >= DISABLE_AFTER_DEAD:
                        self.db.run(
                            "UPDATE webhook_subscriptions SET status='DISABLED',disabled_reason=? WHERE id=?",
                            (
                                f"{dead} consecutive dead deliveries; last error: {err}"[
                                    :300
                                ],
                                d["subscription_id"],
                            ),
                        )
                    out["dead"] += 1
                else:
                    self.db.run(
                        "UPDATE webhook_deliveries SET attempts=?,last_status=?,last_error=?,next_attempt_at=? WHERE id=?",
                        (
                            attempts,
                            code,
                            err,
                            int(self.clock()) + BACKOFF[attempts - 1],
                            d["id"],
                        ),
                    )
                    out["retry"] += 1
        return out

    def run_once(self):
        a = self.dispatch()
        b = self.deliver_due()
        return {**a, **b}

    def health(self, actor):
        require(actor, "webhook.manage")
        inst = require_institution(actor)
        c = {
            r["status"]: r["n"]
            for r in self.db.all(
                "SELECT status, COUNT(*) n FROM webhook_deliveries WHERE institution_id=? GROUP BY status",
                (inst,),
            )
        }
        subs = self.list_subscriptions(actor)
        return {
            "subscriptions": len(subs),
            "disabled": [s["id"] for s in subs if s["status"] == "DISABLED"],
            "pending": c.get("PENDING", 0),
            "delivered": c.get("DELIVERED", 0),
            "dead": c.get("DEAD", 0),
            "oldest_pending_age_s": (lambda m: int(self.clock() - m) if m else 0)(
                self.db.one(
                    "SELECT MIN(next_attempt_at) m FROM webhook_deliveries WHERE institution_id=? AND status='PENDING'",
                    (inst,),
                )["m"]
            ),
        }
