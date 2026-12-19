"""Batch 29: IN004 email integration. A per-institution outbox, a delivery loop and an SMTP transport; nothing here talks to a provider on its own.

What it does: an administrator configures the sender address and the ONLY recipient domains the Lab may write to (a training platform that can
email anyone is a phishing tool); staff queue plain-text messages; a worker (`tools/email_worker.py`, or `deliver_due(transport)`) claims each
message with a compare-and-set lease, sends it, and retries with back-off. A permanent refusal (SMTP 5xx) suppresses the address so it is not
tried again; a suppression list also honours opt-outs. Hourly cap per institution, header-injection checks, a fixed footer on every message.
What it does not do: HTML mail, attachments, inbound mail, bounce processing from a mailbox, DKIM/SPF (that is the mail server's job)."""

import re, smtplib, ssl, time, uuid
from email.message import EmailMessage
from email.utils import formataddr
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, NotFound, RateLimited, ValidationFailed
from ..security import require, require_institution

ADDRESS = re.compile(
    r"^[A-Za-z0-9._%+\-']{1,64}@([A-Za-z0-9\-]{1,63}\.)+[A-Za-z]{2,24}$"
)
MAX_SUBJECT, MAX_BODY, MAX_ATTEMPTS, LEASE = 200, 20000, 5, 120
BACKOFF = (60, 300, 1800, 7200)  # seconds after attempt 1..4
FOOTER = "\n\n--\nSent from the Virtual Business Lab training platform. This is a simulation exercise message."


class PermanentEmailError(Exception):
    """A transport raises this when the receiver refused the message for good (mailbox does not exist, domain rejects)."""


def _clean_address(a, what="address"):
    a = (a or "").strip()
    if not ADDRESS.match(a) or len(a) > 254:
        raise ValidationFailed(f"{what} is not a valid email address")
    return a  # kept as typed; comparisons elsewhere are case-insensitive


def _no_breaks(s, what):
    if re.search(r"[\r\n\x00]", s):
        raise ValidationFailed(f"{what} cannot contain line breaks")
    return s


def build_message(settings, row):
    """The wire message for one outbox row (also what a preview shows)."""
    m = EmailMessage()
    m["From"] = formataddr(
        (settings.get("from_name") or "Virtual Business Lab", settings["from_address"])
    )
    m["To"], m["Subject"], m["Message-ID"] = (
        row["to_address"],
        row["subject"],
        row["message_id"],
    )
    m["Auto-Submitted"], m["X-VBL-Message"] = "auto-generated", row["id"]
    m.set_content(row["body"] + FOOTER)
    return m


def smtp_transport(
    host, port=587, username=None, password=None, starttls=True, timeout=20, cafile=None
):
    """Returns a transport callable for `deliver_due`: transport(message, from_address, to_address). 5xx refusals are permanent, everything else retries."""

    def send(msg, sender, to):
        try:
            with smtplib.SMTP(host, port, timeout=timeout) as s:
                if starttls:
                    s.starttls(context=ssl.create_default_context(cafile=cafile))
                if username:
                    s.login(username, password or "")
                s.send_message(msg, from_addr=sender, to_addrs=[to])
        except smtplib.SMTPRecipientsRefused as e:
            codes = [c for c, _ in e.recipients.values()]
            if codes and all(500 <= c < 600 for c in codes):
                raise PermanentEmailError(f"refused: {codes}")
            raise
        except smtplib.SMTPResponseException as e:
            if (
                500 <= e.smtp_code < 600 and e.smtp_code not in (530, 535)
            ):  # 530/535 = our login failed: a configuration problem, retry later, never suppress
                raise PermanentEmailError(f"{e.smtp_code} {e.smtp_error!r}"[:200])
            raise

    return send


class EmailService:
    def __init__(self, db):
        self.db = db
        self.clock = time.time

    def _admin(self, actor):
        require(actor, "user.manage")
        return require_institution(actor)

    def _sender(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("email is sent by signed-in staff")
        require(
            actor, "company.manage"
        )  # trainers and administrators; students cannot email anyone
        return require_institution(actor)

    # ---- settings ----------------------------------------------------------------------------------------------------
    def configure(
        self,
        actor,
        from_address,
        allowed_domains,
        from_name=None,
        hourly_cap=200,
        enabled=True,
    ):
        inst = self._admin(actor)
        _clean_address(from_address, "from_address")
        if from_name is not None:
            _no_breaks(str(from_name), "from_name")
        doms = sorted(
            {
                d.strip().lower().lstrip("@")
                for d in (allowed_domains or [])
                if isinstance(d, str) and d.strip()
            }
        )
        if not doms or any(
            not re.match(r"^([a-z0-9\-]{1,63}\.)+[a-z]{2,24}$", d) for d in doms
        ):
            raise ValidationFailed(
                "allowed_domains: at least one valid domain (e.g. college.ac.ke); the Lab only writes to these"
            )
        if not isinstance(hourly_cap, int) or not 1 <= hourly_cap <= 5000:
            raise ValidationFailed("hourly_cap must be between 1 and 5000")
        with self.db.tx():
            self.db.run(
                "INSERT INTO email_settings(institution_id,from_address,from_name,enabled,hourly_cap,allowed_domains,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?) "
                "ON CONFLICT(institution_id) DO UPDATE SET from_address=excluded.from_address, from_name=excluded.from_name, enabled=excluded.enabled, "
                "hourly_cap=excluded.hourly_cap, allowed_domains=excluded.allowed_domains, updated_by=excluded.updated_by, updated_at=excluded.updated_at",
                (
                    inst,
                    from_address,
                    from_name,
                    int(bool(enabled)),
                    hourly_cap,
                    dumps(doms),
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "email.configure",
                "email_settings",
                inst,
                {
                    "from": from_address,
                    "domains": doms,
                    "enabled": bool(enabled),
                    "hourly_cap": hourly_cap,
                },
            )
        return self.settings(actor)

    def settings(self, actor):
        inst = self._admin(actor)
        s = self._settings(inst)
        if not s:
            return {"configured": False}
        return {
            "configured": True,
            "from_address": s["from_address"],
            "from_name": s["from_name"],
            "enabled": bool(s["enabled"]),
            "hourly_cap": s["hourly_cap"],
            "allowed_domains": loads(s["allowed_domains"]),
        }

    def _settings(self, inst):
        return self.db.one(
            "SELECT * FROM email_settings WHERE institution_id=?", (inst,)
        )

    # ---- suppression -------------------------------------------------------------------------------------------------
    def suppress(self, actor, address, reason="opt-out"):
        inst = self._admin(actor)
        a = _clean_address(address).lower()
        with self.db.tx():
            self.db.run(
                "INSERT OR IGNORE INTO email_suppressions(institution_id,address,reason,source,created_by,created_at) VALUES (?,?,?,?,?,?)",
                (inst, a, str(reason)[:200], "admin", actor.user_id, now()),
            )
            self.db.run(
                "UPDATE email_outbox SET status='CANCELLED', last_error='address suppressed' WHERE institution_id=? AND lower(to_address)=? AND status='QUEUED'",
                (inst, a),
            )
            record(
                self.db,
                actor,
                "email.suppress",
                "email_suppression",
                a,
                {"reason": str(reason)[:200]},
            )
        return {"address": a, "suppressed": True}

    def unsuppress(self, actor, address):
        inst = self._admin(actor)
        a = _clean_address(address).lower()
        with self.db.tx():
            if not self.db.run(
                "DELETE FROM email_suppressions WHERE institution_id=? AND address=?",
                (inst, a),
            ).rowcount:
                raise NotFound("suppressed address")
            record(self.db, actor, "email.unsuppress", "email_suppression", a, {})
        return {"address": a, "suppressed": False}

    def list_suppressed(self, actor):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT address,reason,source,created_at FROM email_suppressions WHERE institution_id=? ORDER BY address",
            (inst,),
        )

    # ---- queueing ----------------------------------------------------------------------------------------------------
    def send(self, actor, to_address, subject, body, kind="notice", ref=None):
        inst = self._sender(actor)
        return self._queue(inst, actor, to_address, subject, body, kind, ref)

    def _queue(self, inst, actor, to_address, subject, body, kind, ref):
        s = self._settings(inst)
        if not s or not s["enabled"]:
            raise Conflict(
                "email is not configured or is switched off for this institution"
            )
        to = _clean_address(to_address, "to_address")
        if to.split("@")[1].lower() not in loads(s["allowed_domains"]):
            raise ValidationFailed(
                "this institution only sends email to: "
                + ", ".join(loads(s["allowed_domains"]))
            )
        if (
            not isinstance(subject, str)
            or not subject.strip()
            or len(subject) > MAX_SUBJECT
        ):
            raise ValidationFailed(
                f"subject required, at most {MAX_SUBJECT} characters"
            )
        _no_breaks(subject, "subject")
        if not isinstance(body, str) or not body.strip() or len(body) > MAX_BODY:
            raise ValidationFailed(f"body required, at most {MAX_BODY} characters")
        if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", body):
            raise ValidationFailed("body contains control characters")
        if self.db.one(
            "SELECT 1 x FROM email_suppressions WHERE institution_id=? AND address=?",
            (inst, to.lower()),
        ):
            raise Conflict("this address is on the suppression list")
        ts = int(self.clock())
        recent = self.db.one(
            "SELECT COUNT(*) n FROM email_outbox WHERE institution_id=? AND created_ts>?",
            (inst, ts - 3600),
        )["n"]
        if recent >= s["hourly_cap"]:
            raise RateLimited("the institution's hourly email limit has been reached")
        with self.db.tx():
            mid = self.db.insert(
                "email_outbox",
                institution_id=inst,
                to_address=to,
                subject=subject.strip(),
                body=body,
                kind=str(kind)[:40],
                ref=(str(ref)[:100] if ref else None),
                status="QUEUED",
                next_attempt_at=ts,
                message_id=f"<{uuid.uuid4().hex}@vbl.invalid>",
                created_by=actor.user_id if actor else None,
                created_ts=ts,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "email.queued",
                "email",
                mid,
                {"to_domain": to.split("@")[1], "kind": kind},
                institution_id=inst,
            )
        return {"id": mid, "status": "QUEUED"}

    def preview(self, actor, email_id):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM email_outbox WHERE id=? AND institution_id=?",
            (email_id, inst),
        )
        if not r:
            raise NotFound("email")
        return build_message(
            self._settings(inst) or {"from_address": "unset@vbl.invalid"}, r
        ).as_string()

    # ---- delivery ----------------------------------------------------------------------------------------------------
    def deliver_due(self, transport, limit=50):
        """Sends what is due. `transport(message, sender, to)` returns normally on success, raises PermanentEmailError for a final refusal, anything else = retry."""
        out = {"sent": 0, "retry": 0, "failed": 0, "skipped": 0}
        ts = int(self.clock())
        for r in self.db.all(
            "SELECT * FROM email_outbox WHERE status='QUEUED' AND next_attempt_at<=? ORDER BY next_attempt_at, rowid LIMIT ?",
            (ts, limit),
        ):
            s = self._settings(r["institution_id"])
            if not s or not s["enabled"]:
                out["skipped"] += 1  # switched off: stays queued, nothing is lost
                continue
            if not self.db.run(
                "UPDATE email_outbox SET next_attempt_at=? WHERE id=? AND status='QUEUED' AND next_attempt_at=?",
                (ts + LEASE, r["id"], r["next_attempt_at"]),
            ).rowcount:
                continue  # another worker has it
            if self.db.one(
                "SELECT 1 x FROM email_suppressions WHERE institution_id=? AND address=?",
                (r["institution_id"], r["to_address"].lower()),
            ):
                self.db.run(
                    "UPDATE email_outbox SET status='CANCELLED', last_error='address suppressed' WHERE id=?",
                    (r["id"],),
                )
                out["skipped"] += 1
                continue
            err, permanent = None, False
            try:
                transport(build_message(s, r), s["from_address"], r["to_address"])
            except PermanentEmailError as e:
                err, permanent = str(e)[:300] or "refused", True
            except Exception as e:  # noqa: BLE001 - any transport problem is a retry
                err = f"{type(e).__name__}: {e}"[:300]
            attempts = r["attempts"] + 1
            with self.db.tx():
                if err is None:
                    self.db.run(
                        "UPDATE email_outbox SET status='SENT',attempts=?,last_error=NULL,sent_at=? WHERE id=?",
                        (attempts, now(), r["id"]),
                    )
                    out["sent"] += 1
                elif permanent or attempts >= MAX_ATTEMPTS:
                    self.db.run(
                        "UPDATE email_outbox SET status='FAILED',attempts=?,last_error=? WHERE id=?",
                        (attempts, err, r["id"]),
                    )
                    if (
                        permanent
                    ):  # a refused mailbox is not retried for anyone else either
                        self.db.run(
                            "INSERT OR IGNORE INTO email_suppressions(institution_id,address,reason,source,created_by,created_at) VALUES (?,?,?,?,?,?)",
                            (
                                r["institution_id"],
                                r["to_address"].lower(),
                                err[:200],
                                "bounce",
                                None,
                                now(),
                            ),
                        )
                    record(
                        self.db,
                        None,
                        "email.failed",
                        "email",
                        r["id"],
                        {"permanent": permanent, "attempts": attempts},
                        institution_id=r["institution_id"],
                    )
                    out["failed"] += 1
                else:
                    self.db.run(
                        "UPDATE email_outbox SET attempts=?,last_error=?,next_attempt_at=? WHERE id=?",
                        (
                            attempts,
                            err,
                            ts + BACKOFF[min(attempts, len(BACKOFF)) - 1],
                            r["id"],
                        ),
                    )
                    out["retry"] += 1
        return out

    # ---- administration ----------------------------------------------------------------------------------------------
    def list_outbox(self, actor, status=None, limit=100):
        inst = self._admin(actor)
        q, a = (
            "SELECT id,to_address,subject,kind,ref,status,attempts,last_error,created_at,sent_at FROM email_outbox WHERE institution_id=?",
            [inst],
        )
        if status:
            if status not in ("QUEUED", "SENT", "FAILED", "CANCELLED"):
                raise ValidationFailed(
                    "status must be QUEUED, SENT, FAILED or CANCELLED"
                )
            q += " AND status=?"
            a.append(status)
        return self.db.all(
            q + " ORDER BY created_at DESC, rowid DESC LIMIT ?",
            tuple(a) + (min(int(limit), 500),),
        )

    def cancel(self, actor, email_id):
        inst = self._admin(actor)
        with self.db.tx():
            if not self.db.run(
                "UPDATE email_outbox SET status='CANCELLED', last_error='cancelled by administrator' WHERE id=? AND institution_id=? AND status='QUEUED'",
                (email_id, inst),
            ).rowcount:
                raise Conflict("only a queued email can be cancelled")
            record(self.db, actor, "email.cancel", "email", email_id, {})
        return {"id": email_id, "status": "CANCELLED"}

    def requeue(self, actor, email_id):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM email_outbox WHERE id=? AND institution_id=?",
            (email_id, inst),
        )
        if not r:
            raise NotFound("email")
        if r["status"] != "FAILED":
            raise Conflict("only a failed email can be requeued")
        if self.db.one(
            "SELECT 1 x FROM email_suppressions WHERE institution_id=? AND address=?",
            (inst, r["to_address"].lower()),
        ):
            raise Conflict("the address is on the suppression list; remove it first")
        with self.db.tx():
            self.db.run(
                "UPDATE email_outbox SET status='QUEUED', attempts=0, next_attempt_at=?, last_error=NULL WHERE id=?",
                (int(self.clock()), email_id),
            )
            record(self.db, actor, "email.requeue", "email", email_id, {})
        return {"id": email_id, "status": "QUEUED"}

    def stats(self, actor):
        inst = self._admin(actor)
        by = {
            r["status"]: r["n"]
            for r in self.db.all(
                "SELECT status, COUNT(*) n FROM email_outbox WHERE institution_id=? GROUP BY status",
                (inst,),
            )
        }
        oldest = self.db.one(
            "SELECT MIN(created_ts) t FROM email_outbox WHERE institution_id=? AND status='QUEUED'",
            (inst,),
        )["t"]
        return {
            "by_status": by,
            "suppressed": self.db.one(
                "SELECT COUNT(*) n FROM email_suppressions WHERE institution_id=?",
                (inst,),
            )["n"],
            "oldest_queued_age_s": None
            if oldest is None
            else max(0, int(self.clock()) - oldest),
        }
