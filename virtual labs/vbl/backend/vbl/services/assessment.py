"""AS001-AS005 rubric engine, assessor dashboard, review, resubmission, audit trail; SEC003 locking.
Only a HUMAN assessor can record a decision (AI048). Decided attempts are locked by DB trigger."""

import json
from ..audit import record
from ..db import loads, dumps, now
from ..errors import Conflict, Forbidden, IntegrityError, NotFound, ValidationFailed
from ..security import require, require_institution
from .competency import CompetencyService
from .integration import IntegrationService


class AssessmentService:
    def decided(self, actor, limit=100):
        """Batch 51: attempts that have been decided, newest first. Staff see the institution's; a student sees only their own.
        Nothing here is the evidence itself: just enough to open the right attempt, release feedback or read it."""
        inst = require_institution(actor)
        if not isinstance(limit, int) or not 1 <= limit <= 200:
            raise ValidationFailed("limit must be a whole number from 1 to 200")
        staff = actor.can("assessment.read_all") or actor.can("assessment.decide")
        sql = (
            "SELECT a.id,a.evidence_id,a.student_id,a.competency_id,a.attempt_no,d.outcome,d.decided_at,e.title AS evidence_title,u.name AS student_name,"
            "c.title AS competency_title,(SELECT 1 FROM feedback_releases f WHERE f.attempt_id=a.id) AS feedback_released "
            "FROM assessment_attempts a JOIN assessment_decisions d ON d.attempt_id=a.id JOIN evidence e ON e.id=a.evidence_id "
            "JOIN users u ON u.id=a.student_id JOIN competencies c ON c.id=a.competency_id WHERE a.institution_id=? AND a.status='DECIDED'"
        )
        args = [inst]
        if not staff:
            sql += " AND a.student_id=?"
            args.append(actor.user_id)
        sql += " ORDER BY d.decided_at DESC, a.rowid DESC LIMIT ?"
        args.append(limit)
        return [
            dict(r, feedback_released=bool(r["feedback_released"]))
            for r in self.db.all(sql, tuple(args))
        ]

    def __init__(self, db):
        self.db = db
        self.evidence = CompetencyService(db)
        # Batch 65 — VBI018/019/021: the assessor's decision below is the
        # ONLY point in VBL where a practical outcome becomes final (only a
        # human may call decide() — see the module docstring), so it is also
        # the one correct place to emit the outbound sync event. There is no
        # separate "approval" step on the VBL side to hook instead: that
        # step is this one. The portal's own PENDING_APPROVAL gate (see
        # VirtualLabAssessmentResult) is a second, independent check, not a
        # duplicate of this one.
        from .platform import PlatformService

        self.integration = IntegrationService(db, PlatformService(db))

    # ---- AS001 rubric engine (versioned) ---------------------------------------------------
    def create_rubric(self, actor, competency_id, title, criteria, max_attempts=3):
        require(actor, "rubric.manage")
        inst = require_institution(actor)
        if not isinstance(criteria, list) or not criteria:
            raise ValidationFailed("criteria must be a non-empty list")
        ids = set()
        for c in criteria:
            if (
                not isinstance(c, dict)
                or not c.get("id")
                or not c.get("description")
                or c["id"] in ids
            ):
                raise ValidationFailed(
                    "each criterion needs a unique id and a description"
                )
            ids.add(c["id"])
        if not isinstance(max_attempts, int) or not 1 <= max_attempts <= 10:
            raise ValidationFailed("max_attempts must be 1-10")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM competencies WHERE id=? AND institution_id=?",
                (competency_id, inst),
            ):
                raise NotFound("competency")
            last = (
                self.db.one(
                    "SELECT MAX(version) v FROM rubrics WHERE competency_id=?",
                    (competency_id,),
                )["v"]
                or 0
            )
            rid = self.db.insert(
                "rubrics",
                institution_id=inst,
                competency_id=competency_id,
                version=last + 1,
                title=title.strip(),
                criteria=dumps(criteria),
                max_attempts=max_attempts,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "rubric.create",
                "rubric",
                rid,
                {"competency_id": competency_id, "version": last + 1},
            )
            return rid

    def list_rubric_versions(self, actor, competency_id):
        require(actor, "rubric.read")
        rows = self.db.all(
            "SELECT * FROM rubrics WHERE competency_id=? AND institution_id=? ORDER BY version",
            (competency_id, require_institution(actor)),
        )
        for r in rows:
            r["criteria"] = json.loads(r["criteria"])
        return rows

    def _latest_rubric(self, competency_id):
        return self.db.one(
            "SELECT * FROM rubrics WHERE competency_id=? ORDER BY version DESC LIMIT 1",
            (competency_id,),
        )

    def get_rubric(self, actor, competency_id):
        require(actor, "rubric.read")
        r = self.db.one(
            "SELECT * FROM rubrics WHERE competency_id=? AND institution_id=? ORDER BY version DESC LIMIT 1",
            (competency_id, require_institution(actor)),
        )
        if not r:
            raise NotFound("rubric")
        r["criteria"] = json.loads(r["criteria"])
        return r

    # ---- submission & AS004 resubmission ------------------------------------------------------
    def submit(self, actor, evidence_id):
        require(actor, "assessment.submit")
        inst = require_institution(actor)
        with self.db.tx():
            ev = self.db.one(
                "SELECT * FROM evidence WHERE id=? AND institution_id=? AND student_id=?",
                (evidence_id, inst, actor.user_id),
            )
            if not ev:
                raise NotFound("evidence")
            ok, detail = self.evidence.verify_evidence_internal(evidence_id)
            if not ok:
                raise IntegrityError(detail)
            rubric = self._latest_rubric(ev["competency_id"])
            if not rubric:
                raise ValidationFailed("no rubric configured for this competency")
            prior = self.db.all(
                "SELECT a.*, d.outcome FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id"
                " WHERE a.evidence_id=? ORDER BY a.attempt_no",
                (evidence_id,),
            )
            if prior:
                last = prior[-1]
                if last["status"] != "DECIDED":
                    raise Conflict("an attempt is already awaiting assessment")
                if any(p["outcome"] == "COMPETENT" for p in prior):
                    raise Conflict("already assessed as competent")
                if last["evidence_version"] == ev["current_version"]:
                    raise Conflict("resubmission requires a corrected evidence version")
            cl = self.db.one(
                "SELECT data FROM inst_records WHERE institution_id=? AND kind='evidence_checklist' AND ref=?",
                (inst, ev["competency_id"]),
            )
            if cl:  # QA/AXA016: a checklist for the competency must be fully covered by the student's evidence titles
                titles = [
                    r["title"].lower()
                    for r in self.db.all(
                        "SELECT title FROM evidence WHERE institution_id=? AND student_id=? AND competency_id=?",
                        (inst, actor.user_id, ev["competency_id"]),
                    )
                ]
                gaps = [
                    i
                    for i in loads(cl["data"])["items"]
                    if not any(i.lower() in t for t in titles)
                ]
                if gaps:
                    raise Conflict(
                        "evidence checklist incomplete: missing " + ", ".join(gaps)
                    )
            extra = self.db.one(
                "SELECT COUNT(*) n FROM inst_records WHERE institution_id=? AND kind='reassessment' AND status='APPROVED'"
                " AND json_extract(data,'$.student')=? AND json_extract(data,'$.competency')=?",
                (inst, actor.user_id, ev["competency_id"]),
            )["n"]
            if len(prior) >= rubric["max_attempts"] + extra:
                raise Conflict("maximum attempts reached; contact your trainer")
            aid = self.db.insert(
                "assessment_attempts",
                institution_id=inst,
                evidence_id=evidence_id,
                evidence_version=ev["current_version"],
                student_id=actor.user_id,
                competency_id=ev["competency_id"],
                rubric_id=rubric["id"],
                attempt_no=len(prior) + 1,
                status="SUBMITTED",
                submitted_at=now(),
            )
            record(
                self.db,
                actor,
                "assessment.submit",
                "assessment_attempt",
                aid,
                {
                    "evidence_id": evidence_id,
                    "version": ev["current_version"],
                    "attempt_no": len(prior) + 1,
                },
            )
            return aid

    # ---- AS002 dashboard ------------------------------------------------------------------------
    def pending(self, actor):
        require(actor, "assessment.decide")
        return self.db.all(
            "SELECT a.id,a.evidence_id,a.evidence_version,a.student_id,a.competency_id,a.attempt_no,a.status,a.submitted_at,"
            "a.reviewer_id FROM assessment_attempts a WHERE a.institution_id=? AND a.status IN ('SUBMITTED','IN_REVIEW')"
            " AND a.student_id<>? ORDER BY a.submitted_at",
            (require_institution(actor), actor.user_id),
        )

    # ---- AS003 review ---------------------------------------------------------------------------------
    def _attempt(self, actor, attempt_id):
        a = self.db.one(
            "SELECT * FROM assessment_attempts WHERE id=? AND institution_id=?",
            (attempt_id, require_institution(actor)),
        )
        if not a:
            raise NotFound("attempt")
        return a

    def start_review(self, actor, attempt_id):
        require(actor, "assessment.decide")
        if actor.kind != "human":
            raise Forbidden("only human assessors may review")
        with self.db.tx():
            a = self._attempt(actor, attempt_id)
            if a["student_id"] == actor.user_id:
                raise Forbidden("cannot assess your own work")
            if a["status"] != "SUBMITTED":
                raise Conflict("attempt is not awaiting review")
            self.db.run(
                "UPDATE assessment_attempts SET status='IN_REVIEW', reviewer_id=? WHERE id=?",
                (actor.user_id, attempt_id),
            )
            record(
                self.db,
                actor,
                "assessment.review_start",
                "assessment_attempt",
                attempt_id,
            )

    def emit_decision_events(self, decision_id):
        """VBI018/019/021/030 — builds and queues the outbound events for one recorded decision.
        Called from decide() in the same transaction, AND from IntegrationService-driven resync
        (VBI039) for decisions made before the student/unit was mapped. Idempotent: the event id is
        derived from the decision id, so a second call for a decision that already has its event is
        a no-op rather than a duplicate."""
        d = self.db.one("SELECT * FROM assessment_decisions WHERE id=?", (decision_id,))
        if not d:
            raise NotFound("decision")
        a = self.db.one(
            "SELECT * FROM assessment_attempts WHERE id=?", (d["attempt_id"],)
        )
        attempt_id = a["id"]
        did = decision_id
        if self.db.one(
            "SELECT 1 FROM integration_events WHERE event_id=?", (f"evt_{did}",)
        ):
            return False
        # Batch 65 — VBI018/019/021: sync this decision to the main portal. Best-effort
        # by design: if the student/unit isn't mapped yet (e.g. this company/evidence was
        # created before the portal's course mapping existed), the decision itself still
        # stands — it just isn't sent yet. resync_unsent_decisions() (VBI039) sends it once the
        # mapping exists; nothing is silently dropped, since the outbox row is written
        # unconditionally below whenever a mapping exists.
        # Batch 65 — VBI020/031: attach an evidence *reference* (id, source type,
        # content hash, version) rather than the evidence content itself —
        # the design principle from the audit doc: the Lab stays the system of
        # record for evidence; the portal gets enough to prove provenance and
        # link back, never a copy it could drift out of sync with.
        evidence_row = self.db.one(
            "SELECT source_type, source_ref FROM evidence WHERE id=?",
            (a["evidence_id"],),
        )
        evidence_version_row = self.db.one(
            "SELECT hash FROM evidence_versions WHERE evidence_id=? AND version=?",
            (a["evidence_id"], a["evidence_version"]),
        )
        competency = self.db.one(
            "SELECT unit_id, code FROM competencies WHERE id=?", (a["competency_id"],)
        )
        portal_unit_id = (
            self.integration.portal_unit_id_for(competency["unit_id"])
            if competency
            else None
        )
        portal_student_id, registration_number = self.integration.portal_student_id_for(
            a["student_id"]
        )
        # VBI023 — Grade Amendment Synchronization. VBL never mutates a
        # decided attempt (SEC003 locking) — an "amendment" here is a
        # NEW attempt on the SAME evidence lineage (only possible after
        # a prior NOT_YET_COMPETENT, per submit()'s own rules above), so
        # the honest sync is: tell the portal which earlier attempt this
        # one supersedes, and let it link the two immutable records
        # rather than pretending either one was ever edited in place.
        previous_attempt = self.db.one(
            "SELECT id FROM assessment_attempts WHERE evidence_id=? AND attempt_no<? ORDER BY attempt_no DESC LIMIT 1",
            (a["evidence_id"], a["attempt_no"]),
        )
        if portal_unit_id and portal_student_id:
            event_id = f"evt_{did}"
            self.integration.record_outbound_event(
                event_id,
                "assessment.decided",
                "assessment_attempt",
                attempt_id,
                {
                    "eventId": event_id,
                    "eventType": "assessment.decided",
                    "portalStudentId": portal_student_id,
                    "registrationNumber": registration_number,
                    "unitId": portal_unit_id,
                    "externalAssessmentId": attempt_id,
                    "competencyCode": competency["code"] if competency else None,
                    "outcome": d["outcome"],
                    "feedback": d["feedback"],
                    "assessorLabUserId": d["assessor_id"],
                    "decidedAt": d["decided_at"],
                    "attemptNo": a["attempt_no"],
                    "previousExternalAssessmentId": previous_attempt["id"]
                    if previous_attempt
                    else None,
                    **self._rubric_scores(a, d),
                    "evidence": {
                        "evidenceId": a["evidence_id"],
                        "version": a["evidence_version"],
                        "sourceType": evidence_row["source_type"]
                        if evidence_row
                        else None,
                        "sourceRef": evidence_row["source_ref"]
                        if evidence_row
                        else None,
                        "contentHash": evidence_version_row["hash"]
                        if evidence_version_row
                        else None,
                    },
                },
            )
            # Batch 65 — VBI030: "simulation completed" is a separate
            # event from the assessment decision itself — it's a claim
            # about the WHOLE unit's competency set, which only VBL can
            # make authoritatively (it owns the `competencies` table;
            # the portal's own best-effort version of this, scoped to
            # whatever it has been told to expect via VBI028/029
            # mappings, lives in routes/integration-vbl.ts).
            if d["outcome"] == "COMPETENT" and competency:
                unit_competency_ids = [
                    r["id"]
                    for r in self.db.all(
                        "SELECT id FROM competencies WHERE unit_id=?",
                        (competency["unit_id"],),
                    )
                ]
                all_competent = bool(unit_competency_ids) and all(
                    self.evidence._status(a["student_id"], cid) == "COMPETENT"
                    for cid in unit_competency_ids
                )
                if all_competent:
                    sim_event_id = f"evt_{did}_sim"
                    self.integration.record_outbound_event(
                        sim_event_id,
                        "simulation.completed",
                        "unit",
                        competency["unit_id"],
                        {
                            "eventId": sim_event_id,
                            "eventType": "simulation.completed",
                            "portalStudentId": portal_student_id,
                            "registrationNumber": registration_number,
                            "unitId": portal_unit_id,
                            "competenciesCompleted": len(unit_competency_ids),
                            "completedAt": now(),
                        },
                    )
        return True

    def resync_unsent_decisions(self, actor, portal_student_id=None):
        """VBI039 — Manual Resynchronization (Lab side). Sends the outbound events for every
        decision that has none yet — the case this exists for: an assessor decided an attempt
        BEFORE the student/unit was mapped to the portal, so decide() correctly wrote nothing.
        Once an admin has created the mapping, this catches those decisions up. Safe to run
        repeatedly (emit_decision_events is idempotent per decision). Optionally scoped to one
        portal student. Returns the number of decisions that produced events."""
        require(actor, "user.manage")
        inst = require_institution(actor)
        params = [inst]
        sql = (
            "SELECT d.id FROM assessment_decisions d JOIN assessment_attempts a ON a.id=d.attempt_id "
            "WHERE d.institution_id=?"
        )
        if portal_student_id:
            sql += " AND a.student_id=(SELECT lab_user_id FROM integration_student_map WHERE portal_student_id=?)"
            params.append(portal_student_id)
        sent = 0
        with self.db.tx():
            for row in self.db.all(sql + " ORDER BY d.decided_at", tuple(params)):
                if self.emit_decision_events(row["id"]):
                    # emit_decision_events returns True even when the student/unit is still
                    # unmapped and nothing was written — count only real emissions.
                    if self.db.one(
                        "SELECT 1 FROM integration_events WHERE event_id=?",
                        (f"evt_{row['id']}",),
                    ):
                        sent += 1
            record(
                self.db,
                actor,
                "integration.decisions_resynced",
                "institution",
                inst,
                {"sent": sent, "portal_student_id": portal_student_id},
            )
        return sent

    rubric_map = None  # set by the container (batch 52, VBI027)

    def _rubric_scores(self, a, d):
        """Optional `rubricScores` for the portal: only when the competency's criteria were mapped onto the portal rubric."""
        if not self.rubric_map:
            return {}
        comp = self.db.one(
            "SELECT competency_id FROM evidence WHERE id=?", (a["evidence_id"],)
        )
        return (
            (
                self.rubric_map.scores(
                    a["institution_id"], comp["competency_id"], d["criteria_results"]
                )
                or {}
            )
            if comp
            else {}
        )

    def decide(self, actor, attempt_id, criteria_results, feedback=""):
        """criteria_results: {criterion_id: bool}. Outcome is computed, so COMPETENT requires every criterion met."""
        require(actor, "assessment.decide")
        if actor.kind != "human":
            raise Forbidden("high-stakes competency decisions require a human assessor")
        with self.db.tx():
            a = self._attempt(actor, attempt_id)
            if a["student_id"] == actor.user_id:
                raise Forbidden("cannot assess your own work")
            if a["status"] == "DECIDED":
                raise Conflict("attempt is locked: already decided")
            if a["status"] == "IN_REVIEW" and a["reviewer_id"] != actor.user_id:
                raise Conflict("attempt is being reviewed by another assessor")
            rubric = self.db.one("SELECT * FROM rubrics WHERE id=?", (a["rubric_id"],))
            crit_ids = {c["id"] for c in json.loads(rubric["criteria"])}
            if (
                not isinstance(criteria_results, dict)
                or set(criteria_results) != crit_ids
                or not all(isinstance(v, bool) for v in criteria_results.values())
            ):
                raise ValidationFailed(
                    "results must give true/false for every rubric criterion"
                )
            ok, detail = self.evidence.verify_evidence_internal(a["evidence_id"])
            if not ok:
                raise IntegrityError(f"evidence failed integrity check: {detail}")
            outcome = (
                "COMPETENT" if all(criteria_results.values()) else "NOT_YET_COMPETENT"
            )
            if outcome == "NOT_YET_COMPETENT" and not (feedback or "").strip():
                raise ValidationFailed(
                    "feedback is required when the outcome is Not Yet Competent"
                )
            did = self.db.insert(
                "assessment_decisions",
                attempt_id=attempt_id,
                institution_id=a["institution_id"],
                assessor_id=actor.user_id,
                outcome=outcome,
                criteria_results=dumps(criteria_results),
                feedback=feedback,
                decided_at=now(),
            )
            self.db.run(
                "UPDATE assessment_attempts SET status='DECIDED', reviewer_id=? WHERE id=?",
                (actor.user_id, attempt_id),
            )
            record(
                self.db,
                actor,
                "assessment.decide",
                "assessment_attempt",
                attempt_id,
                {"outcome": outcome, "decision_id": did},
            )

            self.emit_decision_events(did)
            return outcome

    # ---- AS003 annotations (batch 19): inline reviewer comments made while forming a decision, kept
    # apart from the decision itself so they can accumulate across a review without being a verdict. ------
    def add_annotation(self, actor, attempt_id, comment, criterion_id=None):
        require(actor, "assessment.decide")
        if actor.kind != "human":
            raise Forbidden("only human assessors may annotate")
        if not isinstance(comment, str) or not comment.strip():
            raise ValidationFailed("comment is required")
        with self.db.tx():
            a = self._attempt(actor, attempt_id)
            if a["student_id"] == actor.user_id:
                raise Forbidden("cannot annotate your own work")
            if a["status"] == "DECIDED":
                raise Conflict("attempt is locked: already decided")
            if criterion_id is not None:
                rubric = self.db.one(
                    "SELECT criteria FROM rubrics WHERE id=?", (a["rubric_id"],)
                )
                if criterion_id not in {
                    c["id"] for c in json.loads(rubric["criteria"])
                }:
                    raise ValidationFailed(
                        "unknown criterion_id for this attempt's rubric"
                    )
            aid = self.db.insert(
                "assessment_annotations",
                institution_id=a["institution_id"],
                attempt_id=attempt_id,
                criterion_id=criterion_id,
                author_id=actor.user_id,
                comment=comment.strip(),
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assessment.annotate",
                "assessment_attempt",
                attempt_id,
                {"annotation_id": aid, "criterion_id": criterion_id},
            )
            return aid

    def list_annotations(self, actor, attempt_id):
        require(actor, "assessment.read_all")
        self._attempt(actor, attempt_id)
        return self.db.all(
            "SELECT * FROM assessment_annotations WHERE attempt_id=? ORDER BY created_at",
            (attempt_id,),
        )

    # ---- AS005 audit trail ----------------------------------------------------------------------------------
    def history(self, actor, evidence_id):
        self.evidence._evidence(actor, evidence_id)
        rows = self.db.all(
            "SELECT a.id attempt_id,a.attempt_no,a.evidence_version,a.status,a.submitted_at,a.rubric_id,d.outcome,d.criteria_results,"
            "d.feedback,d.assessor_id,d.decided_at FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id"
            " WHERE a.evidence_id=? ORDER BY a.attempt_no",
            (evidence_id,),
        )
        for r in rows:
            if r["criteria_results"]:
                r["criteria_results"] = json.loads(r["criteria_results"])
        return rows
