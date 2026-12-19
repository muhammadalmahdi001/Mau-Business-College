"""Batch 49 - routes for the partial backend features closed in this batch: erasure workflow (SXSEC018), event e-mail status (IN004), assessment dates in the
calendar (IN005), roster import (IN011), negotiation terms (AI016/AI017), feedback release (AI030) and role-play evidence (AI006).
Handlers hold no rules: each calls one service as the signed-in person; the service enforces permission, tenant isolation, status guards and audit."""

from ..errors import ValidationFailed
from .routes import API, Resp, route
from .routes_ops import INT, STR, b, q, _p

OPT = (str, False)
BOOL = (bool, True)
PV = "Privacy"


# ================================================================================================ SXSEC018: erasure
@route(
    "POST",
    f"{API}/privacy/erasures",
    "Ask for your account to be erased (an administrator can ask for someone else); a different administrator must approve",
    PV,
    body={"reason": STR, "user_id": OPT},
)
def b49_erasure_request(c):
    return Resp(
        c.v.erasure.request(c.actor, c.body["reason"], c.body.get("user_id")), 201
    )


@route(
    "GET",
    f"{API}/privacy/erasures",
    "Erasure requests: all for an administrator, your own for anyone else",
    PV,
    query=("status",),
)
def b49_erasure_list(c):
    return {"items": c.v.erasure.list(c.actor, q(c, "status"))}


@route(
    "POST",
    f"{API}/privacy/erasures/{{request_id}}/decision",
    "Approve or refuse an erasure request (administrators, never the person who asked)",
    PV,
    body={"approve": BOOL, "reason": OPT},
)
def b49_erasure_decide(c):
    return c.v.erasure.decide(
        c.actor, c.params["request_id"], c.body["approve"], c.body.get("reason")
    )


@route(
    "POST",
    f"{API}/privacy/erasures/{{request_id}}/execute",
    "Carry out an approved erasure: de-identifies the account and reports what was erased and what is kept",
    PV,
)
def b49_erasure_execute(c):
    return c.v.erasure.execute(c.actor, c.params["request_id"])


@route(
    "GET",
    f"{API}/privacy/erasures/blockers",
    "What would stop a person being erased right now",
    PV,
    query=("user_id",),
)
def b49_erasure_blockers(c):
    from ..security import require, require_institution

    require(c.actor, "user.manage")
    uid = q(c, "user_id")
    if not uid:
        raise ValidationFailed("query parameter user_id is required")
    return {
        "user_id": uid,
        "blockers": c.v.erasure.blockers(require_institution(c.actor), uid),
    }


# ================================================================================================ AI030: feedback release
FR = "Assistants (rule-based)"


@route(
    "POST",
    f"{API}/assist/outputs/{{output_id}}/release-feedback",
    "Release an edited feedback draft to the student for a decided attempt (assessors); an unedited draft needs reviewed=true",
    FR,
    body={"attempt_id": STR, "text": STR, "reviewed": (bool, False)},
)
def b49_feedback_release(c):
    return Resp(
        c.v.feedback.release(
            c.actor,
            c.params["output_id"],
            c.body["attempt_id"],
            c.body["text"],
            c.body.get("reviewed") is True,
        ),
        201,
    )


@route(
    "GET",
    f"{API}/assessments/attempts/{{attempt_id}}/released-feedback",
    "The feedback an assessor released for this attempt (the student sees the final text only)",
    FR,
)
def b49_feedback_get(c):
    return c.v.feedback.get(c.actor, c.params["attempt_id"])


# ================================================================================================ AI006: role-play evidence
RP = "Role-play personas (rule-based)"


@route(
    "POST",
    f"{API}/persona-sessions/{{session_id}}/endorse",
    "An assessor endorses a closed assessed role-play as possible evidence for one competency, with a note",
    RP,
    body={"competency_id": STR, "note": STR},
)
def b49_endorse(c):
    return Resp(
        c.v.roleplay_evidence.endorse(
            c.actor, c.params["session_id"], c.body["competency_id"], c.body["note"]
        ),
        201,
    )


@route(
    "GET",
    f"{API}/persona-sessions/{{session_id}}/endorsement",
    "Whether the role-play has been endorsed and turned into evidence",
    RP,
)
def b49_endorsement(c):
    return c.v.roleplay_evidence.status(c.actor, c.params["session_id"])


@route(
    "POST",
    f"{API}/persona-sessions/{{session_id}}/promote",
    "The student submits an endorsed role-play as their own evidence (observation sheet plus the assessor's note)",
    RP,
)
def b49_promote(c):
    return Resp(c.v.roleplay_evidence.promote(c.actor, c.params["session_id"]), 201)
