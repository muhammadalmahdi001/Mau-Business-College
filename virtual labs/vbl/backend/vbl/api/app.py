"""HTTP adapter (FastAPI). STATUS: written in batch 1 but NOT executed — the build sandbox had no network,
so FastAPI could not be installed. Treat as unverified until `pytest`/TestClient contract tests (TE003/TE018) exist.
It contains no business rules: every route delegates to a domain service, which enforces permissions.
BATCH 26: the route table in vbl/api/routes.py is now the source of truth and is served by a stdlib WSGI adapter (vbl/api/wsgi.py) that IS
tested over real sockets. This FastAPI file is a subset kept for deployments that prefer FastAPI; tests/test_batch26_http.py fails if a
route here is missing from the table. Prefer the WSGI adapter.
Run:  VBL_SECRET=... PORTAL_SSO_SECRET=... PORTAL_WEBHOOK_SECRET=... VBL_DEFAULT_INSTITUTION_CODE=... VBL_DB=vbl.db uvicorn vbl.api.app:app

Batch 65 added the /integration/v1/* routes and /lab bridge page below (VBI
namespace). Same caveat applies: this sandbox still has no network, so
these routes are exercised by tests/test_integration.py calling
IntegrationService directly, NOT by an actual HTTP request through this
file — the FastAPI wiring itself remains unverified end-to-end."""

import os
from fastapi import Depends, FastAPI, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from ..container import VBL
from ..gateway import Gateway
from fastapi.responses import Response
from ..errors import AuthFailed, Forbidden, VBLError
from ..security import read_token
from ..api_version import CURRENT_API_VERSION, VERSION_HEADER, negotiate

app = FastAPI(title="Virtual Business Lab", version="0.1.0")
vbl = VBL(os.environ.get("VBL_DB", "vbl.db"))
gateway = Gateway(
    vbl
)  # batch 24: admission (token / API key, scopes, rate limits, error log)


@app.middleware("http")
async def _integration_version(request: Request, call_next):
    """VBI043 — only applied to /integration/* routes; the rest of the API is unaffected."""
    if request.url.path.startswith("/integration/"):
        ok, message = negotiate(request.headers.get("accept-version"))
        if not ok:
            return JSONResponse(
                status_code=400,
                content={"error": "UnsupportedVersion", "detail": message},
                headers={VERSION_HEADER: CURRENT_API_VERSION},
            )
        response = await call_next(request)
        response.headers[VERSION_HEADER] = CURRENT_API_VERSION
        return response
    return await call_next(request)


@app.exception_handler(VBLError)
async def _vbl_error(_: Request, exc: VBLError):
    return JSONResponse(
        status_code=exc.status,
        content={"error": type(exc).__name__, "detail": str(exc)},
    )


def actor(request: Request):
    p = gateway.authenticate(dict(request.headers))
    if p.kind != "user":
        raise AuthFailed("this route needs a signed-in user")
    if p.actor.limited:  # batch 26: an MFA-enrolment-only session; the MFA routes live in the WSGI adapter (vbl/api/wsgi.py)
        raise Forbidden("this session is limited to MFA enrolment")
    return p.actor


@app.exception_handler(Exception)
async def _unexpected(request: Request, exc: Exception):
    body, status = gateway.record_exception(None, request.url.path, exc)
    return JSONResponse(status_code=status, content=body)


class Login(BaseModel):
    email: str
    password: str
    code: str | None = None  # batch 26: TOTP code when MFA is enabled
    device: str | None = None


class GenerateCompany(BaseModel):
    seed: int
    industry: str = "Office supplies trading"
    currency: str = "KES"


class EvidenceIn(BaseModel):
    competency_id: str
    title: str
    content: str
    source_type: str
    source_ref: str
    company_id: str | None = None


class Decision(BaseModel):
    criteria_results: dict[str, bool]
    feedback: str = ""


@app.post("/api/v1/auth/login")
def login(body: Login, request: Request):
    gateway.throttle_login(request.client.host if request.client else None, body.email)
    tok = vbl.secctl.login(
        body.email, body.password, code=body.code, device=body.device
    )  # MFA is enforced inside PlatformService.login
    return {"token": tok, "limited": bool(read_token(tok).get("scp"))}


@app.get("/api/v1/companies")
def list_companies(a=Depends(actor), limit: int = 100, offset: int = 0):
    rows = vbl.company.list_companies(
        a
    )  # batch 27: same {items,total,limit,offset} envelope as the WSGI adapter
    limit = min(max(limit, 1), 500)
    return {
        "items": rows[offset : offset + limit],
        "total": len(rows),
        "limit": limit,
        "offset": max(offset, 0),
    }


@app.post("/api/v1/companies/generate")
def generate(body: GenerateCompany, a=Depends(actor)):
    return {
        "id": vbl.company.generate_company(a, body.seed, body.industry, body.currency)
    }


@app.get("/api/v1/companies/{company_id}/org")
def org(company_id: str, a=Depends(actor)):
    return vbl.company.org_structure(a, company_id)


@app.post("/api/v1/evidence")
def capture(body: EvidenceIn, a=Depends(actor)):
    return {"id": vbl.competency.capture_evidence(a, **body.model_dump())}


@app.get("/api/v1/evidence/{evidence_id}/verify")
def verify(evidence_id: str, a=Depends(actor)):
    ok, detail = vbl.competency.verify_evidence(a, evidence_id)
    return {"verified": ok, "detail": detail}


@app.post("/api/v1/assessments/submit/{evidence_id}")
def submit(evidence_id: str, a=Depends(actor)):
    return {"attempt_id": vbl.assessment.submit(a, evidence_id)}


@app.get("/api/v1/assessments/pending")
def pending(a=Depends(actor)):
    return vbl.assessment.pending(a)


@app.post("/api/v1/assessments/{attempt_id}/decision")
def decide(attempt_id: str, body: Decision, a=Depends(actor)):
    return {
        "outcome": vbl.assessment.decide(
            a, attempt_id, body.criteria_results, body.feedback
        )
    }


@app.get("/api/v1/portfolio/{student_id}")
def portfolio(student_id: str, a=Depends(actor)):
    return vbl.competency.export_portfolio(a, student_id)


# ---------------------------------------------------------------------------
# Batch 65 — Virtual Business Lab / MAU main-portal integration (VBI
# namespace). Same "no business rules here, only delegation" contract as
# everything above; IntegrationService and PlatformService do the actual
# work and enforce access control. Request/Response bodies are handled as
# raw dict/Request in the two webhook routes rather than pydantic models,
# since the wire format is owned by the portal side's signing.ts, not by
# this file, and a strict pydantic schema here would just be one more place
# for the two systems to drift out of sync with each other.
# ---------------------------------------------------------------------------
from fastapi import Body
from fastapi.responses import HTMLResponse


class SsoExchange(BaseModel):
    assertion: str


class CourseMapping(BaseModel):
    portal_unit_id: str
    portal_unit_code: str
    programme_id: str
    lab_unit_id: str | None = None
    cohort_id: str | None = None


@app.get("/integration/v1/health")
def integration_health():
    return {"status": "ok", "service": "virtual-business-lab"}


@app.post("/integration/v1/sso")
def sso_exchange(body: SsoExchange):
    """VBI008/009 — exchanges a portal-issued SSO assertion for a VBL session
    token. No password ever crosses this boundary."""
    return {"token": vbl.integration.sso_exchange(body.assertion)}


@app.post("/integration/v1/webhooks/portal")
async def portal_webhook(request: Request):
    """VBI011 — inbound portal->VBL events (enrollment.created,
    staff.assigned, student.status_changed). Signature-checked (against any
    ACTIVE PORTAL_TO_VBL credential — VBI010/045) and idempotent — see
    IntegrationService.handle_portal_event."""
    raw_body = (await request.body()).decode("utf-8")
    timestamp = request.headers.get("x-portal-timestamp", "")
    signature = request.headers.get("x-portal-signature")
    key_id = request.headers.get("x-portal-key-id")
    import json as _json

    event = _json.loads(raw_body) if raw_body else {}
    return vbl.integration.handle_portal_event(
        timestamp, raw_body, signature, event, key_id_hint=key_id
    )


@app.get("/integration/v1/outbox")
def integration_outbox(a=Depends(actor)):
    """VBI038 — pending/failed VBL->portal events, for an institution_admin
    to inspect on a sync dashboard (VBI039 manual resync is: fix the
    underlying mapping, then re-run tools/sync_worker.py, which will pick
    the same PENDING rows back up)."""
    from ..security import require

    require(a, "user.manage")
    return vbl.integration.pending_outbound(limit=100)


@app.get("/integration/v1/dashboard")
def integration_dashboard(a=Depends(actor)):
    """VBI037/038 — health colour, event counts by direction/status, mappings, credentials."""
    return vbl.integration.dashboard(a)


@app.post("/integration/v1/resync/decisions")
def integration_resync_decisions(
    portal_student_id: str | None = None, a=Depends(actor)
):
    """VBI039 — send events for decisions made before the student/unit was mapped."""
    return {"sent": vbl.assessment.resync_unsent_decisions(a, portal_student_id)}


@app.get("/integration/v1/outbox/dead-letter")
def integration_dead_letter(a=Depends(actor)):
    """VBI016/040 — events that exhausted their automatic retries."""
    return vbl.integration.dead_letter_events(a)


@app.post("/integration/v1/outbox/{event_id}/requeue")
def integration_requeue(event_id: str, a=Depends(actor)):
    """VBI040 — Failed Event Recovery: pull one DEAD_LETTER event back into
    PENDING for sync_worker.py to retry on its next pass."""
    vbl.integration.requeue_dead_letter_event(a, event_id)
    return {"status": "requeued"}


@app.post("/integration/v1/courses")
def map_course(body: CourseMapping, a=Depends(actor)):
    """VBI003 — admin-facing course (Unit) mapping."""
    return {
        "id": vbl.integration.create_course_mapping(
            a,
            body.portal_unit_id,
            body.portal_unit_code,
            body.programme_id,
            body.lab_unit_id,
            body.cohort_id,
        )
    }


class IssueCredential(BaseModel):
    direction: str  # "PORTAL_TO_VBL" | "VBL_TO_PORTAL"
    notes: str | None = None


@app.post("/integration/v1/credentials")
def issue_credential(body: IssueCredential, a=Depends(actor)):
    """VBI010/045 — issue a new rotating webhook credential. The secret is
    returned in this response ONLY — it is never retrievable again."""
    return vbl.integration.issue_credential(a, body.direction, body.notes)


@app.get("/integration/v1/credentials")
def list_credentials(direction: str | None = None, a=Depends(actor)):
    return vbl.integration.list_credentials(a, direction)


@app.post("/integration/v1/credentials/{credential_id}/revoke")
def revoke_credential(credential_id: str, a=Depends(actor)):
    vbl.integration.revoke_credential(a, credential_id)
    return {"status": "revoked"}


@app.get("/lab", response_class=HTMLResponse)
def lab_bridge():
    """The SSO landing page a portal 'Launch Virtual Business Lab' button
    redirects to. VBL has no frontend yet (see audit doc) — this is a
    single static bridge page, not a substitute for one: it exchanges the
    assertion in the URL for a session token and shows the bare minimum
    (pending assessments for a trainer, companies for a student) so the
    handoff is demonstrably real rather than a stub that returns JSON.
    """
    static_path = os.path.join(os.path.dirname(__file__), "..", "static", "lab.html")
    with open(static_path, "r", encoding="utf-8") as fh:
        return fh.read()


# ---- Batch 24: printable documents (PDF), print log and verification ------------------------------------------
@app.get("/api/v1/print/catalogue")
def print_catalogue(a=Depends(actor)):
    return vbl.printing.catalogue()


@app.post("/api/v1/print/{doc_type}")
def print_document(
    doc_type: str,
    params: dict | None = None,
    company_id: str | None = None,
    a=Depends(actor),
):
    out = vbl.printing.render(a, doc_type, company_id, **(params or {}))
    return Response(
        content=out["pdf"],
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{out["filename"]}"',
            "X-Verification": out["verification"],
        },
    )


@app.get("/api/v1/print/log/list")
def print_log(doc_type: str | None = None, a=Depends(actor)):
    return vbl.printing.list_prints(a, doc_type)


@app.get("/api/v1/print/verify/{code}")
def print_verify(code: str, a=Depends(actor)):
    return vbl.printing.reverify(a, code)


@app.get("/api/v1/public/health")
def public_health(request: Request):
    """API-key route (scope platform-level read via analytics:read): proves key auth + scope + rate limit end to end."""
    p = gateway.authenticate(dict(request.headers), scope="analytics:read")
    return {
        "status": "ok",
        "institution_id": p.institution_id,
        "remaining": p.remaining,
    }
