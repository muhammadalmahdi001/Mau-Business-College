"""Batch 30 - the simulated world (AI036-AI040), hints and difficulty (AI027, AI028) over HTTP. Signed-in people only; staff run worlds, companies read them."""

from ..errors import ValidationFailed
from .routes import API, Resp, page, route

T = "Simulated world"
TC = "Coaching"


def _month(c):
    v = c.query.get("month")
    if v is None:
        return None
    if not v.lstrip("-").isdigit():
        raise ValidationFailed("month must be a whole number")
    return int(v)


def _upto(c):
    v = c.query.get("upto")
    if v is None:
        return None
    if not v.isdigit():
        raise ValidationFailed("upto must be a non-negative whole number")
    return int(v)


@route(
    "POST",
    f"{API}/sim/{{company_id}}/worlds",
    "Start a simulated world for a company (staff). Seeded: the same seed always gives the same world",
    T,
    body={
        "name": (str, True),
        "seed": (int, False),
        "severity": (str, False),
        "sectors": (list, False),
    },
)
def sim_create(c):
    b = c.body
    return Resp(
        c.v.sim.create_world(
            c.actor,
            c.params["company_id"],
            b["name"],
            b.get("seed"),
            b.get("severity", "NORMAL"),
            b.get("sectors"),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/sim/{{company_id}}/worlds",
    "The company's worlds",
    T,
    query=("limit", "offset"),
)
def sim_list(c):
    return page(c, c.v.sim.list_worlds(c.actor, c.params["company_id"]))


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}",
    "One world (the seed is shown to staff only)",
    T,
)
def sim_get(c):
    return c.v.sim.get_world(c.actor, c.params["world_id"])


@route(
    "POST",
    f"{API}/sim/worlds/{{world_id}}/advance",
    "Move the world forward 1-12 months (staff)",
    T,
    body={"months": (int, False)},
)
def sim_advance(c):
    return c.v.sim.advance(c.actor, c.params["world_id"], c.body.get("months", 1))


@route("POST", f"{API}/sim/worlds/{{world_id}}/close", "Close a world (staff)", T)
def sim_close(c):
    return c.v.sim.close_world(c.actor, c.params["world_id"])


@route(
    "PUT",
    f"{API}/sim/worlds/{{world_id}}/stance",
    "The company's price, quality and marketing position; it moves the company's market share only",
    T,
    body={"price_index": (int, True), "quality": (int, True), "marketing": (int, True)},
)
def sim_stance(c):
    b = c.body
    return c.v.sim.set_stance(
        c.actor, c.params["world_id"], b["price_index"], b["quality"], b["marketing"]
    )


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/economy",
    "Economy by month: regime, GDP growth, inflation, policy rate, exchange rate, fuel (AI039)",
    T,
    query=("upto", "limit", "offset"),
)
def sim_economy(c):
    return page(c, c.v.sim.economy(c.actor, c.params["world_id"], _upto(c)), 200, 500)


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/market",
    "Demand and price index per sector by month (AI037)",
    T,
    query=("upto", "limit", "offset"),
)
def sim_market(c):
    return page(c, c.v.sim.market(c.actor, c.params["world_id"], _upto(c)), 200, 500)


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/competitors",
    "Rivals, their moves and market shares by month (AI038)",
    T,
    query=("upto", "limit", "offset"),
)
def sim_competitors(c):
    return page(
        c, c.v.sim.competitors(c.actor, c.params["world_id"], _upto(c)), 200, 500
    )


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/news",
    "Simulated headlines, newest month first (AI036)",
    T,
    query=("month", "limit", "offset"),
)
def sim_news(c):
    return page(c, c.v.sim.news(c.actor, c.params["world_id"], _month(c)))


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/crises",
    "Crises (status=OPEN|RESOLVED|EXPIRED). Scores stay hidden while a crisis is open (AI040)",
    T,
    query=("status", "limit", "offset"),
)
def sim_crises(c):
    return page(c, c.v.sim.crises(c.actor, c.params["world_id"], c.query.get("status")))


@route(
    "POST",
    f"{API}/sim/worlds/{{world_id}}/crises",
    "Set a crisis off now (staff)",
    T,
    body={"key": (str, True)},
)
def sim_trigger(c):
    return Resp(
        c.v.sim.trigger_crisis(c.actor, c.params["world_id"], c.body["key"]), 201
    )


@route(
    "POST",
    f"{API}/sim/crises/{{crisis_id}}/respond",
    "Answer an open crisis; the score is practice feedback, not an assessment decision",
    T,
    body={"option_id": (str, True), "rationale": (str, False)},
)
def sim_respond(c):
    return c.v.sim.respond(
        c.actor, c.params["crisis_id"], c.body["option_id"], c.body.get("rationale", "")
    )


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/report",
    "Summary: regime, market share trend, crisis results",
    T,
)
def sim_report(c):
    return c.v.sim.report(c.actor, c.params["world_id"])


@route(
    "GET",
    f"{API}/sim/worlds/{{world_id}}/verify",
    "Replay the world from its seed and compare it with what is stored (staff)",
    T,
)
def sim_verify(c):
    return c.v.sim.verify(c.actor, c.params["world_id"])


# ---- AI028 / AI027 -------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/coach/runs/{{run_id}}/hint",
    "Next hint for the current stage of your scenario run (3 per stage). Staff may preview a tier",
    TC,
    body={"tier": (int, False)},
)
def coach_hint(c):
    return c.v.coach.hint(c.actor, c.params["run_id"], c.body.get("tier"))


@route("GET", f"{API}/coach/runs/{{run_id}}/hints", "Hints used on a run", TC)
def coach_hints(c):
    return c.v.coach.hints_used(c.actor, c.params["run_id"])


@route(
    "GET",
    f"{API}/coach/students/{{student_id}}/difficulty",
    "The level recorded for a student (MEDIUM until staff set one)",
    TC,
)
def coach_profile(c):
    return c.v.coach.profile(c.actor, c.params["student_id"])


@route(
    "GET",
    f"{API}/coach/students/{{student_id}}/difficulty/recommendation",
    "A proposed level from recent results; a trainer decides",
    TC,
)
def coach_recommend(c):
    return c.v.coach.recommend(c.actor, c.params["student_id"])


@route(
    "PUT",
    f"{API}/coach/students/{{student_id}}/difficulty",
    "Record a student's level (staff, reason required)",
    TC,
    body={"level": (str, True), "reason": (str, True)},
)
def coach_set(c):
    return c.v.coach.set_difficulty(
        c.actor, c.params["student_id"], c.body["level"], c.body["reason"]
    )
