"""Batch 28 - VB100-VB102 over HTTP: team membership, department messages, interdepartmental requests. Signed-in people only."""

from .routes import API, Resp, page, route

T = "Team company"
P = f"{API}/team/{{company_id}}"


@route(
    "GET", f"{API}/team", "Companies I own or belong to", T, query=("limit", "offset")
)
def team_mine(c):
    return page(c, c.v.team.my_teams(c.actor))


@route("GET", f"{P}", "Team overview: members, department cover, gaps", T)
def team_overview(c):
    return c.v.team.team_overview(c.actor, c.params["company_id"])


@route(
    "POST",
    f"{P}/members",
    "Add a student to the team (lead or staff)",
    T,
    body={
        "student_id": (str, True),
        "department_id": (str, False),
        "title": (str, False),
    },
)
def team_add(c):
    return Resp(
        {
            "id": c.v.team.add_member(
                c.actor,
                c.params["company_id"],
                c.body["student_id"],
                c.body.get("department_id"),
                c.body.get("title", ""),
            )
        },
        201,
    )


@route(
    "PUT",
    f"{P}/members/{{student_id}}",
    "Place a member in a department",
    T,
    body={"department_id": (str, True), "title": (str, False)},
)
def team_assign(c):
    c.v.team.assign_member(
        c.actor,
        c.params["company_id"],
        c.params["student_id"],
        c.body["department_id"],
        c.body.get("title", ""),
    )
    return {"status": "assigned"}


@route(
    "DELETE",
    f"{P}/members/{{student_id}}",
    "Remove a member (a member may remove themselves)",
    T,
)
def team_remove(c):
    c.v.team.remove_member(c.actor, c.params["company_id"], c.params["student_id"])
    return {"status": "removed"}


@route(
    "GET", f"{P}/messages", "Department inbox", T, query=("unread", "limit", "offset")
)
def msg_inbox(c):
    return page(
        c,
        c.v.team.inbox(
            c.actor,
            c.params["company_id"],
            unread_only=c.query.get("unread") == "true",
            limit=500,
        ),
    )


@route(
    "POST",
    f"{P}/messages",
    "Send a message to a department (or everyone)",
    T,
    body={
        "subject": (str, True),
        "body": (str, True),
        "to_dept": (str, False),
        "from_dept": (str, False),
        "thread_id": (str, False),
    },
)
def msg_send(c):
    b = c.body
    return Resp(
        {
            "id": c.v.team.send_message(
                c.actor,
                c.params["company_id"],
                b["subject"],
                b["body"],
                b.get("to_dept"),
                b.get("from_dept"),
                b.get("thread_id"),
            )
        },
        201,
    )


@route("GET", f"{P}/messages/threads/{{thread_id}}", "A message thread", T)
def msg_thread(c):
    return {
        "items": c.v.team.thread(c.actor, c.params["company_id"], c.params["thread_id"])
    }


@route("POST", f"{P}/messages/{{message_id}}/read", "Mark a message read", T)
def msg_read(c):
    c.v.team.mark_read(c.actor, c.params["company_id"], c.params["message_id"])
    return {"status": "read"}


@route(
    "GET",
    f"{P}/requests",
    "Interdepartmental requests I can see",
    T,
    query=("status", "department_id", "limit", "offset"),
)
def req_list(c):
    return page(
        c,
        c.v.team.list_requests(
            c.actor,
            c.params["company_id"],
            c.query.get("status"),
            c.query.get("department_id"),
        ),
    )


@route(
    "POST",
    f"{P}/requests",
    "Raise a request to another department",
    T,
    body={
        "kind": (str, True),
        "title": (str, True),
        "detail": (str, False),
        "to_dept": (str, False),
        "due_date": (str, False),
        "from_dept": (str, False),
    },
)
def req_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.team.create_request(
                c.actor,
                c.params["company_id"],
                b["kind"],
                b["title"],
                b.get("detail", ""),
                b.get("to_dept"),
                b.get("due_date"),
                b.get("from_dept"),
            )
        },
        201,
    )


@route("GET", f"{P}/requests/report", "Workflow report: flows, overdue, cycle time", T)
def req_report(c):
    return c.v.team.workflow_report(c.actor, c.params["company_id"])


@route("GET", f"{P}/requests/{{request_id}}", "One request with its history", T)
def req_get(c):
    return c.v.team.get_request(c.actor, c.params["company_id"], c.params["request_id"])


@route(
    "POST",
    f"{P}/requests/{{request_id}}/transition",
    "Accept, start, complete, reject (reason) or cancel a request",
    T,
    body={"to_status": (str, True), "note": (str, False), "assignee": (str, False)},
)
def req_move(c):
    c.v.team.transition_request(
        c.actor,
        c.params["company_id"],
        c.params["request_id"],
        c.body["to_status"],
        c.body.get("note", ""),
        c.body.get("assignee"),
    )
    return c.v.team.get_request(c.actor, c.params["company_id"], c.params["request_id"])
