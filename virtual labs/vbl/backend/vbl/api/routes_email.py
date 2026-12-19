"""Batch 29 - IN004 email integration over HTTP. Settings, suppression and the outbox are administrator-only; queueing needs company.manage."""

from ..errors import ValidationFailed
from .routes import API, Resp, page, route

T = "Email"


@route(
    "GET",
    f"{API}/email/settings",
    "Email sender and allowed recipient domains for this institution",
    T,
)
def email_settings(c):
    return c.v.email.settings(c.actor)


@route(
    "PUT",
    f"{API}/email/settings",
    "Set the sender and the ONLY domains the Lab may email",
    T,
    body={
        "from_address": (str, True),
        "allowed_domains": (list, True),
        "from_name": (str, False),
        "hourly_cap": (int, False),
        "enabled": (bool, False),
    },
)
def email_configure(c):
    b = c.body
    return c.v.email.configure(
        c.actor,
        b["from_address"],
        b["allowed_domains"],
        b.get("from_name"),
        b.get("hourly_cap", 200),
        b.get("enabled", True),
    )


@route(
    "POST",
    f"{API}/email/outbox",
    "Queue a plain-text email (trainers and administrators); a worker sends it",
    T,
    body={
        "to": (str, True),
        "subject": (str, True),
        "body": (str, True),
        "kind": (str, False),
        "ref": (str, False),
    },
)
def email_send(c):
    b = c.body
    return Resp(
        c.v.email.send(
            c.actor,
            b["to"],
            b["subject"],
            b["body"],
            b.get("kind", "notice"),
            b.get("ref"),
        ),
        202,
    )


@route(
    "GET",
    f"{API}/email/outbox",
    "The outbox (status=QUEUED|SENT|FAILED|CANCELLED)",
    T,
    query=("status", "limit", "offset"),
)
def email_list(c):
    return page(c, c.v.email.list_outbox(c.actor, c.query.get("status"), 500))


@route(
    "GET",
    f"{API}/email/outbox/{{email_id}}/preview",
    "The exact message that would go on the wire",
    T,
    response="text",
)
def email_preview(c):
    from .routes import Raw

    return Raw(
        c.v.email.preview(c.actor, c.params["email_id"]).encode(),
        "text/plain; charset=utf-8",
    )


@route("POST", f"{API}/email/outbox/{{email_id}}/cancel", "Cancel a queued email", T)
def email_cancel(c):
    return c.v.email.cancel(c.actor, c.params["email_id"])


@route(
    "POST", f"{API}/email/outbox/{{email_id}}/requeue", "Try a failed email again", T
)
def email_requeue(c):
    return c.v.email.requeue(c.actor, c.params["email_id"])


@route(
    "GET",
    f"{API}/email/stats",
    "Outbox counts, suppressed addresses and the age of the oldest queued message",
    T,
)
def email_stats(c):
    return c.v.email.stats(c.actor)


@route(
    "GET",
    f"{API}/email/suppressions",
    "Addresses the Lab will not email",
    T,
    query=("limit", "offset"),
)
def email_suppressions(c):
    return page(c, c.v.email.list_suppressed(c.actor))


@route(
    "POST",
    f"{API}/email/suppressions",
    "Stop emailing an address (cancels its queued mail)",
    T,
    body={"address": (str, True), "reason": (str, False)},
)
def email_suppress(c):
    if not isinstance(c.body["address"], str):
        raise ValidationFailed("address required")
    return Resp(
        c.v.email.suppress(c.actor, c.body["address"], c.body.get("reason", "opt-out")),
        201,
    )


@route(
    "DELETE",
    f"{API}/email/suppressions/{{address}}",
    "Allow emailing an address again",
    T,
)
def email_unsuppress(c):
    return c.v.email.unsuppress(c.actor, c.params["address"])
