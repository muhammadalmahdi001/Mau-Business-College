"""Batch 31 - rule-based assistants (AI029-AI035), negotiation counterparts (AI016/AI017) and the LMS gradebook (IN001) over HTTP. Signed-in people only."""

from ..errors import ValidationFailed
from .routes import API, Raw, Resp, page, route

TA, TN, TL = "Assistants (rule-based)", "Negotiation practice", "LMS exchange"


# ---- AI029-AI035 ---------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/assist/classify",
    "Suggest which competencies a piece of text looks like evidence for (vocabulary overlap; a person decides)",
    TA,
    body={"text": (str, True), "top": (int, False)},
)
def assist_classify(c):
    return Resp(
        c.v.assist.classify_evidence(c.actor, c.body["text"], c.body.get("top", 3)), 201
    )


@route(
    "POST",
    f"{API}/assist/evidence/{{evidence_id}}/summary",
    "Extractive summary: whole sentences of the evidence, in order",
    TA,
    body={"max_sentences": (int, False)},
)
def assist_summary(c):
    return Resp(
        c.v.assist.summarise_evidence(
            c.actor, c.params["evidence_id"], c.body.get("max_sentences", 3)
        ),
        201,
    )


@route(
    "POST",
    f"{API}/assist/evidence/{{evidence_id}}/rubric-check",
    "Which rubric criteria the evidence appears to address (word overlap, not a judgement)",
    TA,
)
def assist_rubric(c):
    return Resp(c.v.assist.rubric_check(c.actor, c.params["evidence_id"]), 201)


@route(
    "POST",
    f"{API}/assist/evidence/{{evidence_id}}/feedback-draft",
    "A draft feedback note for an assessor to edit (staff)",
    TA,
)
def assist_feedback(c):
    return Resp(c.v.assist.feedback_draft(c.actor, c.params["evidence_id"]), 201)


@route(
    "POST",
    f"{API}/assist/conversations/{{conversation_id}}/score",
    "Practice score for the student's side of an AI conversation",
    TA,
)
def assist_score(c):
    return Resp(
        c.v.assist.score_conversation(c.actor, c.params["conversation_id"]), 201
    )


@route(
    "POST",
    f"{API}/assist/runs/{{run_id}}/decisions",
    "Stage-by-stage analysis of a finished scenario run",
    TA,
)
def assist_decisions(c):
    return Resp(c.v.assist.analyse_decisions(c.actor, c.params["run_id"]), 201)


@route(
    "POST",
    f"{API}/assist/runs/{{run_id}}/questions",
    "Socratic questions for the current stage or a finished run (never says which option is best)",
    TA,
)
def assist_questions(c):
    return Resp(c.v.assist.socratic_questions(c.actor, c.params["run_id"]), 201)


@route(
    "GET",
    f"{API}/assist/outputs",
    "Assistant outputs (staff see all, others their own)",
    TA,
    query=("kind", "status", "limit", "offset"),
)
def assist_outputs(c):
    return page(
        c,
        c.v.assist.list_outputs(
            c.actor, c.query.get("kind"), c.query.get("status"), 500
        ),
    )


@route(
    "POST",
    f"{API}/assist/outputs/{{output_id}}/decision",
    "Staff accept or reject an assistant output",
    TA,
    body={"accept": (bool, True), "note": (str, False)},
)
def assist_decide(c):
    return c.v.assist.decide(
        c.actor, c.params["output_id"], c.body["accept"], c.body.get("note", "")
    )


# ---- AI016 / AI017 -------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/companies/{{company_id}}/negotiations",
    "Start a negotiation: side SUPPLIER (you buy) or CUSTOMER (you sell). Seeded and rule-based",
    TN,
    body={
        "side": (str, True),
        "item": (str, True),
        "quantity": (int, True),
        "list_minor": (int, True),
        "seed": (int, False),
    },
)
def nego_start(c):
    b = c.body
    return Resp(
        c.v.nego.start(
            c.actor,
            c.params["company_id"],
            b["side"],
            b["item"],
            b["quantity"],
            b["list_minor"],
            b.get("seed"),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/companies/{{company_id}}/negotiations",
    "The company's negotiations",
    TN,
    query=("limit", "offset"),
)
def nego_list(c):
    return page(c, c.v.nego.list(c.actor, c.params["company_id"]))


@route(
    "GET",
    f"{API}/negotiations/{{negotiation_id}}",
    "One negotiation with its rounds (the counterpart's limit is shown only once it is closed)",
    TN,
)
def nego_get(c):
    return c.v.nego.get(c.actor, c.params["negotiation_id"])


@route(
    "POST",
    f"{API}/negotiations/{{negotiation_id}}/offer",
    "State a price per unit (minor units) for the next round, optionally with payment_days (0-120) and quantity",
    TN,
    body={
        "price_minor": (int, True),
        "payment_days": (int, False),
        "quantity": (int, False),
    },
)
def nego_offer(c):
    return c.v.nego.offer(
        c.actor,
        c.params["negotiation_id"],
        c.body["price_minor"],
        c.body.get("payment_days"),
        c.body.get("quantity"),
    )


@route(
    "POST",
    f"{API}/negotiations/{{negotiation_id}}/abandon",
    "Walk away from the negotiation",
    TN,
)
def nego_abandon(c):
    return c.v.nego.abandon(c.actor, c.params["negotiation_id"])


# ---- IN001 ---------------------------------------------------------------------------------------------------------
@route(
    "PUT",
    f"{API}/lms/units/{{unit_id}}/link",
    "Link a unit to an LMS course id (staff)",
    TL,
    body={"lms_course_id": (str, True), "lms_name": (str, False)},
)
def lms_link(c):
    return c.v.lms.link_course(
        c.actor,
        c.params["unit_id"],
        c.body["lms_course_id"],
        c.body.get("lms_name", ""),
    )


@route(
    "GET",
    f"{API}/lms/links",
    "Units linked to LMS courses",
    TL,
    query=("limit", "offset"),
)
def lms_links(c):
    return page(c, c.v.lms.list_links(c.actor))


@route("DELETE", f"{API}/lms/units/{{unit_id}}/link", "Remove a unit's LMS link", TL)
def lms_unlink(c):
    return c.v.lms.unlink_course(c.actor, c.params["unit_id"])


@route(
    "GET",
    f"{API}/export/lms/{{unit_id}}/gradebook.csv",
    "Gradebook CSV for a linked unit (layout=generic|moodle|canvas)",
    TL,
    query=("layout",),
    response="csv",
)
def lms_gradebook(c):
    data = c.v.lms.export_gradebook(
        c.actor, c.params["unit_id"], c.query.get("layout", "generic")
    )
    return Raw(
        data.encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=gradebook.csv"},
    )
