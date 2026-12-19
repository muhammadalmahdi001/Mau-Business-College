"""Batch 21: institution-level register engine (learning management, industrial attachment, assessment expansion,
quality assurance, scenario engine, company templates). Same field language as enterprise_kinds; records live in
`inst_records` with append-only `inst_revisions`.

Access model: staff (admin/trainer/assessor) create and edit; QA reads. A kind can open itself to students
(`student_create`, `student_field` = own records only, `student_transitions`), to a placement's employer supervisor
(`supervisor_create`, `supervisor_transitions`), make records `owner_private`, `staff_only`, or expose only some
statuses to students (`public`)."""

import datetime as dt
import math
import random
import zlib
from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require_institution
from .enterprise import EnterpriseService
from .enterprise_kinds import K

STAFF = ("institution_admin", "trainer", "assessor")
OPS = {
    "GT": lambda a, b: a > b,
    "GTE": lambda a, b: a >= b,
    "LT": lambda a, b: a < b,
    "LTE": lambda a, b: a <= b,
    "EQ": lambda a, b: a == b,
}
SCOPED = {
    "prog": "SELECT id FROM programmes WHERE id=? AND institution_id=?",
    "unit": "SELECT id FROM units WHERE id=? AND institution_id=?",
    "comp": "SELECT id FROM competencies WHERE id=? AND institution_id=?",
    "cohort": "SELECT id FROM cohorts WHERE id=? AND institution_id=?",
    "user": "SELECT id FROM users WHERE id=? AND institution_id=?",
    "student": "SELECT id FROM users WHERE id=? AND institution_id=? AND role='student'",
}
FACTOR = {"EASY": 1.5, "MEDIUM": 1.0, "HARD": 0.75}
LATE_PENALTY = 10
PUB_S, PUB_F = (
    ("DRAFT", "PUBLISHED", "ARCHIVED"),
    {"DRAFT": ("PUBLISHED",), "PUBLISHED": ("ARCHIVED", "DRAFT")},
)


def P(fields, **kw):
    return K(
        fields,
        PUB_S,
        PUB_F,
        editable=("DRAFT", "PUBLISHED"),
        public=("PUBLISHED",),
        **kw,
    )


def R(fields, **kw):
    return K(fields, **kw)


LM_ITEM = ("learning_material", "learning_activity", "practical_activity")
KINDS = {
    # ---- learning management ------------------------------------------------------------------------------------
    "course_workspace": P(
        {"programme": "prog!", "title": "text!", "description": "text"},
        key=("programme", "title"),
    ),  # LM001
    "unit_workspace": P(
        {"unit": "unit!", "course": "ref:course_workspace", "overview": "text"},
        key=("unit",),
    ),  # LM002
    "learning_material": P(
        {
            "unit": "unit!",
            "title": "text!",
            "material_type": "enum:READING|VIDEO|SLIDES|LINK|TEMPLATE!",
            "content": "text!",
            "position": "int",
        }
    ),  # LM003
    "learning_objective": R(
        {"unit": "unit!", "statement": "text!", "competency": "comp"},
        public=("ACTIVE",),
    ),  # LM004
    "learning_activity": P(
        {
            "unit": "unit!",
            "title": "text!",
            "activity_type": "enum:QUIZ|DISCUSSION|EXERCISE|CASE_STUDY|READING!",
            "instructions": "text!",
            "position": "int",
        }
    ),  # LM005
    "practical_activity": P(
        {
            "unit": "unit!",
            "title": "text!",
            "instructions": "text!",
            "company_task": "text",
            "competency": "comp",
            "estimated_hours": "num",
        }
    ),  # LM006
    "progress_item": K(
        {"student": "student!", "item": "text!"},
        ("IN_PROGRESS", "COMPLETED"),
        {"IN_PROGRESS": ("COMPLETED",)},
        key=("student", "item"),
        student_field="student",
        student_create=True,
        student_transitions=("COMPLETED",),
        editable=(),
    ),  # LM007/008
    "learning_path": P(
        {"title": "text!", "units": "textlist!"}, key=("title",)
    ),  # LM009
    "prerequisite_rule": R(
        {"unit": "unit!", "requires_unit": "unit!"},
        key=("unit", "requires_unit"),
        public=("ACTIVE",),
    ),  # LM010
    "trainer_resource": R(
        {
            "unit": "unit",
            "title": "text!",
            "resource_type": "enum:LESSON_PLAN|ANSWER_KEY|SLIDES|GUIDE!",
            "content": "text!",
        },
        staff_only=True,
    ),  # LM012
    "student_note": R(
        {"unit": "unit", "body": "text!"}, owner_private=True, student_create=True
    ),  # LM013
    "bookmark": R(
        {"owner": "user", "item": "text!", "label": "text"},
        key=("owner", "item"),
        owner_private=True,
        owner_field="owner",
        student_create=True,
    ),  # LM014
    # ---- industrial attachment ----------------------------------------------------------------------------------
    "employer": K(
        {
            "name": "text!",
            "contact_person": "text!",
            "email": "text!",
            "sector": "text",
            "address": "text",
        },
        ("REGISTERED", "VERIFIED", "SUSPENDED"),
        {
            "REGISTERED": ("VERIFIED",),
            "VERIFIED": ("SUSPENDED",),
            "SUSPENDED": ("VERIFIED",),
        },
        key=("name",),
        sod=("VERIFIED",),
        reason=("VERIFIED", "SUSPENDED"),
        staff_only=True,
        editable=("REGISTERED",),
    ),  # ATX001/002
    "supervisor": R(
        {
            "employer": "ref:employer!",
            "name": "text!",
            "email": "text!",
            "user": "user",
        },
        staff_only=True,
    ),  # ATX003
    "placement_opportunity": K(
        {
            "employer": "ref:employer!",
            "title": "text!",
            "slots": "int!",
            "tags": "textlist",
            "start_date": "date!",
            "end_date": "date!",
        },
        ("OPEN", "CLOSED"),
        {"OPEN": ("CLOSED",)},
        public=("OPEN",),
        editable=("OPEN",),
    ),  # ATX004
    "placement": K(
        {
            "student": "student!",
            "employer": "ref:employer!",
            "supervisor": "ref:supervisor",
            "opportunity": "ref:placement_opportunity",
            "start_date": "date!",
            "end_date": "date!",
            "hours_per_week": "num",
        },
        ("PROPOSED", "APPROVED", "ACTIVE", "COMPLETED", "CANCELLED"),
        {
            "PROPOSED": ("APPROVED", "CANCELLED"),
            "APPROVED": ("ACTIVE", "CANCELLED"),
            "ACTIVE": ("COMPLETED", "CANCELLED"),
        },
        sod=("APPROVED",),
        reason=("CANCELLED",),
        guarded=("COMPLETED",),
        editable=("PROPOSED",),
        student_field="student",
        student_create=True,
        student_transitions=("CANCELLED",),
    ),  # AT001 / ATX005 / ATX014
    "placement_competency": R(
        {"placement": "ref:placement!", "competency": "comp!", "task": "text"},
        key=("placement", "competency"),
        student_field="student",
    ),  # AT004
    "attendance_log": K(
        {
            "placement": "ref:placement!",
            "date": "date!",
            "hours": "num!",
            "note": "text",
        },
        ("LOGGED", "VERIFIED"),
        {"LOGGED": ("VERIFIED",)},
        key=("placement", "date"),
        student_field="student",
        student_create=True,
        supervisor_transitions=("VERIFIED",),
        editable=("LOGGED",),
    ),  # ATX006
    "logbook_entry": K(
        {
            "placement": "ref:placement!",
            "date": "date!",
            "activities": "text!",
            "learning": "text",
        },
        ("DRAFT", "SUBMITTED", "SIGNED_OFF"),
        {"DRAFT": ("SUBMITTED",), "SUBMITTED": ("SIGNED_OFF", "DRAFT")},
        key=("placement", "date"),
        student_field="student",
        student_create=True,
        student_transitions=("SUBMITTED",),
        supervisor_transitions=("SIGNED_OFF", "DRAFT"),
        editable=("DRAFT",),
    ),  # AT002
    "placement_task": K(
        {
            "placement": "ref:placement!",
            "title": "text!",
            "description": "text",
            "due_date": "date",
            "competency": "comp",
        },
        ("ASSIGNED", "SUBMITTED", "VERIFIED", "REJECTED"),
        {
            "ASSIGNED": ("SUBMITTED",),
            "SUBMITTED": ("VERIFIED", "REJECTED"),
            "REJECTED": ("SUBMITTED",),
        },
        student_field="student",
        student_transitions=("SUBMITTED",),
        supervisor_create=True,
        supervisor_transitions=("VERIFIED", "REJECTED"),
        reason=("REJECTED",),
        editable=("ASSIGNED",),
    ),  # ATX007
    "workplace_evidence": K(
        {
            "placement": "ref:placement!",
            "task": "ref:placement_task",
            "description": "text!",
            "evidence_ref": "text",
        },
        ("SUBMITTED", "VERIFIED", "REJECTED"),
        {"SUBMITTED": ("VERIFIED", "REJECTED")},
        student_field="student",
        student_create=True,
        supervisor_transitions=("VERIFIED", "REJECTED"),
        reason=("REJECTED",),
        editable=("SUBMITTED",),
    ),  # ATX008/009
    "supervisor_assessment": K(
        {"placement": "ref:placement!", "ratings": "json!", "comments": "text"},
        ("SUBMITTED",),
        {},
        student_field="student",
        supervisor_create=True,
        editable=(),
    ),  # ATX010
    "placement_incident": K(
        {
            "placement": "ref:placement!",
            "date": "date!",
            "severity": "enum:LOW|MEDIUM|HIGH!",
            "description": "text!",
        },
        ("REPORTED", "INVESTIGATING", "RESOLVED"),
        {"REPORTED": ("INVESTIGATING",), "INVESTIGATING": ("RESOLVED",)},
        student_field="student",
        student_create=True,
        supervisor_create=True,
        reason=("RESOLVED",),
        editable=("REPORTED",),
    ),  # ATX012
    "employer_feedback": K(
        {"placement": "ref:placement!", "rating": "score15!", "comments": "text!"},
        ("SUBMITTED",),
        {},
        student_field="student",
        supervisor_create=True,
        editable=(),
    ),  # ATX015
    # ---- assessment expansion / quality -------------------------------------------------------------------------
    "assessment_event": K(
        {
            "competency": "comp!",
            "assessment_type": "enum:FORMATIVE|SUMMATIVE|PRACTICAL|OBSERVATION|ORAL|PORTFOLIO|WORKPLACE|GROUP|INDIVIDUAL!",
            "title": "text!",
            "cohort": "cohort",
            "scheduled_at": "dt",
            "assessor": "user",
            "max_score": "int",
            "questions": "textlist",
            "checklist": "textlist",
            "students": "textlist",
            "student": "student",
            "placement": "ref:placement",
            "evidence_required": "int",
        },
        ("PLANNED", "COMPLETED", "CANCELLED"),
        {"PLANNED": ("COMPLETED", "CANCELLED")},
        reason=("CANCELLED",),
        editable=("PLANNED",),
    ),  # AXA001-011
    "moderation": K(
        {
            "attempt": "text!",
            "moderator": "user!",
            "outcome": "enum:AGREE|DISAGREE|ADJUST",
            "comments": "text",
        },
        ("REQUESTED", "COMPLETED"),
        {"REQUESTED": ("COMPLETED",)},
        key=("attempt",),
        editable=("REQUESTED",),
    ),  # AXA012 / QA002
    "second_review": K(
        {"attempt": "text!", "reviewer": "user!", "comments": "text"},
        ("REQUESTED", "CONFIRMED", "OVERTURNED"),
        {"REQUESTED": ("CONFIRMED", "OVERTURNED")},
        key=("attempt",),
        reason=("OVERTURNED",),
    ),  # AXA013
    "sample_item": K(
        {"batch": "text!", "sample_kind": "enum:ATTEMPT|EVIDENCE!", "subject": "text!"},
        ("SELECTED", "REVIEWED"),
        {"SELECTED": ("REVIEWED",)},
        key=("batch", "subject"),
        reason=("REVIEWED",),
        editable=(),
    ),  # AXA014 / QA003
    "appeal": K(
        {"attempt": "text!", "student": "student!", "grounds": "text!"},
        ("SUBMITTED", "UNDER_REVIEW", "UPHELD", "DISMISSED"),
        {"SUBMITTED": ("UNDER_REVIEW",), "UNDER_REVIEW": ("UPHELD", "DISMISSED")},
        sod=("UNDER_REVIEW", "UPHELD", "DISMISSED"),
        reason=("UPHELD", "DISMISSED"),
        student_field="student",
        student_create=True,
        editable=("SUBMITTED",),
    ),  # AXA015
    "evidence_checklist": R(
        {"competency": "comp!", "items": "textlist!"}, key=("competency",)
    ),  # AXA016
    "reassessment": K(
        {"student": "student!", "competency": "comp!", "reason": "text!"},
        ("REQUESTED", "APPROVED", "REJECTED"),
        {"REQUESTED": ("APPROVED", "REJECTED")},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        student_field="student",
        student_create=True,
        editable=("REQUESTED",),
    ),  # AXA018
    "quality_review": K(
        {
            "subject_kind": "enum:PROGRAMME|UNIT|ASSESSOR|COHORT!",
            "subject": "text!",
            "scope": "text!",
            "findings": "text",
            "sample_batch": "text",
        },
        ("PLANNED", "IN_PROGRESS", "COMPLETED", "CLOSED"),
        {
            "PLANNED": ("IN_PROGRESS",),
            "IN_PROGRESS": ("COMPLETED",),
            "COMPLETED": ("CLOSED",),
        },
        sod=("CLOSED",),
        editable=("PLANNED", "IN_PROGRESS"),
    ),  # QA010
    # ---- scenario engine ------------------------------------------------------------------------------------------
    "scenario_template": K(
        {
            "title": "text!",
            "description": "text!",
            "domain": "enum:ACCOUNTING|SALES|PROCUREMENT|HR|OPERATIONS|AUDIT|GENERAL!",
            "difficulty": "enum:EASY|MEDIUM|HARD!",
            "version_no": "int",
            "previous": "ref:scenario_template",
            "variables": "json",
            "stages": "json!",
            "competencies": "textlist",
            "evidence_requirements": "textlist",
            "team_mode": "bool",
        },
        ("DRAFT", "IN_REVIEW", "PUBLISHED", "RETIRED"),
        {
            "DRAFT": ("IN_REVIEW",),
            "IN_REVIEW": ("PUBLISHED", "DRAFT"),
            "PUBLISHED": ("RETIRED",),
        },
        key=("title", "version_no"),
        sod=("PUBLISHED",),
        editable=("DRAFT",),
        public=("PUBLISHED",),
        defaults={"version_no": 1},
    ),  # SC001 / SX001-006 / SX012-018
    "scenario_run": K(
        {
            "template": "ref:scenario_template!",
            "student": "student!",
            "seed": "int!",
            "team": "textlist",
        },
        ("ACTIVE", "COMPLETED", "ABANDONED"),
        {"ACTIVE": ("COMPLETED", "ABANDONED")},
        guarded=("COMPLETED",),
        student_field="student",
        student_transitions=("ABANDONED",),
        method_only=True,
        editable=(),
    ),
    "company_template": K(
        {
            "name": "text!",
            "industry": "text!",
            "departments": "textlist",
            "products": "json",
            "customers": "textlist",
        },
        ("DRAFT", "ACTIVE", "RETIRED"),
        {"DRAFT": ("ACTIVE",), "ACTIVE": ("RETIRED",)},
        key=("name",),
        editable=("DRAFT", "ACTIVE"),
        staff_only=True,
    ),  # PA009
}


class InstRegisters:
    def __init__(self, db, companies=None, competency=None):
        self.db, self.companies, self.competency = db, companies, competency

    # ---- access ---------------------------------------------------------------------------------------------------
    def _spec(self, kind):
        if kind not in KINDS:
            raise ValidationFailed(f"unknown kind {kind!r}")
        return KINDS[kind]

    def _inst(self, actor):
        return require_institution(actor)

    def _staff(self, actor):
        return actor.role in STAFF

    def _supervises(self, actor, data, kind=None):
        if actor.role != "employer_supervisor":
            return False
        pid = data.get("placement") if kind != "placement" else None
        pl = (
            data
            if kind == "placement"
            else (
                loads(
                    self.db.one("SELECT data FROM inst_records WHERE id=?", (pid,))[
                        "data"
                    ]
                )
                if pid
                else None
            )
        )
        sup = pl and pl.get("supervisor")
        if not sup:
            return False
        s = self.db.one(
            "SELECT data FROM inst_records WHERE id=? AND institution_id=?",
            (sup, actor.institution_id),
        )
        return bool(s) and loads(s["data"]).get("user") == actor.user_id

    def _can_read(self, actor, r):
        spec, d = KINDS[r["kind"]], r["data"]
        if spec.get("owner_private"):
            return r["created_by"] == actor.user_id
        if self._staff(actor) or actor.role == "qa":
            return True
        if actor.role == "student":
            sf = spec.get("student_field")
            if sf:
                return d.get(sf) == actor.user_id or actor.user_id in d.get("team", [])
            return not spec.get("staff_only") and r["status"] in spec.get("public", ())
        return self._supervises(actor, d, r["kind"])

    def _view(self, r):
        return {
            k: r[k]
            for k in (
                "id",
                "kind",
                "status",
                "version",
                "created_by",
                "created_at",
                "updated_at",
                "data",
            )
        }

    def _load(self, inst, rid, kind=None):
        r = self.db.one(
            "SELECT * FROM inst_records WHERE id=? AND institution_id=?", (rid, inst)
        )
        if not r or (kind and r["kind"] != kind):
            raise NotFound("record")
        r["data"] = loads(r["data"])
        return r

    def _visible(self, actor, rid, kind=None):
        r = self._load(self._inst(actor), rid, kind)
        if not self._can_read(actor, r):
            raise NotFound("record")
        return r

    # ---- validation -------------------------------------------------------------------------------------------------
    def _coerce(self, inst, name, spec, v):
        req, t = spec.endswith("!"), spec.rstrip("!")
        if t in SCOPED or t.startswith("ref:"):
            if v is None or v == "":
                if req:
                    raise ValidationFailed(f"{name} is required")
                return None
            if not isinstance(v, str):
                raise ValidationFailed(f"{name}: must be an id")
            q = (
                SCOPED.get(t)
                or "SELECT id FROM inst_records WHERE id=? AND institution_id=? AND kind='"
                + t[4:]
                + "'"
            )
            if not self.db.one(q, (v, inst)):
                raise NotFound(name)
            return v
        return EnterpriseService._coerce(self, None, inst, name, spec, v)

    def _clean(self, inst, spec, data):
        unknown = set(data) - set(spec["fields"])
        if unknown:
            raise ValidationFailed("unknown field(s): " + ", ".join(sorted(unknown)))
        out = {}
        for name, fs in spec["fields"].items():
            v = self._coerce(inst, name, fs, data.get(name, spec["defaults"].get(name)))
            if v is not None:
                out[name] = v
        return out

    def _ref(self, spec, d):
        return "|".join(str(d.get(k)) for k in spec["key"]) if spec["key"] else None

    def _save(self, actor, r, data, status, reason, action):
        spec = KINDS[r["kind"]]
        ref = self._ref(spec, data)
        if (
            ref is not None
            and ref != r["ref"]
            and self.db.one(
                "SELECT id FROM inst_records WHERE institution_id=? AND kind=? AND ref=? AND id<>?",
                (r["institution_id"], r["kind"], ref, r["id"]),
            )
        ):
            raise Conflict(f"{r['kind']} already exists for this key")
        v, ts = r["version"] + 1, now()
        self.db.run(
            "UPDATE inst_records SET data=?,status=?,version=?,updated_at=?,ref=? WHERE id=?",
            (dumps(data), status, v, ts, ref, r["id"]),
        )
        self.db.insert(
            "inst_revisions",
            record_id=r["id"],
            version=v,
            data=dumps(data),
            status=status,
            changed_by=actor.user_id,
            reason=reason,
            changed_at=ts,
        )
        record(
            self.db,
            actor,
            action,
            "inst_record",
            r["id"],
            {"kind": r["kind"], "status": status, "version": v},
        )
        r.update(data=data, status=status, version=v, ref=ref)

    # ---- CRUD ----------------------------------------------------------------------------------------------------------
    def create(self, actor, kind, data, _internal=False):
        inst, spec = self._inst(actor), self._spec(kind)
        if spec.get("method_only") and not _internal:
            raise Forbidden(
                f"{kind} records are created through their dedicated operation"
            )
        data = dict(data or {})
        sf = spec.get("student_field")
        if actor.role == "student" and sf in spec["fields"]:
            data.setdefault(sf, actor.user_id)
        if spec.get("owner_field"):
            data[spec["owner_field"]] = actor.user_id
        clean = self._clean(inst, spec, data)
        if not _internal:
            self._may_create(actor, spec, clean)
        for h, args in (
            (getattr(self, "_v_" + kind, None), (actor, inst, clean, None)),
        ):
            if h:
                h(*args)
        dfn = getattr(self, "_d_" + kind, None)
        if dfn:
            clean.update(dfn(inst, clean))
        if (
            actor.role == "student"
            and sf
            and not _internal
            and clean.get(sf) != actor.user_id
        ):
            raise NotFound("record")
        ref, ts = self._ref(spec, clean), now()
        with self.db.tx():
            if ref is not None and self.db.one(
                "SELECT id FROM inst_records WHERE institution_id=? AND kind=? AND ref=?",
                (inst, kind, ref),
            ):
                raise Conflict(f"{kind} already exists for this key")
            rid = self.db.insert(
                "inst_records",
                institution_id=inst,
                kind=kind,
                ref=ref,
                data=dumps(clean),
                status=spec["initial"],
                version=1,
                created_by=actor.user_id,
                created_at=ts,
                updated_at=ts,
            )
            self.db.insert(
                "inst_revisions",
                record_id=rid,
                version=1,
                data=dumps(clean),
                status=spec["initial"],
                changed_by=actor.user_id,
                reason="created",
                changed_at=ts,
            )
            record(self.db, actor, f"{kind}.create", "inst_record", rid, {"kind": kind})
        return rid

    def _may_create(self, actor, spec, clean):
        if self._staff(actor):
            return
        if actor.role == "student" and spec.get("student_create"):
            return
        if (
            actor.role == "employer_supervisor"
            and spec.get("supervisor_create")
            and self._supervises(actor, clean)
        ):
            return
        raise Forbidden("not permitted to create this record")

    def get(self, actor, rid):
        r = self._load(self._inst(actor), rid)
        if not self._can_read(actor, r):
            raise NotFound("record")
        return self._view(r)

    def list(self, actor, kind, status=None, where=None):
        inst = self._inst(actor)
        self._spec(kind)
        out = []
        for r in self.db.all(
            "SELECT * FROM inst_records WHERE institution_id=? AND kind=?"
            + (" AND status=?" if status else "")
            + " ORDER BY created_at,id",
            (inst, kind) + ((status,) if status else ()),
        ):
            r["data"] = loads(r["data"])
            if self._can_read(actor, r) and all(
                r["data"].get(k) == v for k, v in (where or {}).items()
            ):
                out.append(self._view(r))
        return out

    def update(self, actor, rid, changes, reason=""):
        inst = self._inst(actor)
        r = self._visible(actor, rid)
        spec = KINDS[r["kind"]]
        own = (
            actor.role == "student"
            and spec.get("student_create")
            and (r["created_by"] == actor.user_id)
        )
        own = own or actor.user_id in (
            r["data"].get("moderator"),
            r["data"].get("reviewer"),
        )
        if not (self._staff(actor) or own):
            raise Forbidden("not permitted to edit this record")
        if r["status"] not in spec["editable"]:
            raise Conflict(f"{r['kind']} cannot be edited while {r['status']}")
        if not isinstance(changes, dict) or not changes:
            raise ValidationFailed("changes required")
        fields = {k: v for k, v in r["data"].items() if k in spec["fields"]}
        fields.update(changes)
        clean = self._clean(
            inst, spec, {k: v for k, v in fields.items() if v is not None}
        )
        h = getattr(self, "_v_" + r["kind"], None)
        if h:
            h(actor, inst, clean, r)
        dfn = getattr(self, "_d_" + r["kind"], None)
        if dfn:
            clean.update(dfn(inst, clean))
        clean.update(
            {
                k: x
                for k, x in r["data"].items()
                if k not in spec["fields"] and k not in clean
            }
        )
        with self.db.tx():
            self._save(
                actor, r, clean, r["status"], reason or "edited", f"{r['kind']}.update"
            )
        return self._view(r)

    def transition(self, actor, rid, to, reason=None, _internal=False):
        inst = self._inst(actor)
        r = self._visible(actor, rid)
        spec = KINDS[r["kind"]]
        if not (self._staff(actor) or _internal):
            ok = (
                actor.user_id in (r["data"].get("moderator"), r["data"].get("reviewer"))
                or (
                    actor.role == "student"
                    and to in spec.get("student_transitions", ())
                )
                or (
                    actor.role == "employer_supervisor"
                    and to in spec.get("supervisor_transitions", ())
                )
            )
            if not ok:
                raise Forbidden("not permitted to make this change")
            if (
                actor.role == "student"
                and r["kind"] == "placement"
                and r["status"] != "PROPOSED"
            ):
                raise Forbidden(
                    "a student can withdraw a placement only while it is still proposed; ask staff to cancel it now"
                )
        if to not in spec["flow"].get(r["status"], ()):
            raise Conflict(f"{r['kind']} cannot move {r['status']} -> {to}")
        if to in spec["guarded"] and not _internal:
            raise Forbidden(f"{to} is set through its dedicated operation")
        if to in spec["reason"] and not (isinstance(reason, str) and reason.strip()):
            raise ValidationFailed(f"a reason is required for {to}")
        if (
            to in spec["sod"]
            and not _internal
            and (actor.kind != "human" or actor.user_id == r["created_by"])
        ):
            raise Forbidden("segregation of duties: a different person must decide")
        data = dict(r["data"])
        with self.db.tx():
            t = getattr(self, "_t_" + r["kind"], None)
            if t:
                extra = t(actor, inst, r, to, reason)
                if extra:
                    data.update(extra)
            if reason and to in spec["reason"]:
                data["reason_" + to.lower()] = reason.strip()
            self._save(actor, r, data, to, reason, f"{r['kind']}.{to.lower()}")
        return self._view(r)

    def history(self, actor, rid):
        r = self._visible(actor, rid)
        return self.db.all(
            "SELECT version,status,changed_by,reason,changed_at,data FROM inst_revisions WHERE record_id=? ORDER BY version",
            (r["id"],),
        )

    def _one(self, inst, kind, ref):
        r = self.db.one(
            "SELECT * FROM inst_records WHERE institution_id=? AND kind=? AND ref=?",
            (inst, kind, ref),
        )
        if r:
            r["data"] = loads(r["data"])
        return r

    # ---- hooks -----------------------------------------------------------------------------------------------------------
    def _v_progress_item(self, actor, inst, d, cur):
        it = self.db.one(
            "SELECT kind,status,data FROM inst_records WHERE id=? AND institution_id=?",
            (d["item"], inst),
        )
        if not it or it["kind"] not in LM_ITEM or it["status"] != "PUBLISHED":
            raise NotFound("learning item")

    def _d_progress_item(self, inst, d):
        return {
            "unit": loads(
                self.db.one("SELECT data FROM inst_records WHERE id=?", (d["item"],))[
                    "data"
                ]
            )["unit"]
        }

    def _v_prerequisite_rule(self, actor, inst, d, cur):
        if d["unit"] == d["requires_unit"]:
            raise ValidationFailed("a unit cannot require itself")
        seen, todo = set(), [d["requires_unit"]]
        while todo:
            u = todo.pop()
            if u == d["unit"]:
                raise ValidationFailed("prerequisite cycle")
            if u not in seen:
                seen.add(u)
                todo += [
                    r["data"]["requires_unit"]
                    for r in self.list(
                        actor, "prerequisite_rule", "ACTIVE", {"unit": u}
                    )
                ]

    def _v_learning_path(self, actor, inst, d, cur):
        for u in d["units"]:
            if not self.db.one(
                "SELECT 1 FROM units WHERE id=? AND institution_id=?", (u, inst)
            ):
                raise NotFound("unit in path")

    def _v_supervisor(self, actor, inst, d, cur):
        if self._load(inst, d["employer"])["status"] != "VERIFIED":
            raise Conflict("employer must be VERIFIED first")

    def _v_placement_opportunity(self, actor, inst, d, cur):
        if self._load(inst, d["employer"])["status"] != "VERIFIED":
            raise Conflict("employer must be VERIFIED first")
        if d["slots"] < 1 or d["end_date"] < d["start_date"]:
            raise ValidationFailed("slots >= 1 and end_date >= start_date required")

    def _v_placement(self, actor, inst, d, cur):
        if d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date cannot precede start_date")
        if not cur:
            if self._load(inst, d["employer"])["status"] != "VERIFIED":
                raise Conflict("employer must be VERIFIED first")
            if (
                d.get("supervisor")
                and self._load(inst, d["supervisor"])["data"]["employer"]
                != d["employer"]
            ):
                raise ValidationFailed("supervisor belongs to a different employer")
            live = [
                p
                for p in self.list(
                    self._sys(actor), "placement", None, {"student": d["student"]}
                )
                if p["status"] in ("PROPOSED", "APPROVED", "ACTIVE")
            ]
            if any(
                p["data"]["start_date"] <= d["end_date"]
                and d["start_date"] <= p["data"]["end_date"]
                for p in live
            ):
                raise Conflict(
                    "student already has a placement overlapping these dates"
                )
            if d.get("opportunity"):
                o = self._load(inst, d["opportunity"])
                taken = len(
                    [
                        p
                        for p in self.list(
                            self._sys(actor),
                            "placement",
                            None,
                            {"opportunity": o["id"]},
                        )
                        if p["status"] != "CANCELLED"
                    ]
                )
                if o["status"] != "OPEN" or taken >= o["data"]["slots"]:
                    raise Conflict("opportunity is closed or full")

    def _sys(self, actor):
        """Read-through actor for internal cross-record checks (a student must not be blocked from seeing others' placements here)."""
        return type(
            "Sys",
            (),
            {
                "role": "institution_admin",
                "institution_id": actor.institution_id,
                "user_id": actor.user_id,
                "kind": "system",
                "limited": None,
                "grants": frozenset(),
                "denies": frozenset(),
            },
        )()

    def _d_from_placement(self, inst, d):
        return {
            "student": self._load(inst, d["placement"], "placement")["data"]["student"]
        }

    _d_placement_competency = _d_attendance_log = _d_logbook_entry = (
        _d_placement_task
    ) = _d_workplace_evidence = _d_from_placement
    _d_placement_incident = _d_employer_feedback = _d_from_placement

    def _live_placement(self, inst, d):
        if self._load(inst, d["placement"], "placement")["status"] != "ACTIVE":
            raise Conflict("placement is not ACTIVE")

    def _v_attendance_log(self, actor, inst, d, cur):
        self._live_placement(inst, d)
        if d["hours"] <= 0 or d["hours"] > 24:
            raise ValidationFailed("hours must be between 0 and 24")

    def _v_logbook_entry(self, actor, inst, d, cur):
        if not cur:
            self._live_placement(inst, d)

    _v_workplace_evidence = _v_placement_incident = _v_logbook_entry

    def _v_supervisor_assessment(self, actor, inst, d, cur):
        rs = d["ratings"]
        if (
            not isinstance(rs, list)
            or not rs
            or not all(
                isinstance(x, dict)
                and x.get("criterion")
                and isinstance(x.get("rating"), int)
                and not isinstance(x["rating"], bool)
                and 1 <= x["rating"] <= 5
                for x in rs
            )
        ):
            raise ValidationFailed("ratings must be a list of {criterion, rating 1-5}")

    def _d_supervisor_assessment(self, inst, d):
        return {
            **self._d_from_placement(inst, d),
            "average": round(
                sum(x["rating"] for x in d["ratings"]) / len(d["ratings"]), 2
            ),
        }

    def _v_assessment_event(self, actor, inst, d, cur):
        t = d["assessment_type"]
        need = {
            "ORAL": "questions",
            "OBSERVATION": "checklist",
            "PORTFOLIO": "evidence_required",
            "WORKPLACE": "placement",
        }
        if t in need and not d.get(need[t]):
            raise ValidationFailed(f"{t} assessments need {need[t]}")
        if t == "GROUP" and len(d.get("students", [])) < 2:
            raise ValidationFailed("GROUP assessments need at least two students")
        if t == "INDIVIDUAL" and d.get("students"):
            raise ValidationFailed("INDIVIDUAL assessments take no student list")
        for s in d.get("students", []):
            if not self.db.one(
                "SELECT 1 FROM users WHERE id=? AND institution_id=? AND role='student'",
                (s, inst),
            ):
                raise NotFound("student")
        if d.get("assessor"):
            if (
                self.db.one("SELECT role FROM users WHERE id=?", (d["assessor"],))[
                    "role"
                ]
                not in STAFF
            ):
                raise ValidationFailed("assessor must be staff")
            if d.get("scheduled_at"):
                for o in self.list(
                    self._sys(actor),
                    "assessment_event",
                    "PLANNED",
                    {"assessor": d["assessor"], "scheduled_at": d["scheduled_at"]},
                ):
                    if not cur or o["id"] != cur["id"]:
                        raise Conflict(
                            "assessor already has an assessment at that time"
                        )

    def _d_assessment_event(self, inst, d):
        return {"counts_towards_result": d["assessment_type"] != "FORMATIVE"}

    def _attempt(self, inst, attempt_id):
        a = self.db.one(
            "SELECT a.*,d.assessor_id,d.outcome FROM assessment_attempts a JOIN assessment_decisions d ON d.attempt_id=a.id"
            " WHERE a.id=? AND a.institution_id=?",
            (attempt_id, inst),
        )
        if not a:
            raise NotFound("decided attempt")
        return a

    def _t_assessment_event(self, actor, inst, r, to, reason):
        """Completing a counting assessment needs real outcomes: a decided attempt per candidate (portfolio: enough evidence; workplace: the placement's student)."""
        d = r["data"]
        if to != "COMPLETED" or not d.get("counts_towards_result"):
            return
        who = list(d.get("students") or ([d["student"]] if d.get("student") else []))
        if not who and d.get("placement"):
            who = [self._load(inst, d["placement"])["data"]["student"]]
        if not who:
            raise Conflict(
                "name the candidate(s) (student / students) before completing a counting assessment"
            )
        for st in who:
            if (
                d["assessment_type"] == "PORTFOLIO"
                and self.db.one(
                    "SELECT COUNT(*) n FROM evidence WHERE institution_id=? AND student_id=? AND competency_id=?",
                    (inst, st, d["competency"]),
                )["n"]
                < d["evidence_required"]
            ):
                raise Conflict(
                    f"portfolio needs {d['evidence_required']} evidence item(s) for the competency"
                )
            if not self.db.one(
                "SELECT 1 FROM assessment_attempts a JOIN assessment_decisions x ON x.attempt_id=a.id WHERE a.institution_id=? AND a.student_id=? AND a.competency_id=?",
                (inst, st, d["competency"]),
            ):
                raise Conflict("no decided attempt exists yet for every candidate")

    def decision_trail(self, actor, attempt_id):
        """AXA017: one timeline for a decision - submission, decision, moderation, second review, appeal and any extra attempt granted."""
        inst = self._inst(actor)
        a = self.db.one(
            "SELECT a.*,d.outcome,d.assessor_id,d.decided_at FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.id=? AND a.institution_id=?",
            (attempt_id, inst),
        )
        if not a or (actor.role == "student" and a["student_id"] != actor.user_id):
            raise NotFound("attempt")
        ev = [
            {
                "at": a["submitted_at"],
                "event": "submitted",
                "attempt_no": a["attempt_no"],
            }
        ]
        if a["decided_at"]:
            ev.append(
                {
                    "at": a["decided_at"],
                    "event": "decided",
                    "outcome": a["outcome"],
                    "by": a["assessor_id"],
                }
            )
        if self._staff(actor) or actor.role == "qa" or actor.role == "student":
            for kind in ("moderation", "second_review", "appeal"):
                for x in self.list(
                    self._sys(actor), kind, None, {"attempt": attempt_id}
                ):
                    if kind != "appeal" and actor.role == "student":
                        continue
                    for h in self.history(self._sys(actor), x["id"]):
                        ev.append(
                            {
                                "at": h["changed_at"],
                                "event": f"{kind}:{h['status']}",
                                "by": h["changed_by"],
                            }
                        )
        return sorted(ev, key=lambda e: e["at"])

    def _v_moderation(self, actor, inst, d, cur):
        a = self._attempt(inst, d["attempt"])
        if d["moderator"] == a["assessor_id"]:
            raise Conflict("the moderator cannot be the original assessor")
        if self.db.one("SELECT role FROM users WHERE id=?", (d["moderator"],))[
            "role"
        ] not in ("assessor", "qa", "institution_admin"):
            raise ValidationFailed("moderator must be an assessor, QA or admin")

    def _t_moderation(self, actor, inst, r, to, reason):
        if to == "COMPLETED" and not r["data"].get("outcome"):
            raise Conflict("record the moderation outcome first")
        if actor.user_id != r["data"]["moderator"]:
            raise Forbidden("only the assigned moderator can complete it")

    def _v_second_review(self, actor, inst, d, cur):
        if d["reviewer"] == self._attempt(inst, d["attempt"])["assessor_id"]:
            raise Conflict("the second assessor must differ from the first")

    def _t_second_review(self, actor, inst, r, to, reason):
        if actor.user_id != r["data"]["reviewer"]:
            raise Forbidden("only the assigned reviewer can decide")

    def _v_appeal(self, actor, inst, d, cur):
        a = self._attempt(inst, d["attempt"])
        if a["student_id"] != d["student"]:
            raise ValidationFailed("attempt belongs to a different student")

    def _t_appeal(self, actor, inst, r, to, reason):
        if (
            to != "SUBMITTED"
            and actor.user_id
            == self._attempt(inst, r["data"]["attempt"])["assessor_id"]
        ):
            raise Forbidden("the original assessor cannot review the appeal")
        if (
            to == "UPHELD"
        ):  # an upheld appeal grants an extra attempt (AssessmentService.submit counts APPROVED reassessments)
            a = self._attempt(inst, r["data"]["attempt"])
            rid = self.create(
                actor,
                "reassessment",
                {
                    "student": a["student_id"],
                    "competency": a["competency_id"],
                    "reason": "appeal upheld: " + (reason or ""),
                },
                _internal=True,
            )
            self.transition(actor, rid, "APPROVED", _internal=True)
            return {"granted_reassessment": rid}

    def _v_reassessment(self, actor, inst, d, cur):
        if not self.db.one(
            "SELECT 1 FROM assessment_attempts WHERE institution_id=? AND student_id=? AND competency_id=?",
            (inst, d["student"], d["competency"]),
        ):
            raise Conflict("no prior attempt to reassess")

    def _v_company_template(self, actor, inst, d, cur):
        for p in d.get("products") or []:
            if not (
                isinstance(p, dict)
                and p.get("sku")
                and p.get("name")
                and isinstance(p.get("price_minor"), int)
            ):
                raise ValidationFailed(
                    "each product needs sku, name and integer price_minor"
                )

    # ---- batch 23 wiring ---------------------------------------------------------------------------------------------------
    def _t_progress_item(self, actor, inst, r, to, reason):
        it = self._load(inst, r["data"]["item"])
        if (
            to == "COMPLETED"
            and it["kind"] == "practical_activity"
            and it["data"].get("competency")
        ):
            if not self.db.one(
                "SELECT 1 FROM evidence WHERE institution_id=? AND student_id=? AND competency_id=?",
                (inst, r["data"]["student"], it["data"]["competency"]),
            ):
                raise Conflict(
                    "submit evidence for the activity's competency before completing it"
                )

    def _t_placement(self, actor, inst, r, to, reason):
        """Completion needs: supervisor assessment, no open incidents, every mapped competency covered by a VERIFIED task, and a signed-off logbook."""
        if to != "COMPLETED":
            return
        s, w = self._sys(actor), {"placement": r["id"]}
        if not self.list(s, "supervisor_assessment", None, w):
            raise Conflict("a supervisor assessment is required before completion")
        if [
            i
            for i in self.list(s, "placement_incident", None, w)
            if i["status"] != "RESOLVED"
        ]:
            raise Conflict("resolve open incidents before completing the placement")
        covered = {
            t["data"].get("competency")
            for t in self.list(s, "placement_task", "VERIFIED", w)
        }
        missing = [
            c["data"]["competency"]
            for c in self.list(s, "placement_competency", None, w)
            if c["data"]["competency"] not in covered
        ]
        if missing:
            raise Conflict(
                f"{len(missing)} mapped competenc{'y' if len(missing) == 1 else 'ies'} have no verified workplace task"
            )
        lb = self.list(s, "logbook_entry", None, w)
        if not [x for x in lb if x["status"] == "SIGNED_OFF"] or [
            x for x in lb if x["status"] == "SUBMITTED"
        ]:
            raise Conflict(
                "the logbook needs at least one signed-off entry and none awaiting sign-off"
            )

    def _v_placement_task(self, actor, inst, d, cur):
        self._v_logbook_entry(actor, inst, d, cur)
        if d.get("competency") and not self.list(
            self._sys(actor),
            "placement_competency",
            None,
            {"placement": d["placement"], "competency": d["competency"]},
        ):
            raise Conflict("competency is not mapped to this placement")

    def _t_workplace_evidence(self, actor, inst, r, to, reason):
        if (
            to == "VERIFIED"
            and r["data"].get("task")
            and self._load(inst, r["data"]["task"])["status"] != "VERIFIED"
        ):
            raise Conflict("verify the linked task first")

    def promote_workplace_evidence(self, actor, record_id, competency_id):
        """ATX008/AT004: a student turns a supervisor-VERIFIED workplace record into hash-chained competency evidence."""
        r = self._visible(actor, record_id, "workplace_evidence")
        if actor.user_id != r["data"]["student"]:
            raise Forbidden("only the student owns this evidence")
        if r["status"] != "VERIFIED":
            raise Conflict("the supervisor must verify the record first")
        pl = self._load(self._inst(actor), r["data"]["placement"])
        if not self.list(
            self._sys(actor),
            "placement_competency",
            None,
            {"placement": pl["id"], "competency": competency_id},
        ):
            raise Conflict("competency is not mapped to this placement")
        return self.competency.capture_evidence(
            actor,
            competency_id,
            "Workplace: " + r["data"]["description"][:120],
            dumps(r["data"]),
            "WORKPLACE",
            f"inst:{record_id}:v{r['version']}",
        )

    def employer_rating(self, actor, employer_id):
        """ATX015: average of employer feedback across the employer's placements."""
        inst = self._inst(actor)
        if not self._staff(actor) and actor.role != "qa":
            raise Forbidden("staff only")
        s = self._sys(actor)
        pls = {
            p["id"] for p in self.list(s, "placement", None, {"employer": employer_id})
        }
        fb = [
            f["data"]["rating"]
            for f in self.list(s, "employer_feedback")
            if f["data"]["placement"] in pls
        ]
        return {
            "feedback": len(fb),
            "average": round(sum(fb) / len(fb), 2) if fb else None,
        }

    def _t_quality_review(self, actor, inst, r, to, reason):
        b = r["data"].get("sample_batch")
        if (
            to in ("COMPLETED", "CLOSED")
            and b
            and [x for x in self.list(actor, "sample_item", "SELECTED", {"batch": b})]
        ):
            raise Conflict(f"sample batch {b} still has items awaiting review")

    def unit_pack(self, actor, unit_id):
        """LM002/LM012: everything for a unit; trainer resources are staff-only, drafts hidden from students."""
        self._inst(actor)
        k = lambda kind: [
            {
                "id": x["id"],
                "title": x["data"].get("title") or x["data"].get("statement"),
                "status": x["status"],
            }
            for x in self.list(actor, kind, None, {"unit": unit_id})
        ]
        out = {
            "workspace": self.list(actor, "unit_workspace", None, {"unit": unit_id}),
            "objectives": k("learning_objective"),
            "materials": k("learning_material"),
            "activities": k("learning_activity"),
            "practicals": k("practical_activity"),
            "prerequisites": [
                x["data"]["requires_unit"]
                for x in self.list(
                    actor, "prerequisite_rule", "ACTIVE", {"unit": unit_id}
                )
            ],
        }
        if self._staff(actor):
            out["trainer_resources"] = k("trainer_resource")
        return out

    def course_overview(self, actor, course_id, student_id=None):
        """LM001: units of a course with progress for one student."""
        self._inst(actor)
        c = self._visible(actor, course_id, "course_workspace")
        units = [
            x["data"]["unit"]
            for x in self.list(actor, "unit_workspace", None, {"course": course_id})
        ]
        sid = actor.user_id if actor.role == "student" else student_id
        rows = [
            {
                "unit": u,
                "progress": self.learning_progress(actor, sid, u) if sid else None,
            }
            for u in units
        ]
        done = [x for x in rows if x["progress"] and x["progress"]["pct"] == 100]
        return {
            "course": c["data"]["title"],
            "units": rows,
            "units_completed": len(done),
        }

    def _own_unit(self, inst, unit_id):
        if not self.db.one(
            "SELECT 1 x FROM units WHERE id=? AND institution_id=?", (unit_id, inst)
        ):
            raise NotFound("unit")

    def objective_coverage(self, actor, unit_id):
        """LM004: objectives with no competency link, and competencies of the unit no objective points at."""
        inst = self._inst(actor)
        self._own_unit(inst, unit_id)
        obj = self.list(actor, "learning_objective", "ACTIVE", {"unit": unit_id})
        linked = {o["data"].get("competency") for o in obj} - {None}
        comps = {
            c["id"]
            for c in self.db.all(
                "SELECT id FROM competencies WHERE institution_id=? AND unit_id=?",
                (inst, unit_id),
            )
        }
        return {
            "unlinked_objectives": [
                o["id"] for o in obj if not o["data"].get("competency")
            ],
            "competencies_without_objective": sorted(comps - linked),
        }

    # ---- learning methods ---------------------------------------------------------------------------------------------
    def _self_or_staff(self, actor, student_id):
        if actor.role == "student" and student_id != actor.user_id:
            raise NotFound("student")

    def _unit_items(self, actor, unit_id):
        s = self._sys(actor)
        return [
            r["id"]
            for k in LM_ITEM
            for r in self.list(s, k, "PUBLISHED", {"unit": unit_id})
        ]

    def learning_progress(self, actor, student_id, unit_id):
        """LM007/LM008: share of a unit's published items the student has completed."""
        self._own_unit(self._inst(actor), unit_id)
        self._self_or_staff(actor, student_id)
        items = self._unit_items(actor, unit_id)
        done = {
            r["data"]["item"]
            for r in self.list(
                self._sys(actor), "progress_item", "COMPLETED", {"student": student_id}
            )
            if r["data"]["item"] in items
        }
        return {
            "unit": unit_id,
            "items": len(items),
            "completed": len(done),
            "pct": round(100 * len(done) / len(items), 1) if items else None,
            "remaining": [i for i in items if i not in done],
        }

    def can_start_unit(self, actor, student_id, unit_id):
        """LM010: every required unit must be fully completed (units with no published items count as complete)."""
        s = self._sys(actor)
        missing = [
            r["data"]["requires_unit"]
            for r in self.list(s, "prerequisite_rule", "ACTIVE", {"unit": unit_id})
            if (
                self.learning_progress(actor, student_id, r["data"]["requires_unit"])[
                    "pct"
                ]
                or 100
            )
            < 100
        ]
        return {"allowed": not missing, "missing_units": missing}

    def recommend_next(self, actor, student_id):
        """LM011: next incomplete unit(s) whose prerequisites are met, following learning paths first."""
        self._inst(actor)
        self._self_or_staff(actor, student_id)
        s, out, seen = self._sys(actor), [], set()
        order = [
            (p["data"]["title"], u)
            for p in self.list(s, "learning_path", "PUBLISHED")
            for u in p["data"]["units"]
        ]
        order += [
            (None, r["data"]["unit"])
            for r in self.list(s, "unit_workspace", "PUBLISHED")
        ]
        for path, u in order:
            if u in seen:
                continue
            seen.add(u)
            prog = self.learning_progress(actor, student_id, u)
            if (
                prog["items"]
                and prog["pct"] < 100
                and self.can_start_unit(actor, student_id, u)["allowed"]
            ):
                out.append(
                    {
                        "unit": u,
                        "path": path,
                        "pct": prog["pct"],
                        "next_item": prog["remaining"][0],
                    }
                )
        return out

    def search_learning(self, actor, q):
        """LM015: case-insensitive search over the learning content the caller may see."""
        if not isinstance(q, str) or len(q.strip()) < 2:
            raise ValidationFailed("query must be at least 2 characters")
        q, out = q.strip().lower(), []
        for k in (*LM_ITEM, "learning_objective"):
            for r in self.list(actor, k):
                d = r["data"]
                if (
                    q
                    in " ".join(
                        str(d.get(f, ""))
                        for f in (
                            "title",
                            "content",
                            "instructions",
                            "statement",
                            "company_task",
                        )
                    ).lower()
                ):
                    out.append(
                        {
                            "id": r["id"],
                            "kind": k,
                            "title": d.get("title") or d.get("statement"),
                            "unit": d["unit"],
                        }
                    )
        return out

    # ---- attachment methods -------------------------------------------------------------------------------------------
    def extend_placement(self, actor, placement_id, new_end_date, reason):
        """ATX013: push an APPROVED/ACTIVE placement's end date out (never in); the change is a new revision with the reason."""
        inst = self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        r = self._load(inst, placement_id, "placement")
        nd = EnterpriseService._coerce(
            self, None, inst, "new_end_date", "date!", new_end_date
        )
        if r["status"] not in ("APPROVED", "ACTIVE"):
            raise Conflict("only APPROVED or ACTIVE placements can be extended")
        if nd <= r["data"]["end_date"] or not (
            isinstance(reason, str) and reason.strip()
        ):
            raise ValidationFailed(
                "new end date must be later than the current one and a reason is required"
            )
        with self.db.tx():
            self._save(
                actor,
                r,
                {
                    **r["data"],
                    "end_date": nd,
                    "extensions": r["data"].get("extensions", [])
                    + [
                        {
                            "from": r["data"]["end_date"],
                            "to": nd,
                            "reason": reason.strip(),
                        }
                    ],
                },
                r["status"],
                "extended: " + reason.strip(),
                "placement.extend",
            )

    def suggest_placements(self, actor, student_id, interests):
        """ATX004: OPEN opportunities with free slots, ranked by overlap with the student's interests."""
        self._inst(actor)
        self._self_or_staff(actor, student_id)
        want, s, out = {i.strip().lower() for i in interests}, self._sys(actor), []
        for o in self.list(s, "placement_opportunity", "OPEN"):
            taken = len(
                [
                    p
                    for p in self.list(s, "placement", None, {"opportunity": o["id"]})
                    if p["status"] != "CANCELLED"
                ]
            )
            if taken < o["data"]["slots"]:
                tags = {t.lower() for t in o["data"].get("tags", [])}
                out.append(
                    {
                        "opportunity": o["id"],
                        "title": o["data"]["title"],
                        "match": len(want & tags),
                        "free_slots": o["data"]["slots"] - taken,
                        "employer": o["data"]["employer"],
                        "start_date": o["data"]["start_date"],
                        "end_date": o["data"]["end_date"],
                    }
                )
        emp_of = {
            o["id"]: o["data"]["employer"]
            for o in self.list(s, "placement_opportunity")
        }
        for x in out:
            x["employer_rating"] = self.employer_rating(s, emp_of[x["opportunity"]])[
                "average"
            ]
        return sorted(
            out, key=lambda x: (-x["match"], -(x["employer_rating"] or 0), x["title"])
        )

    def placement_monitoring(self, actor, placement_id, today=None):
        """ATX011: hours, logbook, tasks, evidence and incidents at a glance."""
        p = self._visible(actor, placement_id, "placement")
        s = self._sys(actor)
        w = {"placement": placement_id}
        att = self.list(s, "attendance_log", None, w)
        lb = self.list(s, "logbook_entry", None, w)
        t = dt.date.fromisoformat(today) if today else dt.date.today()
        last = max((a["data"]["date"] for a in att), default=None)
        return {
            "status": p["status"],
            "hours_logged": sum(a["data"]["hours"] for a in att),
            "hours_verified": sum(
                a["data"]["hours"] for a in att if a["status"] == "VERIFIED"
            ),
            "logbook_signed_off": sum(1 for x in lb if x["status"] == "SIGNED_OFF"),
            "logbook_entries": len(lb),
            "tasks_verified": len(self.list(s, "placement_task", "VERIFIED", w)),
            "tasks_open": len(self.list(s, "placement_task", "ASSIGNED", w)),
            "evidence_verified": len(self.list(s, "workplace_evidence", "VERIFIED", w)),
            "open_incidents": len(
                [
                    i
                    for i in self.list(s, "placement_incident", None, w)
                    if i["status"] != "RESOLVED"
                ]
            ),
            "days_since_last_attendance": (t - dt.date.fromisoformat(last)).days
            if last
            else None,
        }

    def complete_placement(self, actor, placement_id):
        if not self._staff(actor):
            raise Forbidden("staff only")
        return self.transition(actor, placement_id, "COMPLETED", _internal=True)

    # ---- assessment / quality methods -----------------------------------------------------------------------------------
    def allocate_assessor(self, actor, event_id, assessor_id, max_open=10):
        """AXA011: assign an assessor if they are staff, not overloaded and free at that time."""
        inst = self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        e = self._load(inst, event_id, "assessment_event")
        u = self.db.one(
            "SELECT role FROM users WHERE id=? AND institution_id=?",
            (assessor_id, inst),
        )
        if not u or u["role"] not in ("assessor", "trainer", "institution_admin"):
            raise ValidationFailed("assessor must be a staff member")
        if (
            len(
                self.list(
                    actor, "assessment_event", "PLANNED", {"assessor": assessor_id}
                )
            )
            >= max_open
        ):
            raise Conflict("assessor already has the maximum open assessments")
        self.update(actor, event_id, {"assessor": assessor_id}, "assessor allocated")

    def draw_sample(self, actor, sample_kind, pct, seed, batch):
        """AXA014 / QA003: reproducible random sample of decided attempts or evidence not sampled before."""
        inst = self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        if (
            isinstance(pct, bool)
            or not isinstance(pct, (int, float))
            or not 0 < pct <= 100
        ):
            raise ValidationFailed("pct must be in (0, 100]")
        if sample_kind == "ATTEMPT":
            pool = [
                r["id"]
                for r in self.db.all(
                    "SELECT a.id FROM assessment_attempts a JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.institution_id=? ORDER BY a.id",
                    (inst,),
                )
            ]
        elif sample_kind == "EVIDENCE":
            pool = [
                r["id"]
                for r in self.db.all(
                    "SELECT id FROM evidence WHERE institution_id=? ORDER BY id",
                    (inst,),
                )
            ]
        else:
            raise ValidationFailed("sample_kind must be ATTEMPT or EVIDENCE")
        done = {
            r["data"]["subject"]
            for r in self.list(actor, "sample_item", None, {"sample_kind": sample_kind})
        }
        pool = [x for x in pool if x not in done]
        if not pool:
            return []
        pick = random.Random(seed).sample(
            pool, max(1, math.ceil(len(pool) * pct / 100))
        )
        return [
            self.create(
                actor,
                "sample_item",
                {"batch": batch, "sample_kind": sample_kind, "subject": s},
            )
            for s in sorted(pick)
        ]

    def evidence_completeness(self, actor, student_id, competency_id):
        """AXA016 / QA008: which checklist items have no matching evidence yet (matched on evidence title)."""
        inst = self._inst(actor)
        if actor.role not in (*STAFF, "qa") and actor.user_id != student_id:
            raise NotFound("student")
        cl = self._one(inst, "evidence_checklist", competency_id)
        if not cl:
            raise NotFound("evidence checklist")
        titles = [
            r["title"].lower()
            for r in self.db.all(
                "SELECT title FROM evidence WHERE institution_id=? AND student_id=? AND competency_id=?",
                (inst, student_id, competency_id),
            )
        ]
        missing = [
            i for i in cl["data"]["items"] if not any(i.lower() in t for t in titles)
        ]
        return {
            "required": len(cl["data"]["items"]),
            "missing": missing,
            "complete": not missing,
        }

    def _decision_stats(self, inst, where="", args=()):
        return self.db.all(
            "SELECT a.id attempt_id,a.attempt_no,a.competency_id,d.outcome,d.assessor_id FROM assessment_attempts a JOIN assessment_decisions d ON d.attempt_id=a.id"
            " WHERE a.institution_id=?" + where,
            (inst, *args),
        )

    def quality_dashboard(self, actor):
        """AXA020 / QA001."""
        inst = self._inst(actor)
        if not (self._staff(actor) or actor.role == "qa"):
            raise Forbidden("staff only")
        dec = self._decision_stats(inst)
        mods = self.list(actor, "moderation")
        done = [m for m in mods if m["status"] == "COMPLETED"]
        ap = {}
        for a in self.list(actor, "appeal"):
            ap[a["status"]] = ap.get(a["status"], 0) + 1
        smp = self.list(actor, "sample_item")
        return {
            "decisions": len(dec),
            "moderated": len(done),
            "moderation_coverage_pct": round(100 * len(done) / len(dec), 1)
            if dec
            else None,
            "moderation_disagreements": sum(
                1 for m in done if m["data"].get("outcome") in ("DISAGREE", "ADJUST")
            ),
            "second_reviews": {
                s: len(self.list(actor, "second_review", s))
                for s in ("REQUESTED", "CONFIRMED", "OVERTURNED")
            },
            "appeals": ap,
            "appeal_rate_pct": round(100 * sum(ap.values()) / len(dec), 1)
            if dec
            else None,
            "samples_selected": sum(1 for s in smp if s["status"] == "SELECTED"),
            "samples_reviewed": sum(1 for s in smp if s["status"] == "REVIEWED"),
            "reassessments_pending": len(self.list(actor, "reassessment", "REQUESTED")),
            "reviews_open": len(
                [
                    q
                    for q in self.list(actor, "quality_review")
                    if q["status"] != "CLOSED"
                ]
            ),
        }

    def programme_quality_indicators(self, actor, programme_id):
        """QA007."""
        inst = self._inst(actor)
        if not (self._staff(actor) or actor.role == "qa"):
            raise Forbidden("staff only")
        if not self.db.one(
            "SELECT 1 FROM programmes WHERE id=? AND institution_id=?",
            (programme_id, inst),
        ):
            raise NotFound("programme")
        dec = self._decision_stats(
            inst,
            " AND a.competency_id IN (SELECT c.id FROM competencies c JOIN units u ON u.id=c.unit_id WHERE u.programme_id=?)",
            (programme_id,),
        )
        first = [d for d in dec if d["attempt_no"] == 1]
        moderated = {
            m["data"]["attempt"] for m in self.list(actor, "moderation", "COMPLETED")
        }
        return {
            "decisions": len(dec),
            "competent_pct": round(
                100 * sum(d["outcome"] == "COMPETENT" for d in dec) / len(dec), 1
            )
            if dec
            else None,
            "first_attempt_pass_pct": round(
                100 * sum(d["outcome"] == "COMPETENT" for d in first) / len(first), 1
            )
            if first
            else None,
            "moderated_pct": round(
                100 * sum(d["attempt_id"] in moderated for d in dec) / len(dec), 1
            )
            if dec
            else None,
            "avg_attempt_no": round(sum(d["attempt_no"] for d in dec) / len(dec), 2)
            if dec
            else None,
        }

    def audit_readiness(self, actor):
        """QA009: pass/fail checklist an external quality auditor would start with."""
        inst = self._inst(actor)
        if not (self._staff(actor) or actor.role == "qa"):
            raise Forbidden("staff only")
        qd = self.quality_dashboard(actor)
        no_rubric = self.db.one(
            "SELECT COUNT(*) n FROM competencies c WHERE c.institution_id=? AND NOT EXISTS (SELECT 1 FROM rubrics r WHERE r.competency_id=c.id)",
            (inst,),
        )["n"]
        chk = [
            (
                "Moderation covers at least 10% of decisions",
                qd["decisions"] == 0 or (qd["moderation_coverage_pct"] or 0) >= 10,
            ),
            (
                "No unresolved appeals",
                not (
                    qd["appeals"].get("SUBMITTED") or qd["appeals"].get("UNDER_REVIEW")
                ),
            ),
            ("All selected samples reviewed", qd["samples_selected"] == 0),
            ("Every competency has a rubric", no_rubric == 0),
            ("No open quality reviews", qd["reviews_open"] == 0),
        ]
        return {
            "checks": [{"item": i, "ok": bool(o)} for i, o in chk],
            "ready": all(o for _, o in chk),
        }

    # ---- scenario engine ---------------------------------------------------------------------------------------------------
    @staticmethod
    def _cond_ok(c, vars_):
        if not c:
            return True
        v = vars_.get(c["var"])
        return (
            isinstance(v, (int, float)) and OPS[c["op"]](v, c["value"])
            if c["op"] != "EQ"
            else v == c["value"]
        )

    def validate_template(self, d):
        """SX012: structural problems in a template (empty list == publishable)."""
        st, probs = d.get("stages"), []
        if (
            not isinstance(st, list)
            or not st
            or not all(isinstance(s, dict) and s.get("id") for s in st)
        ):
            return ["stages must be a non-empty list of objects with an id"]
        ids = [s["id"] for s in st]
        if len(set(ids)) != len(ids):
            probs.append("duplicate stage ids")
        if not any(s.get("end") for s in st):
            probs.append("no end stage")
        cond_bad = lambda c: (
            c is not None
            and (
                not isinstance(c, dict)
                or c.get("op") not in OPS
                or "var" not in c
                or "value" not in c
            )
        )
        for s in st:
            gotos = [c["goto"] for c in s.get("choices", []) if c.get("goto")] + [
                n.get("goto") for n in s.get("next", [])
            ]
            for g in gotos:
                if g not in ids:
                    probs.append(f"{s['id']}: unknown goto {g!r}")
            if any(cond_bad(n.get("if")) for n in s.get("next", [])) or any(
                cond_bad(e.get("when")) for e in s.get("events", [])
            ):
                probs.append(f"{s['id']}: malformed condition")
            if not s.get("end"):
                nxt = s.get("next", [])
                if not (nxt and not nxt[-1].get("if")) and not (
                    s.get("choices") and all(c.get("goto") for c in s["choices"])
                ):
                    probs.append(
                        f"{s['id']}: no guaranteed way forward (add a final unconditional next)"
                    )
        reach, todo = set(), [ids[0]]
        by = {s["id"]: s for s in st}
        while todo:
            i = todo.pop()
            if i in reach or i not in by:
                continue
            reach.add(i)
            todo += [c["goto"] for c in by[i].get("choices", []) if c.get("goto")] + [
                n["goto"] for n in by[i].get("next", []) if n.get("goto")
            ]
        probs += [f"{i}: unreachable" for i in ids if i not in reach]
        for n, sp in (d.get("variables") or {}).items():
            if not isinstance(sp, dict) or not (
                "choices" in sp
                and sp["choices"]
                or {"min", "max"} <= set(sp)
                and sp["min"] <= sp["max"]
            ):
                probs.append(f"variable {n}: needs choices or min<=max")
        return probs

    def _v_scenario_template(self, actor, inst, d, cur):
        for c in d.get("competencies", []):
            if not self.db.one(
                "SELECT 1 FROM competencies WHERE id=? AND institution_id=?", (c, inst)
            ):
                raise NotFound("competency")

    def _t_scenario_template(self, actor, inst, r, to, reason):
        if to in ("IN_REVIEW", "PUBLISHED"):
            probs = self.validate_template(r["data"])
            if probs:
                raise Conflict("template is not valid: " + "; ".join(probs))

    def revise_scenario(self, actor, template_id):
        """SX015: new DRAFT version of a template (version_no + 1, linked to the previous one)."""
        inst = self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        r = self._load(inst, template_id, "scenario_template")
        if r["status"] not in ("PUBLISHED", "RETIRED"):
            raise Conflict(
                "only published or retired templates are versioned; edit a draft directly"
            )
        latest = max(
            x["data"]["version_no"]
            for x in self.list(
                actor, "scenario_template", None, {"title": r["data"]["title"]}
            )
        )
        return self.create(
            actor,
            "scenario_template",
            {
                **{
                    k: v
                    for k, v in r["data"].items()
                    if k in KINDS["scenario_template"]["fields"]
                },
                "version_no": latest + 1,
                "previous": template_id,
            },
        )

    def scenario_library(self, actor, domain=None, difficulty=None, q=None):
        """AD011: published scenarios, filterable."""
        out = []
        for t in self.list(actor, "scenario_template", "PUBLISHED"):
            d = t["data"]
            if (
                (not domain or d["domain"] == domain)
                and (not difficulty or d["difficulty"] == difficulty)
                and (not q or q.lower() in (d["title"] + d["description"]).lower())
            ):
                out.append(
                    {
                        "id": t["id"],
                        "title": d["title"],
                        "domain": d["domain"],
                        "difficulty": d["difficulty"],
                        "version_no": d["version_no"],
                        "stages": len(d["stages"]),
                    }
                )
        return out

    def _draw(self, variables, seed):
        rng, out = random.Random(seed), {}
        for n in sorted(variables or {}):
            sp = variables[n]
            out[n] = (
                rng.choice(sp["choices"])
                if sp.get("choices")
                else rng.randint(sp["min"], sp["max"])
            )
        return out

    def _enter(self, run, tpl, stage_id, at):
        st = next(s for s in tpl["stages"] if s["id"] == stage_id)
        rng = random.Random(f"{run['seed']}:{stage_id}")
        run["stage"], run["stage_started_at"] = stage_id, at.isoformat()
        for ev in st.get("events", []):
            roll = rng.random() * 100
            if self._cond_ok(ev.get("when"), run["variables"]) and (
                ev.get("probability") is None or roll < ev["probability"]
            ):
                run["events"].append({"stage": stage_id, "text": ev["text"]})
        return st

    def _limit(self, tpl, st):
        return (
            st["time_limit_minutes"] * FACTOR[tpl["difficulty"]]
            if st.get("time_limit_minutes")
            else None
        )

    def start_run(
        self, actor, template_id, student_id=None, seed=None, team=None, at=None
    ):
        """SC001-SC007 / SX002-SX011: start a scenario run with seeded variables; staff assign, students self-start."""
        inst = self._inst(actor)
        sid = actor.user_id if actor.role == "student" else student_id
        if not sid:
            raise ValidationFailed("student_id required")
        if actor.role == "student" and student_id not in (None, actor.user_id):
            raise NotFound("student")
        t = self._load(inst, template_id, "scenario_template")
        if t["status"] != "PUBLISHED":
            raise Conflict("scenario is not published")
        if team and not t["data"].get("team_mode"):
            raise ValidationFailed("this scenario is not a team scenario")
        if any(
            r["data"]["template"] == template_id
            for r in self.list(
                self._sys(actor), "scenario_run", "ACTIVE", {"student": sid}
            )
        ):
            raise Conflict("student already has an active run of this scenario")
        seed = seed if seed is not None else zlib.crc32(f"{template_id}:{sid}".encode())
        at = (
            dt.datetime.fromisoformat(at)
            if at
            else dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
        )
        rid = self.create(
            actor,
            "scenario_run",
            {"template": template_id, "student": sid, "seed": seed, "team": team},
            _internal=True,
        )
        r = self._load(inst, rid)
        run = {
            **r["data"],
            "variables": self._draw(t["data"].get("variables"), seed),
            "score": 0,
            "history": [],
            "events": [],
            "attempt": 1,
        }
        self._enter(run, t["data"], t["data"]["stages"][0]["id"], at)
        limits = [
            self._limit(t["data"], s)
            for s in t["data"]["stages"]
            if s.get("time_limit_minutes")
        ]
        if limits:
            run["deadline"] = (at + dt.timedelta(minutes=sum(limits))).isoformat(
                timespec="minutes"
            )
        with self.db.tx():
            self._save(actor, r, run, "ACTIVE", "started", "scenario_run.start")
        return rid

    def _step(self, tpl, run, choice_id, at, late_check=True):
        """Pure state step shared by submit_stage and replay: returns (next_stage_id, entry)."""
        st = next(s for s in tpl["stages"] if s["id"] == run["stage"])
        ch = None
        if st.get("choices"):
            ch = next((c for c in st["choices"] if c["id"] == choice_id), None)
            if not ch:
                raise ValidationFailed(
                    "choice_id must be one of "
                    + ", ".join(c["id"] for c in st["choices"])
                )
        for e in (ch or {}).get("effects", []):
            run["variables"][e["var"]] = run["variables"].get(e["var"], 0) + e["delta"]
        late = False
        lim = self._limit(tpl, st)
        if late_check and lim is not None and at is not None:
            late = (
                at - dt.datetime.fromisoformat(run["stage_started_at"])
            ).total_seconds() / 60 > lim
        run["score"] += (ch or {}).get("score", 0) - (LATE_PENALTY if late else 0)
        goto = (ch or {}).get("goto") or next(
            (
                n["goto"]
                for n in st.get("next", [])
                if self._cond_ok(n.get("if"), run["variables"])
            ),
            None,
        )
        if not goto:
            raise Conflict("scenario has no next stage for this state")
        return goto, {
            "stage": st["id"],
            "choice": choice_id,
            "late": late,
            "at": at.isoformat(timespec="minutes") if at else None,
        }

    def submit_stage(self, actor, run_id, choice_id=None, evidence_refs=None, at=None):
        inst = self._inst(actor)
        r = self._visible(actor, run_id, "scenario_run")
        d = r["data"]
        if (
            actor.role == "student"
            and actor.user_id != d["student"]
            and actor.user_id not in d.get("team", [])
        ):
            raise NotFound("record")
        if actor.role not in (*STAFF, "student"):
            raise Forbidden("not permitted")
        if r["status"] != "ACTIVE":
            raise Conflict("run is not active")
        tpl = self._load(inst, d["template"])["data"]
        at = (
            dt.datetime.fromisoformat(at)
            if at
            else dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
        )
        run = loads(dumps(d))
        goto, entry = self._step(tpl, run, choice_id, at)
        nxt = next(s for s in tpl["stages"] if s["id"] == goto)
        if nxt.get("end") and tpl.get("evidence_requirements"):
            ev = [
                e
                for e in (evidence_refs or [])
                if self.db.one(
                    "SELECT 1 FROM evidence WHERE id=? AND institution_id=? AND student_id=?",
                    (e, inst, d["student"]),
                )
            ]
            if len(set(ev)) < len(tpl["evidence_requirements"]):
                raise Conflict(
                    f"{len(tpl['evidence_requirements'])} evidence item(s) are required to finish: "
                    + "; ".join(tpl["evidence_requirements"])
                )
            run["evidence_refs"] = sorted(set(ev))
        run["history"].append({**entry, "by": actor.user_id})
        self._enter(run, tpl, goto, at)
        with self.db.tx():
            self._save(
                actor,
                r,
                run,
                "ACTIVE",
                f"{entry['stage']} -> {goto}",
                "scenario_run.submit",
            )
            if nxt.get("end"):
                self.transition(actor, run_id, "COMPLETED", _internal=True)
                if (
                    actor.role == "student"
                    and actor.user_id == d["student"]
                    and self.competency
                ):
                    ids = [
                        self.competency.capture_evidence(
                            actor,
                            c,
                            f"Scenario: {tpl['title']}",
                            dumps(
                                {
                                    "template": d["template"],
                                    "score": run["score"],
                                    "history": run["history"],
                                    "events": run["events"],
                                    "variables": run["variables"],
                                }
                            ),
                            "SCENARIO_ACTIVITY",
                            f"scenario_run:{run_id}",
                        )
                        for c in tpl.get("competencies", [])
                    ]
                    run["evidence_ids"] = ids
                    self._save(
                        actor,
                        self._load(inst, run_id),
                        {**run, "evidence_ids": ids},
                        "COMPLETED",
                        "evidence captured",
                        "scenario_run.evidence",
                    )
        return {
            "stage": goto,
            "score": run["score"],
            "events": run["events"],
            "completed": bool(nxt.get("end")),
            "late": entry["late"],
        }

    def reset_run(self, actor, run_id, at=None):
        """SX007: staff restart a run from stage one (same seed); the old path is kept in `previous_attempts`."""
        inst = self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        r = self._load(inst, run_id, "scenario_run")
        d, tpl = r["data"], self._load(inst, r["data"]["template"])["data"]
        at = (
            dt.datetime.fromisoformat(at)
            if at
            else dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
        )
        run = {k: v for k, v in d.items() if k in KINDS["scenario_run"]["fields"]}
        run.update(
            variables=self._draw(tpl.get("variables"), d["seed"]),
            score=0,
            history=[],
            events=[],
            attempt=d.get("attempt", 1) + 1,
            previous_attempts=d.get("previous_attempts", [])
            + [
                {
                    "attempt": d.get("attempt", 1),
                    "score": d["score"],
                    "path": [h["stage"] for h in d["history"]],
                }
            ],
        )
        self._enter(run, tpl, tpl["stages"][0]["id"], at)
        with self.db.tx():
            self._save(actor, r, run, "ACTIVE", "reset", "scenario_run.reset")

    def replay_run(self, actor, run_id):
        """SX008 / TE010: re-derive the run from its seed and recorded choices; `consistent` is False if the stored state was tampered with."""
        inst = self._inst(actor)
        r = self._visible(actor, run_id, "scenario_run")
        d, tpl = r["data"], self._load(inst, r["data"]["template"])["data"]
        run = {
            "seed": d["seed"],
            "variables": self._draw(tpl.get("variables"), d["seed"]),
            "score": 0,
            "events": [],
        }
        self._enter(run, tpl, tpl["stages"][0]["id"], dt.datetime(2000, 1, 1))
        path = [run["stage"]]
        for h in d["history"]:
            goto, _ = self._step(tpl, run, h["choice"], None, late_check=False)
            run["score"] -= 0
            if h.get("late"):
                run["score"] -= LATE_PENALTY
            self._enter(run, tpl, goto, dt.datetime(2000, 1, 1))
            path.append(goto)
        return {
            "path": path,
            "score": run["score"],
            "variables": run["variables"],
            "consistent": run["score"] == d["score"]
            and run["variables"] == d["variables"]
            and path[-1] == d["stage"],
        }

    def compare_runs(self, actor, run_a, run_b):
        """SX009."""
        a, b = (self._visible(actor, x, "scenario_run")["data"] for x in (run_a, run_b))
        f = lambda d: {
            "template": d["template"],
            "score": d["score"],
            "path": [h["stage"] for h in d["history"]] + [d["stage"]],
            "late_stages": sum(1 for h in d["history"] if h["late"]),
            "variables": d["variables"],
        }
        A, B = f(a), f(b)
        return {
            "a": A,
            "b": B,
            "score_difference": A["score"] - B["score"],
            "same_path": A["path"] == B["path"],
            "diverged_at": next(
                (i for i, (x, y) in enumerate(zip(A["path"], B["path"])) if x != y),
                None,
            ),
        }

    def calibrate_difficulty(self, actor, template_id, min_runs=3):
        """SX010: compare average completed score with the best achievable score to suggest a difficulty change."""
        inst = self._inst(actor)
        if not (self._staff(actor) or actor.role == "qa"):
            raise Forbidden("staff only")
        t = self._load(inst, template_id, "scenario_template")["data"]
        best = sum(
            max((c.get("score", 0) for c in s.get("choices", [])), default=0)
            for s in t["stages"]
        )
        runs = [
            r
            for r in self.list(
                actor, "scenario_run", "COMPLETED", {"template": template_id}
            )
        ]
        if len(runs) < min_runs or best <= 0:
            return {"runs": len(runs), "suggestion": "insufficient data"}
        avg = sum(r["data"]["score"] for r in runs) / len(runs)
        pct = round(100 * avg / best, 1)
        return {
            "runs": len(runs),
            "avg_score_pct_of_best": pct,
            "suggestion": "too easy: raise difficulty"
            if pct > 85
            else "too hard: lower difficulty"
            if pct < 40
            else "well calibrated",
        }

    def scenario_analytics(self, actor):
        """SX016 / BI015."""
        self._inst(actor)
        if not (self._staff(actor) or actor.role == "qa"):
            raise Forbidden("staff only")
        out = []
        for t in self.list(actor, "scenario_template", "PUBLISHED"):
            rs = self.list(actor, "scenario_run", None, {"template": t["id"]})
            done = [r for r in rs if r["status"] == "COMPLETED"]
            hist = [h for r in rs for h in r["data"]["history"]]
            out.append(
                {
                    "template": t["id"],
                    "title": t["data"]["title"],
                    "runs": len(rs),
                    "completed": len(done),
                    "completion_rate_pct": round(100 * len(done) / len(rs), 1)
                    if rs
                    else None,
                    "avg_score": round(
                        sum(r["data"]["score"] for r in done) / len(done), 1
                    )
                    if done
                    else None,
                    "late_stage_rate_pct": round(
                        100 * sum(h["late"] for h in hist) / len(hist), 1
                    )
                    if hist
                    else None,
                }
            )
        return out

    def random_run(self, actor, seed, domain=None, difficulty=None, student_id=None):
        """SC002: pick a published scenario at random (seeded) and start it."""
        pool = sorted(
            self.scenario_library(actor, domain, difficulty), key=lambda x: x["id"]
        )
        if not pool:
            raise NotFound("matching published scenario")
        return self.start_run(
            actor, random.Random(seed).choice(pool)["id"], student_id, seed
        )

    def student_workload(self, actor, student_id):
        """SC005: a student's competing active runs ordered by deadline, flagging deadlines on the same day."""
        self._inst(actor)
        self._self_or_staff(actor, student_id)
        rows = sorted(
            (
                {
                    "run": r["id"],
                    "template": r["data"]["template"],
                    "deadline": r["data"].get("deadline"),
                }
                for r in self.list(
                    self._sys(actor), "scenario_run", "ACTIVE", {"student": student_id}
                )
            ),
            key=lambda x: (x["deadline"] is None, x["deadline"] or ""),
        )
        days = [x["deadline"][:10] for x in rows if x["deadline"]]
        for x in rows:
            x["clash"] = bool(x["deadline"]) and days.count(x["deadline"][:10]) > 1
        return rows

    def overdue_runs(self, actor, as_of):
        """SC004: ACTIVE runs past their deadline."""
        self._inst(actor)
        if not self._staff(actor):
            raise Forbidden("staff only")
        return [
            {
                "run": r["id"],
                "student": r["data"]["student"],
                "deadline": r["data"]["deadline"],
            }
            for r in self.list(actor, "scenario_run", "ACTIVE")
            if r["data"].get("deadline") and r["data"]["deadline"] < as_of
        ]

    # ---- company templates ------------------------------------------------------------------------------------------------
    def apply_company_template(self, actor, template_id, company_id):
        """PA009: seed a company with the template's departments, products and customers."""
        inst = self._inst(actor)
        t = self._load(inst, template_id, "company_template")
        if t["status"] != "ACTIVE":
            raise Conflict("template is not ACTIVE")
        d, n = t["data"], {"departments": 0, "products": 0, "customers": 0}
        with self.db.tx():
            for x in d.get("departments", []):
                self.companies.add_department(actor, company_id, x)
                n["departments"] += 1
            for p in d.get("products") or []:
                self.companies.add_product(
                    actor,
                    company_id,
                    p["sku"],
                    p["name"],
                    p["price_minor"],
                    p.get("cost_minor", 0),
                    p.get("stock_qty", 0),
                )
                n["products"] += 1
            for c in d.get("customers", []):
                self.companies.add_customer(actor, company_id, c)
                n["customers"] += 1
            record(
                self.db,
                actor,
                "company_template.apply",
                "inst_record",
                template_id,
                {"company": company_id, **n},
            )
        return n

    def study_pack(self, actor, student_id, unit_id=None):
        """LM013/LM014: a learner's own notes and bookmarks (private to them, even from staff) with unit progress."""
        self._inst(actor)
        if student_id != actor.user_id:
            raise Forbidden("study notes and bookmarks are private to their owner")
        notes = [
            n
            for n in self.list(actor, "student_note")
            if unit_id is None or n["data"].get("unit") == unit_id
        ]
        marks = self.list(actor, "bookmark")
        return {
            "student_id": student_id,
            "unit": unit_id,
            "notes": [
                {
                    "unit": n["data"].get("unit"),
                    "body": n["data"]["body"],
                    "created_at": n["created_at"],
                }
                for n in notes
            ],
            "bookmarks": [
                {"item": b["data"]["item"], "label": b["data"].get("label")}
                for b in marks
            ],
            "progress": self.learning_progress(actor, student_id, unit_id)
            if unit_id
            else None,
        }
