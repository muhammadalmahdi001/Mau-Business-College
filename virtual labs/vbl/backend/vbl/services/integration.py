"""VBI001-003 identity/staff/course mapping, VBI011/012 event handling, VBI014/017 idempotent
ledger, VBI008/009 SSO. Every method here runs either as a "system" actor (webhook/worker
context — no logged-in human) or resolves a portal-issued assertion into a real Actor before
handing off to PlatformService, which still enforces its own RBAC exactly as it does for a
password login. This service invents no institution of its own: VBL_DEFAULT_INSTITUTION_CODE
picks the one existing institution portal students are provisioned into (multi-institution
mapping is not implemented — see the audit doc)."""

from .. import crypto
import hashlib
import os
from ..audit import record
from ..db import dumps, now
import logging
from ..errors import Conflict, NotConfigured, NotFound, ValidationFailed
from ..security import (
    hash_password,
    sign_vbl_webhook,
    verify_portal_assertion,
    verify_portal_webhook_signature,
    sign_with_secret,
    verify_with_secret,
    require,
    require_institution,
)

PLACEHOLDER_PASSWORD_BYTES = (
    32  # JIT-provisioned accounts are portal-authenticated only;
)
# this password is random and never given to anyone.


class IntegrationService:
    def __init__(self, db, platform):
        self.db = db
        self.platform = platform

    # ---- institution resolution --------------------------------------------------------
    def default_institution_id(self):
        code = os.environ.get("VBL_DEFAULT_INSTITUTION_CODE")
        if not code:
            logging.getLogger("vbl").warning(
                "VBL_DEFAULT_INSTITUTION_CODE is not set; portal routes answer 503 until it is"
            )
            raise NotConfigured("the portal integration is not set up on this server")
        inst = self.db.one("SELECT id FROM institutions WHERE code=?", (code,))
        if not inst:
            raise NotFound(
                f"institution '{code}' (create it first via bootstrap/create_institution)"
            )
        return inst["id"]

    # ---- VBI001 — student identity mapping ---------------------------------------------
    def _ensure_student_user(
        self, institution_id, portal_student_id, registration_number, email, full_name
    ):
        mapping = self.db.one(
            "SELECT * FROM integration_student_map WHERE portal_student_id=?",
            (portal_student_id,),
        )
        if mapping:
            return mapping["lab_user_id"]
        import secrets

        email = (email or f"{portal_student_id}@portal.local").lower()
        existing_user = self.db.one("SELECT id FROM users WHERE email=?", (email,))
        if existing_user:
            uid = existing_user["id"]
        else:
            uid = self.db.insert(
                "users",
                institution_id=institution_id,
                email=email,
                name=full_name or registration_number,
                pw_hash=hash_password(
                    secrets.token_urlsafe(PLACEHOLDER_PASSWORD_BYTES) + "Aa1!"
                ),
                role="student",
                created_at=now(),
            )
        self.db.insert(
            "integration_student_map",
            institution_id=institution_id,
            portal_student_id=portal_student_id,
            registration_number=registration_number,
            lab_user_id=uid,
            status="ACTIVE",
            created_at=now(),
            updated_at=now(),
        )
        record(
            self.db,
            None,
            "integration.student_provisioned",
            "user",
            uid,
            {"portal_student_id": portal_student_id},
        )
        return uid

    # ---- VBI002 — staff identity mapping -----------------------------------------------
    def _ensure_trainer_user(self, institution_id, portal_trainer_id, full_name):
        mapping = self.db.one(
            "SELECT * FROM integration_staff_map WHERE portal_trainer_id=?",
            (portal_trainer_id,),
        )
        if mapping:
            return mapping["lab_user_id"]
        import secrets

        email = f"{portal_trainer_id}@portal.local"
        existing_user = self.db.one("SELECT id FROM users WHERE email=?", (email,))
        if existing_user:
            uid = existing_user["id"]
        else:
            uid = self.db.insert(
                "users",
                institution_id=institution_id,
                email=email,
                name=full_name or portal_trainer_id,
                pw_hash=hash_password(
                    secrets.token_urlsafe(PLACEHOLDER_PASSWORD_BYTES) + "Aa1!"
                ),
                role="trainer",
                created_at=now(),
            )
        self.db.insert(
            "integration_staff_map",
            institution_id=institution_id,
            portal_trainer_id=portal_trainer_id,
            lab_user_id=uid,
            created_at=now(),
            updated_at=now(),
        )
        record(
            self.db,
            None,
            "integration.trainer_provisioned",
            "user",
            uid,
            {"portal_trainer_id": portal_trainer_id},
        )
        return uid

    # ---- VBI003 — course (unit) mapping, VBI004 — enrollment sync ---------------------
    def _ensure_course_mapping(self, institution_id, unit_id, unit_code):
        mapping = self.db.one(
            "SELECT * FROM integration_course_map WHERE portal_unit_id=?", (unit_id,)
        )
        if mapping:
            return mapping
        # A programme and cohort must already exist for this mapping to attach a student to;
        # an admin creates these via create_course_mapping() below (VBI039 manual resync
        # covers the case where enrollment arrives before the mapping does).
        raise NotFound(
            f"no course mapping for portal unit {unit_id} ({unit_code}); an admin must map it first"
        )

    def create_course_mapping(
        self,
        actor,
        portal_unit_id,
        portal_unit_code,
        programme_id,
        lab_unit_id=None,
        cohort_id=None,
    ):
        """Admin-facing: map a portal Unit to a VBL programme/unit/cohort. Idempotent on portal_unit_id.
        lab_unit_id lets an outbound assessment.decided event (keyed off VBL's own unit) find its way
        back to the right portal Unit — without it, only inbound enrollment sync works."""
        from ..security import require, require_institution

        require(actor, "programme.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM programmes WHERE id=? AND institution_id=?",
                (programme_id, inst),
            ):
                raise NotFound("programme")
            existing = self.db.one(
                "SELECT id FROM integration_course_map WHERE portal_unit_id=?",
                (portal_unit_id,),
            )
            if existing:
                self.db.run(
                    "UPDATE integration_course_map SET programme_id=?, lab_unit_id=?, cohort_id=?, portal_unit_code=?, updated_at=? WHERE id=?",
                    (
                        programme_id,
                        lab_unit_id,
                        cohort_id,
                        portal_unit_code,
                        now(),
                        existing["id"],
                    ),
                )
                return existing["id"]
            cid = self.db.insert(
                "integration_course_map",
                institution_id=inst,
                portal_unit_id=portal_unit_id,
                portal_unit_code=portal_unit_code,
                programme_id=programme_id,
                lab_unit_id=lab_unit_id,
                cohort_id=cohort_id,
                created_at=now(),
                updated_at=now(),
            )
            record(
                self.db,
                actor,
                "integration.course_mapped",
                "integration_course_map",
                cid,
                {"portal_unit_id": portal_unit_id},
            )
            return cid

    def portal_unit_id_for(self, lab_unit_id):
        """Reverse lookup for outbound sync: given a VBL unit id, find the portal Unit it maps to.
        Returns None if unmapped (the event is still recorded in the outbox but simply can't be
        addressed to a portal Unit yet — an admin resync fixes this after mapping it, VBI039)."""
        row = self.db.one(
            "SELECT portal_unit_id FROM integration_course_map WHERE lab_unit_id=?",
            (lab_unit_id,),
        )
        return row["portal_unit_id"] if row else None

    def portal_student_id_for(self, lab_user_id):
        """Reverse lookup for outbound sync: given a VBL user id, find the portal Student id."""
        row = self.db.one(
            "SELECT portal_student_id, registration_number FROM integration_student_map WHERE lab_user_id=?",
            (lab_user_id,),
        )
        return (
            (row["portal_student_id"], row["registration_number"])
            if row
            else (None, None)
        )

    # ---- VBI010/045 — rotating webhook credentials ---------------------------------------
    def issue_credential(self, actor, direction, notes=None):
        """direction is 'PORTAL_TO_VBL' (what VBL verifies inbound portal events against) or
        'VBL_TO_PORTAL' (what VBL signs its own outbound events with). The secret is returned
        ONLY here, at creation — same one-time-reveal UX as any API-key system."""
        require(actor, "user.manage")
        import secrets as _secrets

        if direction not in ("PORTAL_TO_VBL", "VBL_TO_PORTAL"):
            raise ValidationFailed("direction must be PORTAL_TO_VBL or VBL_TO_PORTAL")
        key_id = f"key_{_secrets.token_hex(8)}"
        secret = _secrets.token_urlsafe(32)
        cid = self.db.insert(
            "integration_credentials",
            key_id=key_id,
            secret=crypto.seal(secret),
            direction=direction,
            status="ACTIVE",
            created_by=actor.user_id,
            created_at=now(),
            notes=notes,
        )
        record(
            self.db,
            actor,
            "integration.credential_issued",
            "integration_credential",
            cid,
            {"direction": direction, "key_id": key_id},
        )
        return {"id": cid, "key_id": key_id, "secret": secret, "direction": direction}

    def revoke_credential(self, actor, credential_id):
        require(actor, "user.manage")
        cred = self.db.one(
            "SELECT * FROM integration_credentials WHERE id=?", (credential_id,)
        )
        if not cred:
            raise NotFound("credential")
        self.db.run(
            "UPDATE integration_credentials SET status='REVOKED', revoked_by=?, revoked_at=? WHERE id=?",
            (actor.user_id, now(), credential_id),
        )
        record(
            self.db,
            actor,
            "integration.credential_revoked",
            "integration_credential",
            credential_id,
            {"key_id": cred["key_id"]},
        )

    def list_credentials(self, actor, direction=None):
        require(actor, "user.manage")
        if direction:
            rows = self.db.all(
                "SELECT id,key_id,direction,status,created_at,revoked_at,notes FROM integration_credentials "
                "WHERE direction=? ORDER BY created_at DESC",
                (direction,),
            )
        else:
            rows = self.db.all(
                "SELECT id,key_id,direction,status,created_at,revoked_at,notes FROM integration_credentials "
                "ORDER BY created_at DESC"
            )
        return rows  # never includes `secret`

    _ENV_FALLBACK = {
        "PORTAL_TO_VBL": "PORTAL_WEBHOOK_SECRET",
        "VBL_TO_PORTAL": "VBL_WEBHOOK_SECRET",
    }
    _FALLBACK_KEY_ID = "env-fallback"

    def active_signing_credential(self, direction):
        """Which credential VBL should sign a new outbound delivery with — the most recently
        issued ACTIVE one for that direction, falling back to the env var if none has been
        issued yet (so a fresh deployment with no credentials in the DB still works)."""
        cred = self.db.one(
            "SELECT key_id, secret FROM integration_credentials WHERE direction=? AND status='ACTIVE' "
            "ORDER BY created_at DESC LIMIT 1",
            (direction,),
        )
        if cred:
            return cred["key_id"], crypto.unseal(cred["secret"])
        env_secret = os.environ.get(self._ENV_FALLBACK[direction])
        if not env_secret:
            raise NotConfigured(
                "no portal credential has been issued yet; an administrator issues one under Integration"
            )
        return self._FALLBACK_KEY_ID, env_secret

    def verify_against_any_active_credential(
        self, direction, timestamp, raw_body, signature, key_id_hint=None
    ):
        """Verifies against every currently-ACTIVE credential for the direction (optionally
        narrowed by a key-id hint from the request header) plus the env fallback — this is
        what makes rotation non-disruptive, exactly mirroring credentials.ts on the portal side."""
        if not signature:
            return False
        if key_id_hint:
            rows = self.db.all(
                "SELECT secret, key_id FROM integration_credentials WHERE direction=? AND status='ACTIVE' AND key_id=?",
                (direction, key_id_hint),
            )
        else:
            rows = self.db.all(
                "SELECT secret, key_id FROM integration_credentials WHERE direction=? AND status='ACTIVE'",
                (direction,),
            )
        for row in rows:
            if verify_with_secret(
                crypto.unseal(row["secret"]), timestamp, raw_body, signature
            ):
                return True
        if not key_id_hint or key_id_hint == self._FALLBACK_KEY_ID:
            env_secret = os.environ.get(self._ENV_FALLBACK[direction])
            if env_secret and verify_with_secret(
                env_secret, timestamp, raw_body, signature
            ):
                return True
        return False

    # ---- VBI011/014/017 — inbound portal events ----------------------------------------
    def handle_portal_event(
        self, timestamp, raw_body, signature, event, key_id_hint=None
    ):
        """Verifies the webhook signature (against any active PORTAL_TO_VBL credential, or
        the env fallback), then dedupes by eventId, then dispatches. Returns
        {'status': 'ok'|'duplicate_ignored'}. Raises on bad signature/malformed event —
        the HTTP layer maps that to 401/400, same as the MAU side's mirror of this."""
        if not self.verify_against_any_active_credential(
            "PORTAL_TO_VBL", timestamp, raw_body, signature, key_id_hint
        ):
            from ..errors import AuthFailed

            raise AuthFailed("invalid webhook signature")
        event_id = event.get("eventId")
        event_type = event.get("eventType")
        if not event_id or not event_type:
            raise ValidationFailed("eventId and eventType are required")

        with self.db.tx():
            existing = self.db.one(
                "SELECT id, status FROM integration_events WHERE event_id=?",
                (event_id,),
            )
            # Only an event that was actually APPLIED is a duplicate. One that FAILED (e.g. an
            # enrollment that arrived before its course mapping existed) must be reprocessed on
            # redelivery — acknowledging it as a duplicate would make the portal mark it delivered
            # while the Lab never applied it: silent, permanent loss.
            if existing and existing["status"] == "RECEIVED":
                return {"status": "duplicate_ignored"}
            if existing:
                row_id = existing["id"]
                self.db.run(
                    "UPDATE integration_events SET status='PENDING', attempts=attempts+1 WHERE id=?",
                    (row_id,),
                )
            else:
                row_id = self.db.insert(
                    "integration_events",
                    event_id=event_id,
                    direction="IN",
                    event_type=event_type,
                    entity_type=event.get("entityType"),
                    entity_id=event.get("entityId"),
                    payload=dumps(event),
                    payload_hash=hashlib.sha256(dumps(event).encode()).hexdigest(),
                    status="PENDING",
                    created_at=now(),
                )
        try:
            self._route_portal_event(event_type, event)
            self.db.run(
                "UPDATE integration_events SET status='RECEIVED', processed_at=?, last_error=NULL WHERE id=?",
                (now(), row_id),
            )
            return {"status": "ok"}
        except Exception as exc:
            self.db.run(
                "UPDATE integration_events SET status='FAILED', last_error=? WHERE id=?",
                (str(exc), row_id),
            )
            raise

    def _route_portal_event(self, event_type, event):
        if event_type == "enrollment.created":
            inst = self.default_institution_id()
            mapping = self._ensure_course_mapping(
                inst, event["unitId"], event.get("unitCode", "")
            )
            uid = self._ensure_student_user(
                inst,
                event["portalStudentId"],
                event["registrationNumber"],
                event.get("email"),
                event.get("fullName"),
            )
            if mapping.get("cohort_id"):
                self.db.run(
                    "INSERT OR IGNORE INTO cohort_members(cohort_id,user_id) VALUES (?,?)",
                    (mapping["cohort_id"], uid),
                )
            return
        if event_type == "staff.assigned":
            # VBI002/VBI007 — JIT-provision the trainer's Lab account the
            # same way _ensure_student_user does for students, just with
            # role='trainer' and its own mapping table.
            inst = self.default_institution_id()
            self._ensure_trainer_user(
                inst, event["portalTrainerId"], event.get("trainerName")
            )
            return
        if event_type == "enrollment.cancelled":
            # VBI005 — the mirror of enrollment.created: remove the student
            # from the cohort this unit maps to. Deliberately does NOT
            # deactivate the student's whole Lab account (they may have
            # other active enrollments) and does NOT touch anything they've
            # already produced (evidence/assessment history stays put,
            # same "immutable record" principle as everywhere else here).
            mapping = self.db.one(
                "SELECT * FROM integration_course_map WHERE portal_unit_id=?",
                (event.get("unitId"),),
            )
            student_mapping = self.db.one(
                "SELECT * FROM integration_student_map WHERE portal_student_id=?",
                (event.get("portalStudentId"),),
            )
            if mapping and mapping.get("cohort_id") and student_mapping:
                self.db.run(
                    "DELETE FROM cohort_members WHERE cohort_id=? AND user_id=?",
                    (mapping["cohort_id"], student_mapping["lab_user_id"]),
                )
            return
        if event_type == "student.status_changed":
            status = "ACTIVE" if event.get("status") == "ACTIVE" else "SUSPENDED"
            m = self.db.one(
                "SELECT * FROM integration_student_map WHERE portal_student_id=?",
                (event.get("portalStudentId"),),
            )
            if m:
                self.db.run(
                    "UPDATE integration_student_map SET status=?, updated_at=? WHERE id=?",
                    (status, now(), m["id"]),
                )
                self.db.run(
                    "UPDATE users SET active=? WHERE id=?",
                    (1 if status == "ACTIVE" else 0, m["lab_user_id"]),
                )
            return
        if event_type in (
            "assessment.approved",
            "assessment.rejected",
            "assessment.reversed",
        ):
            # VBI033 — the portal confirming what it did with a VBI021
            # assessment.decided event VBL already sent. Recorded even if
            # this externalAssessmentId is one VBL has no memory of sending
            # (e.g. this Lab instance was rebuilt) — the confirmation is
            # still true and still worth keeping.
            inst = self.default_institution_id()
            status_for_type = {
                "assessment.approved": "APPROVED",
                "assessment.rejected": "REJECTED",
                "assessment.reversed": "REVERSED",
            }
            portal_status = status_for_type[event_type]
            existing = self.db.one(
                "SELECT * FROM integration_portal_confirmations WHERE external_assessment_id=?",
                (event.get("externalAssessmentId"),),
            )
            if event_type == "assessment.reversed":
                # VBI024 — Grade Reversal Synchronization. The ONE legitimate
                # mutation of a confirmation row: an already-APPROVED result
                # being reversed by the portal. Anything else attempting to
                # reverse (no prior confirmation, or reversing a REJECTED/
                # already-REVERSED one) is rejected rather than silently
                # accepted, since that would mean the two systems disagree
                # about what actually happened.
                if not existing or existing["portal_status"] != "APPROVED":
                    raise ValidationFailed(
                        f"cannot reverse {event.get('externalAssessmentId')}: no prior APPROVED confirmation on record"
                    )
                self.db.run(
                    "UPDATE integration_portal_confirmations SET portal_status='REVERSED', portal_reviewer_id=?, "
                    "review_note=?, decided_at=? WHERE id=?",
                    (
                        event.get("reviewedBy"),
                        event.get("reviewNote"),
                        event.get("reviewedAt", now()),
                        existing["id"],
                    ),
                )
                return
            if existing:
                raise ValidationFailed(
                    f"{event.get('externalAssessmentId')} was already {existing['portal_status'].lower()} once "
                    "(use assessment.reversed to correct an APPROVED confirmation)"
                )
            self.db.insert(
                "integration_portal_confirmations",
                institution_id=inst,
                external_assessment_id=event.get("externalAssessmentId"),
                portal_status=portal_status,
                portal_reviewer_id=event.get("reviewedBy"),
                review_note=event.get("reviewNote"),
                decided_at=event.get("reviewedAt", now()),
                created_at=now(),
            )
            return
        # Recognised-but-unhandled event types are logged (the ledger row already covers
        # that) but need no further action yet — see audit doc for what's not covered.
        return

    def portal_confirmation_for(self, external_assessment_id):
        """VBI033 lookup — has the portal approved/rejected this attempt yet, and who did it."""
        return self.db.one(
            "SELECT * FROM integration_portal_confirmations WHERE external_assessment_id=?",
            (external_assessment_id,),
        )

    # ---- VBI018/019/021 — outbound events (called from AssessmentService.decide) ------
    def record_outbound_event(
        self, event_id, event_type, entity_type, entity_id, payload
    ):
        """Must be called from inside the caller's own db.tx() so the business change and
        the outbox row commit atomically — an approved-then-lost event is exactly what
        VBI015/016 exist to prevent, and it can't be prevented after the fact."""
        self.db.insert(
            "integration_events",
            event_id=event_id,
            direction="OUT",
            event_type=event_type,
            entity_type=entity_type,
            entity_id=entity_id,
            payload=dumps(payload),
            payload_hash=hashlib.sha256(dumps(payload).encode()).hexdigest(),
            status="PENDING",
            created_at=now(),
        )

    def pending_outbound(self, limit=25):
        return self.db.all(
            "SELECT * FROM integration_events WHERE direction='OUT' AND status IN ('PENDING','FAILED') "
            "AND attempts<8 ORDER BY created_at LIMIT ?",
            (limit,),
        )

    def sign_outbound(self, timestamp, raw_body):
        """VBI010/045 — signs with the current active VBL_TO_PORTAL credential (rotating,
        DB-backed) rather than only the static env secret. Returns (key_id, signature) —
        the caller sends key_id in a header so the portal can pick the right credential to
        verify against without trying every ACTIVE one blind."""
        key_id, secret = self.active_signing_credential("VBL_TO_PORTAL")
        return key_id, sign_with_secret(secret, timestamp, raw_body)

    def mark_outbound_sent(self, row_id):
        self.db.run(
            "UPDATE integration_events SET status='SENT', processed_at=?, attempts=attempts+1 WHERE id=?",
            (now(), row_id),
        )

    def mark_outbound_failed(self, row_id, attempts, error):
        status = "DEAD_LETTER" if attempts >= 8 else "FAILED"
        # processed_at is set here too (not just on success) — due()'s backoff window is
        # measured from the most recent ATTEMPT, not from when the event was first queued;
        # without this a persistently-retried event's wait would be computed from created_at
        # forever and never actually back off between attempts.
        self.db.run(
            "UPDATE integration_events SET status=?, attempts=?, last_error=?, processed_at=? WHERE id=?",
            (status, attempts, error, now(), row_id),
        )

    # ---- VBI040 — Failed Event Recovery --------------------------------------------------
    def requeue_dead_letter_event(self, actor, event_id):
        """Pulls one DEAD_LETTER event back into PENDING with a clean attempt count, so the
        next sync_worker pass will retry it — for use once whatever was actually broken
        (the portal was down for a day, a credential was wrong, etc.) has been fixed."""
        require(actor, "user.manage")
        row = self.db.one(
            "SELECT * FROM integration_events WHERE event_id=? AND direction='OUT'",
            (event_id,),
        )
        if not row:
            raise NotFound("outbound event")
        if row["status"] != "DEAD_LETTER":
            raise ValidationFailed(f"event is {row['status']}, not DEAD_LETTER")
        self.db.run(
            "UPDATE integration_events SET status='PENDING', attempts=0, last_error=NULL WHERE id=?",
            (row["id"],),
        )
        record(
            self.db,
            actor,
            "integration.event_requeued",
            "integration_event",
            row["id"],
            {"event_id": event_id},
        )

    def dead_letter_events(self, actor):
        require(actor, "user.manage")
        return self.db.all(
            "SELECT * FROM integration_events WHERE direction='OUT' AND status='DEAD_LETTER' ORDER BY created_at"
        )

    # ---- VBI037/038 — Lab-side synchronization dashboard ---------------------------------
    def dashboard(self, actor):
        """Same traffic-light idea as the portal's buildDashboard(): RED if anything is
        dead-lettered, AMBER if anything is failing or backlogged, otherwise GREEN. Counts are
        institution-wide for the ledger (the ledger itself carries no institution column, matching
        how record_outbound_event writes it) and per-institution for mappings."""
        require(actor, "user.manage")
        inst = require_institution(actor)
        counts = {"IN": {}, "OUT": {}}
        for row in self.db.all(
            "SELECT direction, status, COUNT(*) c FROM integration_events GROUP BY direction, status"
        ):
            counts[row["direction"]][row["status"]] = row["c"]
        oldest = self.db.one(
            "SELECT created_at, event_type FROM integration_events WHERE direction='OUT' "
            "AND status IN ('PENDING','FAILED') ORDER BY created_at LIMIT 1"
        )
        import datetime

        age = None
        if oldest:
            age = max(
                0,
                int(
                    (
                        datetime.datetime.now(datetime.timezone.utc)
                        - datetime.datetime.fromisoformat(oldest["created_at"])
                    ).total_seconds()
                ),
            )
        last_failure = self.db.one(
            "SELECT event_type, last_error, processed_at FROM integration_events "
            "WHERE status IN ('FAILED','DEAD_LETTER') ORDER BY COALESCE(processed_at, created_at) DESC LIMIT 1"
        )
        dead = counts["OUT"].get("DEAD_LETTER", 0) + counts["IN"].get("DEAD_LETTER", 0)
        failing = counts["OUT"].get("FAILED", 0) + counts["IN"].get("FAILED", 0)
        health = (
            "RED" if dead else ("AMBER" if failing or (age or 0) > 900 else "GREEN")
        )
        one = lambda sql, args=(): self.db.one(sql, args)["c"]
        return {
            "health": health,
            "eventCounts": counts,
            "oldestPendingAgeSeconds": age,
            "oldestPendingEventType": oldest["event_type"] if oldest else None,
            "lastFailure": (
                {
                    "eventType": last_failure["event_type"],
                    "error": last_failure["last_error"],
                    "at": last_failure["processed_at"],
                }
                if last_failure
                else None
            ),
            "mappings": {
                "students": one(
                    "SELECT COUNT(*) c FROM integration_student_map WHERE institution_id=?",
                    (inst,),
                ),
                "staff": one(
                    "SELECT COUNT(*) c FROM integration_staff_map WHERE institution_id=?",
                    (inst,),
                ),
                "units": one(
                    "SELECT COUNT(*) c FROM integration_course_map WHERE institution_id=?",
                    (inst,),
                ),
            },
            "activeCredentials": one(
                "SELECT COUNT(*) c FROM integration_credentials WHERE status='ACTIVE'"
            ),
            "portalConfirmations": {
                r["portal_status"]: r["c"]
                for r in self.db.all(
                    "SELECT portal_status, COUNT(*) c FROM integration_portal_confirmations WHERE institution_id=? GROUP BY portal_status",
                    (inst,),
                )
            },
        }

    # ---- PA015 (batch 27): integration management for the platform operator ---------------------------------------------
    ROTATE_AFTER_DAYS = 90

    def platform_overview(self, actor):
        """The whole estate in one place, for a platform administrator (holder of "*"): ledger health, credential inventory and age, which stored secrets
        are sealed, webhook queues across institutions, and mappings per institution. Reports problems as `attention` strings so an operator can act."""
        require(actor, "integration.platform")
        import datetime
        from .. import crypto

        counts = {"IN": {}, "OUT": {}}
        for row in self.db.all(
            "SELECT direction, status, COUNT(*) c FROM integration_events GROUP BY direction, status"
        ):
            counts[row["direction"]][row["status"]] = row["c"]
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        creds = []
        for c in self.db.all(
            "SELECT id,key_id,direction,status,created_at,revoked_at,notes FROM integration_credentials ORDER BY created_at"
        ):
            age = (now_dt - datetime.datetime.fromisoformat(c["created_at"])).days
            creds.append(
                {
                    **c,
                    "age_days": age,
                    "rotate_due": c["status"] == "ACTIVE"
                    and age >= self.ROTATE_AFTER_DAYS,
                }
            )
        attention = []
        dead = counts["OUT"].get("DEAD_LETTER", 0) + counts["IN"].get("DEAD_LETTER", 0)
        if dead:
            attention.append(f"{dead} dead-lettered integration event(s)")
        for d in ("PORTAL_TO_VBL", "VBL_TO_PORTAL"):
            if not any(c["direction"] == d and c["status"] == "ACTIVE" for c in creds):
                attention.append(
                    f"no active {d} credential (the environment fallback secret is being used, if set)"
                )
        attention += [
            f"credential {c['key_id']} is {c['age_days']} days old: rotate it"
            for c in creds
            if c["rotate_due"]
        ]
        sealed = crypto.inventory(self.db)
        plain = sum(v["plaintext"] for v in sealed.values())
        if plain:
            attention.append(
                f"{plain} stored secret(s) are not encrypted: run tools/rewrap_secrets.py"
            )
        if crypto.plaintext_mode():
            attention.append(
                "secrets are stored UNENCRYPTED: the 'cryptography' package is not installed and VBL_ALLOW_PLAINTEXT_SECRETS=1"
            )
        elif crypto.key_source() == "derived":
            attention.append(
                "data-encryption key is derived from VBL_SECRET: set VBL_DATA_KEY"
            )
        wh = {
            r["status"]: r["n"]
            for r in self.db.all(
                "SELECT status, COUNT(*) n FROM webhook_deliveries GROUP BY status"
            )
        }
        disabled = self.db.one(
            "SELECT COUNT(*) n FROM webhook_subscriptions WHERE status='DISABLED'"
        )["n"]
        if wh.get("DEAD"):
            attention.append(f"{wh['DEAD']} dead webhook deliver(ies)")
        if disabled:
            attention.append(
                f"{disabled} webhook subscription(s) disabled after repeated failures"
            )
        per = self.db.all(
            "SELECT i.id institution_id, i.name, (SELECT COUNT(*) FROM integration_student_map m WHERE m.institution_id=i.id) students, "
            "(SELECT COUNT(*) FROM integration_course_map m WHERE m.institution_id=i.id) units, "
            "(SELECT COUNT(*) FROM webhook_subscriptions w WHERE w.institution_id=i.id AND w.status<>'DELETED') webhooks FROM institutions i ORDER BY i.name"
        )
        return {
            "health": "RED" if dead else ("AMBER" if attention else "GREEN"),
            "eventCounts": counts,
            "credentials": creds,
            "secretsAtRest": sealed,
            "keySource": crypto.key_source(),
            "webhooks": {"deliveries": wh, "disabledSubscriptions": disabled},
            "institutions": per,
            "attention": attention,
        }

    def requeue_all_dead_letter(self, actor, limit=500):
        """Bulk form of requeue_dead_letter_event, for an operator who has fixed the cause (bad credential, portal outage)."""
        require(actor, "integration.platform")
        rows = self.db.all(
            "SELECT id, event_id FROM integration_events WHERE direction='OUT' AND status='DEAD_LETTER' ORDER BY created_at LIMIT ?",
            (max(1, min(int(limit), 5000)),),
        )
        with self.db.tx():
            for r in rows:
                self.db.run(
                    "UPDATE integration_events SET status='PENDING', attempts=0, last_error=NULL WHERE id=?",
                    (r["id"],),
                )
                record(
                    self.db,
                    actor,
                    "integration.event_requeued",
                    "integration_event",
                    r["id"],
                    {"event_id": r["event_id"], "bulk": True},
                )
        return {"requeued": len(rows)}

    # ---- VBI008/009 — SSO ---------------------------------------------------------------
    def sso_exchange(self, assertion):
        """Verifies the portal-issued assertion, enforces one-time-use via the nonce table,
        JIT-provisions a student (or looks up a mapped trainer — staff mapping/provisioning
        is not implemented in this batch, see audit doc), and returns a VBL session token."""
        claims = verify_portal_assertion(assertion)
        with self.db.tx():
            if self.db.one(
                "SELECT nonce FROM integration_sso_nonces WHERE nonce=?",
                (claims["nonce"],),
            ):
                raise Conflict("SSO assertion already used")
            self.db.run(
                "INSERT INTO integration_sso_nonces(nonce, redeemed_at) VALUES (?,?)",
                (claims["nonce"], now()),
            )

        inst = self.default_institution_id()
        if claims.get("portalStudentId"):
            uid = self._ensure_student_user(
                inst,
                claims["portalStudentId"],
                claims.get("registrationNumber", ""),
                None,
                None,
            )
        elif claims.get("portalTrainerId"):
            m = self.db.one(
                "SELECT lab_user_id FROM integration_staff_map WHERE portal_trainer_id=?",
                (claims["portalTrainerId"],),
            )
            if not m:
                raise NotFound(
                    "no Lab staff mapping for this trainer yet — an admin must create one (VBI002, not automated in this batch)"
                )
            uid = m["lab_user_id"]
        else:
            raise ValidationFailed(
                "assertion has neither portalStudentId nor portalTrainerId"
            )

        return self.platform.sso_login(uid, device="portal-sso")
