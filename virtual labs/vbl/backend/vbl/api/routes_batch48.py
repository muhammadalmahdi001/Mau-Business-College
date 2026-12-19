"""Batch 48 - backend: routes for service methods that were built but never reachable over HTTP, found by comparing every public
service method with every route and every other caller (`tools/orphan_audit.py`).

Orphans closed here: warehouse stock placement (`enterprise.place_stock`), assessor annotations (`assessment.add_annotation`,
`list_annotations`), company restructure (`company.restructure_company`), customer-onboarding steps, evidence submission from a company record,
CRM follow-ups due, documents linked to a record, paying a project expense, scenario-library draft edit, a party's balance, one tax transaction
and one journal template.

Handlers hold no rules: each calls one existing service as the signed-in person; the service enforces permission, tenant isolation, status guards
and audit.
"""

from ..errors import ValidationFailed
from ..security import require
from .routes import API, Raw, Resp, route
from .routes_batch41 import W
from .routes_ops import INT, STR, b, q, _p

OPT = (str, False)
DATE = (str, True)


# ================================================================================================ warehouse stock placement
WH = "Warehouse"
W(
    "POST",
    "/warehouses/{warehouse_id}/place-stock",
    "Assign company stock that has no warehouse yet to this warehouse (a transfer needs stock placed first)",
    WH,
    lambda c, co: (
        c.v.enterprise.place_stock(
            c.actor, co, _p(c, "warehouse_id"), c.body["product_id"], c.body["qty"]
        ),
        {
            "warehouse_id": _p(c, "warehouse_id"),
            "product_id": c.body["product_id"],
            "placed": c.body["qty"],
        },
    )[1],
    {"product_id": STR, "qty": INT},
    status=201,
)


# ================================================================================================ company hierarchy
@route(
    "POST",
    f"{API}/companies/{{company_id}}/restructure",
    "Place the company under a parent company (a subsidiary roll-up), or detach it with detach=true",
    "Company",
    body={"parent_company_id": OPT, "detach": (bool, False)},
)
def b48_restructure(c):
    parent, detach = c.body.get("parent_company_id"), bool(c.body.get("detach"))
    if bool(parent) == detach:
        raise ValidationFailed("send either parent_company_id or detach=true")
    c.v.company.restructure_company(
        c.actor, c.params["company_id"], None if detach else parent
    )
    return c.v.company.lifecycle_status(c.actor, c.params["company_id"])


# ================================================================================================ assessor annotations
AN = "Assessment"


@route(
    "POST",
    f"{API}/assessments/attempts/{{attempt_id}}/annotations",
    "An assessor's note on an attempt, optionally against one rubric criterion (not on a decided attempt, not on your own work)",
    AN,
    body={"comment": (str, True), "criterion_id": OPT},
)
def b48_annotate(c):
    return Resp(
        {
            "id": c.v.assessment.add_annotation(
                c.actor,
                c.params["attempt_id"],
                c.body["comment"],
                c.body.get("criterion_id"),
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/assessments/attempts/{{attempt_id}}/annotations",
    "The notes on an attempt, oldest first (staff who can read all assessments)",
    AN,
)
def b48_annotations(c):
    return {"items": c.v.assessment.list_annotations(c.actor, c.params["attempt_id"])}


# ================================================================================================ company records
RC = "Company records"
W(
    "POST",
    "/records/{record_id}/complete-step",
    "Tick one step of a customer-onboarding record",
    RC,
    lambda c, co: (
        c.v.enterprise.complete_step(c.actor, co, _p(c, "record_id"), c.body["step"]),
        {"record_id": _p(c, "record_id"), "step": c.body["step"]},
    )[1],
    {"step": STR},
)
W(
    "POST",
    "/records/{record_id}/submit-evidence",
    "Freeze a snapshot of a company record as assessable evidence for a competency",
    RC,
    lambda c, co: c.v.enterprise.submit_evidence(
        c.actor, co, _p(c, "record_id"), c.body["competency_id"]
    ),
    {"competency_id": STR},
    status=201,
)
W(
    "GET",
    "/records/{record_id}/documents",
    "Documents linked to a record",
    RC,
    lambda c, co: {
        "items": c.v.enterprise.documents_for(c.actor, co, _p(c, "record_id"))
    },
)
W(
    "GET",
    "/crm/follow-ups-due",
    "Open CRM interactions whose follow-up date has arrived",
    RC,
    lambda c, co: {
        "items": c.v.enterprise.due_follow_ups(c.actor, co, _need_q(c, "as_of"))
    },
    ("as_of",),
)
W(
    "POST",
    "/projects/expenses/{record_id}/pay",
    "Pay a recorded project expense: posts a journal (expense account debit, bank credit)",
    RC,
    lambda c, co: {
        "journal_id": c.v.enterprise.pay_project_expense(
            c.actor,
            co,
            _p(c, "record_id"),
            c.body["date"],
            c.body.get("expense_account", "6200"),
            c.body.get("bank_account", "1000"),
        )
    },
    {"date": DATE, "expense_account": OPT, "bank_account": OPT},
    status=201,
)


def _need_q(c, name):
    v = q(c, name)
    if not v:
        raise ValidationFailed(f"query parameter {name} is required")
    return v


# ================================================================================================ ledgers, tax, templates
LG = "Ledgers"
W(
    "GET",
    "/ledgers/{ledger}/parties/{party_id}/balance",
    "One customer's (AR) or supplier's (AP) balance in minor units",
    LG,
    lambda c, co: {
        "ledger": _p(c, "ledger").upper(),
        "party_id": _p(c, "party_id"),
        "balance_minor": c.v.subledger.party_balance(
            c.actor, co, _p(c, "ledger").upper(), _p(c, "party_id")
        ),
    },
)
W(
    "GET",
    "/tax/transactions/{tax_transaction_id}",
    "One tax transaction with its tax code and direction",
    "Tax",
    lambda c, co: c.v.tax.get_transaction(c.actor, co, _p(c, "tax_transaction_id")),
)
W(
    "GET",
    "/journal-templates/{template_id}",
    "One journal template with its lines",
    "Journals",
    lambda c, co: c.v.journal_workflow.get_template(c.actor, co, _p(c, "template_id")),
)


# ================================================================================================ scenario library (platform)
@route(
    "PUT",
    f"{API}/platform/scenarios/{{key}}/{{version_no}}",
    "Edit a DRAFT library entry (a published version is never edited: start a new version)",
    "Platform",
    body={"definition": (dict, False), "title": OPT, "description": OPT},
)
def b48_scenario_update(c):
    if not c.body:
        raise ValidationFailed("send at least one of definition, title, description")
    vn = c.params["version_no"]
    if not vn.isdigit():
        raise ValidationFailed("version_no must be a whole number")
    c.v.scenario_library.update_entry(
        c.actor,
        c.params["key"],
        int(vn),
        c.body.get("definition"),
        c.body.get("title"),
        c.body.get("description"),
    )
    return {"status": "updated"}


# ================================================================================================ curriculum mappings: edit and delete
@route(
    "PUT",
    f"{API}/competencies/{{competency_id}}/mappings/{{mapping_id}}",
    "Edit a mapping (only the fields sent change; the Lab never fills in official_reference)",
    "Competency",
    body={
        "occupational_task": OPT,
        "evidence_type": OPT,
        "assessment_requirement": OPT,
        "official_reference": OPT,
    },
)
def b48_mapping_update(c):
    b = c.body
    return c.v.competency.update_mapping(
        c.actor,
        c.params["competency_id"],
        c.params["mapping_id"],
        b.get("occupational_task"),
        b.get("evidence_type"),
        b.get("assessment_requirement"),
        b.get("official_reference"),
    )


@route(
    "DELETE",
    f"{API}/competencies/{{competency_id}}/mappings/{{mapping_id}}",
    "Remove a mapping (a reason is required; the removed row stays in the audit trail)",
    "Competency",
    query=("reason",),
)
def b48_mapping_delete(c):
    c.v.competency.delete_mapping(
        c.actor,
        c.params["competency_id"],
        c.params["mapping_id"],
        c.query.get("reason"),
    )
    return {"status": "deleted"}


# ================================================================================================ role-play personas (AI001-AI026)
PS = "Role-play personas (rule-based)"


@route(
    "GET",
    f"{API}/personas",
    "The persona catalogue (AI001-AI026): tone, what satisfies each, what irritates it",
    PS,
)
def b48_persona_catalogue(c):
    return {"items": c.v.personas.catalogue(c.actor)}


@route(
    "POST",
    f"{API}/companies/{{company_id}}/persona-sessions",
    "Start a role-play with a persona. Seeded and rule-based; assessed=true gives staff an observation sheet (AI006)",
    PS,
    body={"persona": (str, True), "seed": (int, False), "assessed": (bool, False)},
)
def b48_persona_start(c):
    return Resp(
        c.v.personas.start(
            c.actor,
            c.params["company_id"],
            c.body["persona"],
            c.body.get("seed"),
            bool(c.body.get("assessed")),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/companies/{{company_id}}/persona-sessions",
    "The company's role-play sessions (students see their own)",
    PS,
    query=("limit", "offset"),
)
def b48_persona_list(c):
    from .routes import page

    return page(c, c.v.personas.list(c.actor, c.params["company_id"]))


@route(
    "GET",
    f"{API}/persona-sessions/{{session_id}}",
    "One role-play with its transcript",
    PS,
)
def b48_persona_get(c):
    return c.v.personas.get(c.actor, c.params["session_id"])


@route(
    "POST",
    f"{API}/persona-sessions/{{session_id}}/say",
    "Say something to the persona; it answers from the session's own facts",
    PS,
    body={"text": (str, True)},
)
def b48_persona_say(c):
    return c.v.personas.say(c.actor, c.params["session_id"], c.body["text"])


@route(
    "POST",
    f"{API}/persona-sessions/{{session_id}}/close",
    "End the conversation (scored on what was done so far)",
    PS,
)
def b48_persona_close(c):
    return c.v.personas.close(c.actor, c.params["session_id"])


@route(
    "GET",
    f"{API}/persona-sessions/{{session_id}}/observation",
    "Observation sheet for an assessed, finished role-play (staff). It decides nothing",
    PS,
)
def b48_persona_observation(c):
    return c.v.personas.observation(c.actor, c.params["session_id"])


@route(
    "POST",
    f"{API}/scenario-director/plan",
    "AI026: a seeded list of suggested events for a trainer; nothing is created",
    PS,
    body={"seed": (int, False), "events": (int, False), "days": (int, False)},
)
def b48_director(c):
    return c.v.personas.director_plan(
        c.actor, c.body.get("seed"), c.body.get("events", 4), c.body.get("days", 30)
    )


# ================================================================================================ my calendar feed (IN005)
@route(
    "GET",
    f"{API}/me/calendar.ics",
    "iCalendar feed of my deadlines, scenario-run deadlines and (students) attachment dates. One-way export",
    "Calendar",
    query=("as_of", "within_days"),
    response="ics",
)
def b48_my_ics(c):
    as_of = q(c, "as_of")
    if not as_of:
        raise ValidationFailed(
            "query parameter as_of is required (the feed is built for a stated date, never from the server clock)"
        )
    days = q(c, "within_days")
    if days is not None and not str(days).isdigit():
        raise ValidationFailed("within_days must be a whole number")
    return Raw(
        c.v.deadlines.mine_ics(c.actor, as_of, int(days) if days else 60).encode(),
        "text/calendar; charset=utf-8",
    )


# ================================================================================================ privacy, retention, secrets, backups (SXSEC017/018/019/020)
PV = "Privacy and security controls"
BOOL = (bool, True)


@route(
    "POST",
    f"{API}/privacy/consents",
    "Record your own consent, or its withdrawal, for a purpose (append-only; the latest record counts)",
    PV,
    body={"purpose": STR, "granted": BOOL},
)
def b48_consent_record(c):
    return Resp(
        {
            "id": c.v.secctl.record_consent(
                c.actor, c.body["purpose"], c.body["granted"]
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/privacy/consents",
    "Current consent per purpose: yours, or another person's for an administrator",
    PV,
    query=("user_id",),
)
def b48_consent_status(c):
    return {"consents": c.v.secctl.consent_status(c.actor, c.query.get("user_id"))}


@route(
    "POST",
    f"{API}/privacy/exports",
    "Ask for a copy of your own data (an administrator approves it first)",
    PV,
    body={"reason": STR, "user_id": OPT},
)
def b48_export_request(c):
    return Resp(
        {
            "id": c.v.secctl.request_export(
                c.actor, c.body["reason"], c.body.get("user_id")
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/assessments/decided",
    "Attempts that have been decided: staff see the institution's, a student only their own (with whether feedback was released)",
    AN,
    query=("limit",),
)
def b51_decided(c):
    lim = c.query.get("limit")
    try:
        lim = 100 if lim in (None, "") else int(lim)
    except ValueError:
        lim = 0
    return {"items": c.v.assessment.decided(c.actor, lim)}


@route(
    "GET",
    f"{API}/privacy/exports",
    "Data-export requests: all for an administrator, your own for anyone else (the data itself is only returned by fulfil)",
    PV,
    query=("status",),
)
def b51_export_list(c):
    return {"items": c.v.secctl.list_exports(c.actor, c.query.get("status"))}


@route(
    "POST",
    f"{API}/privacy/exports/{{request_id}}/decision",
    "Approve or refuse a data-export request (administrators)",
    PV,
    body={"approve": BOOL, "reason": OPT},
)
def b48_export_decide(c):
    return c.v.secctl.decide_export(
        c.actor, c.params["request_id"], c.body["approve"], c.body.get("reason")
    )


@route(
    "POST",
    f"{API}/privacy/exports/{{request_id}}/fulfil",
    "Download the approved export: once, and only by the person who asked",
    PV,
)
def b48_export_fulfil(c):
    return c.v.secctl.fulfil_export(c.actor, c.params["request_id"])


@route(
    "PUT",
    f"{API}/privacy/retention/{{subject}}",
    "Set how many days a kind of record is kept before the retention run may purge it",
    PV,
    body={"days": INT},
)
def b48_retention_set(c):
    return c.v.secctl.set_retention_rule(c.actor, c.params["subject"], c.body["days"])


@route(
    "GET",
    f"{API}/privacy/retention",
    "The retention rules that are set, and how many records are past each one on the stated date (administrators; read only, nothing is purged)",
    PV,
    query=("as_at",),
)
def b51_retention_report(c):
    from ..services.security_controls import RETENTION

    return {
        "items": c.v.secctl.retention_report(c.actor, c.query.get("as_at")),
        "subjects": sorted(RETENTION),
    }


@route(
    "POST",
    f"{API}/privacy/retention/apply",
    "Run the retention rules now (as_at is for rehearsals; default is the server clock)",
    PV,
    body={"as_at": OPT},
)
def b48_retention_apply(c):
    return {"purged": c.v.secctl.apply_retention(c.actor, c.body.get("as_at"))}


@route(
    "GET",
    f"{API}/security/uploads",
    "Uploads that were scanned, with what the scan found",
    PV,
    query=("status",),
)
def b48_uploads(c):
    return {"items": c.v.secctl.list_uploads(c.actor, c.query.get("status"))}


@route(
    "POST",
    f"{API}/security/secrets",
    "Register a secret in the rotation inventory. Only a short fingerprint is stored, never the value",
    PV,
    body={"name": STR, "value": STR, "rotate_every_days": (int, False), "owner": OPT},
)
def b48_secret_register(c):
    b = c.body
    return Resp(
        {
            "id": c.v.secctl.register_secret(
                c.actor,
                b["name"],
                b["value"],
                b.get("rotate_every_days", 90),
                b.get("owner"),
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/security/secrets/due",
    "Secrets whose rotation is due",
    PV,
    query=("as_at",),
)
def b48_secrets_due(c):
    return {"items": c.v.secctl.secrets_due(c.actor, c.query.get("as_at"))}


@route(
    "POST",
    f"{API}/security/suspicious-logins/scan",
    "Flag people with many devices or sessions in a recent window (safe to repeat)",
    PV,
    body={
        "window_minutes": (int, False),
        "device_threshold": (int, False),
        "session_threshold": (int, False),
    },
)
def b48_scan_logins(c):
    b = c.body
    return {
        "flagged": c.v.secctl.scan_suspicious_logins(
            c.actor,
            b.get("window_minutes", 60),
            b.get("device_threshold", 3),
            b.get("session_threshold", 10),
        )
    }


@route(
    "POST",
    f"{API}/platform/backups",
    "Copy the live database into the configured backup folder (VBL_BACKUP_DIR) and verify the copy. No path is accepted over HTTP. encrypt=true seals it with the data key; left out, it is sealed when VBL_DATA_KEY is set",
    "Platform",
    body={"encrypt": (bool, False)},
)
def b48_backup_create(c):
    import os

    require(
        c.actor, "platform.backup"
    )  # check who is asking BEFORE saying anything about how the server is configured
    d = os.environ.get("VBL_BACKUP_DIR")
    if not d:
        from ..errors import Conflict

        raise Conflict(
            "VBL_BACKUP_DIR is not set on the server, so no backup folder is configured"
        )
    return Resp(c.v.secctl.create_backup(c.actor, d, c.body.get("encrypt")), 201)


@route(
    "GET",
    f"{API}/platform/backups",
    "Backups taken, newest first, with the last verification",
    "Platform",
)
def b48_backup_list(c):
    return {"items": c.v.secctl.list_backups(c.actor)}


@route(
    "POST",
    f"{API}/platform/backups/{{backup_id}}/verify",
    "Re-check a backup's hash and that it opens",
    "Platform",
)
def b48_backup_verify(c):
    return c.v.secctl.verify_backup(c.actor, c.params["backup_id"])


# ================================================================================================ AI governance: prompts, memory, evaluations (AI041/044/056/057)
AG = "AI governance"
LIST = (list, False)


@route(
    "POST",
    f"{API}/ai/prompts",
    "Draft a new version of a governed prompt (a second person must approve it before it can be active)",
    AG,
    body={"key": STR, "body": STR, "variables": LIST},
)
def b48_prompt_create(c):
    return Resp(
        c.v.ai.create_prompt(
            c.actor, c.body["key"], c.body["body"], c.body.get("variables", ())
        ),
        201,
    )


@route(
    "GET",
    f"{API}/ai/prompts",
    "Prompt versions, optionally for one key",
    AG,
    query=("key",),
)
def b48_prompt_list(c):
    return {"items": c.v.ai.list_prompts(c.actor, c.query.get("key"))}


@route(
    "POST",
    f"{API}/ai/prompts/{{prompt_id}}/approve",
    "Approve a prompt version (not by its author)",
    AG,
)
def b48_prompt_approve(c):
    return c.v.ai.approve_prompt(c.actor, c.params["prompt_id"])


@route(
    "POST",
    f"{API}/ai/prompts/{{prompt_id}}/activate",
    "Make an approved prompt version the live one",
    AG,
)
def b48_prompt_activate(c):
    return c.v.ai.activate_prompt(c.actor, c.params["prompt_id"])


@route(
    "POST",
    f"{API}/ai/memory",
    "Store one short fact in an AI actor's role or company memory",
    AG,
    body={"scope": STR, "subject_id": STR, "actor_key": STR, "fact": STR},
)
def b48_ai_remember(c):
    b = c.body
    return Resp(
        {
            "id": c.v.ai.remember(
                c.actor, b["scope"], b["subject_id"], b["actor_key"], b["fact"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{API}/ai/evals/cases",
    "Add a case to the AI evaluation set",
    AG,
    body={"name": STR, "actor_key": STR, "input_text": STR, "checks": (dict, True)},
)
def b48_eval_case(c):
    b = c.body
    return Resp(
        {
            "id": c.v.ai.add_eval_case(
                c.actor, b["name"], b["actor_key"], b["input_text"], b["checks"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{API}/ai/evals/run",
    "Run the evaluation set against the current prompts and providers (a regression run)",
    AG,
    body={"prompt_key": OPT},
)
def b48_eval_run(c):
    return c.v.ai.run_evals(c.actor, c.body.get("prompt_key"))


# ================================================================================================ registers, assessment, ledger controls, alerts
def _ret(x, key="result"):
    """Shape a service result for JSON: objects as they are, lists as items, nothing as a status, a bare value under `key`."""
    if isinstance(x, (dict, list)):
        return {"items": x} if isinstance(x, list) else x
    return {"status": "done"} if x is None else {key: x}


SC = "Scenarios"
AT = "Attachment"
ASM = "Assessment"


@route(
    "GET",
    f"{API}/students/{{student_id}}/next-steps",
    "Server-side 'what to do next' for a student (you, or staff for a student)",
    "Students",
)
def b48_next_steps(c):
    return _ret(c.v.registers.recommend_next(c.actor, c.params["student_id"]), "steps")


@route(
    "POST",
    f"{API}/students/{{student_id}}/placement-suggestions",
    "Suggest open placement opportunities that match stated interests",
    AT,
    body={"interests": (list, True)},
)
def b48_suggest_placements(c):
    return _ret(
        c.v.registers.suggest_placements(
            c.actor, c.params["student_id"], c.body["interests"]
        ),
        "suggestions",
    )


@route(
    "POST",
    f"{API}/attachments/placements/{{placement_id}}/extend",
    "Extend a placement's end date (a reason is required)",
    AT,
    body={"new_end_date": DATE, "reason": STR},
)
def b48_placement_extend(c):
    return _ret(
        c.v.registers.extend_placement(
            c.actor, c.params["placement_id"], c.body["new_end_date"], c.body["reason"]
        )
    )


@route(
    "POST",
    f"{API}/assessments/events/{{event_id}}/allocate",
    "Allocate an assessor to an assessment event (capped by their open load)",
    ASM,
    body={"assessor_id": STR, "max_open": (int, False)},
)
def b48_allocate_assessor(c):
    return _ret(
        c.v.registers.allocate_assessor(
            c.actor,
            c.params["event_id"],
            c.body["assessor_id"],
            c.body.get("max_open", 10),
        )
    )


@route(
    "POST",
    f"{API}/assessments/attempts/{{attempt_id}}/start-review",
    "An assessor takes an attempt into review",
    ASM,
)
def b48_start_review(c):
    return _ret(c.v.assessment.start_review(c.actor, c.params["attempt_id"]))


@route(
    "POST",
    f"{API}/workplace-evidence/{{record_id}}/promote",
    "Turn verified workplace evidence into competency evidence",
    ASM,
    body={"competency_id": STR},
)
def b48_promote_workplace(c):
    return _ret(
        c.v.registers.promote_workplace_evidence(
            c.actor, c.params["record_id"], c.body["competency_id"]
        ),
        "evidence_id",
    )


@route(
    "GET",
    f"{API}/scenarios/overdue-runs",
    "Active scenario runs past their deadline on the stated date",
    SC,
    query=("as_of",),
)
def b48_overdue_runs(c):
    return _ret(c.v.registers.overdue_runs(c.actor, _need_q(c, "as_of")))


@route(
    "POST",
    f"{API}/scenarios/random-run",
    "Start a run from a randomly chosen published template (seeded, so it can be repeated)",
    SC,
    body={"seed": INT, "domain": OPT, "difficulty": OPT, "student_id": OPT},
)
def b48_random_run(c):
    b = c.body
    return Resp(
        _ret(
            c.v.registers.random_run(
                c.actor,
                b["seed"],
                b.get("domain"),
                b.get("difficulty"),
                b.get("student_id"),
            ),
            "run_id",
        ),
        201,
    )


@route(
    "POST",
    f"{API}/scenarios/runs/{{run_id}}/reset",
    "Reset a run to its first stage (staff; the old attempt stays in the history)",
    SC,
    body={"at": OPT},
)
def b48_reset_run(c):
    return _ret(c.v.registers.reset_run(c.actor, c.params["run_id"], c.body.get("at")))


@route(
    "POST",
    f"{API}/scenarios/templates/{{template_id}}/revise",
    "Start a new draft revision of a published template",
    SC,
)
def b48_revise_scenario(c):
    return Resp(
        _ret(
            c.v.registers.revise_scenario(c.actor, c.params["template_id"]),
            "template_id",
        ),
        201,
    )


@route(
    "GET",
    f"{API}/scenarios/templates/{{template_id}}/calibration",
    "How hard a template really is, from its finished runs (needs enough runs)",
    SC,
    query=("min_runs",),
)
def b48_calibrate(c):
    m = q(c, "min_runs")
    if m is not None and not str(m).isdigit():
        raise ValidationFailed("min_runs must be a whole number")
    return _ret(
        c.v.registers.calibrate_difficulty(
            c.actor, c.params["template_id"], int(m) if m else 3
        )
    )


@route(
    "POST",
    f"{API}/companies/{{company_id}}/apply-template/{{template_id}}",
    "Apply a company template (accounts and starting records) to a company",
    "Company",
)
def b48_apply_company_template(c):
    return _ret(
        c.v.registers.apply_company_template(
            c.actor, c.params["template_id"], c.params["company_id"]
        )
    )


LC = "Ledgers"


@route(
    "POST",
    f"{API}/companies/{{company_id}}/adjustments/simulate",
    "Show what an adjustment would do to the trial balance without posting it",
    LC,
    body={"lines": (list, True), "as_at": DATE},
)
def b48_simulate_adjustment(c):
    return _ret(
        c.v.ledger_controls.simulate_adjustment(
            c.actor, c.params["company_id"], c.body["lines"], c.body["as_at"]
        )
    )


@route(
    "GET",
    f"{API}/companies/{{company_id}}/export/financial-data",
    "Export journals and balances for a period as JSON or CSV (audited)",
    LC,
    query=("from_date", "to_date", "format"),
)
def b48_export_financial(c):
    return _ret(
        c.v.ledger_controls.export_financial_data(
            c.actor,
            c.params["company_id"],
            _need_q(c, "from_date"),
            _need_q(c, "to_date"),
            q(c, "format") or "json",
        )
    )


@route(
    "GET",
    f"{API}/companies/{{company_id}}/journals/{{journal_id}}/source-document",
    "The source document a journal was posted from",
    LC,
)
def b48_journal_source(c):
    return _ret(
        c.v.ledger_controls.journal_source_document(
            c.actor, c.params["company_id"], c.params["journal_id"]
        )
    )


@route(
    "POST",
    f"{API}/security/alerts/{{alert_id}}/acknowledge",
    "Acknowledge a login security alert for your institution, with an optional note",
    PV,
    body={"note": OPT},
)
def b48_ack_alert(c):
    return _ret(
        c.v.platform.acknowledge_alert(
            c.actor, c.params["alert_id"], c.body.get("note")
        )
    )


@route(
    "GET",
    f"{API}/security/alerts",
    "Login security alerts for your institution (administrators and auditors); acknowledged=true or false filters",
    PV,
    query=("acknowledged",),
)
def b48_alerts_list(c):
    a = q(c, "acknowledged")
    if a not in (None, "true", "false"):
        raise ValidationFailed("acknowledged must be true or false")
    return {
        "items": c.v.platform.list_security_alerts(
            c.actor, None if a is None else a == "true"
        )
    }


# ================================================================================================ company business flows that had no route
# Each handler calls one existing enterprise method; the method enforces permission, tenant isolation, status guards, the different-person rules and audit.
BF = "Business flows"
NUM = (int, False)


def _bad(msg):
    raise ValidationFailed(msg)


def _int_q(c, name, default):
    v = q(c, name)
    if v is None or v == "":
        return default
    if not str(v).lstrip("-").isdigit():
        raise ValidationFailed(f"{name} must be a whole number")
    return int(v)


W(
    "GET",
    "/delegations/active",
    "Who currently holds an employee's authority on a date (null when no live delegation)",
    BF,
    lambda c, co: {
        "delegate": c.v.enterprise.active_delegate(
            c.actor, co, _need_q(c, "employee_id"), _need_q(c, "on_date")
        )
    },
    query=("employee_id", "on_date"),
)
W(
    "GET",
    "/approvals/check",
    "Does this role satisfy the approval matrix for a document type and amount?",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.check_authorization(
            c.actor,
            co,
            _need_q(c, "document_type"),
            int(_need_q(c, "amount_minor"))
            if str(_need_q(c, "amount_minor")).lstrip("-").isdigit()
            else _bad("amount_minor must be a whole number"),
            _need_q(c, "approver_role"),
        ),
        "authorised",
    ),
    query=("document_type", "amount_minor", "approver_role"),
)
W(
    "POST",
    "/payroll/runs/{run_id}/apply-hr-inputs",
    "Recompute each draft payroll line from salary, approved overtime, absences and unpaid leave (safe to repeat)",
    BF,
    lambda c, co: _ret(c.v.enterprise.apply_hr_inputs(c.actor, co, _p(c, "run_id"))),
)
W(
    "POST",
    "/records/{record_id}/payroll-approve",
    "Final approval of a payroll-run record by a third person (not preparer or reviewer); posts the payroll journal",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.approve_payroll_run(
            c.actor, co, _p(c, "record_id"), c.body["date"]
        ),
        "journal_id",
    ),
    {"date": DATE},
)
W(
    "POST",
    "/records/{record_id}/approve-write-off",
    "Approve a bad-debt write-off (a different person from the requester): credit note, bad-debt expense",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.approve_write_off(
            c.actor,
            co,
            _p(c, "record_id"),
            c.body["date"],
            c.body.get("expense_account", "6700"),
        ),
        "credit_note_id",
    ),
    {"date": DATE, "expense_account": OPT},
)
W(
    "POST",
    "/records/{record_id}/pay-refund",
    "Pay an approved customer refund from the bank",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.pay_refund(
            c.actor,
            co,
            _p(c, "record_id"),
            c.body["date"],
            c.body.get("bank_account", "1000"),
        ),
        "journal_id",
    ),
    {"date": DATE, "bank_account": OPT},
)
W(
    "POST",
    "/records/{record_id}/receive-return",
    "Receive returned goods: resaleable stock is restocked, the customer gets a credit note",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.receive_return(
            c.actor, co, _p(c, "record_id"), c.body["date"], c.body["condition"]
        ),
        "credit_note_id",
    ),
    {"date": DATE, "condition": STR},
)
W(
    "POST",
    "/records/{record_id}/resolve-complaint",
    "Resolve a complaint: logs a CRM interaction and, if compensation is due, raises a pending refund request",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.resolve_complaint(
            c.actor,
            co,
            _p(c, "record_id"),
            c.body["resolution"],
            c.body.get("refund_amount_minor"),
        ),
        "refund_request_id",
    ),
    {"resolution": STR, "refund_amount_minor": NUM},
)
W(
    "POST",
    "/crm/leads/{lead_id}/assign",
    "Assign a lead to a sales employee",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.assign_lead(c.actor, co, _p(c, "lead_id"), c.body["employee_id"])
    ),
    {"employee_id": STR},
)
W(
    "POST",
    "/crm/leads/{lead_id}/auto-assign",
    "Give a lead to the rep of its territory with the fewest live leads",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.auto_assign_lead(c.actor, co, _p(c, "lead_id")), "employee_id"
    ),
)
W(
    "POST",
    "/crm/leads/{lead_id}/qualify",
    "BANT-score a lead (0-5 each, 12 or more qualifies)",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.qualify_lead(
            c.actor,
            co,
            _p(c, "lead_id"),
            c.body["budget"],
            c.body["authority"],
            c.body["need"],
            c.body["timeline"],
        )
    ),
    {"budget": INT, "authority": INT, "need": INT, "timeline": INT},
)
W(
    "POST",
    "/crm/segments/{segment_id}/refresh",
    "Recompute a customer segment's members for a period",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.refresh_segment(
            c.actor, co, _p(c, "segment_id"), c.body["from_date"], c.body["to_date"]
        )
    ),
    {"from_date": DATE, "to_date": DATE},
)
W(
    "POST",
    "/marketing/campaigns/{campaign_id}/simulate",
    "Deterministic funnel simulation (reach to revenue) from budget, channel and seed",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.simulate_campaign(
            c.actor, co, _p(c, "campaign_id"), c.body["seed"]
        )
    ),
    {"seed": INT},
)
W(
    "GET",
    "/purchasing/rfqs/{rfq_id}/evaluation",
    "Rank the submitted quotes by weighted price, delivery and quality",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.evaluate_rfq(
            c.actor,
            co,
            _p(c, "rfq_id"),
            _int_q(c, "w_price", 50),
            _int_q(c, "w_delivery", 25),
            _int_q(c, "w_quality", 25),
        )
    ),
    query=("w_price", "w_delivery", "w_quality"),
)
W(
    "POST",
    "/procurement/fraud-cases/raise",
    "Open a case for every procurement red flag in the period that has none yet",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.raise_fraud_cases(
            c.actor, co, c.body["from_date"], c.body["to_date"]
        ),
        "opened",
    ),
    {"from_date": DATE, "to_date": DATE},
)
W(
    "POST",
    "/documents/{doc_id}/dispose",
    "Dispose of a document whose retention period has ended",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.dispose_document(c.actor, co, _p(c, "doc_id"), c.body["as_of"])
    ),
    {"as_of": DATE},
)
W(
    "GET",
    "/audit/documentation-check",
    "Journals with a thin description, or manual journals with no source reference",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.documentation_check(
            c.actor,
            co,
            _need_q(c, "from_date"),
            _need_q(c, "to_date"),
            _int_q(c, "min_description", 8),
        )
    ),
    query=("from_date", "to_date", "min_description"),
)
W(
    "GET",
    "/receivables/expected-credit-loss",
    "Allowance for doubtful debts from the receivables ageing, with write-off candidates (90+ days)",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.expected_credit_loss(c.actor, co, _need_q(c, "as_at"))
    ),
    query=("as_at",),
)
W(
    "GET",
    "/skus/find",
    "Find a SKU by code or barcode",
    BF,
    lambda c, co: _ret(c.v.enterprise.find_sku(c.actor, co, _need_q(c, "code"))),
    query=("code",),
)
W(
    "POST",
    "/sales/invoices/from-prices",
    "Invoice a customer from the price lists (and an approved discount request), through the customer-contract gate",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.invoice_from_prices(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["lines"],
            c.body.get("discount_request_id"),
            c.body.get("revenue_account", "4000"),
        ),
        "invoice_id",
    ),
    {
        "customer_id": STR,
        "date": DATE,
        "lines": (list, True),
        "discount_request_id": OPT,
        "revenue_account": OPT,
    },
    status=201,
)
W(
    "POST",
    "/expense-claims/{claim_id}/pay",
    "Pay an approved expense claim: expense debit, bank credit, claim marked paid",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.pay_expense_claim(
            c.actor,
            co,
            _p(c, "claim_id"),
            c.body["date"],
            c.body["expense_account"],
            c.body.get("bank_account", "1000"),
        ),
        "journal_id",
    ),
    {"date": DATE, "expense_account": STR, "bank_account": OPT},
)
W(
    "POST",
    "/billing/subscriptions/run",
    "Invoice every active subscription that is due and move its next billing date (safe to repeat for a date)",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.run_recurring_billing(
            c.actor, co, c.body["as_of"], c.body.get("revenue_account", "4000")
        ),
        "invoices",
    ),
    {"as_of": DATE, "revenue_account": OPT},
)
W(
    "GET",
    "/hr/position-fit",
    "Required skills of a position against an employee's skills, with the planned training that closes each gap",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.position_fit(
            c.actor,
            co,
            _need_q(c, "employee_id"),
            _need_q(c, "position_id"),
            _int_q(c, "min_level", 3),
        )
    ),
    query=("employee_id", "position_id", "min_level"),
)
W(
    "POST",
    "/processes/{process_id}/start",
    "Run a business process through the workflow engine for a subject",
    BF,
    lambda c, co: _ret(
        c.v.enterprise.start_process(
            c.actor, co, _p(c, "process_id"), c.body["subject_ref"]
        ),
        "instance_id",
    ),
    {"subject_ref": STR},
    status=201,
)
