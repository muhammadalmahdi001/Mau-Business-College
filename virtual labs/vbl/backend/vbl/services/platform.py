"""Users, roles, institutions, programmes, units, cohorts, login.
Covers PA001-PA005, SEC001, SEC005, SXSEC003, SXSEC014.

SXSEC002 (batch 19): login() opens a tracked session (device label + jti) instead of a bare signed token;
refresh_token/revoke_token/revoke_all_sessions/list_sessions manage those sessions, and actor_from_token
checks a session hasn't been revoked before trusting an otherwise-valid signature.
SXSEC015 (batch 19): repeated failures and lockouts raise a security_alerts row an admin/qa actor can
review and acknowledge, on top of the audit trail every login attempt already writes."""

import datetime
from ..audit import record
from ..db import now
from ..errors import AuthFailed, Conflict, Forbidden, NotFound, ValidationFailed
from ..security import (
    ALL_PERMISSIONS,
    EDITABLE_ROLES,
    FORBIDDEN_GRANTS,
    LOCKOUT_PROTECTED,
    ROLES,
    ROLE_PERMISSIONS,
    Actor,
    check_password_policy,
    hash_password,
    issue_token,
    new_jti,
    read_token,
    require,
    require_institution,
    verify_password,
)

SESSION_TTL = 8 * 3600
LIMITED_TTL = 15 * 60  # SXSEC001: an MFA-enrolment-only session is short

MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15
_EMAIL = __import__("re").compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _need(v, label):
    if not isinstance(v, str) or not v.strip():
        raise ValidationFailed(f"{label} is required")
    return v.strip()


class PlatformService:
    def __init__(self, db):
        self.db = db
        self.second_factor = None  # set by the container (SecurityControlsService): enforces MFA inside login() itself

    # ---- bootstrap & institutions -------------------------------------------------
    def bootstrap_platform_admin(self, email, name, password):
        """One-off CLI/setup call; refuses to run twice."""
        with self.db.tx():
            if self.db.one("SELECT id FROM users WHERE role='platform_admin'"):
                raise Conflict("platform admin already exists")
            check_password_policy(password)
            uid = self.db.insert(
                "users",
                institution_id=None,
                email=email.lower(),
                name=name,
                pw_hash=hash_password(password),
                role="platform_admin",
                created_at=now(),
            )
            record(self.db, None, "user.bootstrap_platform_admin", "user", uid)
            return Actor(uid, None, "platform_admin")

    def create_institution(self, actor, code, name):
        require(actor, "*")
        with self.db.tx():
            if self.db.one("SELECT id FROM institutions WHERE code=?", (code,)):
                raise Conflict("institution code exists")
            iid = self.db.insert(
                "institutions",
                code=_need(code, "code"),
                name=_need(name, "name"),
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "institution.create",
                "institution",
                iid,
                {"code": code},
                institution_id=iid,
            )
            return iid

    # ---- users (PA001) ------------------------------------------------------------
    def create_user(self, actor, email, name, password, role, institution_id=None):
        require(actor, "user.manage")
        if role not in ROLES:
            raise ValidationFailed("unknown role")
        if actor.role == "platform_admin":
            if role != "institution_admin" or not institution_id:
                raise ValidationFailed(
                    "platform admin creates institution_admin users for an institution"
                )
            inst = institution_id
        else:
            if role in ("platform_admin", "institution_admin"):
                raise Forbidden("cannot create that role")
            inst = require_institution(actor)
        if not _EMAIL.match(email or ""):
            raise ValidationFailed("invalid email")
        check_password_policy(password)
        with self.db.tx():
            if not self.db.one("SELECT id FROM institutions WHERE id=?", (inst,)):
                raise NotFound("institution")
            if self.db.one("SELECT id FROM users WHERE email=?", (email.lower(),)):
                raise Conflict("email already registered")
            uid = self.db.insert(
                "users",
                institution_id=inst,
                email=email.lower(),
                name=_need(name, "name"),
                pw_hash=hash_password(password),
                role=role,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "user.create",
                "user",
                uid,
                {"role": role},
                institution_id=inst,
            )
            return uid

    def list_users(self, actor, role=None):
        require(actor, "user.manage")
        inst = require_institution(actor)
        q, a = (
            "SELECT id,email,name,role,active FROM users WHERE institution_id=?",
            [inst],
        )
        if role:
            q += " AND role=?"
            a.append(role)
        return self.db.all(q + " ORDER BY name", a)

    def set_user_active(self, actor, user_id, active):
        require(actor, "user.manage")
        inst = require_institution(actor)
        with self.db.tx():
            u = self.db.one(
                "SELECT * FROM users WHERE id=? AND institution_id=?", (user_id, inst)
            )
            if not u:
                raise NotFound("user")
            if u["id"] == actor.user_id:
                raise Forbidden("cannot change your own active state")
            self.db.run(
                "UPDATE users SET active=? WHERE id=?", (1 if active else 0, user_id)
            )
            record(
                self.db,
                actor,
                "user.activate" if active else "user.deactivate",
                "user",
                user_id,
            )

    def update_user(self, actor, user_id, name=None, email=None):
        require(actor, "user.manage")
        inst = require_institution(actor)
        fields = {}
        if name is not None:
            fields["name"] = _need(name, "name")
        if email is not None:
            if not _EMAIL.match(email or ""):
                raise ValidationFailed("invalid email")
            fields["email"] = email.lower()
        if not fields:
            raise ValidationFailed("nothing to update")
        with self.db.tx():
            u = self.db.one(
                "SELECT * FROM users WHERE id=? AND institution_id=?", (user_id, inst)
            )
            if not u:
                raise NotFound("user")
            if "email" in fields and self.db.one(
                "SELECT id FROM users WHERE email=? AND id!=?",
                (fields["email"], user_id),
            ):
                raise Conflict("email already registered")
            sets = ",".join(f"{k}=?" for k in fields)
            self.db.run(
                f"UPDATE users SET {sets} WHERE id=?", (*fields.values(), user_id)
            )
            record(
                self.db,
                actor,
                "user.update",
                "user",
                user_id,
                {"before": {k: u[k] for k in fields}, "after": fields},
            )

    def reset_password(self, actor, user_id, new_password):
        require(actor, "user.manage")
        inst = require_institution(actor)
        check_password_policy(new_password)
        with self.db.tx():
            u = self.db.one(
                "SELECT * FROM users WHERE id=? AND institution_id=?", (user_id, inst)
            )
            if not u:
                raise NotFound("user")
            self.db.run(
                "UPDATE users SET pw_hash=?, failed_logins=0, locked_until=NULL WHERE id=?",
                (hash_password(new_password), user_id),
            )
            n = self._revoke_all(user_id, actor.user_id, "password reset")
            record(
                self.db,
                actor,
                "user.reset_password",
                "user",
                user_id,
                {"sessions_revoked": n},
            )

    def change_password(self, actor, old_password, new_password):
        """The signed-in person changes their own password. The old one must be right (a stolen session cannot silently take over the
        account), the new one must pass the policy and differ, and every session is revoked; a fresh one is returned."""
        if not actor.user_id or actor.limited:
            raise Forbidden("not available for this session")
        check_password_policy(new_password)
        if old_password == new_password:
            raise ValidationFailed("the new password must differ from the old one")
        with self.db.tx():
            u = self.db.one("SELECT * FROM users WHERE id=?", (actor.user_id,))
            if not u or not verify_password(old_password, u["pw_hash"]):
                record(
                    self.db, actor, "user.change_password_failed", "user", actor.user_id
                )
                raise ValidationFailed("current password is wrong")
            self.db.run(
                "UPDATE users SET pw_hash=?, failed_logins=0, locked_until=NULL WHERE id=?",
                (hash_password(new_password), actor.user_id),
            )
            n = self._revoke_all(actor.user_id, actor.user_id, "password changed")
            record(
                self.db,
                actor,
                "user.change_password",
                "user",
                actor.user_id,
                {"sessions_revoked": n},
            )
        return self.sso_login(actor.user_id, device="password-change")

    # ---- roles & permissions (PA002, PA003) ----------------------------------------
    # ---- PA002 / PA003: role and permission management -----------------------------------------------------------
    def _overrides(self, institution_id, role=None):
        if not institution_id:
            return []
        q, a = (
            "SELECT role,permission,effect FROM role_overrides WHERE institution_id=?",
            [institution_id],
        )
        if role:
            q, a = q + " AND role=?", a + [role]
        rows = self.db.all(q, tuple(a))
        return rows

    def _effective(self, institution_id, role):
        perms = set(ROLE_PERMISSIONS.get(role, set()))
        for o in self._overrides(institution_id, role):
            (perms.add if o["effect"] == "GRANT" else perms.discard)(o["permission"])
        return perms

    def list_roles(self, actor):
        """Effective permissions per role for the caller's institution (static matrix + this institution's overrides)."""
        require(actor, "role.read")
        inst = actor.institution_id
        return {
            r: sorted(self._effective(inst, r))
            for r in ROLE_PERMISSIONS
            if r != "platform_admin"
        }

    def permission_catalogue(self, actor):
        require(actor, "role.read")
        return sorted(ALL_PERMISSIONS)

    def list_role_overrides(self, actor):
        require(actor, "role.read")
        inst = require_institution(actor)
        return self.db.all(
            "SELECT role,permission,effect,reason,set_by,set_at FROM role_overrides WHERE institution_id=? ORDER BY role,permission",
            (inst,),
        )

    def role_override_history(self, actor, role=None):
        require(actor, "role.read")
        inst = require_institution(actor)
        q, a = (
            "SELECT role,permission,action,reason,actor_id,at FROM role_override_log WHERE institution_id=?",
            [inst],
        )
        if role:
            q, a = q + " AND role=?", a + [role]
        return self.db.all(q + " ORDER BY at, rowid", tuple(a))

    def _check_override(self, role, permission, effect=None):
        if role == "platform_admin":
            raise Forbidden("the platform_admin role cannot be edited")
        if role not in EDITABLE_ROLES:
            raise ValidationFailed("role must be one of " + ", ".join(EDITABLE_ROLES))
        if permission not in ALL_PERMISSIONS:
            raise ValidationFailed(f"unknown permission {permission!r}")
        if effect == "GRANT" and permission in FORBIDDEN_GRANTS.get(role, set()):
            raise Forbidden(
                f"{permission} cannot be granted to {role} (separation of duties)"
            )
        if effect == "DENY" and permission in LOCKOUT_PROTECTED.get(role, set()):
            raise Forbidden(
                f"{permission} cannot be withheld from {role}: the institution would lose the ability to administer itself"
            )

    def set_role_permission(self, actor, role, permission, effect, reason):
        """GRANT adds a permission the static matrix lacks; DENY withholds one it has. A no-op (grant of something already held,
        deny of something not held) is refused so the override table only ever holds changes that matter."""
        require(actor, "role.manage")
        inst = require_institution(actor)
        effect = (effect or "").upper()
        if effect not in ("GRANT", "DENY"):
            raise ValidationFailed("effect must be GRANT or DENY")
        reason = _need(reason, "reason")
        self._check_override(role, permission, effect)
        static = permission in ROLE_PERMISSIONS.get(role, set())
        if (effect == "GRANT" and static) or (effect == "DENY" and not static):
            raise Conflict(
                f"{role} {'already has' if static else 'does not have'} {permission} in the standard matrix; nothing to {effect.lower()}"
            )
        with self.db.tx():
            self.db.run(
                "INSERT INTO role_overrides(institution_id,role,permission,effect,reason,set_by,set_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(institution_id,role,permission) "
                "DO UPDATE SET effect=excluded.effect,reason=excluded.reason,set_by=excluded.set_by,set_at=excluded.set_at",
                (inst, role, permission, effect, reason, actor.user_id, now()),
            )
            self.db.insert(
                "role_override_log",
                institution_id=inst,
                role=role,
                permission=permission,
                action=effect,
                reason=reason,
                actor_id=actor.user_id,
                at=now(),
            )
            record(
                self.db,
                actor,
                "role.override_set",
                "role",
                role,
                {"permission": permission, "effect": effect, "reason": reason},
            )

    def clear_role_permission(
        self, actor, role, permission, reason="restored to standard"
    ):
        require(actor, "role.manage")
        inst = require_institution(actor)
        self._check_override(role, permission)
        with self.db.tx():
            if not self.db.run(
                "DELETE FROM role_overrides WHERE institution_id=? AND role=? AND permission=?",
                (inst, role, permission),
            ).rowcount:
                raise NotFound("role override")
            self.db.insert(
                "role_override_log",
                institution_id=inst,
                role=role,
                permission=permission,
                action="CLEAR",
                reason=reason,
                actor_id=actor.user_id,
                at=now(),
            )
            record(
                self.db,
                actor,
                "role.override_clear",
                "role",
                role,
                {"permission": permission},
            )

    def my_permissions(self, actor):
        """The caller's effective permissions (what a client may show or hide). A limited session has none."""
        if actor.limited:
            return []
        if "*" in ROLE_PERMISSIONS.get(actor.role, set()):
            return ["*"]
        return sorted(
            (
                self._effective(actor.institution_id, actor.role)
                if not (actor.grants or actor.denies)
                else (set(ROLE_PERMISSIONS.get(actor.role, set())) | set(actor.grants))
                - set(actor.denies)
            )
        )

    def with_overrides(self, actor):
        """Rebuilds an Actor so this institution's current overrides apply. actor_from_token does this on every request;
        service-level callers that hold a bare Actor(...) use it to get the same behaviour."""
        if actor.institution_id is None or actor.role == "platform_admin":
            return actor
        grants = frozenset(
            o["permission"]
            for o in self._overrides(actor.institution_id, actor.role)
            if o["effect"] == "GRANT"
        )
        denies = frozenset(
            o["permission"]
            for o in self._overrides(actor.institution_id, actor.role)
            if o["effect"] == "DENY"
        )
        return Actor(
            actor.user_id,
            actor.institution_id,
            actor.role,
            actor.kind,
            grants,
            denies,
            actor.limited,
        )

    # ---- login (SEC001, SXSEC014, SXSEC015) / SXSEC002 sessions -------------------
    def _alert(self, kind, u, detail):
        self.db.insert(
            "security_alerts",
            institution_id=u["institution_id"],
            user_id=u["id"],
            kind=kind,
            detail=detail,
            created_at=now(),
        )

    def login(self, email, password, at=None, device=None, code=None, mfa_at=None):
        """Password login. When the account has MFA enabled the code is checked here, inside the same transaction, so no caller
        (HTTP, SSO bridge, service code) can obtain a full session around it. A wrong code counts toward the same lockout as a
        wrong password; a missing code does not (it is the normal first step of a two-step client). When the institution (or the
        deployment) requires MFA for this role and the user has not enrolled, the token returned is limited to MFA enrolment."""
        at = at or datetime.datetime.now(datetime.timezone.utc)
        error = None
        token = None
        sf = self.second_factor
        with self.db.tx():  # failures must be committed (counter + audit), so raise only after the tx closes
            u = self.db.one(
                "SELECT * FROM users WHERE email=?", ((email or "").lower(),)
            )
            if not u:
                record(
                    self.db,
                    None,
                    "auth.login_failed",
                    detail={"reason": "unknown_user"},
                )
                error = "invalid credentials"
            elif (
                u["locked_until"]
                and datetime.datetime.fromisoformat(u["locked_until"]) > at
            ):
                record(
                    self.db,
                    None,
                    "auth.login_blocked",
                    "user",
                    u["id"],
                    institution_id=u["institution_id"],
                )
                self._alert(
                    "REPEATED_FAILURES",
                    u,
                    f"login attempted on {email} while account is locked",
                )
                error = "account temporarily locked"
            elif not u["active"] or not verify_password(password, u["pw_hash"]):
                self._count_failure(u, at, "auth.login_failed")
                error = "invalid credentials"
            elif (
                sf is not None
                and sf.mfa_enabled(u["id"])
                and not sf.check_code(u["id"], code, mfa_at)
            ):
                if code is None:
                    error = "MFA code required"
                else:
                    self._count_failure(u, at, "auth.mfa_failed")
                    error = "invalid MFA code"
            else:
                self.db.run(
                    "UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=?",
                    (u["id"],),
                )
                record(
                    self.db,
                    Actor(u["id"], u["institution_id"], u["role"]),
                    "auth.login",
                )
                limited = bool(
                    sf is not None
                    and not sf.mfa_enabled(u["id"])
                    and sf.enrolment_required(u)
                )
                ttl = LIMITED_TTL if limited else SESSION_TTL
                jti = new_jti()
                self.db.insert(
                    "sessions",
                    id=jti,
                    institution_id=u["institution_id"],
                    user_id=u["id"],
                    device=device,
                    issued_at=now(),
                    expires_at=(at + datetime.timedelta(seconds=ttl)).isoformat(),
                )
                if limited:
                    record(
                        self.db,
                        Actor(u["id"], u["institution_id"], u["role"]),
                        "auth.mfa_enrolment_required",
                        "user",
                        u["id"],
                    )
                token = issue_token(
                    u, ttl=ttl, jti=jti, scope="mfa_enroll" if limited else None
                )
        if error:
            raise AuthFailed(error)
        return token

    def _count_failure(self, u, at, action):
        fails = u["failed_logins"] + 1
        lock = (
            (at + datetime.timedelta(minutes=LOCK_MINUTES)).isoformat()
            if fails >= MAX_FAILED_LOGINS
            else None
        )
        self.db.run(
            "UPDATE users SET failed_logins=?, locked_until=? WHERE id=?",
            (0 if lock else fails, lock, u["id"]),
        )
        record(
            self.db,
            None,
            action,
            "user",
            u["id"],
            {"locked": bool(lock)},
            institution_id=u["institution_id"],
        )
        if lock:
            self._alert(
                "ACCOUNT_LOCKED",
                u,
                f"{fails} consecutive failed logins; locked for {LOCK_MINUTES} minutes",
            )

    # ---- VBI009 — SSO session issuance. Same session bookkeeping as login()'s
    # success path, minus the password check: the caller (IntegrationService)
    # has already verified a signed portal assertion and resolved it to this
    # user, so no password ever crosses the wire for this route. -----------
    def sso_login(self, user_id, device="sso"):
        with self.db.tx():
            u = self.db.one("SELECT * FROM users WHERE id=?", (user_id,))
            if not u or not u["active"]:
                raise AuthFailed("account inactive")
            record(
                self.db,
                Actor(u["id"], u["institution_id"], u["role"]),
                "auth.sso_login",
            )
            jti = new_jti()
            self.db.insert(
                "sessions",
                id=jti,
                institution_id=u["institution_id"],
                user_id=u["id"],
                device=device,
                issued_at=now(),
                expires_at=(
                    datetime.datetime.now(datetime.timezone.utc)
                    + datetime.timedelta(seconds=SESSION_TTL)
                ).isoformat(),
            )
            return issue_token(u, ttl=SESSION_TTL, jti=jti)

    def actor_from_token(self, token):
        data = read_token(token)
        u = self.db.one("SELECT * FROM users WHERE id=?", (data["uid"],))
        if not u or not u["active"]:
            raise AuthFailed("account inactive")
        sess = self.db.one("SELECT * FROM sessions WHERE id=?", (data.get("jti"),))
        if sess and sess["revoked_at"]:
            raise AuthFailed("session revoked")
        return self.with_overrides(
            Actor(u["id"], u["institution_id"], u["role"], limited=data.get("scp"))
        )

    def refresh_token(self, token):
        """Issues a fresh token for the same session's user and revokes the old session, so a stolen
        refreshed token can't also be replayed once the legitimate holder has moved on."""
        data = read_token(token)
        if data.get("scp"):
            raise AuthFailed(
                "a limited session cannot be refreshed; sign in again"
            )  # else refresh would shed the MFA restriction
        sess = self.db.one("SELECT * FROM sessions WHERE id=?", (data.get("jti"),))
        if not sess or sess["revoked_at"]:
            raise AuthFailed("session not found or already revoked")
        u = self.db.one("SELECT * FROM users WHERE id=?", (sess["user_id"],))
        if not u or not u["active"]:
            raise AuthFailed("account inactive")
        with self.db.tx():
            self.db.run(
                "UPDATE sessions SET revoked_at=?, revoked_by=? WHERE id=?",
                (now(), u["id"], sess["id"]),
            )
            jti = new_jti()
            self.db.insert(
                "sessions",
                id=jti,
                institution_id=u["institution_id"],
                user_id=u["id"],
                device=sess["device"],
                issued_at=now(),
                expires_at=(
                    datetime.datetime.now(datetime.timezone.utc)
                    + datetime.timedelta(seconds=SESSION_TTL)
                ).isoformat(),
            )
            record(
                self.db,
                Actor(u["id"], u["institution_id"], u["role"]),
                "auth.refresh",
                "session",
                jti,
                {"previous": sess["id"]},
            )
            return issue_token(u, ttl=SESSION_TTL, jti=jti)

    def list_sessions(self, actor, user_id=None, active_only=True):
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            require(actor, "user.manage")
            require_institution(actor)
            if not self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=?",
                (uid, actor.institution_id),
            ):
                raise NotFound("user")
        q = "SELECT id,device,issued_at,expires_at,revoked_at FROM sessions WHERE user_id=?"
        if active_only:
            q += " AND revoked_at IS NULL"
        return self.db.all(q + " ORDER BY issued_at DESC", (uid,))

    def revoke_token(self, actor, session_id):
        with self.db.tx():
            sess = self.db.one("SELECT * FROM sessions WHERE id=?", (session_id,))
            if not sess:
                raise NotFound("session")
            if sess["user_id"] != actor.user_id:
                require(actor, "user.manage")
                require_institution(actor)
                if sess["institution_id"] != actor.institution_id:
                    raise NotFound("session")
            if sess["revoked_at"]:
                raise Conflict("session already revoked")
            self.db.run(
                "UPDATE sessions SET revoked_at=?, revoked_by=? WHERE id=?",
                (now(), actor.user_id, session_id),
            )
            record(
                self.db,
                actor,
                "auth.revoke",
                "session",
                session_id,
                {"user_id": sess["user_id"]},
            )

    def _revoke_all(self, user_id, revoked_by, reason):
        rows = self.db.all(
            "SELECT id FROM sessions WHERE user_id=? AND revoked_at IS NULL", (user_id,)
        )
        for r in rows:
            self.db.run(
                "UPDATE sessions SET revoked_at=?, revoked_by=? WHERE id=?",
                (now(), revoked_by, r["id"]),
            )
        return len(rows)

    def revoke_all_sessions(self, actor, user_id):
        require(actor, "user.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=?", (user_id, inst)
            ):
                raise NotFound("user")
            n = self._revoke_all(user_id, actor.user_id, "admin revoke all")
            record(
                self.db,
                actor,
                "auth.revoke_all",
                "user",
                user_id,
                {"sessions_revoked": n},
            )
            return n

    # ---- SXSEC015 login alerting ----------------------------------------------------
    def list_security_alerts(self, actor, acknowledged=None):
        require(actor, "audit.read")
        inst = require_institution(actor)
        q, a = "SELECT * FROM security_alerts WHERE institution_id=?", [inst]
        if acknowledged is not None:
            q += " AND acknowledged=?"
            a.append(1 if acknowledged else 0)
        return self.db.all(q + " ORDER BY created_at DESC", a)

    def acknowledge_alert(self, actor, alert_id, note=None):
        require(actor, "user.manage")
        inst = require_institution(actor)
        with self.db.tx():
            al = self.db.one(
                "SELECT * FROM security_alerts WHERE id=? AND institution_id=?",
                (alert_id, inst),
            )
            if not al:
                raise NotFound("alert")
            if al["acknowledged"]:
                raise Conflict("alert already acknowledged")
            self.db.run(
                "UPDATE security_alerts SET acknowledged=1, acknowledged_by=?, acknowledged_at=? WHERE id=?",
                (actor.user_id, now(), alert_id),
            )
            record(
                self.db,
                actor,
                "security_alert.acknowledge",
                "security_alert",
                alert_id,
                {"note": note},
            )

    # ---- programmes, units, cohorts (PA004, PA005) -----------------------------------
    def create_programme(self, actor, code, name):
        require(actor, "programme.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM programmes WHERE institution_id=? AND code=?",
                (inst, code),
            ):
                raise Conflict("programme code exists")
            pid = self.db.insert(
                "programmes",
                institution_id=inst,
                code=_need(code, "code"),
                name=_need(name, "name"),
                created_at=now(),
            )
            record(self.db, actor, "programme.create", "programme", pid, {"code": code})
            return pid

    def list_programmes(self, actor):
        require(actor, "programme.read")
        return self.db.all(
            "SELECT * FROM programmes WHERE institution_id=? ORDER BY code",
            (require_institution(actor),),
        )

    def update_programme(self, actor, programme_id, name):
        require(actor, "programme.manage")
        inst = require_institution(actor)
        name = _need(name, "name")
        with self.db.tx():
            p = self.db.one(
                "SELECT id FROM programmes WHERE id=? AND institution_id=?",
                (programme_id, inst),
            )
            if not p:
                raise NotFound("programme")
            self.db.run("UPDATE programmes SET name=? WHERE id=?", (name, programme_id))
            record(
                self.db,
                actor,
                "programme.update",
                "programme",
                programme_id,
                {"name": name},
            )

    def create_unit(self, actor, programme_id, code, name):
        require(actor, "programme.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM programmes WHERE id=? AND institution_id=?",
                (programme_id, inst),
            ):
                raise NotFound("programme")
            if self.db.one(
                "SELECT id FROM units WHERE programme_id=? AND code=?",
                (programme_id, code),
            ):
                raise Conflict("unit code exists")
            uid = self.db.insert(
                "units",
                institution_id=inst,
                programme_id=programme_id,
                code=_need(code, "code"),
                name=_need(name, "name"),
            )
            record(self.db, actor, "unit.create", "unit", uid, {"code": code})
            return uid

    def list_units(self, actor, programme_id):
        require(actor, "programme.read")
        return self.db.all(
            "SELECT * FROM units WHERE programme_id=? AND institution_id=? ORDER BY code",
            (programme_id, require_institution(actor)),
        )

    def update_unit(self, actor, unit_id, name):
        require(actor, "programme.manage")
        inst = require_institution(actor)
        name = _need(name, "name")
        with self.db.tx():
            u = self.db.one(
                "SELECT id FROM units WHERE id=? AND institution_id=?", (unit_id, inst)
            )
            if not u:
                raise NotFound("unit")
            self.db.run("UPDATE units SET name=? WHERE id=?", (name, unit_id))
            record(self.db, actor, "unit.update", "unit", unit_id, {"name": name})

    def create_cohort(self, actor, programme_id, name):
        require(actor, "cohort.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM programmes WHERE id=? AND institution_id=?",
                (programme_id, inst),
            ):
                raise NotFound("programme")
            cid = self.db.insert(
                "cohorts",
                institution_id=inst,
                programme_id=programme_id,
                name=_need(name, "name"),
            )
            record(self.db, actor, "cohort.create", "cohort", cid)
            return cid

    def add_cohort_member(self, actor, cohort_id, user_id):
        require(actor, "cohort.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM cohorts WHERE id=? AND institution_id=?",
                (cohort_id, inst),
            ):
                raise NotFound("cohort")
            if not self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=? AND role='student'",
                (user_id, inst),
            ):
                raise NotFound("student")
            self.db.run(
                "INSERT OR IGNORE INTO cohort_members(cohort_id,user_id) VALUES (?,?)",
                (cohort_id, user_id),
            )
            record(
                self.db,
                actor,
                "cohort.add_member",
                "cohort",
                cohort_id,
                {"user_id": user_id},
            )
