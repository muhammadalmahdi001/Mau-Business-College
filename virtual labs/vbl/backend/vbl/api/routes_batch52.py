"""Batch 52 - routes for connections, identity provider sign-in, LTI, payments, OneRoster, provider attendance, fines and ISBN, verified curriculum
references, the portal rubric map and the Socratic reply. Handlers hold no rules."""

import base64
import binascii
import json
import urllib.parse

from ..errors import ValidationFailed
from .routes import API, Resp, route
from .routes_ops import INT, STR

OPT, OPTI, OPTB, OBJ = (str, False), (int, False), (bool, False), (dict, False)
CN, ID, PAY, ONE, ATT, LIB, CUR, LTI = (
    "Connections",
    "Identity provider",
    "Payments",
    "OneRoster",
    "Live attendance",
    "Library lending",
    "Curriculum",
    "LTI",
)


def _form(c):
    """LTI platforms post forms; accept JSON too."""
    raw = c.raw if isinstance(c.raw, str) else (c.raw or b"").decode("utf-8", "replace")
    if raw.lstrip().startswith("{"):
        try:
            return json.loads(raw)
        except ValueError:
            raise ValidationFailed("body is not valid JSON")
    return {k: v[0] for k, v in urllib.parse.parse_qs(raw).items()}


@route(
    "GET",
    f"{API}/connectors",
    "Which outside connections are set up (administrators); secrets are never returned",
    CN,
)
def b52_conn_list(c):
    return {"items": c.v.connectors.list(c.actor)}


@route(
    "PUT",
    f"{API}/connectors/{{kind}}",
    "Set up or change a connection: MODEL, OIDC, LTI, ONEROSTER, ZOOM, ISBN, PAYMENT (administrators)",
    CN,
    body={"config": OBJ, "secrets": OBJ, "enabled": OPTB},
)
def b52_conn_put(c):
    return c.v.connectors.put(
        c.actor,
        c.params["kind"],
        c.body.get("config"),
        c.body.get("secrets"),
        c.body.get("enabled", True),
    )


@route(
    "GET",
    f"{API}/connectors/{{kind}}",
    "One connection's settings (secrets show only whether they are set)",
    CN,
)
def b52_conn_get(c):
    return c.v.connectors.view(c.actor, c.params["kind"])


@route("DELETE", f"{API}/connectors/{{kind}}", "Remove a connection", CN)
def b52_conn_del(c):
    c.v.connectors.delete(c.actor, c.params["kind"])
    return {"deleted": True}


@route(
    "POST",
    f"{API}/ai/model/test",
    "Ping the configured language model (administrators)",
    CN,
)
def b52_model_test(c):
    return c.v.models.test(c.actor)


# ---- IN003 / IN014
@route(
    "POST",
    f"{API}/auth/oidc/start",
    "Start sign-in with the institution's identity provider; returns the provider URL",
    ID,
    auth="public",
    body={"institution_code": STR},
)
def b52_oidc_start(c):
    return c.v.oidc.start(c.body["institution_code"])


@route(
    "POST",
    f"{API}/auth/oidc/callback",
    "Finish sign-in: the code and state the provider sent back; returns a Lab token",
    ID,
    auth="public",
    body={"state": STR, "code": STR},
)
def b52_oidc_cb(c):
    return c.v.oidc.callback(c.body["state"], c.body["code"])


@route(
    "POST",
    f"{API}/me/identities/link",
    "Start linking your provider identity to this account",
    ID,
)
def b52_oidc_link(c):
    return c.v.oidc.start_link(c.actor)


@route("GET", f"{API}/me/identities", "Provider identities linked to you", ID)
def b52_idents(c):
    return {"items": c.v.oidc.identities(c.actor)}


@route("DELETE", f"{API}/me/identities", "Unlink your provider identities", ID)
def b52_unlink(c):
    return c.v.oidc.unlink(c.actor)


# ---- IN001 LTI 1.3
@route(
    "POST",
    f"{API}/lti/key",
    "Generate the Lab's LTI signing key (administrators); returns the public key set",
    LTI,
)
def b52_lti_key(c):
    return c.v.lti.generate_key(c.actor)


@route(
    "GET",
    f"{API}/lti/{{institution_code}}/jwks",
    "The Lab's public LTI key set",
    LTI,
    auth="public",
)
def b52_lti_jwks(c):
    return c.v.lti.jwks(c.params["institution_code"])


@route(
    "POST",
    f"{API}/lti/{{institution_code}}/login",
    "LTI third-party login initiation (called by the LMS)",
    LTI,
    auth="public",
    raw_body=True,
)
def b52_lti_login(c):
    return c.v.lti.login_initiation(c.params["institution_code"], _form(c))


@route(
    "POST",
    f"{API}/lti/{{institution_code}}/launch",
    "LTI resource link launch (called by the LMS); returns a Lab token",
    LTI,
    auth="public",
    raw_body=True,
)
def b52_lti_launch(c):
    f = _form(c)
    return c.v.lti.launch(
        c.params["institution_code"], f.get("id_token", ""), f.get("state", "")
    )


@route(
    "POST",
    f"{API}/lti/launches/{{launch_id}}/score",
    "Send a student's score back to the LMS (staff)",
    LTI,
    body={"score": (object, True), "max_score": (object, False), "comment": OPT},
)
def b52_lti_score(c):
    return c.v.lti.send_score(
        c.actor,
        c.params["launch_id"],
        c.body["score"],
        c.body.get("max_score", 100.0),
        c.body.get("comment"),
    )


@route(
    "GET",
    f"{API}/lti/passbacks",
    "Scores sent to the LMS (staff)",
    LTI,
    query=("launch_id",),
)
def b52_lti_pb(c):
    return {"items": c.v.lti.passbacks(c.actor, c.query.get("launch_id"))}


# ---- IN009
@route(
    "POST",
    f"{API}/companies/{{company_id}}/payments",
    "Ask a customer to pay an invoice from their phone (idempotent)",
    PAY,
    body={
        "invoice_id": STR,
        "phone": STR,
        "idempotency_key": STR,
        "amount_minor": OPTI,
    },
)
def b52_pay(c):
    return Resp(
        c.v.payments.request(
            c.actor,
            c.params["company_id"],
            c.body["invoice_id"],
            c.body["phone"],
            c.body["idempotency_key"],
            c.body.get("amount_minor"),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/payments",
    "Payment requests (yours; staff see the institution's)",
    PAY,
    query=("company_id",),
)
def b52_pay_list(c):
    return {"items": c.v.payments.list(c.actor, c.query.get("company_id"))}


@route(
    "GET", f"{API}/payments/{{request_id}}", "One payment request with its events", PAY
)
def b52_pay_get(c):
    return c.v.payments.get(c.actor, c.params["request_id"])


@route(
    "POST",
    f"{API}/payments/{{request_id}}/sandbox-answer",
    "Sandbox only: the simulated customer answers the prompt",
    PAY,
)
def b52_pay_sbx(c):
    return c.v.payments.complete_sandbox(c.actor, c.params["request_id"])


@route(
    "POST",
    f"{API}/payments/{{request_id}}/refresh",
    "Ask the provider about a pending payment",
    PAY,
)
def b52_pay_refresh(c):
    return c.v.payments.refresh(c.actor, c.params["request_id"])


@route(
    "POST",
    f"{API}/payments/{{request_id}}/retry-receipt",
    "Post the receipt for a paid request whose receipt failed",
    PAY,
)
def b52_pay_retry(c):
    return c.v.payments.retry_receipt(c.actor, c.params["request_id"])


@route(
    "POST",
    f"{API}/payments/callback/{{institution_code}}/{{token}}",
    "M-Pesa result callback (secret in the path)",
    PAY,
    auth="public",
    raw_body=True,
)
def b52_pay_cb(c):
    return c.v.payments.callback(
        c.params["institution_code"], c.params["token"], _form(c)
    )


# ---- IN002
@route(
    "POST",
    f"{API}/oneroster/sync",
    "Pull students from the OneRoster service and apply them as a roster (administrators)",
    ONE,
    body={"confirm_bulk": OPTB},
)
def b52_or_sync(c):
    return c.v.oneroster.sync(c.actor, bool(c.body.get("confirm_bulk")))


@route("GET", f"{API}/oneroster/runs", "OneRoster sync history", ONE)
def b52_or_runs(c):
    return {"items": c.v.oneroster.runs(c.actor)}


# ---- IN007
@route(
    "POST",
    f"{API}/videos/{{video_id}}/attendance/import",
    "Import a Zoom, Teams or Meet attendance report (base64 file)",
    ATT,
    body={"report_b64": STR, "min_present": OPTI},
)
def b52_att_import(c):
    try:
        data = base64.b64decode(c.body["report_b64"], validate=True)
    except (binascii.Error, ValueError):
        raise ValidationFailed("report_b64 is not valid base64")
    return c.v.attendance_import.import_report(
        c.actor, c.params["video_id"], data, c.body.get("min_present")
    )


@route(
    "POST",
    f"{API}/videos/{{video_id}}/attendance/pull-zoom",
    "Read attendance from Zoom's report API",
    ATT,
    body={"meeting_id": STR, "min_present": OPTI},
)
def b52_att_zoom(c):
    return c.v.attendance_import.pull_zoom(
        c.actor, c.params["video_id"], c.body["meeting_id"], c.body.get("min_present")
    )


@route(
    "GET",
    f"{API}/videos/{{video_id}}/attendance/imports",
    "Attendance imports for a session",
    ATT,
)
def b52_att_imports(c):
    return {"items": c.v.attendance_import.imports(c.actor, c.params["video_id"])}


# ---- IN008
@route("GET", f"{API}/library/fine-policy", "The library fine policy", LIB)
def b52_fp_get(c):
    return c.v.fines.policy(c.actor)


@route(
    "PUT",
    f"{API}/library/fine-policy",
    "Set the fine policy (administrators): per day, cap, grace days, borrowing block",
    LIB,
    body={
        "per_day_minor": INT,
        "cap_minor": INT,
        "grace_days": OPTI,
        "block_at_minor": OPTI,
        "currency": OPT,
    },
)
def b52_fp_put(c):
    b = c.body
    return c.v.fines.set_policy(
        c.actor,
        b["per_day_minor"],
        b["cap_minor"],
        b.get("grace_days", 0),
        b.get("block_at_minor"),
        b.get("currency", "KES"),
    )


@route(
    "GET",
    f"{API}/library/fines",
    "Fines: staff see the institution's, a student their own",
    LIB,
    query=("student_id", "status"),
)
def b52_fines(c):
    return {
        "items": c.v.fines.list(
            c.actor, c.query.get("student_id"), c.query.get("status")
        )
    }


@route(
    "POST",
    f"{API}/library/fines/{{fine_id}}/settle",
    "Mark a fine PAID or WAIVED (a waiver needs a note)",
    LIB,
    body={"how": STR, "note": OPT},
)
def b52_fine_settle(c):
    return c.v.fines.settle(
        c.actor, c.params["fine_id"], c.body["how"], c.body.get("note")
    )


@route(
    "GET",
    f"{API}/library/isbn/{{isbn}}",
    "Look an ISBN up in the catalogue service (staff)",
    LIB,
)
def b52_isbn(c):
    return c.v.fines.lookup_isbn(c.actor, c.params["isbn"])


@route(
    "POST",
    f"{API}/library/items/{{item_id}}/enrich",
    "Fill blank fields of an item from the ISBN lookup",
    LIB,
)
def b52_enrich(c):
    return c.v.fines.enrich_item(c.actor, c.params["item_id"])


# ---- AD012
@route(
    "POST",
    f"{API}/competencies/mappings/{{mapping_id}}/references",
    "Propose an official reference for a mapping",
    CUR,
    body={
        "reference_code": STR,
        "document_title": STR,
        "source_url": STR,
        "edition": STR,
    },
)
def b52_ref_prop(c):
    b = c.body
    return Resp(
        c.v.curriculum_refs.propose(
            c.actor,
            c.params["mapping_id"],
            b["reference_code"],
            b["document_title"],
            b["source_url"],
            b["edition"],
        ),
        201,
    )


@route(
    "GET",
    f"{API}/curriculum/references/coverage",
    "Which mappings have a verified official reference",
    CUR,
)
def b52_ref_cov(c):
    return c.v.curriculum_refs.coverage(c.actor)


@route(
    "GET",
    f"{API}/curriculum/references",
    "Proposed and verified references",
    CUR,
    query=("status", "mapping_id"),
)
def b52_ref_list(c):
    return {
        "items": c.v.curriculum_refs.list(
            c.actor, c.query.get("status"), c.query.get("mapping_id")
        )
    }


@route(
    "POST",
    f"{API}/curriculum/references/{{ref_id}}/verify",
    "Verify a reference (a different person from the proposer)",
    CUR,
    body={"note": STR, "check_link": OPTB},
)
def b52_ref_verify(c):
    return c.v.curriculum_refs.verify(
        c.actor, c.params["ref_id"], c.body["note"], c.body.get("check_link", True)
    )


@route(
    "POST",
    f"{API}/curriculum/references/{{ref_id}}/reject",
    "Reject a proposed reference",
    CUR,
    body={"note": STR},
)
def b52_ref_reject(c):
    return c.v.curriculum_refs.reject(c.actor, c.params["ref_id"], c.body["note"])


@route(
    "POST",
    f"{API}/curriculum/references/{{ref_id}}/retire",
    "Retire a verified reference",
    CUR,
    body={"note": STR},
)
def b52_ref_retire(c):
    return c.v.curriculum_refs.retire(c.actor, c.params["ref_id"], c.body["note"])


# ---- VBI027
@route(
    "PUT",
    f"{API}/competencies/{{competency_id}}/portal-rubric-map",
    "Map the rubric's criteria onto the portal's numeric rubric criteria",
    "Integration",
    body={"items": (list, True)},
)
def b52_rm_put(c):
    return c.v.rubric_map.set_map(c.actor, c.params["competency_id"], c.body["items"])


@route(
    "GET",
    f"{API}/competencies/{{competency_id}}/portal-rubric-map",
    "The rubric map and any unmapped criteria",
    "Integration",
)
def b52_rm_get(c):
    return c.v.rubric_map.get_map(c.actor, c.params["competency_id"])


# ---- AI029
@route(
    "POST",
    f"{API}/assist/runs/{{run_id}}/socratic-reply",
    "The tutor's next question about the student's answer",
    "AI assistants",
    body={"stage": STR, "question": STR, "answer": STR},
)
def b52_socratic(c):
    return c.v.assist.socratic_reply(
        c.actor,
        c.params["run_id"],
        c.body["stage"],
        c.body["question"],
        c.body["answer"],
    )
