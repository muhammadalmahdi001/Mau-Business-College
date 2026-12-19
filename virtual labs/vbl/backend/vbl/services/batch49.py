"""Batch 49: erasure workflow (SXSEC018) and event-driven e-mail (IN004).

ERASURE: a person (or an administrator for them) asks to be erased; a DIFFERENT administrator approves or rejects with a reason; an administrator then
carries it out. Execution de-identifies the account in one transaction: name, e-mail and password are replaced (the sign-in can never work again), every
session is revoked, MFA and trusted devices are deleted, password-reset links are retired, queued e-mail is cancelled and addresses in sent e-mail and the
student-information roster are blanked. The audit trail, assessment decisions, evidence and consent history are RETAINED (an academic and audit record,
append-only by design) but no longer name anyone; the report lists exactly what was erased and what was kept and why. It is refused for platform and
institution administrators (hand over the role first), for the last active administrator, while the person has an assessment waiting for a decision,
and while they have a placement in progress.

EVENT E-MAIL: a listener on the audit trail turns a few recorded actions into queued e-mail through the existing outbox (so allowed domains, hourly cap,
suppression list and header checks all still apply). Nothing is sent when e-mail is not configured, the address is outside the allowed domains, or the
person has withdrawn consent for purpose `email_notices` (never having answered is not a withdrawal). Each (kind, reference, address) is queued once.
"""

import json
import re

from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, RateLimited, ValidationFailed
from ..security import require, require_institution

ERASED_DOMAIN = "erased.invalid"
RETAINED = [
    "audit trail (append-only, hash-chained; holds ids, not names)",
    "assessment decisions and evidence (academic record; no longer linked to a name)",
    "consent history (append-only)",
    "company records the person created (the company's books are not rewritten)",
    "register records that name the person, e.g. a supervisor or employee file (an administrator edits these separately)",
]


class PrivacyErasure:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _admin(self, actor):
        require(actor, "user.manage")
        return require_institution(actor)

    def _user(self, inst, uid):
        u = self.db.one(
            "SELECT id,email,name,role,active,institution_id FROM users WHERE id=? AND institution_id=?",
            (uid, inst),
        )
        if not u:
            raise NotFound("user")
        return u

    def request(self, actor, reason, user_id=None):
        inst = require_institution(actor)
        uid = user_id or actor.user_id
        if uid != actor.user_id:
            self._admin(actor)
        self._user(inst, uid)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("reason required")
        if self.db.one(
            "SELECT 1 x FROM erasure_requests WHERE subject_user_id=? AND status IN ('REQUESTED','APPROVED')",
            (uid,),
        ):
            raise Conflict("an erasure request for this person is already open")
        with self.db.tx():
            rid = self.db.insert(
                "erasure_requests",
                institution_id=inst,
                subject_user_id=uid,
                requested_by=actor.user_id,
                reason=reason.strip()[:500],
                status="REQUESTED",
                created_at=now(),
            )
            record(self.db, actor, "erasure.request", "erasure", rid, {"subject": uid})
        return {"id": rid, "status": "REQUESTED"}

    def list(self, actor, status=None):
        inst = require_institution(actor)
        sql, args = "SELECT * FROM erasure_requests WHERE institution_id=?", [inst]
        if actor.can("user.manage") is False:
            sql += " AND (subject_user_id=? OR requested_by=?)"
            args += [actor.user_id, actor.user_id]
        if status:
            sql += " AND status=?"
            args.append(status)
        rows = self.db.all(sql + " ORDER BY created_at DESC, id", tuple(args))
        for r in rows:
            r["report"] = loads(r["report"]) if r["report"] else None
        return rows

    def decide(self, actor, request_id, approve, reason=None):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM erasure_requests WHERE id=? AND institution_id=?",
            (request_id, inst),
        )
        if not r:
            raise NotFound("erasure request")
        if r["status"] != "REQUESTED":
            raise Conflict("already decided")
        if r["requested_by"] == actor.user_id:
            raise Forbidden("a request cannot be decided by the person who made it")
        if not isinstance(approve, bool):
            raise ValidationFailed("approve must be true or false")
        if not approve and not (reason or "").strip():
            raise ValidationFailed("reason required to reject")
        with self.db.tx():
            self.db.run(
                "UPDATE erasure_requests SET status=?,decided_by=?,decided_at=?,decision_reason=? WHERE id=?",
                (
                    "APPROVED" if approve else "REJECTED",
                    actor.user_id,
                    now(),
                    (reason or "").strip()[:500] or None,
                    request_id,
                ),
            )
            record(
                self.db,
                actor,
                "erasure.decide",
                "erasure",
                request_id,
                {"approve": approve, "reason": reason},
            )
        return {"id": request_id, "status": "APPROVED" if approve else "REJECTED"}

    def blockers(self, inst, uid):
        u = self._user(inst, uid)
        out = []
        if u["role"] in ("platform_admin", "institution_admin"):
            out.append(
                "administrators must hand their role over before they can be erased"
            )
        if u["role"] == "student":
            n = self.db.one(
                "SELECT COUNT(*) n FROM assessment_attempts WHERE student_id=? AND status<>'DECIDED'",
                (uid,),
            )["n"]
            if n:
                out.append(f"{n} assessment(s) are still waiting for a decision")
            for p in self.db.all(
                "SELECT data,status FROM inst_records WHERE institution_id=? AND kind='placement' AND status IN ('PROPOSED','APPROVED','ACTIVE')",
                (inst,),
            ):
                if loads(p["data"]).get("student") == uid:
                    out.append("a placement is still in progress")
                    break
        return out

    def execute(self, actor, request_id):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM erasure_requests WHERE id=? AND institution_id=?",
            (request_id, inst),
        )
        if not r:
            raise NotFound("erasure request")
        if r["status"] != "APPROVED":
            raise Conflict("erasure is " + r["status"])
        uid = r["subject_user_id"]
        blocked = self.blockers(inst, uid)
        if blocked:
            raise Conflict("cannot erase yet: " + "; ".join(blocked))
        u = self._user(inst, uid)
        old_email = u["email"]
        new_email, new_name = f"erased-{uid[:12]}@{ERASED_DOMAIN}", "Erased person"
        report = {"erased": [], "retained": RETAINED}
        with self.db.tx():
            self.db.run(
                "UPDATE users SET email=?,name=?,pw_hash='!erased',active=0,failed_logins=0,locked_until=NULL WHERE id=?",
                (new_email, new_name, uid),
            )
            report["erased"].append(
                "name, e-mail and password replaced; the account is closed"
            )
            n = self.db.run(
                "UPDATE sessions SET revoked_at=COALESCE(revoked_at,?), revoked_by=COALESCE(revoked_by,?) WHERE user_id=?",
                (now(), actor.user_id, uid),
            ).rowcount
            report["erased"].append(f"{n} session(s) revoked")
            self.db.run("DELETE FROM mfa_factors WHERE user_id=?", (uid,))
            n = self.db.run(
                "DELETE FROM trusted_devices WHERE user_id=?", (uid,)
            ).rowcount
            report["erased"].append(f"MFA removed and {n} trusted device(s) deleted")
            self.db.run(
                "UPDATE password_resets SET superseded_at=COALESCE(superseded_at,?) WHERE user_id=?",
                (now(), uid),
            )
            n = self.db.run(
                "UPDATE email_outbox SET status='CANCELLED', last_error='person erased' WHERE institution_id=? AND lower(to_address)=? AND status='QUEUED'",
                (inst, old_email.lower()),
            ).rowcount
            m = self.db.run(
                "UPDATE email_outbox SET to_address=?, subject='(erased)', body='(erased)' WHERE institution_id=? AND lower(to_address)=?",
                (new_email, inst, old_email.lower()),
            ).rowcount
            report["erased"].append(
                f"{n} queued e-mail(s) cancelled; {m} e-mail(s) blanked"
            )
            self.db.run(
                "DELETE FROM email_suppressions WHERE institution_id=? AND address=?",
                (inst, old_email.lower()),
            )
            n = self.db.run(
                "UPDATE sis_records SET name=?, email=?, user_id=NULL, updated_at=? WHERE institution_id=? AND (user_id=? OR lower(email)=?)",
                (new_name, new_email, now(), inst, uid, old_email.lower()),
            ).rowcount
            report["erased"].append(f"{n} student-information record(s) de-identified")
            self.db.run(
                "UPDATE erasure_requests SET status='COMPLETED',executed_by=?,executed_at=?,report=? WHERE id=?",
                (actor.user_id, now(), dumps(report), request_id),
            )
            record(
                self.db,
                actor,
                "erasure.execute",
                "erasure",
                request_id,
                {"subject": uid, "erased": len(report["erased"])},
            )
        return {"id": request_id, "status": "COMPLETED", **report}


# ---------------------------------------------------------------------------------------------------------------- event e-mail
EVENT_KINDS = (
    "assessment.decide",
    "feedback.release",
    "export.decide",
    "erasure.decide",
    "placement.approved",
    "placement.rejected",
    "placement.activated",
    "placement.completed",
    "leave_request.approved",
    "leave_request.rejected",
)


class EventMail:
    def __init__(self, v):
        self.v, self.db = v, v.db
        v.db.audit_listeners = getattr(v.db, "audit_listeners", [])
        v.db.audit_listeners.append(self.on_audit)

    def _to_user(self, uid):
        return self.db.one(
            "SELECT id,email,name,institution_id FROM users WHERE id=? AND active=1",
            (uid,),
        )

    def _message(self, action, entity_id, detail, inst):
        """(user_id, subject, body) or None."""
        if action == "assessment.decide":
            a = self.db.one(
                "SELECT a.student_id,c.title FROM assessment_attempts a JOIN competencies c ON c.id=a.competency_id WHERE a.id=?",
                (entity_id,),
            )
            if not a:
                return None
            res = (
                "competent"
                if detail.get("outcome") == "COMPETENT"
                else "not yet competent"
            )
            return (
                a["student_id"],
                "Your assessment has been decided",
                f'Your assessment for "{a["title"]}" has been decided: {res}.\nSign in to the Virtual Business Lab to read the feedback.',
            )
        if action == "feedback.release":
            a = self.db.one(
                "SELECT a.student_id,c.title FROM assessment_attempts a JOIN competencies c ON c.id=a.competency_id WHERE a.id=?",
                (entity_id,),
            )
            return (
                (
                    a["student_id"],
                    "Written feedback on your assessment",
                    f'Your assessor has released written feedback on "{a["title"]}". Sign in to the Virtual Business Lab to read it.',
                )
                if a
                else None
            )
        if action in ("export.decide", "erasure.decide"):
            tbl = "export_requests" if action == "export.decide" else "erasure_requests"
            r = self.db.one(f"SELECT requested_by FROM {tbl} WHERE id=?", (entity_id,))
            if not r:
                return None
            what = "data export" if action == "export.decide" else "erasure"
            return (
                r["requested_by"],
                f"Your {what} request was {'approved' if detail.get('approve') else 'not approved'}",
                f"Your {what} request has been {'approved' if detail.get('approve') else 'rejected'}."
                + (
                    f"\nReason: {detail['reason']}"
                    if detail.get("reason") and not detail.get("approve")
                    else ""
                ),
            )
        if action.startswith("placement.") and action in EVENT_KINDS:
            r = self.db.one(
                "SELECT data FROM inst_records WHERE id=? AND kind='placement'",
                (entity_id,),
            )
            if not r:
                return None
            word = action.split(".")[1]
            return (
                loads(r["data"]).get("student"),
                f"Your industrial attachment placement was {word}",
                f"Your placement has been marked {word}. Sign in to the Virtual Business Lab for the details.",
            )
        if action in ("leave_request.approved", "leave_request.rejected"):
            r = self.db.one(
                "SELECT created_by FROM ent_records WHERE id=? AND kind='leave_request'",
                (entity_id,),
            )
            if not r or not r["created_by"]:
                return None
            word = action.split(".")[1]
            return (
                r["created_by"],
                f"Your leave request was {word}",
                f"The leave request you recorded in your company has been {word}.",
            )
        return None

    def on_audit(self, actor, action, entity, entity_id, detail, inst):
        if action not in EVENT_KINDS or not inst or not entity_id:
            return
        m = self._message(action, entity_id, detail or {}, inst)
        if not m or not m[0]:
            return
        self.notify(inst, m[0], m[1], m[2], "event:" + action, entity_id)

    def notify(self, inst, user_id, subject, body, kind, ref):
        """Returns 'QUEUED' or the reason nothing was queued. Never raises."""
        u = self._to_user(user_id)
        if not u or u["institution_id"] != inst:
            return "no active recipient"
        if self.v.secctl.withdrawn(user_id, "email_notices"):
            return "recipient opted out"
        if self.db.one(
            "SELECT 1 x FROM email_outbox WHERE institution_id=? AND kind=? AND ref=? AND lower(to_address)=? AND status<>'CANCELLED'",
            (inst, kind, str(ref), u["email"].lower()),
        ):
            return "already queued"
        try:
            self.v.email._queue(inst, None, u["email"], subject, body, kind, ref)
            return "QUEUED"
        except (Conflict, ValidationFailed, RateLimited) as e:
            return str(e)


# ---------------------------------------------------------------------------------------------------------------- AI030: release a feedback draft
class FeedbackRelease:
    """The AI030 draft is only a draft until an assessor has read it, edited it as they see fit and RELEASED it for one decided attempt. The student sees only
    the released text (never the draft), the release is audited and the student is told by e-mail. An unchanged draft cannot be released unless the assessor
    confirms they reviewed it (reviewed=true). The assessment decision and its own feedback are untouched."""

    def __init__(self, v):
        self.v, self.db = v, v.db

    def release(self, actor, output_id, attempt_id, text, reviewed=False):
        from ..security import require

        require(actor, "assessment.decide")
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("feedback is released by a person")
        o = self.db.one(
            "SELECT * FROM assist_outputs WHERE id=? AND institution_id=? AND kind='FEEDBACK'",
            (output_id, inst),
        )
        if not o:
            raise NotFound("feedback draft")
        if o["status"] != "PROPOSED":
            raise Conflict(f"this draft is already {o['status'].lower()}")
        a = self.db.one(
            "SELECT * FROM assessment_attempts WHERE id=? AND institution_id=?",
            (attempt_id, inst),
        )
        if not a:
            raise NotFound("attempt")
        if a["evidence_id"] != o["subject_id"]:
            raise Conflict("this draft was written about different evidence")
        if a["student_id"] == actor.user_id:
            raise Forbidden("cannot release feedback on your own work")
        if a["status"] != "DECIDED":
            raise Conflict(
                "record the assessment decision first; feedback is released after it"
            )
        if self.db.one(
            "SELECT 1 x FROM feedback_releases WHERE attempt_id=?", (attempt_id,)
        ):
            raise Conflict("feedback has already been released for this attempt")
        if (
            not isinstance(text, str)
            or not 10 <= len(text.strip()) <= 4000
            or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text)
        ):
            raise ValidationFailed("text must be 10 to 4000 characters")
        drafted = loads(o["payload"]).get("draft", "")
        edited = text.strip() != drafted.strip()
        if not edited and reviewed is not True:
            raise ValidationFailed(
                "the text is the unedited draft: edit it, or confirm you have checked it against the work with reviewed=true"
            )
        with self.db.tx():
            rid = self.db.insert(
                "feedback_releases",
                institution_id=inst,
                attempt_id=attempt_id,
                drafted_text=drafted,
                final_text=text.strip(),
                edited=int(edited),
                released_by=actor.user_id,
                student_id=a["student_id"],
                released_at=now(),
            )
            self.db.run(
                "UPDATE assist_outputs SET status='ACCEPTED', decided_by=?, decided_at=?, note='released' WHERE id=?",
                (actor.user_id, now(), output_id),
            )
            record(
                self.db,
                actor,
                "feedback.release",
                "assessment_attempt",
                attempt_id,
                {"release_id": rid, "output_id": output_id, "edited": edited},
            )
        return {
            "id": rid,
            "attempt_id": attempt_id,
            "edited": edited,
            "released_at": now(),
        }

    def get(self, actor, attempt_id):
        inst = require_institution(actor)
        a = self.db.one(
            "SELECT student_id FROM assessment_attempts WHERE id=? AND institution_id=?",
            (attempt_id, inst),
        )
        if not a:
            raise NotFound("attempt")
        staff = actor.can("assessment.read_all") and actor.role != "student"
        if not staff and a["student_id"] != actor.user_id:
            raise NotFound("attempt")
        r = self.db.one(
            "SELECT * FROM feedback_releases WHERE attempt_id=?", (attempt_id,)
        )
        if not r:
            raise NotFound("released feedback")
        if staff:
            return {
                "attempt_id": attempt_id,
                "text": r["final_text"],
                "drafted_text": r["drafted_text"],
                "edited": bool(r["edited"]),
                "released_by": r["released_by"],
                "released_at": r["released_at"],
                "read_at": r["read_at"],
            }
        if not r["read_at"]:
            self.db.run(
                "UPDATE feedback_releases SET read_at=? WHERE attempt_id=?",
                (now(), attempt_id),
            )
        return {
            "attempt_id": attempt_id,
            "text": r["final_text"],
            "released_at": r["released_at"],
        }


# ---------------------------------------------------------------------------------------------------------------- AI006: role-play to evidence
class RolePlayEvidence:
    """A closed ASSESSED role-play can become evidence only through two people: an assessor ENDORSES it for one competency with a written note, then the
    student PROMOTES it, which freezes the observation sheet and the note as that student's own evidence (hash-chained like any other). The persona and
    its score decide nothing: the evidence still goes through the normal assessment, where an assessor records the decision."""

    def __init__(self, v):
        self.v, self.db = v, v.db

    def _session(self, inst, sid):
        s = self.db.one(
            "SELECT * FROM persona_sessions WHERE id=? AND institution_id=?",
            (sid, inst),
        )
        if not s:
            raise NotFound("persona session")
        return s

    def endorse(self, actor, session_id, competency_id, note):
        from ..security import require

        require(actor, "assessment.decide")
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("only a person can endorse a role-play")
        s = self._session(inst, session_id)
        if s["student_id"] == actor.user_id:
            raise Forbidden("cannot endorse your own role-play")
        if not s["assessed"]:
            raise Conflict("only a role-play started as assessed can be endorsed")
        if s["status"] == "OPEN":
            raise Conflict("the role-play is still in progress")
        if not self.db.one(
            "SELECT 1 x FROM competencies WHERE id=? AND institution_id=?",
            (competency_id, inst),
        ):
            raise NotFound("competency")
        if not isinstance(note, str) or not 10 <= len(note.strip()) <= 2000:
            raise ValidationFailed(
                "note must be 10 to 2000 characters: say what the observation shows"
            )
        if self.db.one(
            "SELECT 1 x FROM persona_endorsements WHERE session_id=?", (session_id,)
        ):
            raise Conflict("this role-play is already endorsed")
        with self.db.tx():
            self.db.run(
                "INSERT INTO persona_endorsements(session_id,institution_id,competency_id,assessor_note,endorsed_by,endorsed_at) VALUES (?,?,?,?,?,?)",
                (session_id, inst, competency_id, note.strip(), actor.user_id, now()),
            )
            record(
                self.db,
                actor,
                "persona.endorse",
                "persona_session",
                session_id,
                {"competency_id": competency_id},
            )
        return {
            "session_id": session_id,
            "competency_id": competency_id,
            "status": "ENDORSED",
        }

    def status(self, actor, session_id):
        inst = require_institution(actor)
        s = self._session(inst, session_id)
        if actor.role == "student" and s["student_id"] != actor.user_id:
            raise NotFound("persona session")
        e = self.db.one(
            "SELECT * FROM persona_endorsements WHERE session_id=?", (session_id,)
        )
        if not e:
            return {"session_id": session_id, "status": "NOT_ENDORSED"}
        return {
            "session_id": session_id,
            "status": "PROMOTED" if e["evidence_id"] else "ENDORSED",
            "competency_id": e["competency_id"],
            "assessor_note": e["assessor_note"],
            "evidence_id": e["evidence_id"],
            "endorsed_at": e["endorsed_at"],
            "promoted_at": e["promoted_at"],
        }

    def promote(self, actor, session_id):
        inst = require_institution(actor)
        s = self._session(inst, session_id)
        if actor.role != "student" or s["student_id"] != actor.user_id:
            raise Forbidden(
                "only the student who did the role-play can submit it as their evidence"
            )
        e = self.db.one(
            "SELECT * FROM persona_endorsements WHERE session_id=?", (session_id,)
        )
        if not e:
            raise Conflict("an assessor has not endorsed this role-play yet")
        if e["evidence_id"]:
            raise Conflict("this role-play is already evidence")
        sheet = self.v.personas.observation_sheet(s)
        body = json.dumps(
            {
                "kind": "assessed_role_play",
                "persona": sheet["session"]["title"],
                "status": s["status"],
                "dimensions": sheet["dimensions"],
                "checks": sheet["checks"],
                "transcript": sheet["transcript"],
                "assessor_note": e["assessor_note"],
                "method": "rule-based observation; the score decides nothing",
            },
            sort_keys=True,
            default=str,
        )
        with self.db.tx():
            eid = self.v.competency.capture_evidence(
                actor,
                e["competency_id"],
                f"Role-play: {sheet['session']['title']}"[:200],
                body,
                "SCENARIO_ACTIVITY",
                f"persona:{session_id}",
                s["company_id"],
            )
            self.db.run(
                "UPDATE persona_endorsements SET evidence_id=?, promoted_at=? WHERE session_id=?",
                (eid, now(), session_id),
            )
            record(
                self.db,
                actor,
                "persona.promote",
                "persona_session",
                session_id,
                {"evidence_id": eid},
            )
        return {
            "session_id": session_id,
            "evidence_id": eid,
            "status": "PROMOTED",
            "next": "submit the evidence for assessment as usual",
        }
