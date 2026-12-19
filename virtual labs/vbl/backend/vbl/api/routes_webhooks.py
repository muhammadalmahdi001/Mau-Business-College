"""Batch 27 - API017 webhook administration over HTTP. Signed-in administrators only (`webhook.manage`): API keys never manage webhooks."""

from ..errors import ValidationFailed
from ..security import require
from .routes import API, Resp, page, route

T = "Webhook Engine"


@route("GET", f"{API}/webhooks/events", "Event types that can be subscribed to", T)
def wh_events(c):
    return c.v.webhooks.event_catalogue(c.actor)


@route(
    "GET",
    f"{API}/webhooks/health",
    "Queue health: pending, dead, disabled subscriptions",
    T,
)
def wh_health(c):
    return c.v.webhooks.health(c.actor)


@route(
    "POST",
    f"{API}/webhooks/run",
    "Dispatch new events and deliver what is due now (the worker does this continuously)",
    T,
)
def wh_run(c):
    require(c.actor, "webhook.manage")
    return c.v.webhooks.run_once()


@route(
    "GET",
    f"{API}/webhooks/deliveries",
    "Deliveries and their outcome",
    T,
    query=("subscription_id", "status", "limit", "offset"),
)
def wh_deliveries(c):
    return page(
        c,
        c.v.webhooks.list_deliveries(
            c.actor, c.query.get("subscription_id"), c.query.get("status"), 500
        ),
    )


@route(
    "POST",
    f"{API}/webhooks/deliveries/{{delivery_id}}/redeliver",
    "Queue a delivered or dead delivery again",
    T,
)
def wh_redeliver(c):
    c.v.webhooks.redeliver(c.actor, c.params["delivery_id"])
    return {"status": "queued"}


@route("GET", f"{API}/webhooks", "Subscriptions", T, query=("limit", "offset"))
def wh_list(c):
    return page(c, c.v.webhooks.list_subscriptions(c.actor))


@route(
    "POST",
    f"{API}/webhooks",
    "Create a subscription. The signing secret is returned once",
    T,
    body={"url": (str, True), "events": (list, True), "description": (str, False)},
)
def wh_create(c):
    return Resp(
        c.v.webhooks.create_subscription(
            c.actor, c.body["url"], c.body["events"], c.body.get("description", "")
        ),
        201,
    )


@route("GET", f"{API}/webhooks/{{subscription_id}}", "One subscription", T)
def wh_get(c):
    return c.v.webhooks.get_subscription(c.actor, c.params["subscription_id"])


@route(
    "PATCH",
    f"{API}/webhooks/{{subscription_id}}",
    "Change url, events, description, or pause/resume (status ACTIVE|PAUSED)",
    T,
    body="object",
)
def wh_update(c):
    allowed = {"url", "events", "description", "status"}
    extra = set(c.body) - allowed
    if extra:
        raise ValidationFailed("unknown field(s): " + ", ".join(sorted(extra)))
    return c.v.webhooks.update_subscription(
        c.actor, c.params["subscription_id"], **c.body
    )


@route(
    "DELETE",
    f"{API}/webhooks/{{subscription_id}}",
    "Delete a subscription (queued deliveries are cancelled)",
    T,
)
def wh_delete(c):
    c.v.webhooks.delete_subscription(c.actor, c.params["subscription_id"])
    return {"status": "deleted"}


@route(
    "POST",
    f"{API}/webhooks/{{subscription_id}}/rotate-secret",
    "New signing secret, shown once; the old one stops working immediately",
    T,
)
def wh_rotate(c):
    return c.v.webhooks.rotate_secret(c.actor, c.params["subscription_id"])


@route(
    "POST",
    f"{API}/webhooks/{{subscription_id}}/test",
    "Queue a webhook.test event for this subscription",
    T,
)
def wh_test(c):
    return Resp(c.v.webhooks.send_test(c.actor, c.params["subscription_id"]), 202)


# ===================================================================================== scenario library, authoring (PA007, SX013) and platform integration (PA015)
S = "Scenario library & authoring"


@route(
    "POST",
    f"{API}/scenarios/authoring/analyse",
    "Analyse a scenario definition: problems, paths, score range, warnings; optional seed preview",
    S,
    body={"definition": (dict, True), "seed": (int, False)},
)
def sc_analyse(c):
    return c.v.scenario_library.analyse_definition(
        c.actor, c.body["definition"], c.body.get("seed")
    )


@route(
    "GET",
    f"{API}/scenarios/templates/{{template_id}}/preview",
    "What a seed produces for a template in this institution",
    S,
    query=("seed",),
)
def sc_preview(c):
    seed = c.query.get("seed")
    if seed is None or not seed.lstrip("-").isdigit():
        raise ValidationFailed("seed must be an integer")
    return c.v.scenario_library.preview_template(
        c.actor, c.params["template_id"], int(seed)
    )


@route(
    "GET",
    f"{API}/scenarios/library/catalogue",
    "Published library scenarios (latest versions)",
    S,
    query=("domain", "difficulty", "limit", "offset"),
)
def sc_catalogue(c):
    return page(
        c,
        c.v.scenario_library.catalogue(
            c.actor, c.query.get("domain"), c.query.get("difficulty")
        ),
    )


@route(
    "GET",
    f"{API}/scenarios/library/{{key}}",
    "One library scenario with its definition",
    S,
    query=("version",),
)
def sc_entry(c):
    v = c.query.get("version")
    return c.v.scenario_library.get_entry(
        c.actor, c.params["key"], int(v) if v and v.isdigit() else None
    )


@route(
    "POST",
    f"{API}/scenarios/library/{{key}}/import",
    "Import into this institution as a DRAFT template (second person publishes it)",
    S,
    query=("version",),
)
def sc_import(c):
    v = c.query.get("version")
    return Resp(
        c.v.scenario_library.import_entry(
            c.actor, c.params["key"], int(v) if v and v.isdigit() else None
        ),
        201,
    )


@route(
    "POST",
    f"{API}/scenarios/templates/{{template_id}}/transition",
    "Move a template through DRAFT -> IN_REVIEW -> PUBLISHED -> RETIRED (a second person publishes)",
    S,
    body={"to": (str, True), "reason": (str, False)},
)
def sc_transition(c):
    c.v.registers.transition(
        c.actor, c.params["template_id"], c.body["to"], c.body.get("reason", "")
    )
    return {"status": c.body["to"]}


@route(
    "POST",
    f"{API}/scenarios/templates/{{template_id}}/start",
    "Start a run: students start their own, staff assign (seed optional; same seed = same run)",
    S,
    body="object",
)
def sc_start(c):
    b = c.body or {}
    extra = set(b) - {"student_id", "seed", "team"}
    if extra:
        raise ValidationFailed("unknown field(s): " + ", ".join(sorted(extra)))
    return Resp(
        {
            "run_id": c.v.registers.start_run(
                c.actor,
                c.params["template_id"],
                b.get("student_id"),
                b.get("seed"),
                b.get("team"),
            )
        },
        201,
    )


@route(
    "POST",
    f"{API}/scenarios/runs/{{run_id}}/submit",
    "Answer the current stage; the last stage completes the run and captures evidence",
    S,
    body="object",
)
def sc_submit(c):
    b = c.body or {}
    extra = set(b) - {"choice_id", "evidence_refs"}
    if extra:
        raise ValidationFailed("unknown field(s): " + ", ".join(sorted(extra)))
    return c.v.registers.submit_stage(
        c.actor, c.params["run_id"], b.get("choice_id"), b.get("evidence_refs")
    )


P = "Platform administration"


@route(
    "GET",
    f"{API}/platform/scenarios",
    "Library entries with import counts (platform administrators)",
    P,
    query=("status", "limit", "offset"),
)
def pl_scenarios(c):
    return page(c, c.v.scenario_library.platform_list(c.actor, c.query.get("status")))


@route(
    "GET",
    f"{API}/platform/scenarios/overview",
    "Library and per-institution scenario usage",
    P,
)
def pl_scenarios_overview(c):
    return c.v.scenario_library.platform_overview(c.actor)


@route(
    "POST",
    f"{API}/platform/scenarios",
    "Create a draft library entry",
    P,
    body={
        "key": (str, True),
        "title": (str, True),
        "description": (str, True),
        "domain": (str, True),
        "difficulty": (str, True),
        "definition": (dict, True),
    },
)
def pl_scenario_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.scenario_library.create_entry(
                c.actor,
                b["key"],
                b["title"],
                b["description"],
                b["domain"],
                b["difficulty"],
                b["definition"],
            )
        },
        201,
    )


def _version_no(c):
    vn = c.params["version_no"]
    if not vn.isdigit():
        raise ValidationFailed("version_no must be a whole number")
    return int(vn)


@route(
    "POST",
    f"{API}/platform/scenarios/install-standard",
    "Load the standard tax-audit and HR scenarios (idempotent)",
    P,
)
def pl_scenario_install(c):
    return {"added": c.v.scenario_library.install_standard(c.actor)}


@route(
    "POST",
    f"{API}/platform/scenarios/{{key}}/{{version_no}}/publish",
    "Publish a draft (refused if it has structural problems)",
    P,
)
def pl_scenario_publish(c):
    c.v.scenario_library.publish(c.actor, c.params["key"], _version_no(c))
    return {"status": "PUBLISHED"}


@route(
    "POST",
    f"{API}/platform/scenarios/{{key}}/new-version",
    "Start the next version as a draft",
    P,
)
def pl_scenario_version(c):
    return Resp({"id": c.v.scenario_library.new_version(c.actor, c.params["key"])}, 201)


@route(
    "POST",
    f"{API}/platform/scenarios/{{key}}/{{version_no}}/retire",
    "Retire a published version",
    P,
    body={"reason": (str, True)},
)
def pl_scenario_retire(c):
    c.v.scenario_library.retire(
        c.actor, c.params["key"], _version_no(c), c.body["reason"]
    )
    return {"status": "RETIRED"}


@route(
    "GET",
    f"{API}/platform/integration/overview",
    "Integration, credential, secret-encryption and webhook health across the platform",
    P,
)
def pl_integration(c):
    return c.v.integration.platform_overview(c.actor)


@route(
    "POST",
    f"{API}/platform/integration/requeue-dead-letter",
    "Requeue every dead-lettered outbound portal event",
    P,
)
def pl_requeue(c):
    return c.v.integration.requeue_all_dead_letter(c.actor)
