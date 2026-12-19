"""Batch 28 - IN015 import framework, IN010 accounting export and IN005 calendar feed over HTTP. Signed-in people only."""

from ..errors import ValidationFailed
from .routes import API, Raw, Resp, need, page, route

T = "Import / export"


@route(
    "GET",
    f"{API}/import/templates",
    "Importable targets, their columns and which are required",
    T,
)
def imp_templates(c):
    return c.v.exchange.templates()


@route(
    "POST",
    f"{API}/import/{{company_id}}/{{target}}/validate",
    "Check a CSV (sent as {csv, mapping}) and report every bad row. Nothing is imported yet",
    T,
    body={"csv": (str, True), "mapping": (dict, False)},
)
def imp_validate(c):
    return Resp(
        c.v.exchange.validate(
            c.actor,
            c.params["company_id"],
            c.params["target"],
            c.body["csv"],
            c.body.get("mapping"),
        ),
        201,
    )


@route(
    "POST",
    f"{API}/import/jobs/{{job_id}}/commit",
    "Import a validated file, all or nothing (skip_invalid=true imports only the good rows)",
    T,
    body={"skip_invalid": (bool, False)},
)
def imp_commit(c):
    return c.v.exchange.commit(
        c.actor, c.params["job_id"], bool(c.body.get("skip_invalid"))
    )


@route(
    "GET",
    f"{API}/import/{{company_id}}/jobs",
    "Import jobs for a company",
    T,
    query=("limit", "offset"),
)
def imp_jobs(c):
    return page(c, c.v.exchange.list_jobs(c.actor, c.params["company_id"]))


@route(
    "GET",
    f"{API}/export/{{company_id}}/journals.csv",
    "Journal lines as CSV (fmt=generic|xero)",
    T,
    query=("from_date", "to_date", "fmt"),
    response="csv",
)
def exp_journals(c):
    data = c.v.exchange.export_journals(
        c.actor,
        c.params["company_id"],
        need(c, "from_date"),
        need(c, "to_date"),
        c.query.get("fmt", "generic"),
    )
    return Raw(
        data.encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=journals.csv"},
    )


@route(
    "GET",
    f"{API}/export/{{company_id}}/chart.csv",
    "Chart of accounts as CSV",
    T,
    response="csv",
)
def exp_chart(c):
    return Raw(
        c.v.exchange.export_chart(c.actor, c.params["company_id"]).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=chart.csv"},
    )


@route(
    "GET",
    f"{API}/team/{{company_id}}/calendar.ics",
    "iCalendar feed of open request due dates (one-way export)",
    T,
    response="ics",
)
def team_ics(c):
    return Raw(
        c.v.team.calendar_ics(c.actor, c.params["company_id"]).encode(),
        "text/calendar; charset=utf-8",
    )


@route(
    "GET",
    f"{API}/export/{{company_id}}/hr-roster.csv",
    "Employee roster as CSV (HR integration; carries employee_no, so editing it and importing it back through the employees target updates people instead of duplicating them)",
    T,
    response="csv",
)
def exp_hr_roster(c):
    return Raw(
        c.v.exchange.export_hr_roster(c.actor, c.params["company_id"]).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=hr-roster.csv"},
    )


@route(
    "GET",
    f"{API}/export/{{company_id}}/payroll/{{run_id}}.csv",
    "One payroll run as CSV with a totals row",
    T,
    response="csv",
)
def exp_payroll(c):
    return Raw(
        c.v.exchange.export_payroll_register(
            c.actor, c.params["company_id"], c.params["run_id"]
        ).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=payroll.csv"},
    )


@route(
    "GET",
    f"{API}/export/{{company_id}}/hr-absence.csv",
    "Leave, overtime and attendance records as CSV, one row each, keyed by employee number (HR integration feed)",
    T,
    response="csv",
)
def exp_hr_absence(c):
    return Raw(
        c.v.exchange.export_hr_absence(c.actor, c.params["company_id"]).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=hr-absence.csv"},
    )
