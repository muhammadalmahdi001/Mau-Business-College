"""Batch 25: security controls layered on platform sessions. SXSEC001 MFA (TOTP), SXSEC004 device tracking, SXSEC005 suspicious
login detection, SXSEC010 secret inventory/rotation, SXSEC011 upload validation, SXSEC012 malware-scan interface, SXSEC016 retention,
SXSEC017 export controls, SXSEC018 privacy/consent, SXSEC020 backup verification. Admin actions need `user.manage`."""

from .. import crypto
import base64, datetime as dt, hashlib, hmac, os, re, secrets, sqlite3, struct, time
from ..audit import record
from ..db import dumps, loads, now
from ..errors import AuthFailed, Conflict, Forbidden, NotFound, ValidationFailed
from ..security import ROLES, require, require_institution, read_token

ALLOWED_EXT = {
    "pdf": b"%PDF",
    "png": b"\x89PNG",
    "jpg": b"\xff\xd8\xff",
    "jpeg": b"\xff\xd8\xff",
    "docx": b"PK",
    "xlsx": b"PK",
    "csv": None,
    "txt": None,
    "md": None,
}
BLOCKED_INNER = {
    "exe",
    "bat",
    "cmd",
    "sh",
    "js",
    "php",
    "py",
    "dll",
    "jar",
    "vbs",
    "ps1",
    "html",
    "svg",
}
MAX_UPLOAD = 5 * 1024 * 1024
EICAR = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
RETENTION = {
    "error_log": ("created_at", True),
    "sec_events": ("created_at", True),
    "sec_uploads": ("scanned_at", True),
    "sessions": ("issued_at", False),
    "print_log": ("printed_at", False),
    "audit_events": ("ts", False),
}


def totp(secret_b32, step):
    key = base64.b32decode(secret_b32)
    h = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    o = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[o : o + 4])[0] & 0x7FFFFFFF) % 1_000_000)


def _sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def signature_scanner(name, data):
    """Default SXSEC012 scanner: EICAR test string, Windows executables, embedded script markers. Returns a finding or None."""
    if EICAR in data:
        return "EICAR test signature"
    if data[:2] == b"MZ":
        return "Windows executable header"
    if re.search(rb"<script|javascript:|<\?php", data[:65536], re.I):
        return "embedded script"
    return None


def _when(as_at):
    """A moment given by a caller. A '+' in a query string arrives as a space, so '2026-01-01T00:00:00 00:00' is read as '+00:00'. Bad text is a 422, not a 500;
    a moment with no zone is taken as UTC."""
    if as_at is None or as_at == "":
        return dt.datetime.now(dt.timezone.utc)
    try:
        t = dt.datetime.fromisoformat(
            str(as_at).strip().replace(" ", "+")
            if re.search(r"\d \d\d:\d\d$", str(as_at).strip())
            else str(as_at).strip()
        )
    except ValueError:
        raise ValidationFailed(
            "as_at must be a date and time such as 2026-01-31T09:00:00+00:00"
        )
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def consent_withdrawn(db, user_id, purpose):
    """Shared by the services that gate an optional feature on an explicit opt-out (see SecurityControlsService.withdrawn)."""
    r = db.one(
        "SELECT granted FROM consents WHERE user_id=? AND purpose=? ORDER BY rowid DESC LIMIT 1",
        (user_id, purpose),
    )
    return bool(r) and not r["granted"]


class SecurityControlsService:
    def __init__(self, db, platform):
        self.db, self.platform = db, platform
        self.scanners = {"signature": signature_scanner}
        platform.second_factor = self  # PlatformService.login asks this object whether MFA applies, so no login path can skip it

    def _admin(self, actor):
        require(actor, "user.manage")
        return require_institution(actor)

    def _user(self, inst, uid):
        u = self.db.one(
            "SELECT id,email,name,role,institution_id FROM users WHERE id=? AND institution_id=?",
            (uid, inst),
        )
        if not u:
            raise NotFound("user")
        return u

    def _event(self, inst, uid, kind, detail):
        try:
            self.db.insert(
                "sec_events",
                institution_id=inst,
                user_id=uid,
                kind=kind,
                detail=detail,
                created_at=now(),
            )
            return True
        except sqlite3.IntegrityError:
            return False

    # ---- SXSEC001: TOTP multi-factor ------------------------------------------------------------------------------
    def mfa_enroll(self, actor):
        inst = actor.institution_id  # not require_institution: a limited (enrol-only) session and a platform admin must both be able to enrol
        f = self.db.one(
            "SELECT enabled FROM mfa_factors WHERE user_id=?", (actor.user_id,)
        )
        if f and f["enabled"]:
            raise Conflict("MFA already enabled; disable it first")
        secret = base64.b32encode(secrets.token_bytes(20)).decode()
        with self.db.tx():
            self.db.run(
                "INSERT INTO mfa_factors(user_id,institution_id,secret,enabled,created_at) VALUES(?,?,?,0,?) ON CONFLICT(user_id) DO UPDATE SET "
                "secret=excluded.secret,enabled=0,created_at=excluded.created_at,confirmed_at=NULL,last_step=0",
                (actor.user_id, inst, crypto.seal(secret), now()),
            )  # SXSEC008: sealed at rest
            record(self.db, actor, "mfa.enroll", "user", actor.user_id, {})
        email = self.db.one("SELECT email FROM users WHERE id=?", (actor.user_id,))[
            "email"
        ]
        return {
            "secret": secret,
            "otpauth_uri": f"otpauth://totp/VBL:{email}?secret={secret}&issuer=VBL&digits=6&period=30",
        }

    def check_code(self, user_id, code, at=None):
        return self._check_code(user_id, code, at)

    # ---- SXSEC001 policy: which roles must have MFA ---------------------------------------------------------------
    def _env_roles(self):
        return {
            r.strip()
            for r in os.environ.get("VBL_MFA_REQUIRED_ROLES", "").split(",")
            if r.strip()
        }

    def mfa_required_roles(self, institution_id=None):
        """Roles that must use MFA: the deployment floor (env VBL_MFA_REQUIRED_ROLES) plus the institution's own list."""
        roles = set(self._env_roles())
        if institution_id:
            r = self.db.one(
                "SELECT value FROM sys_config WHERE institution_id=? AND namespace='system' AND key='mfa.required_roles'",
                (institution_id,),
            )
            if r:
                roles |= set(loads(r["value"]))
        return sorted(roles)

    def set_mfa_policy(self, actor, roles):
        inst = self._admin(actor)
        if not isinstance(roles, list) or any(
            r not in ROLES or r == "platform_admin" for r in roles
        ):
            raise ValidationFailed("roles must be a list of institution roles")
        with self.db.tx():
            self.db.run(
                "INSERT INTO sys_config(institution_id,namespace,key,value,updated_by,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(institution_id,namespace,key) "
                "DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (
                    inst,
                    "system",
                    "mfa.required_roles",
                    dumps(sorted(set(roles))),
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "mfa.policy_set",
                "institution",
                inst,
                {"roles": sorted(set(roles))},
            )
        return self.mfa_required_roles(inst)

    def get_mfa_policy(self, actor):
        inst = self._admin(actor)
        return {
            "required_roles": self.mfa_required_roles(inst),
            "deployment_floor": sorted(self._env_roles()),
        }

    def enrolment_required(self, user_row):
        return user_row["role"] in self.mfa_required_roles(user_row["institution_id"])

    def mfa_status(self, actor):
        return {
            "enabled": self.mfa_enabled(actor.user_id),
            "required": actor.role in self.mfa_required_roles(actor.institution_id),
            "limited_session": bool(actor.limited),
        }

    def _check_code(self, user_id, code, at=None):
        f = self.db.one("SELECT * FROM mfa_factors WHERE user_id=?", (user_id,))
        if not f or not isinstance(code, str) or not re.fullmatch(r"\d{6}", code):
            return False
        step = int((at if at is not None else time.time()) // 30)
        for s in (step - 1, step, step + 1):
            if s > f["last_step"] and hmac.compare_digest(
                totp(crypto.unseal(f["secret"]), s), code
            ):
                self.db.run(
                    "UPDATE mfa_factors SET last_step=? WHERE user_id=?", (s, user_id)
                )  # replay protection
                return True
        return False

    def mfa_confirm(self, actor, code, at=None):
        f = self.db.one(
            "SELECT enabled FROM mfa_factors WHERE user_id=?", (actor.user_id,)
        )
        if not f:
            raise NotFound("MFA enrolment")
        if f["enabled"]:
            raise Conflict("MFA already enabled")
        with self.db.tx():
            if not self._check_code(actor.user_id, code, at):
                raise ValidationFailed("invalid code")
            self.db.run(
                "UPDATE mfa_factors SET enabled=1,confirmed_at=? WHERE user_id=?",
                (now(), actor.user_id),
            )
            record(self.db, actor, "mfa.enable", "user", actor.user_id, {})

    def mfa_enabled(self, user_id):
        f = self.db.one("SELECT enabled FROM mfa_factors WHERE user_id=?", (user_id,))
        return bool(f and f["enabled"])

    def mfa_disable(self, actor, code, at=None):
        if not self.mfa_enabled(actor.user_id):
            raise NotFound("MFA not enabled")
        with self.db.tx():
            if not self._check_code(actor.user_id, code, at):
                raise AuthFailed("invalid code")
            self.db.run("DELETE FROM mfa_factors WHERE user_id=?", (actor.user_id,))
            record(self.db, actor, "mfa.disable", "user", actor.user_id, {})

    def mfa_admin_reset(self, actor, user_id):
        inst = self._admin(actor)
        self._user(inst, user_id)
        with self.db.tx():
            n = self.db.run(
                "DELETE FROM mfa_factors WHERE user_id=?", (user_id,)
            ).rowcount
            if not n:
                raise NotFound("MFA not enrolled")
            record(self.db, actor, "mfa.admin_reset", "user", user_id, {})

    def login(self, email, password, code=None, device=None, at=None):
        """The login the HTTP layer uses. MFA itself is enforced inside PlatformService.login (so it cannot be bypassed by calling that
        directly); this adds device bookkeeping and first-seen-device flagging (SXSEC004/005)."""
        token = self.platform.login(
            email, password, device=device, code=code, mfa_at=at
        )
        data = read_token(token)
        u = self.db.one(
            "SELECT id,institution_id FROM users WHERE id=?", (data["uid"],)
        )
        if device and not data.get("scp"):
            prior = self.db.one(
                "SELECT COUNT(*) n FROM sessions WHERE user_id=? AND id<>? AND device IS NOT NULL",
                (u["id"], data["jti"]),
            )["n"]
            seen = self.db.one(
                "SELECT COUNT(*) n FROM sessions WHERE user_id=? AND id<>? AND device=?",
                (u["id"], data["jti"], device),
            )["n"]
            trusted = self.db.one(
                "SELECT 1 x FROM trusted_devices WHERE user_id=? AND device=? AND revoked_at IS NULL",
                (u["id"], device),
            )
            if prior and not seen and not trusted:
                self._event(
                    u["institution_id"],
                    u["id"],
                    "NEW_DEVICE",
                    f"first login from device {device}",
                )
        return token

    # ---- SXSEC004: device sessions ----------------------------------------------------------------------------------
    def list_devices(self, actor, user_id=None):
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            self._admin(actor)
            self._user(inst, uid)
        rows = self.db.all(
            "SELECT COALESCE(device,'(unlabelled)') device, COUNT(*) sessions, MIN(issued_at) first_seen, MAX(issued_at) last_seen, "
            "SUM(CASE WHEN revoked_at IS NULL AND expires_at>? THEN 1 ELSE 0 END) active FROM sessions WHERE user_id=? GROUP BY 1 ORDER BY last_seen DESC",
            (now(), uid),
        )
        trusted = {
            r["device"]
            for r in self.db.all(
                "SELECT device FROM trusted_devices WHERE user_id=? AND revoked_at IS NULL",
                (uid,),
            )
        }
        for r in rows:
            r["trusted"] = r["device"] in trusted
        return rows

    def trust_device(self, actor, device):
        inst = require_institution(actor)
        if not isinstance(device, str) or not device.strip():
            raise ValidationFailed("device required")
        if not self.db.one(
            "SELECT 1 x FROM sessions WHERE user_id=? AND device=?",
            (actor.user_id, device),
        ):
            raise NotFound("device")
        with self.db.tx():
            self.db.run(
                "INSERT INTO trusted_devices(id,institution_id,user_id,device,trusted_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,device) DO UPDATE SET "
                "revoked_at=NULL,trusted_at=excluded.trusted_at",
                (secrets.token_hex(8), inst, actor.user_id, device, now()),
            )
            record(
                self.db,
                actor,
                "device.trust",
                "user",
                actor.user_id,
                {"device": device},
            )

    def revoke_device(self, actor, device, user_id=None):
        """Revokes every live session on a device and withdraws trust. Own devices, or any user's with user.manage."""
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            self._admin(actor)
            self._user(inst, uid)
        with self.db.tx():
            n = self.db.run(
                "UPDATE sessions SET revoked_at=?, revoked_by=? WHERE user_id=? AND device=? AND revoked_at IS NULL",
                (now(), actor.user_id, uid, device),
            ).rowcount
            self.db.run(
                "UPDATE trusted_devices SET revoked_at=? WHERE user_id=? AND device=? AND revoked_at IS NULL",
                (now(), uid, device),
            )
            record(
                self.db,
                actor,
                "device.revoke",
                "user",
                uid,
                {"device": device, "sessions_revoked": n},
            )
        return n

    # ---- SXSEC005: suspicious login detection ---------------------------------------------------------------------
    def scan_suspicious_logins(
        self, actor, window_minutes=60, device_threshold=3, session_threshold=10
    ):
        """Flags users with many distinct devices or many sessions inside the window. Idempotent per user+window."""
        inst = self._admin(actor)
        if window_minutes < 1 or device_threshold < 2 or session_threshold < 2:
            raise ValidationFailed(
                "window_minutes >= 1, device_threshold >= 2, session_threshold >= 2"
            )
        since = (
            dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=window_minutes)
        ).isoformat()
        out = []
        for r in self.db.all(
            "SELECT user_id, COUNT(*) n, COUNT(DISTINCT device) d FROM sessions WHERE institution_id=? AND issued_at>=? GROUP BY user_id",
            (inst, since),
        ):
            why = []
            if r["d"] >= device_threshold:
                why.append(f"{r['d']} distinct devices in {window_minutes} min")
            if r["n"] >= session_threshold:
                why.append(f"{r['n']} sessions in {window_minutes} min")
            for w in why:
                new = self._event(
                    inst,
                    r["user_id"],
                    "SUSPICIOUS_LOGIN",
                    f"{w} (window to {since[:16]})",
                )
                out.append({"user_id": r["user_id"], "reason": w, "new": new})
        with self.db.tx():
            record(self.db, actor, "security.scan_logins", detail={"flagged": len(out)})
        return out

    def list_security_events(self, actor, kind=None):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT * FROM sec_events WHERE institution_id=?"
            + (" AND kind=?" if kind else "")
            + " ORDER BY created_at DESC",
            (inst,) + ((kind,) if kind else ()),
        )

    # ---- SXSEC010: secret inventory (fingerprints only, never values) ------------------------------------------------
    def register_secret(self, actor, name, value, rotate_every_days=90, owner=None):
        inst = self._admin(actor)
        if (
            not isinstance(name, str)
            or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,63}", name)
            or not isinstance(value, str)
            or len(value) < 8
        ):
            raise ValidationFailed(
                "name must be an identifier; value at least 8 characters"
            )
        if (
            isinstance(rotate_every_days, bool)
            or not isinstance(rotate_every_days, int)
            or rotate_every_days < 1
        ):
            raise ValidationFailed("rotate_every_days must be a positive integer")
        fp = hashlib.sha256(value.encode()).hexdigest()[:16]
        with self.db.tx():
            if self.db.one(
                "SELECT 1 x FROM secret_inventory WHERE institution_id=? AND name=?",
                (inst, name),
            ):
                raise Conflict("secret already registered; use rotate_secret")
            sid = self.db.insert(
                "secret_inventory",
                institution_id=inst,
                name=name,
                fingerprint=fp,
                owner=owner,
                rotate_every_days=rotate_every_days,
                last_rotated_at=now(),
                created_by=actor.user_id,
            )
            record(self.db, actor, "secret.register", "secret", sid, {"name": name})
        return sid

    def rotate_secret(self, actor, name, new_value):
        inst = self._admin(actor)
        s = self.db.one(
            "SELECT * FROM secret_inventory WHERE institution_id=? AND name=?",
            (inst, name),
        )
        if not s:
            raise NotFound("secret")
        if not isinstance(new_value, str) or len(new_value) < 8:
            raise ValidationFailed("value at least 8 characters")
        fp = hashlib.sha256(new_value.encode()).hexdigest()[:16]
        if fp == s["fingerprint"]:
            raise ValidationFailed("new value must differ from the current value")
        with self.db.tx():
            self.db.run(
                "UPDATE secret_inventory SET fingerprint=?,last_rotated_at=? WHERE id=?",
                (fp, now(), s["id"]),
            )
            record(self.db, actor, "secret.rotate", "secret", s["id"], {"name": name})

    def secrets_due(self, actor, as_at=None):
        inst = self._admin(actor)
        t = _when(as_at)
        out = []
        for s in self.db.all(
            "SELECT name,owner,rotate_every_days,last_rotated_at FROM secret_inventory WHERE institution_id=? ORDER BY name",
            (inst,),
        ):
            due = dt.datetime.fromisoformat(s["last_rotated_at"]) + dt.timedelta(
                days=s["rotate_every_days"]
            )
            if due <= t:
                out.append({**s, "overdue_days": (t - due).days})
        return out

    # ---- SXSEC011 / SXSEC012: upload validation + malware scanning interface ----------------------------------------
    def register_scanner(self, actor, name, fn):
        """Plug in another scanner: fn(filename, bytes) -> finding string or None."""
        self._admin(actor)
        if not callable(fn) or not isinstance(name, str) or not name:
            raise ValidationFailed("name and callable scanner required")
        self.scanners[name] = fn

    def check_upload(self, actor, filename, content):
        inst = require_institution(actor)
        status, reason, scanner = "CLEAN", None, None
        if not isinstance(content, (bytes, bytearray)):
            raise ValidationFailed("content must be bytes")
        content = bytes(content)
        name = filename if isinstance(filename, str) else ""
        parts = name.lower().split(".")
        ext = parts[-1] if len(parts) > 1 else ""
        if (
            not name
            or "/" in name
            or "\\" in name
            or "\x00" in name
            or name.startswith(".")
            or len(name) > 120
        ):
            status, reason = "REJECTED", "unsafe file name"
        elif ext not in ALLOWED_EXT:
            status, reason = "REJECTED", f"file type .{ext} not allowed"
        elif any(p in BLOCKED_INNER for p in parts[1:-1]):
            status, reason = "REJECTED", "double extension"
        elif not content:
            status, reason = "REJECTED", "empty file"
        elif len(content) > MAX_UPLOAD:
            status, reason = "REJECTED", "file larger than 5 MB"
        elif ALLOWED_EXT[ext] and not content.startswith(ALLOWED_EXT[ext]):
            status, reason = "REJECTED", "content does not match the file extension"
        elif ALLOWED_EXT[ext] is None and (b"\x00" in content[:4096]):
            status, reason = "REJECTED", "binary content in a text file"
        if status == "CLEAN":
            for sn, fn in self.scanners.items():
                f = fn(name, content)
                if f:
                    status, reason, scanner = "QUARANTINED", f, sn
                    break
            else:
                scanner = ",".join(self.scanners)
        with self.db.tx():
            uid = self.db.insert(
                "sec_uploads",
                institution_id=inst,
                user_id=actor.user_id,
                filename=name[:120],
                size=len(content),
                sha256=hashlib.sha256(content).hexdigest(),
                status=status,
                reason=reason,
                scanner=scanner,
                scanned_at=now(),
            )
            record(
                self.db,
                actor,
                "upload.check",
                "upload",
                uid,
                {"status": status, "reason": reason},
            )
        return {
            "id": uid,
            "status": status,
            "reason": reason,
            "sha256": hashlib.sha256(content).hexdigest(),
        }

    def list_uploads(self, actor, status=None):
        inst = self._admin(actor)
        return self.db.all(
            "SELECT * FROM sec_uploads WHERE institution_id=?"
            + (" AND status=?" if status else "")
            + " ORDER BY scanned_at DESC",
            (inst,) + ((status,) if status else ()),
        )

    # ---- SXSEC016: data retention rules ------------------------------------------------------------------------------
    def set_retention_rule(self, actor, subject, days):
        inst = self._admin(actor)
        if subject not in RETENTION:
            raise ValidationFailed(
                "subject must be one of " + ", ".join(sorted(RETENTION))
            )
        if isinstance(days, bool) or not isinstance(days, int) or days < 1:
            raise ValidationFailed("days must be a positive integer")
        if subject == "audit_events" and days < 365:
            raise ValidationFailed(
                "audit events must be retained for at least 365 days"
            )
        with self.db.tx():
            self.db.run(
                "INSERT INTO retention_rules(institution_id,subject,days,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(institution_id,subject) DO UPDATE SET "
                "days=excluded.days,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (inst, subject, days, actor.user_id, now()),
            )
            record(
                self.db, actor, "retention.set", "retention", subject, {"days": days}
            )

    def _expired(self, inst, subject, days, as_at):
        col, deletable = RETENTION[subject]
        cut = (as_at - dt.timedelta(days=days)).isoformat()
        extra = " AND resolved_at IS NOT NULL" if subject == "error_log" else ""
        return cut, col, extra

    def retention_report(self, actor, as_at=None):
        """Read-only: rows past their rule, per subject. Only config/log tables can be purged; the rest are report-only."""
        inst = self._admin(actor)
        t = _when(as_at)
        out = []
        for r in self.db.all(
            "SELECT subject,days FROM retention_rules WHERE institution_id=? ORDER BY subject",
            (inst,),
        ):
            cut, col, extra = self._expired(inst, r["subject"], r["days"], t)
            n = self.db.one(
                f"SELECT COUNT(*) n FROM {r['subject']} WHERE institution_id=? AND {col}<?{extra}",
                (inst, cut),
            )["n"]
            out.append(
                {
                    "subject": r["subject"],
                    "days": r["days"],
                    "expired": n,
                    "purgeable": RETENTION[r["subject"]][1],
                }
            )
        return out

    def apply_retention(self, actor, as_at=None):
        inst = self._admin(actor)
        t = _when(as_at)
        purged = {}
        with self.db.tx():
            for r in self.retention_report(actor, as_at):
                if r["purgeable"] and r["expired"]:
                    cut, col, extra = self._expired(inst, r["subject"], r["days"], t)
                    purged[r["subject"]] = self.db.run(
                        f"DELETE FROM {r['subject']} WHERE institution_id=? AND {col}<?{extra}",
                        (inst, cut),
                    ).rowcount
            record(self.db, actor, "retention.apply", detail=purged)
        return purged

    # ---- SXSEC018: privacy controls (consent) --------------------------------------------------------------------
    def record_consent(self, actor, purpose, granted, user_id=None):
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            raise Forbidden("consent can only be recorded by the person it concerns")
        if (
            not isinstance(purpose, str)
            or not re.fullmatch(r"[a-z][a-z0-9_]{1,40}", purpose)
            or not isinstance(granted, bool)
        ):
            raise ValidationFailed(
                "purpose must be lower_snake_case and granted a boolean"
            )
        with self.db.tx():
            cid = self.db.insert(
                "consents",
                institution_id=inst,
                user_id=uid,
                purpose=purpose,
                granted=int(granted),
                recorded_at=now(),
            )
            record(
                self.db,
                actor,
                "consent.record",
                "consent",
                cid,
                {"purpose": purpose, "granted": granted},
            )
        return cid

    def consent_status(self, actor, user_id=None):
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            self._admin(actor)
            self._user(inst, uid)
        rows = self.db.all(
            "SELECT purpose,granted,recorded_at FROM consents WHERE user_id=? ORDER BY rowid",
            (uid,),
        )
        cur = {}
        for r in rows:
            cur[r["purpose"]] = {
                "granted": bool(r["granted"]),
                "since": r["recorded_at"],
            }
        return cur

    def withdrawn(self, user_id, purpose):
        """Batch 48: True only when the person's latest answer for this purpose is an explicit NO. Never having answered is not a withdrawal, so
        features that are on by default keep working until someone opts out; an opt-out is honoured from the next call."""
        return consent_withdrawn(self.db, user_id, purpose)

    def has_consent(self, user_id, purpose):
        r = self.db.one(
            "SELECT granted FROM consents WHERE user_id=? AND purpose=? ORDER BY rowid DESC LIMIT 1",
            (user_id, purpose),
        )
        return bool(r and r["granted"])

    # ---- SXSEC017: data export controls ---------------------------------------------------------------------------
    def request_export(self, actor, reason, user_id=None):
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            self._admin(actor)
            self._user(inst, uid)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("reason required")
        with self.db.tx():
            rid = self.db.insert(
                "export_requests",
                institution_id=inst,
                requested_by=actor.user_id,
                subject_user_id=uid,
                reason=reason.strip(),
                status="REQUESTED",
                created_at=now(),
            )
            record(self.db, actor, "export.request", "export", rid, {"subject": uid})
        return rid

    def list_exports(self, actor, status=None):
        """Batch 51: the export requests the frontend needs to show. An administrator sees the institution's; anyone else sees the ones they made or that concern them.
        The exported data itself is never returned here; only the one-shot fulfil call returns it."""
        inst = require_institution(actor)
        if status is not None and status not in (
            "REQUESTED",
            "APPROVED",
            "REJECTED",
            "FULFILLED",
        ):
            raise ValidationFailed(
                "status must be REQUESTED, APPROVED, REJECTED or FULFILLED"
            )
        try:
            self._admin(actor)
            is_admin = True
        except Forbidden:
            is_admin = False
        sql = (
            "SELECT r.id,r.requested_by,r.subject_user_id,r.reason,r.status,r.created_at,r.decided_by,r.decided_at,r.fulfilled_at,r.export_sha256,"
            "u.name AS subject_name,u.email AS subject_email FROM export_requests r LEFT JOIN users u ON u.id=r.subject_user_id WHERE r.institution_id=?"
        )
        args = [inst]
        if not is_admin:
            sql += " AND (r.requested_by=? OR r.subject_user_id=?)"
            args += [actor.user_id, actor.user_id]
        if status:
            sql += " AND r.status=?"
            args.append(status)
        sql += " ORDER BY r.created_at DESC, r.rowid DESC"
        return [dict(r) for r in self.db.all(sql, tuple(args))]

    def decide_export(self, actor, request_id, approve, reason=None):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM export_requests WHERE id=? AND institution_id=?",
            (request_id, inst),
        )
        if not r:
            raise NotFound("export request")
        if r["status"] != "REQUESTED":
            raise Conflict("already decided")
        if r["requested_by"] == actor.user_id:
            raise Forbidden("a request cannot be approved by the person who made it")
        if not approve and not (reason or "").strip():
            raise ValidationFailed("reason required to reject")
        with self.db.tx():
            self.db.run(
                "UPDATE export_requests SET status=?,decided_by=?,decided_at=? WHERE id=?",
                (
                    "APPROVED" if approve else "REJECTED",
                    actor.user_id,
                    now(),
                    request_id,
                ),
            )
            record(
                self.db,
                actor,
                "export.decide",
                "export",
                request_id,
                {"approve": bool(approve), "reason": reason},
            )

    def fulfil_export(self, actor, request_id):
        """One-shot, only by the requester, only once approved. Contains the subject's own data; hash recorded."""
        inst = require_institution(actor)
        r = self.db.one(
            "SELECT * FROM export_requests WHERE id=? AND institution_id=?",
            (request_id, inst),
        )
        if not r:
            raise NotFound("export request")
        if r["requested_by"] != actor.user_id:
            raise Forbidden("only the requester can fulfil an export")
        if r["status"] != "APPROVED":
            raise Conflict("export is " + r["status"])
        uid = r["subject_user_id"]
        d = {
            "user": self.db.one(
                "SELECT id,email,name,role,created_at FROM users WHERE id=?", (uid,)
            ),
            "evidence": self.db.all(
                "SELECT id,title,source_type,created_at FROM evidence WHERE student_id=?",
                (uid,),
            ),
            "attempts": self.db.all(
                "SELECT a.id,a.competency_id,a.attempt_no,a.status,d.outcome FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.student_id=?",
                (uid,),
            ),
            "sessions": self.db.all(
                "SELECT device,issued_at,revoked_at FROM sessions WHERE user_id=?",
                (uid,),
            ),
            "consents": self.db.all(
                "SELECT purpose,granted,recorded_at FROM consents WHERE user_id=?",
                (uid,),
            ),
        }
        blob = dumps(d)
        h = hashlib.sha256(blob.encode()).hexdigest()
        with self.db.tx():
            self.db.run(
                "UPDATE export_requests SET status='FULFILLED',fulfilled_at=?,export_sha256=? WHERE id=?",
                (now(), h, request_id),
            )
            record(self.db, actor, "export.fulfil", "export", request_id, {"sha256": h})
        return {"request_id": request_id, "sha256": h, "data": d}

    # ---- SXSEC020: backup verification ----------------------------------------------------------------------------
    def _counts(self, conn):
        names = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            )
        ]
        return {
            n: conn.execute(f'SELECT COUNT(*) FROM "{n}"').fetchone()[0]
            for n in sorted(names)
        }

    def _inspect(self, path, expected):
        c = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            ok = c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            counts = self._counts(c)
        finally:
            c.close()
        bad = [] if ok else ["integrity_check failed"]
        bad += [
            f"{t}: expected {n}, found {counts.get(t)}"
            for t, n in expected.items()
            if counts.get(t) != n
        ]
        return bad

    def create_backup(self, actor, dest_dir, encrypt=None):
        """Platform-admin only (the file holds every tenant). Copies the live database, verifies the copy, and (batch 50, SXSEC008) seals it with the data key when
        `encrypt` is true, or when it is left unset and a data key is configured. The plain copy is removed once the sealed one is written."""
        require(actor, "platform.backup")
        if not os.path.isdir(dest_dir):
            raise ValidationFailed("dest_dir must be an existing directory")
        from .integrations_offline import _encrypt_wanted

        enc = _encrypt_wanted() if encrypt is None else bool(encrypt)
        if enc and crypto.plaintext_mode():
            raise Conflict(
                "cannot encrypt a backup: the 'cryptography' package is not installed"
            )
        bid = secrets.token_hex(8)
        path = os.path.join(dest_dir, f"vbl-backup-{bid}.sqlite")
        with self.db.lock:
            counts = self._counts(self.db.conn)
            dst = sqlite3.connect(path)
            try:
                self.db.conn.backup(dst)
            finally:
                dst.close()
        bad = self._inspect(path, counts)
        if enc:
            with open(path, "rb") as f:
                sealed = crypto.seal_bytes(f.read())
            final = path + ".enc"
            with open(final, "wb") as f:
                f.write(sealed)
            os.remove(path)
            path = final
        h = _sha(path)
        with self.db.tx():
            self.db.insert(
                "backup_records",
                id=bid,
                created_by=actor.user_id,
                path=path,
                sha256=h,
                size=os.path.getsize(path),
                table_counts=dumps(counts),
                encrypted=int(enc),
                status="FAILED" if bad else "VERIFIED",
                detail="; ".join(bad) or None,
                created_at=now(),
                last_verified_at=now(),
            )
            record(
                self.db,
                actor,
                "backup.create",
                "backup",
                bid,
                {"status": "FAILED" if bad else "VERIFIED", "encrypted": enc},
            )
        return {
            "id": bid,
            "path": path,
            "sha256": h,
            "status": "FAILED" if bad else "VERIFIED",
            "problems": bad,
            "encrypted": enc,
        }

    def _plain_copy(self, b, out_path):
        """Writes the readable database behind a backup record to out_path (decrypting a sealed one)."""
        with open(b["path"], "rb") as f:
            data = f.read()
        if b.get("encrypted"):
            try:
                data = crypto.unseal_bytes(data)
            except crypto.CryptoError as exc:
                raise ValidationFailed(str(exc))
        with open(out_path, "wb") as f:
            f.write(data)

    def verify_backup(self, actor, backup_id):
        require(actor, "platform.backup")
        b = self.db.one("SELECT * FROM backup_records WHERE id=?", (backup_id,))
        if not b:
            raise NotFound("backup")
        bad = []
        if not os.path.exists(b["path"]):
            bad.append("backup file missing")
        elif _sha(b["path"]) != b["sha256"]:
            bad.append("file hash changed since backup")
        elif b["encrypted"]:
            tmp = b["path"] + ".verify.tmp"
            try:
                self._plain_copy(b, tmp)
                bad += self._inspect(tmp, loads(b["table_counts"]))
            except ValidationFailed as exc:
                bad.append(str(exc.args[0]) if exc.args else "cannot decrypt")
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
        else:
            bad += self._inspect(b["path"], loads(b["table_counts"]))
        with self.db.tx():
            self.db.run(
                "UPDATE backup_records SET status=?,detail=?,last_verified_at=? WHERE id=?",
                (
                    "FAILED" if bad else "VERIFIED",
                    "; ".join(bad) or None,
                    now(),
                    backup_id,
                ),
            )
            record(
                self.db, actor, "backup.verify", "backup", backup_id, {"problems": bad}
            )
        return {
            "id": backup_id,
            "status": "FAILED" if bad else "VERIFIED",
            "problems": bad,
        }

    def restore_copy(self, actor, backup_id, dest_dir):
        """Writes a readable copy of a verified backup into dest_dir for a restore. It does not touch the live database."""
        require(actor, "platform.backup")
        b = self.db.one("SELECT * FROM backup_records WHERE id=?", (backup_id,))
        if not b:
            raise NotFound("backup")
        if not os.path.isdir(dest_dir):
            raise ValidationFailed("dest_dir must be an existing directory")
        if not os.path.exists(b["path"]) or _sha(b["path"]) != b["sha256"]:
            raise Conflict("the backup file is missing or changed; verify it first")
        out = os.path.join(dest_dir, f"vbl-restore-{backup_id}.sqlite")
        self._plain_copy(b, out)
        bad = self._inspect(out, loads(b["table_counts"]))
        if bad:
            os.remove(out)
            raise Conflict("the restored copy failed its checks: " + "; ".join(bad))
        record(self.db, actor, "backup.restore_copy", "backup", backup_id, {})
        return {
            "id": backup_id,
            "path": out,
            "tables_checked": len(loads(b["table_counts"])),
        }

    def list_backups(self, actor):
        require(actor, "platform.backup")
        return self.db.all(
            "SELECT id,path,sha256,size,status,detail,created_at,last_verified_at,encrypted FROM backup_records ORDER BY created_at DESC"
        )
