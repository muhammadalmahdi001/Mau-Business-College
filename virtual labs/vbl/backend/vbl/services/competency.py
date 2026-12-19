"""CE001-CE003 competency registry/mapping/status, CE010-CE013 evidence, SEC004 evidence versioning.
Competency status is DERIVED from assessor decisions. It is never a writable field."""

import hashlib
from ..audit import record
from ..db import dumps, now
from ..errors import Forbidden, IntegrityError, NotFound, ValidationFailed
from ..security import require, require_institution

SOURCE_TYPES = (
    "SCENARIO_ACTIVITY",
    "TRANSACTION",
    "DOCUMENT",
    "SUBMISSION",
    "WORKPLACE",
)
GENESIS = "0" * 64


def _text(v, label):
    if not isinstance(v, str) or not v.strip():
        raise ValidationFailed(f"{label} is required")
    return v.strip()


def _vhash(evidence_id, version, content, prev, created_by, ts):
    return hashlib.sha256(
        dumps([evidence_id, version, content, prev, created_by, ts]).encode()
    ).hexdigest()


from .security_controls import consent_withdrawn  # noqa: E402


class CompetencyService:
    def __init__(self, db):
        self.db = db
        # Batch 65 — VBI036: lazily constructed so importing this module never
        # pulls in the integration stack unless capture_evidence() actually
        # needs it (avoids a needless import-time dependency on IntegrationService).
        self._integration = None

    @property
    def integration(self):
        if self._integration is None:
            from .integration import IntegrationService
            from .platform import PlatformService

            self._integration = IntegrationService(self.db, PlatformService(self.db))
        return self._integration

    # ---- CE001 registry -------------------------------------------------------------------
    def create_competency(
        self, actor, unit_id, code, title, description="", learning_outcome=""
    ):
        require(actor, "competency.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM units WHERE id=? AND institution_id=?", (unit_id, inst)
            ):
                raise NotFound("unit")
            if self.db.one(
                "SELECT id FROM competencies WHERE institution_id=? AND code=?",
                (inst, code),
            ):
                raise ValidationFailed("competency code exists")
            title = _text(title, "title")
            cid = self.db.insert(
                "competencies",
                institution_id=inst,
                unit_id=unit_id,
                code=_text(code, "code"),
                title=title,
                description=description,
                learning_outcome=learning_outcome,
                current_version=1,
                created_at=now(),
            )
            self.db.insert(
                "competency_versions",
                competency_id=cid,
                version=1,
                title=title,
                description=description,
                learning_outcome=learning_outcome,
                reason="initial registration",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db, actor, "competency.create", "competency", cid, {"code": code}
            )
            return cid

    def list_competencies(self, actor, unit_id=None):
        require(actor, "competency.read")
        q, a = (
            "SELECT * FROM competencies WHERE institution_id=?",
            [require_institution(actor)],
        )
        if unit_id:
            q += " AND unit_id=?"
            a.append(unit_id)
        return self.db.all(q + " ORDER BY code", a)

    def update_competency(
        self,
        actor,
        competency_id,
        reason,
        title=None,
        description=None,
        learning_outcome=None,
    ):
        """CE001/PA006: edits are versioned, not in-place. Each call records a new immutable
        competency_versions row (unedited fields carried over from the current version) and
        advances the competency's own current_version/fields to match."""
        require(actor, "competency.manage")
        inst = require_institution(actor)
        reason = _text(reason, "reason")
        fields = {}
        if title is not None:
            fields["title"] = _text(title, "title")
        if description is not None:
            fields["description"] = description
        if learning_outcome is not None:
            fields["learning_outcome"] = learning_outcome
        if not fields:
            raise ValidationFailed("nothing to update")
        with self.db.tx():
            c = self.db.one(
                "SELECT * FROM competencies WHERE id=? AND institution_id=?",
                (competency_id, inst),
            )
            if not c:
                raise NotFound("competency")
            v = c["current_version"] + 1
            new_title = fields.get("title", c["title"])
            new_desc = fields.get("description", c["description"])
            new_lo = fields.get("learning_outcome", c["learning_outcome"])
            self.db.insert(
                "competency_versions",
                competency_id=competency_id,
                version=v,
                title=new_title,
                description=new_desc,
                learning_outcome=new_lo,
                reason=reason,
                created_by=actor.user_id,
                created_at=now(),
            )
            self.db.run(
                "UPDATE competencies SET title=?, description=?, learning_outcome=?, current_version=? WHERE id=?",
                (new_title, new_desc, new_lo, v, competency_id),
            )
            record(
                self.db,
                actor,
                "competency.update",
                "competency",
                competency_id,
                {"version": v, "reason": reason},
            )
            return v

    def get_competency_versions(self, actor, competency_id):
        require(actor, "competency.read")
        inst = require_institution(actor)
        if not self.db.one(
            "SELECT id FROM competencies WHERE id=? AND institution_id=?",
            (competency_id, inst),
        ):
            raise NotFound("competency")
        return self.db.all(
            "SELECT version,title,description,learning_outcome,reason,created_by,created_at FROM competency_versions"
            " WHERE competency_id=? ORDER BY version",
            (competency_id,),
        )

    # ---- CE002 mapping ----------------------------------------------------------------------
    def add_mapping(
        self,
        actor,
        competency_id,
        occupational_task,
        evidence_type,
        assessment_requirement="",
        official_reference="",
    ):
        require(actor, "competency.manage")
        inst = require_institution(actor)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM competencies WHERE id=? AND institution_id=?",
                (competency_id, inst),
            ):
                raise NotFound("competency")
            if evidence_type not in SOURCE_TYPES:
                raise ValidationFailed("unknown evidence type")
            mid = self.db.insert(
                "competency_mappings",
                institution_id=inst,
                competency_id=competency_id,
                occupational_task=_text(occupational_task, "task"),
                evidence_type=evidence_type,
                assessment_requirement=assessment_requirement,
                official_reference=official_reference,
            )
            record(
                self.db,
                actor,
                "competency.map",
                "competency",
                competency_id,
                {"mapping_id": mid},
            )
            return mid

    def _mapping(self, inst, competency_id, mapping_id):
        m = self.db.one(
            "SELECT * FROM competency_mappings WHERE id=? AND competency_id=? AND institution_id=?",
            (mapping_id, competency_id, inst),
        )
        if not m:
            raise NotFound("mapping")
        return m

    def update_mapping(
        self,
        actor,
        competency_id,
        mapping_id,
        occupational_task=None,
        evidence_type=None,
        assessment_requirement=None,
        official_reference=None,
    ):
        """Batch 48: edit a mapping (it could only be added before). Only the fields sent change; the audit record keeps before and after.
        official_reference stays whatever a person typed: the Lab never fills it in (AD012)."""
        require(actor, "competency.manage")
        inst = require_institution(actor)
        with self.db.tx():
            m = self._mapping(inst, competency_id, mapping_id)
            new = {}
            if occupational_task is not None:
                new["occupational_task"] = _text(occupational_task, "task")
            if evidence_type is not None:
                if evidence_type not in SOURCE_TYPES:
                    raise ValidationFailed("unknown evidence type")
                new["evidence_type"] = evidence_type
            for k, v in (
                ("assessment_requirement", assessment_requirement),
                ("official_reference", official_reference),
            ):
                if v is not None:
                    if not isinstance(v, str) or len(v) > 500:
                        raise ValidationFailed(
                            f"{k} must be text of at most 500 characters"
                        )
                    new[k] = v
            new = {k: v for k, v in new.items() if m[k] != v}
            if not new:
                raise ValidationFailed("nothing to change")
            self.db.run(
                "UPDATE competency_mappings SET "
                + ",".join(f"{k}=?" for k in new)
                + " WHERE id=?",
                tuple(new.values()) + (mapping_id,),
            )
            record(
                self.db,
                actor,
                "competency.map_update",
                "competency",
                competency_id,
                {
                    "mapping_id": mapping_id,
                    "before": {k: m[k] for k in new},
                    "after": new,
                },
            )
            return self._mapping(inst, competency_id, mapping_id)

    def delete_mapping(self, actor, competency_id, mapping_id, reason):
        """Batch 48: remove a mapping. A reason is required and the removed row is kept whole in the audit record."""
        require(actor, "competency.manage")
        inst = require_institution(actor)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            m = self._mapping(inst, competency_id, mapping_id)
            self.db.run("DELETE FROM competency_mappings WHERE id=?", (mapping_id,))
            record(
                self.db,
                actor,
                "competency.map_delete",
                "competency",
                competency_id,
                {
                    "mapping_id": mapping_id,
                    "removed": m,
                    "reason": reason.strip()[:300],
                },
            )

    def list_mappings(self, actor, competency_id):
        require(actor, "competency.read")
        return self.db.all(
            "SELECT * FROM competency_mappings WHERE competency_id=? AND institution_id=?",
            (competency_id, require_institution(actor)),
        )

    # ---- CE003 status (derived) -------------------------------------------------------------
    def status(self, actor, student_id, competency_id):
        self._student_access(actor, student_id)
        return self._status(student_id, competency_id)

    def _status(self, student_id, competency_id):
        if not self.db.one(
            "SELECT id FROM evidence WHERE student_id=? AND competency_id=?",
            (student_id, competency_id),
        ):
            return "NOT_STARTED"
        att = self.db.all(
            "SELECT a.status, d.outcome FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id"
            " WHERE a.student_id=? AND a.competency_id=? ORDER BY a.submitted_at DESC, a.attempt_no DESC",
            (student_id, competency_id),
        )
        if any(x["outcome"] == "COMPETENT" for x in att):
            return "COMPETENT"
        if not att:
            return "IN_PROGRESS"
        latest = att[0]
        return (
            "PENDING_ASSESSMENT"
            if latest["status"] != "DECIDED"
            else "NOT_YET_COMPETENT"
        )

    def _student_access(self, actor, student_id):
        inst = require_institution(actor)
        s = self.db.one(
            "SELECT id FROM users WHERE id=? AND institution_id=? AND role='student'",
            (student_id, inst),
        )
        if not s or (
            student_id != actor.user_id and not actor.can("evidence.read_all")
        ):
            raise NotFound("student")

    # ---- CE010 evidence capture / SEC004 versioning ---------------------------------------
    def capture_evidence(
        self,
        actor,
        competency_id,
        title,
        content,
        source_type,
        source_ref,
        company_id=None,
    ):
        require(actor, "evidence.create")
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("only human actors can create evidence")
        if source_type not in SOURCE_TYPES:
            raise ValidationFailed("unknown source type")
        _text(source_ref, "source_ref (provenance)")
        _text(content, "content")
        _text(title, "title")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM competencies WHERE id=? AND institution_id=?",
                (competency_id, inst),
            ):
                raise NotFound("competency")
            if company_id and not self.db.one(
                "SELECT id FROM companies WHERE id=? AND institution_id=? AND (owner_id=? OR id IN "
                "(SELECT company_id FROM company_members WHERE user_id=? AND status='ACTIVE'))",
                (company_id, inst, actor.user_id, actor.user_id),
            ):
                raise NotFound("company")
            eid = self.db.insert(
                "evidence",
                institution_id=inst,
                student_id=actor.user_id,
                competency_id=competency_id,
                company_id=company_id,
                title=title.strip(),
                source_type=source_type,
                source_ref=source_ref.strip(),
                current_version=1,
                created_at=now(),
            )
            self._append_version(
                eid, 1, content, "initial capture", actor.user_id, GENESIS
            )
            record(
                self.db,
                actor,
                "evidence.capture",
                "evidence",
                eid,
                {"competency_id": competency_id, "source": [source_type, source_ref]},
            )
            # Batch 65 — VBI031/036: a lightweight activity signal, best-effort
            # like every other outbound sync here — only sent when this
            # student and this competency's unit are both mapped yet. This
            # is intentionally a low-detail "something happened" ping
            # (VBI031's real payload is the evidence reference attached to
            # assessment.decided, VBI020) rather than a second copy of the
            # evidence content.
            competency_row = self.db.one(
                "SELECT unit_id FROM competencies WHERE id=?", (competency_id,)
            )
            portal_unit_id = (
                self.integration.portal_unit_id_for(competency_row["unit_id"])
                if competency_row
                else None
            )
            portal_student_id, _reg = self.integration.portal_student_id_for(
                actor.user_id
            )
            if (
                portal_unit_id
                and portal_student_id
                and not consent_withdrawn(self.db, actor.user_id, "activity_sync")
            ):
                activity_event_id = f"evt_{eid}_activity"
                self.integration.record_outbound_event(
                    activity_event_id,
                    "activity.logged",
                    "evidence",
                    eid,
                    {
                        "eventId": activity_event_id,
                        "eventType": "activity.logged",
                        "portalStudentId": portal_student_id,
                        "activityType": "evidence.capture",
                        "activityEntityType": "Evidence",
                        "unitId": portal_unit_id,
                    },
                )
            return eid

    def _append_version(self, eid, version, content, reason, by, prev):
        ts = now()
        h = _vhash(eid, version, content, prev, by, ts)
        self.db.insert(
            "evidence_versions",
            evidence_id=eid,
            version=version,
            content=content,
            reason=reason,
            created_by=by,
            created_at=ts,
            prev_hash=prev,
            hash=h,
        )

    def add_version(self, actor, evidence_id, content, reason):
        """SEC004: corrections create a new version; earlier versions are never modified."""
        require(actor, "evidence.create")
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("only human actors can version evidence")
        _text(content, "content")
        _text(reason, "reason")
        with self.db.tx():
            ev = self.db.one(
                "SELECT * FROM evidence WHERE id=? AND institution_id=? AND student_id=?",
                (evidence_id, inst, actor.user_id),
            )
            if not ev:
                raise NotFound("evidence")
            last = self.db.one(
                "SELECT hash FROM evidence_versions WHERE evidence_id=? AND version=?",
                (evidence_id, ev["current_version"]),
            )
            v = ev["current_version"] + 1
            self._append_version(
                evidence_id, v, content, reason, actor.user_id, last["hash"]
            )
            self.db.run(
                "UPDATE evidence SET current_version=? WHERE id=?", (v, evidence_id)
            )
            record(
                self.db,
                actor,
                "evidence.version",
                "evidence",
                evidence_id,
                {"version": v, "reason": reason},
            )
            return v

    def _evidence(self, actor, evidence_id):
        inst = require_institution(actor)
        ev = self.db.one(
            "SELECT * FROM evidence WHERE id=? AND institution_id=?",
            (evidence_id, inst),
        )
        if not ev or (
            ev["student_id"] != actor.user_id and not actor.can("evidence.read_all")
        ):
            raise NotFound("evidence")
        return ev

    def get_evidence(self, actor, evidence_id):
        ev = self._evidence(actor, evidence_id)
        ev["versions"] = self.db.all(
            "SELECT version,content,reason,created_by,created_at,hash FROM evidence_versions"
            " WHERE evidence_id=? ORDER BY version",
            (evidence_id,),
        )
        return ev

    # ---- CE011 authenticity ---------------------------------------------------------------------
    def verify_evidence(self, actor, evidence_id):
        """Recomputes the per-evidence hash chain. Returns (ok, detail)."""
        self._evidence(actor, evidence_id)
        return self.verify_evidence_internal(evidence_id)

    def verify_evidence_internal(self, evidence_id):
        prev = GENESIS
        for v in self.db.all(
            "SELECT * FROM evidence_versions WHERE evidence_id=? ORDER BY version",
            (evidence_id,),
        ):
            good = _vhash(
                evidence_id,
                v["version"],
                v["content"],
                prev,
                v["created_by"],
                v["created_at"],
            )
            if v["prev_hash"] != prev or v["hash"] != good:
                return False, f"version {v['version']} failed integrity check"
            prev = v["hash"]
        return True, "ok"

    # ---- CE012 portfolio / CE013 export ---------------------------------------------------------
    def portfolio(self, actor, student_id):
        self._student_access(actor, student_id)
        items = []
        for c in self.db.all(
            "SELECT * FROM competencies WHERE institution_id=? ORDER BY code",
            (actor.institution_id,),
        ):
            evs = self.db.all(
                "SELECT id,title,source_type,source_ref,current_version,created_at FROM evidence"
                " WHERE student_id=? AND competency_id=? ORDER BY created_at",
                (student_id, c["id"]),
            )
            if not evs:
                continue
            for e in evs:
                e["decisions"] = self.db.all(
                    "SELECT a.attempt_no,a.evidence_version,d.outcome,d.feedback,d.decided_at,d.assessor_id FROM assessment_attempts a"
                    " JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.evidence_id=? ORDER BY a.attempt_no",
                    (e["id"],),
                )
            items.append(
                {
                    "competency": {
                        "id": c["id"],
                        "code": c["code"],
                        "title": c["title"],
                    },
                    "status": self._status(student_id, c["id"]),
                    "evidence": evs,
                }
            )
        return items

    def export_portfolio(self, actor, student_id):
        require(actor, "competency.read")
        items = self.portfolio(actor, student_id)
        student = self.db.one(
            "SELECT id,name,email FROM users WHERE id=?", (student_id,)
        )
        for it in items:
            for e in it["evidence"]:
                ok, detail = self.verify_evidence_internal(e["id"])
                e["integrity"] = {"verified": ok, "detail": detail}
        record(self.db, actor, "portfolio.export", "user", student_id)
        return {
            "schema": "vbl.portfolio/1",
            "generated_at": now(),
            "student": student,
            "items": items,
        }
