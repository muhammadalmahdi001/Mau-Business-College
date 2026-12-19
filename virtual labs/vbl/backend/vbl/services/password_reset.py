"""Batch 41 - SXSEC003 forgot password and reset.

Two public steps, neither needing a session:
  request(email)            queues a message with a one-time link and ALWAYS answers the same way, so the form cannot be used to find out
                            which addresses have accounts (the account holder gets the mail; nobody else learns anything).
  complete(token, password) sets a new password. The token is checked first and the password policy second, so a weak password does
                            not use the token up.

Rules held here, not in the route:
  * only the SHA-256 of a token is stored (a database copy cannot be turned into a working link); a token is single use and lasts 30 minutes;
  * asking again retires the earlier unused links, and at most three links are issued to one account in an hour (the rest are dropped quietly);
  * the link is built from VBL_PUBLIC_URL, never from the request's Host header (a forged Host header must not be able to aim a reset link at
    someone else's site); with it unset the message carries the relative address and says to open it on the Lab's own host;
  * completing a reset ends every session, clears a lockout, and does NOT sign the person in. Two-step verification stays in force: the
    next sign-in still asks for the code, so a reset by itself never bypasses MFA;
  * an unknown, used, retired or expired token all give the same refusal; the audit log records which it was.
Delivery uses the institution's own outbox, so the institution's sender, allowed domains, suppression list and hourly cap all apply. When mail
is not set up, the request still answers normally, the reset is retired at once, and the audit log says it could not be delivered.
"""

import datetime as dt
import hashlib
import os
import secrets
from ..audit import record
from ..db import new_id
from ..errors import ValidationFailed, VBLError
from ..security import check_password_policy, hash_password

TTL_MINUTES = 30
MAX_PER_HOUR = 3
ANSWER = "If that address belongs to an active account, a message with a reset link has been queued for it."
REFUSAL = "this reset link is not valid or has expired; ask for a new one"


def _h(token):
    return hashlib.sha256(token.encode()).hexdigest()


class PasswordResetService:
    def __init__(self, db, email, platform):
        self.db, self.email, self.platform = db, email, platform
        self.clock = lambda: dt.datetime.now(dt.timezone.utc)

    def _link(self, token):
        base = (os.environ.get("VBL_PUBLIC_URL") or "").rstrip("/")
        return f"{base}/app#/reset-password?token={token}"

    def request(self, email):
        if not isinstance(email, str) or "@" not in email or len(email) > 254:
            raise ValidationFailed("enter the email address of your account")
        addr = email.strip().lower()
        u = self.db.one("SELECT * FROM users WHERE email=?", (addr,))
        if not u or not u["active"]:
            record(
                self.db,
                None,
                "auth.reset_requested",
                detail={"outcome": "no_active_account"},
            )
            return {"status": ANSWER}
        t = self.clock()
        recent = self.db.one(
            "SELECT COUNT(*) n FROM password_resets WHERE user_id=? AND created_at>?",
            (u["id"], (t - dt.timedelta(hours=1)).isoformat()),
        )["n"]
        if recent >= MAX_PER_HOUR:
            record(
                self.db,
                None,
                "auth.reset_requested",
                "user",
                u["id"],
                {"outcome": "limit_reached"},
                institution_id=u["institution_id"],
            )
            return {"status": ANSWER}
        token = secrets.token_urlsafe(32)
        rid = new_id()
        with self.db.tx():
            self.db.run(
                "UPDATE password_resets SET superseded_at=? WHERE user_id=? AND used_at IS NULL AND superseded_at IS NULL",
                (t.isoformat(), u["id"]),
            )
            self.db.insert(
                "password_resets",
                id=rid,
                user_id=u["id"],
                institution_id=u["institution_id"],
                token_hash=_h(token),
                created_at=t.isoformat(),
                expires_at=(t + dt.timedelta(minutes=TTL_MINUTES)).isoformat(),
            )
        body = (
            "Someone asked to reset the password for this Virtual Business Lab account.\n\n"
            f"Open this link within {TTL_MINUTES} minutes to choose a new password:\n{self._link(token)}\n\n"
            "If you did not ask for this, ignore this message; your password has not changed."
        )
        try:
            self.email._queue(
                u["institution_id"],
                None,
                u["email"],
                "Reset your Virtual Business Lab password",
                body,
                "password_reset",
                rid,
            )
            outcome = "queued"
        except VBLError as e:  # mail not set up, domain not allowed, suppressed, hourly cap: retire the link at once
            self.db.run(
                "UPDATE password_resets SET superseded_at=? WHERE id=?",
                (t.isoformat(), rid),
            )
            outcome = "undeliverable: " + type(e).__name__
        record(
            self.db,
            None,
            "auth.reset_requested",
            "user",
            u["id"],
            {"outcome": outcome, "reset": rid},
            institution_id=u["institution_id"],
        )
        return {"status": ANSWER}

    def complete(self, token, new_password):
        if (
            not isinstance(token, str)
            or not token
            or len(token) > 200
            or not isinstance(new_password, str)
        ):
            raise ValidationFailed(REFUSAL)
        r = self.db.one(
            "SELECT * FROM password_resets WHERE token_hash=?", (_h(token),)
        )
        t = self.clock()
        why = None
        if not r:
            why = "unknown"
        elif r["used_at"]:
            why = "used"
        elif r["superseded_at"]:
            why = "superseded"
        elif r["expires_at"] <= t.isoformat():
            why = "expired"
        u = (
            self.db.one("SELECT * FROM users WHERE id=?", (r["user_id"],))
            if r
            else None
        )
        if not why and (not u or not u["active"]):
            why = "inactive"
        if why:
            record(
                self.db,
                None,
                "auth.reset_failed",
                "password_reset",
                r["id"] if r else None,
                {"reason": why},
                institution_id=r["institution_id"] if r else None,
            )
            raise ValidationFailed(REFUSAL)
        check_password_policy(
            new_password
        )  # after the token check, before it is used up
        with self.db.tx():
            self.db.run(
                "UPDATE users SET pw_hash=?, failed_logins=0, locked_until=NULL WHERE id=?",
                (hash_password(new_password), u["id"]),
            )
            self.db.run(
                "UPDATE password_resets SET used_at=? WHERE id=?",
                (t.isoformat(), r["id"]),
            )
            self.db.run(
                "UPDATE password_resets SET superseded_at=? WHERE user_id=? AND used_at IS NULL AND superseded_at IS NULL",
                (t.isoformat(), u["id"]),
            )
            n = self.platform._revoke_all(u["id"], u["id"], "password reset by link")
            record(
                self.db,
                None,
                "auth.reset_completed",
                "user",
                u["id"],
                {"sessions_revoked": n, "reset": r["id"]},
                institution_id=u["institution_id"],
            )
        return {
            "status": "password changed; every session was ended; sign in with the new password"
        }
