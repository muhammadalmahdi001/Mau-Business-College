"""Batch 36 - one generic route set for every register kind, plus administration, company profile and password routes.

Registers: the company-level engine (`enterprise`, ~128 kinds: tasks, leads, contracts, policies, ...) and the institution-level engine
(`registers`, 35 kinds: learning material, placements, scenario templates, ...). A kind catalogue (`/records/kinds`,
`/institution-records/kinds`) describes every kind's fields, statuses and allowed moves so one screen can render any of them.
Rules stay in the engines: unknown fields, workflow moves, segregation of duties, required reasons, tenant and student visibility are theirs.
"""

from ..errors import ValidationFailed
from .routes import API, Resp, page, route

R = "Registers"
CR = f"{API}/companies/{{company_id}}/records"
IR = f"{API}/institution-records"


def _describe(kinds, only=None):
    """Serialise the declarative specs into something a form can be built from."""
    out = []
    for name, s in sorted(kinds.items()):
        if only and name not in only:
            continue
        fields = []
        for fname, ftype in s["fields"].items():
            t = ftype.rstrip("!")
            fields.append(
                {
                    "name": fname,
                    "type": t.split(":")[0],
                    "options": t[5:].split("|") if t.startswith("enum:") else None,
                    "ref": t[4:] if t.startswith("ref:") else None,
                    "required": ftype.endswith("!"),
                    "default": s["defaults"].get(fname),
                }
            )
        out.append(
            {
                "kind": name,
                "fields": fields,
                "statuses": list(s["statuses"]),
                "initial": s["initial"],
                "flow": {k: list(v) for k, v in s["flow"].items()},
                "reason_required": list(s["reason"]),
                "different_person": list(s["sod"]),
                "dedicated_only": list(s["guarded"]),
                "editable_in": list(s["editable"]),
                "key": list(s["key"]) if s["key"] else None,
                "method_only": bool(s.get("method_only")),
            }
        )
    return out


@route(
    "GET",
    f"{API}/records/kinds",
    "Every company register kind: fields, statuses and allowed moves",
    R,
)
def company_kinds(c):
    from ..services.enterprise_kinds23 import KINDS

    return {"items": _describe(KINDS)}


@route(
    "GET",
    f"{API}/institution-records/kinds",
    "Every institution register kind: fields, statuses and allowed moves",
    R,
)
def inst_kinds(c):
    from ..services.registers import KINDS

    return {"items": _describe(KINDS)}


def _kind_arg(c):
    k = c.query.get("kind")
    if not k:
        raise ValidationFailed("query parameter kind is required")
    return k


def _where(c):
    """?where=field:value,field:value - equality filters on data fields."""
    w = c.query.get("where")
    if not w:
        return None
    out = {}
    for part in w.split(","):
        k, _, v = part.partition(":")
        if not k or not _:
            raise ValidationFailed("where must look like field:value,field:value")
        out[k] = v
    return out


# ------------------------------------------------------------------------------------------------ company registers
@route(
    "GET",
    CR,
    "Records of one kind in a company",
    R,
    query=("kind", "status", "where", "limit", "offset"),
)
def rec_list(c):
    return page(
        c,
        c.v.enterprise.list(
            c.actor,
            c.params["company_id"],
            _kind_arg(c),
            c.query.get("status"),
            _where(c),
        ),
    )


@route(
    "POST", CR, "Create a record", R, body={"kind": (str, True), "data": (dict, True)}
)
def rec_create(c):
    return Resp(
        {
            "id": c.v.enterprise.create(
                c.actor, c.params["company_id"], c.body["kind"], c.body["data"]
            )
        },
        201,
    )


@route("GET", f"{CR}/{{record_id}}", "One record", R)
def rec_get(c):
    return c.v.enterprise.get(c.actor, c.params["company_id"], c.params["record_id"])


@route(
    "PUT",
    f"{CR}/{{record_id}}",
    "Edit a record (only in statuses that allow editing)",
    R,
    body={"changes": (dict, True), "reason": (str, False)},
)
def rec_update(c):
    return c.v.enterprise.update(
        c.actor,
        c.params["company_id"],
        c.params["record_id"],
        c.body["changes"],
        c.body.get("reason", ""),
    )


@route(
    "POST",
    f"{CR}/{{record_id}}/transition",
    "Move a record along its workflow",
    R,
    body={
        "to_status": (str, True),
        "reason": (str, False),
        "effective_date": (str, False),
    },
)
def rec_transition(c):
    b = c.body
    return c.v.enterprise.transition(
        c.actor,
        c.params["company_id"],
        c.params["record_id"],
        b["to_status"],
        b.get("reason"),
        b.get("effective_date"),
    )


@route(
    "GET",
    f"{CR}/{{record_id}}/history",
    "Every version of a record and the audit events on it",
    R,
)
def rec_history(c):
    return c.v.enterprise.history(
        c.actor, c.params["company_id"], c.params["record_id"]
    )


@route("GET", f"{CR}/{{record_id}}/comments", "Comments on a record", R)
def rec_comments(c):
    return {
        "items": c.v.enterprise.list_comments(
            c.actor, c.params["company_id"], c.params["record_id"]
        )
    }


@route(
    "POST",
    f"{CR}/{{record_id}}/comments",
    "Comment on a record",
    R,
    body={"body": (str, True)},
)
def rec_comment(c):
    return Resp(
        {
            "id": c.v.enterprise.add_comment(
                c.actor, c.params["company_id"], c.params["record_id"], c.body["body"]
            )
        },
        201,
    )


# -------------------------------------------------------------------------------------------- institution registers
@route(
    "GET",
    IR,
    "Institution records of one kind",
    R,
    query=("kind", "status", "where", "limit", "offset"),
)
def irec_list(c):
    return page(
        c, c.v.registers.list(c.actor, _kind_arg(c), c.query.get("status"), _where(c))
    )


@route(
    "POST",
    IR,
    "Create an institution record",
    R,
    body={"kind": (str, True), "data": (dict, True)},
)
def irec_create(c):
    return Resp(
        {"id": c.v.registers.create(c.actor, c.body["kind"], c.body["data"])}, 201
    )


@route("GET", f"{IR}/{{record_id}}", "One institution record", R)
def irec_get(c):
    return c.v.registers.get(c.actor, c.params["record_id"])


@route(
    "PUT",
    f"{IR}/{{record_id}}",
    "Edit an institution record",
    R,
    body={"changes": (dict, True), "reason": (str, False)},
)
def irec_update(c):
    return c.v.registers.update(
        c.actor, c.params["record_id"], c.body["changes"], c.body.get("reason", "")
    )


@route(
    "POST",
    f"{IR}/{{record_id}}/transition",
    "Move an institution record along its workflow",
    R,
    body={"to_status": (str, True), "reason": (str, False)},
)
def irec_transition(c):
    return c.v.registers.transition(
        c.actor, c.params["record_id"], c.body["to_status"], c.body.get("reason")
    )


@route("GET", f"{IR}/{{record_id}}/history", "Versions of an institution record", R)
def irec_history(c):
    return {"items": c.v.registers.history(c.actor, c.params["record_id"])}


# ==================================================================================================== administration
A = "Administration"


@route(
    "POST",
    f"{API}/auth/change-password",
    "Change your own password (needs the current one; every session is replaced)",
    "Authentication",
    body={"old_password": (str, True), "new_password": (str, True)},
)
def change_password(c):
    return {
        "token": c.v.platform.change_password(
            c.actor, c.body["old_password"], c.body["new_password"]
        )
    }


@route(
    "GET",
    f"{API}/users",
    "Users of the institution",
    A,
    query=("role", "limit", "offset"),
)
def users_list(c):
    return page(c, c.v.platform.list_users(c.actor, c.query.get("role")))


@route(
    "POST",
    f"{API}/users",
    "Create a user",
    A,
    body={
        "email": (str, True),
        "name": (str, True),
        "password": (str, True),
        "role": (str, True),
    },
)
def user_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.platform.create_user(
                c.actor, b["email"], b["name"], b["password"], b["role"]
            )
        },
        201,
    )


@route(
    "PUT",
    f"{API}/users/{{user_id}}",
    "Change a user's name or e-mail",
    A,
    body={"name": (str, False), "email": (str, False)},
)
def user_update(c):
    c.v.platform.update_user(
        c.actor, c.params["user_id"], c.body.get("name"), c.body.get("email")
    )
    return {"status": "updated"}


@route(
    "PUT",
    f"{API}/users/{{user_id}}/active",
    "Activate or deactivate a user",
    A,
    body={"active": (bool, True)},
)
def user_active(c):
    c.v.platform.set_user_active(c.actor, c.params["user_id"], c.body["active"])
    return {"status": "active" if c.body["active"] else "inactive"}


@route(
    "POST",
    f"{API}/users/{{user_id}}/reset-password",
    "Set a new password for a user (ends all their sessions, clears a lockout)",
    A,
    body={"new_password": (str, True)},
)
def user_reset(c):
    c.v.platform.reset_password(c.actor, c.params["user_id"], c.body["new_password"])
    return {"status": "reset"}


@route(
    "POST", f"{API}/users/{{user_id}}/revoke-sessions", "End every session of a user", A
)
def user_revoke(c):
    return {"revoked": c.v.platform.revoke_all_sessions(c.actor, c.params["user_id"])}


@route(
    "POST",
    f"{API}/programmes",
    "Create a programme",
    A,
    body={"code": (str, True), "name": (str, True)},
)
def prog_create(c):
    return Resp(
        {"id": c.v.platform.create_programme(c.actor, c.body["code"], c.body["name"])},
        201,
    )


@route(
    "PUT",
    f"{API}/programmes/{{programme_id}}",
    "Rename a programme",
    A,
    body={"name": (str, True)},
)
def prog_update(c):
    c.v.platform.update_programme(c.actor, c.params["programme_id"], c.body["name"])
    return {"status": "updated"}


@route(
    "POST",
    f"{API}/programmes/{{programme_id}}/units",
    "Add a unit to a programme",
    A,
    body={"code": (str, True), "name": (str, True)},
)
def unit_create(c):
    return Resp(
        {
            "id": c.v.platform.create_unit(
                c.actor, c.params["programme_id"], c.body["code"], c.body["name"]
            )
        },
        201,
    )


@route(
    "PUT", f"{API}/units/{{unit_id}}", "Rename a unit", A, body={"name": (str, True)}
)
def unit_update(c):
    c.v.platform.update_unit(c.actor, c.params["unit_id"], c.body["name"])
    return {"status": "updated"}


@route(
    "POST",
    f"{API}/programmes/{{programme_id}}/cohorts",
    "Create a cohort",
    A,
    body={"name": (str, True)},
)
def cohort_create(c):
    return Resp(
        {
            "id": c.v.platform.create_cohort(
                c.actor, c.params["programme_id"], c.body["name"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{API}/cohorts/{{cohort_id}}/members",
    "Add a student to a cohort",
    A,
    body={"user_id": (str, True)},
)
def cohort_member(c):
    c.v.platform.add_cohort_member(c.actor, c.params["cohort_id"], c.body["user_id"])
    return Resp({"status": "added"}, 201)


@route(
    "POST",
    f"{API}/units/{{unit_id}}/competencies",
    "Register a competency in a unit",
    A,
    body={
        "code": (str, True),
        "title": (str, True),
        "description": (str, False),
        "learning_outcome": (str, False),
    },
)
def comp_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.competency.create_competency(
                c.actor,
                c.params["unit_id"],
                b["code"],
                b["title"],
                b.get("description", ""),
                b.get("learning_outcome", ""),
            )
        },
        201,
    )


@route(
    "PUT",
    f"{API}/competencies/{{competency_id}}",
    "Revise a competency (a reason is required; earlier versions are kept)",
    A,
    body={
        "reason": (str, True),
        "title": (str, False),
        "description": (str, False),
        "learning_outcome": (str, False),
    },
)
def comp_update(c):
    b = c.body
    c.v.competency.update_competency(
        c.actor,
        c.params["competency_id"],
        b["reason"],
        b.get("title"),
        b.get("description"),
        b.get("learning_outcome"),
    )
    return {"status": "updated"}


@route(
    "GET",
    f"{API}/competencies/{{competency_id}}/versions",
    "Every version of a competency with the reason for each change (batch 47: the service method existed, the route did not)",
    A,
)
def comp_versions(c):
    return {
        "items": c.v.competency.get_competency_versions(
            c.actor, c.params["competency_id"]
        )
    }


@route(
    "POST",
    f"{API}/competencies/{{competency_id}}/mappings",
    "Map a competency to an occupational task",
    A,
    body={
        "occupational_task": (str, True),
        "evidence_type": (str, True),
        "assessment_requirement": (str, False),
        "official_reference": (str, False),
    },
)
def comp_map(c):
    b = c.body
    return Resp(
        {
            "id": c.v.competency.add_mapping(
                c.actor,
                c.params["competency_id"],
                b["occupational_task"],
                b["evidence_type"],
                b.get("assessment_requirement", ""),
                b.get("official_reference", ""),
            )
        },
        201,
    )


@route(
    "POST",
    f"{API}/competencies/{{competency_id}}/rubric",
    "Publish a new rubric version",
    A,
    body={"title": (str, True), "criteria": (list, True), "max_attempts": (int, False)},
)
def rubric_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assessment.create_rubric(
                c.actor,
                c.params["competency_id"],
                b["title"],
                b["criteria"],
                b.get("max_attempts", 3),
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/competencies/{{competency_id}}/rubric/versions",
    "Every rubric version",
    A,
)
def rubric_versions(c):
    return {
        "items": c.v.assessment.list_rubric_versions(c.actor, c.params["competency_id"])
    }


@route(
    "POST",
    f"{API}/evidence/{{evidence_id}}/versions",
    "Correct evidence by adding a version (earlier versions are never changed)",
    A,
    body={"content": (str, True), "reason": (str, True)},
)
def evidence_version(c):
    return Resp(
        {
            "id": c.v.competency.add_version(
                c.actor, c.params["evidence_id"], c.body["content"], c.body["reason"]
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/evidence/{{evidence_id}}/history",
    "Evidence submission and decision history",
    A,
)
def evidence_history(c):
    return {"items": c.v.assessment.history(c.actor, c.params["evidence_id"])}


# ---- company creation, profile and lifecycle ------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/companies",
    "Create a company by hand",
    "Company",
    body={
        "name": (str, True),
        "industry": (str, False),
        "currency": (str, False),
        "objectives": (str, False),
        "policies": (str, False),
        "owner_id": (str, False),
    },
)
def company_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.company.create_company(
                c.actor,
                b["name"],
                b.get("industry", ""),
                b.get("currency", "KES"),
                b.get("objectives", ""),
                b.get("policies", ""),
                b.get("owner_id"),
            )
        },
        201,
    )


@route(
    "PUT",
    f"{API}/companies/{{company_id}}",
    "Edit the company profile (name, industry, objectives, policies)",
    "Company",
    body={
        "name": (str, False),
        "industry": (str, False),
        "objectives": (str, False),
        "policies": (str, False),
    },
)
def company_update(c):
    c.v.company.update_profile(c.actor, c.params["company_id"], **c.body)
    return {"status": "updated"}


@route(
    "GET",
    f"{API}/companies/{{company_id}}/lifecycle",
    "Company status and parent/children",
    "Company",
)
def company_lifecycle(c):
    return c.v.company.lifecycle_status(c.actor, c.params["company_id"])


@route(
    "POST",
    f"{API}/companies/{{company_id}}/suspend",
    "Suspend a company",
    "Company",
    body={"reason": (str, True)},
)
def company_suspend(c):
    c.v.company.suspend_company(c.actor, c.params["company_id"], c.body["reason"])
    return {"status": "SUSPENDED"}


@route(
    "POST",
    f"{API}/companies/{{company_id}}/reactivate",
    "Reactivate a company",
    "Company",
)
def company_reactivate(c):
    c.v.company.reactivate_company(c.actor, c.params["company_id"])
    return {"status": "ACTIVE"}


@route(
    "POST",
    f"{API}/companies/{{company_id}}/archive",
    "Archive a company",
    "Company",
    body={"reason": (str, True)},
)
def company_archive(c):
    c.v.company.archive_company(c.actor, c.params["company_id"], c.body["reason"])
    return {"status": "ARCHIVED"}
