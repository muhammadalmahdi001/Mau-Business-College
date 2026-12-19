"""Batch 28 - API015 AI API. Every call goes through AiGovernanceService (kill switch, rate limit, budget, injection, validation, review).
Signed-in people only: an API key never talks to the AI. The bundled provider is a deterministic stand-in; a real model is registered as a provider."""

from .routes import API, Resp, page, route

T = "AI"


@route(
    "GET",
    f"{API}/ai/actors",
    "AI actor profiles and what each may do",
    T,
    query=("limit", "offset"),
)
def ai_actors(c):
    return page(c, c.v.ai.list_actors(c.actor))


@route(
    "PUT",
    f"{API}/ai/actors/{{key}}",
    "Define or change an AI actor profile (administrators)",
    T,
    body={
        "role_name": (str, True),
        "capabilities": (list, False),
        "enabled": (bool, False),
    },
)
def ai_actor_put(c):
    c.v.ai.define_actor(
        c.actor,
        c.params["key"],
        c.body["role_name"],
        c.body.get("capabilities", []),
        c.body.get("enabled", True),
    )
    return {"status": "saved"}


@route(
    "POST",
    f"{API}/ai/chat",
    "Send a message to an AI actor. Answers carry a disclosure; held answers are withheld until a person reviews them",
    T,
    body={
        "actor_key": (str, True),
        "message": (str, True),
        "company_id": (str, False),
        "conversation_id": (str, False),
    },
)
def ai_chat(c):
    b = c.body
    return c.v.ai.converse(
        c.actor,
        b["actor_key"],
        b["message"],
        b.get("company_id"),
        b.get("conversation_id"),
    )


@route(
    "GET",
    f"{API}/ai/conversations/{{conversation_id}}",
    "A conversation (withheld answers are hidden from the person who asked)",
    T,
)
def ai_conv(c):
    return c.v.ai.get_conversation(c.actor, c.params["conversation_id"])


@route(
    "GET",
    f"{API}/ai/conversations/{{conversation_id}}/verify",
    "Check the conversation's hash chain",
    T,
)
def ai_conv_verify(c):
    return c.v.ai.verify_conversation(c.actor, c.params["conversation_id"])


@route(
    "GET",
    f"{API}/ai/turns/{{turn_id}}/transparency",
    "How an AI answer was produced: model, prompt version, checks, review",
    T,
)
def ai_transparency(c):
    return c.v.ai.transparency(c.actor, c.params["turn_id"])


@route(
    "GET",
    f"{API}/ai/reviews",
    "Held answers waiting for a person (staff)",
    T,
    query=("status", "limit", "offset"),
)
def ai_reviews(c):
    return page(c, c.v.ai.list_reviews(c.actor, c.query.get("status", "PENDING")))


@route(
    "POST",
    f"{API}/ai/reviews/{{review_id}}/decision",
    "Release (approve) or reject a held answer",
    T,
    body={"approve": (bool, True), "note": (str, False)},
)
def ai_review_decide(c):
    return {
        "released_text": c.v.ai.decide_review(
            c.actor, c.params["review_id"], c.body["approve"], c.body.get("note", "")
        )
    }


@route(
    "GET",
    f"{API}/ai/proposals",
    "Actions an AI has proposed. Nothing is executed by the AI",
    T,
    query=("status", "limit", "offset"),
)
def ai_proposals(c):
    return page(c, c.v.ai.list_proposals(c.actor, c.query.get("status", "PROPOSED")))


@route(
    "POST",
    f"{API}/ai/proposals/{{proposal_id}}/decision",
    "Accept or reject a proposal. Records the decision only",
    T,
    body={"accept": (bool, True)},
)
def ai_proposal_decide(c):
    c.v.ai.decide_proposal(c.actor, c.params["proposal_id"], c.body["accept"])
    return {"status": "recorded"}


@route(
    "GET",
    f"{API}/ai/usage",
    "AI usage, cost, held answers and budget for a month (administrators)",
    T,
    query=("month",),
)
def ai_usage(c):
    return c.v.ai.usage_analytics(c.actor, c.query.get("month"))


@route(
    "PUT",
    f"{API}/ai/budget",
    "Set the monthly AI budget in micro-currency units (administrators)",
    T,
    body={"monthly_cap_micro": (int, True), "alert_pct": (int, False)},
)
def ai_budget(c):
    c.v.ai.set_budget(c.actor, c.body["monthly_cap_micro"], c.body.get("alert_pct", 80))
    return c.v.ai.budget_status(c.actor)
