"""Batch 52 - closing the features that stayed partial or unbuilt because they needed an outside system or a rule nobody had written.

IN009 PaymentService        pay an AR invoice from a phone: a SANDBOX provider (deterministic, no network) and M-Pesa Daraja STK push through the outbound client;
                            idempotent requests, callback authenticated by a secret path token, amount re-checked, the receipt is posted through the ordinary subledger.
IN002 OneRosterService      pull students from a OneRoster 1.1 REST service (OAuth2 client credentials) and run them through the existing roster rules.
IN007 ProviderAttendance    read attendance from the meeting provider: Zoom / Teams / Meet report files, or Zoom's report API.
IN008 LibraryFines          per-day fines with grace, cap and a borrowing block; ISBN lookup against a catalogue service to fill blank fields.
AD012 CurriculumReferences  an official reference reaches a mapping only through a proposed -> verified record (different person, official host, edition, link check).
VBI027 PortalRubricMap      Lab met / not-met criteria mapped one by one onto the portal's numeric rubric criteria, carried on assessment.decided as `rubricScores`.
"""

import base64
import csv
import hashlib
import hmac
import io
import json
import re
import secrets
import urllib.parse
from datetime import date, datetime, timedelta, timezone

from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import Actor, require, require_institution
from .batch50 import _iso, _parse
from .connectors import ExternalError
from .integrations_offline import _safe, _text, isbn13

UTC = timezone.utc


def _human(actor):
    if actor is None or actor.kind != "human":
        raise Forbidden("signed-in people only")
    return require_institution(actor)


# ===================================================================================================== IN009 payments
PENDING, SUCCESS, FAILED, CANCELLED, TIMEOUT = (
    "PENDING",
    "SUCCESS",
    "FAILED",
    "CANCELLED",
    "TIMEOUT",
)
SANDBOX_RULES = {
    "0000": (FAILED, "1", "The balance is insufficient for the transaction"),
    "1111": (CANCELLED, "1032", "Request cancelled by user"),
    "9999": (TIMEOUT, "1037", "DS timeout: the customer did not respond"),
}


def normalise_phone(p):
    d = re.sub(r"[\s\-()]", "", str(p or ""))
    d = d[1:] if d.startswith("+") else d
    if re.fullmatch(r"0[17]\d{8}", d):
        d = "254" + d[1:]
    if not re.fullmatch(r"254[17]\d{8}", d):
        raise ValidationFailed(
            "phone must be a Kenyan mobile number such as 0712345678 or 254712345678"
        )
    return d


class PaymentService:
    def __init__(self, v):
        self.v, self.db = v, v.db
        self.clock = lambda: datetime.now(UTC)

    def _cfg(self, inst):
        cfg, sec = self.v.connectors.load(inst, "PAYMENT", required=False)
        if cfg is None:
            return {"provider": "SANDBOX"}, {}
        return cfg, sec

    def _view(self, r):
        return {
            k: r[k]
            for k in (
                "id",
                "company_id",
                "invoice_id",
                "amount_minor",
                "currency",
                "phone",
                "provider",
                "checkout_id",
                "status",
                "result_code",
                "result_desc",
                "provider_receipt",
                "receipt_id",
                "created_at",
                "updated_at",
            )
        }

    def _event(self, req_id, inst, kind, payload):
        self.db.insert(
            "payment_events",
            id=new_id(),
            request_id=req_id,
            institution_id=inst,
            kind=kind,
            payload=dumps(payload),
            created_at=now(),
        )

    def _invoice(self, company_id, invoice_id):
        d = self.db.one(
            "SELECT * FROM sl_documents WHERE id=? AND company_id=? AND ledger='AR' AND doc_type='INVOICE'",
            (invoice_id, company_id),
        )
        if not d:
            raise NotFound("invoice")
        paid = self.db.one(
            "SELECT COALESCE(SUM(amount_minor),0) s FROM sl_allocations WHERE invoice_id=?",
            (invoice_id,),
        )["s"]
        return d, d["amount_minor"] - paid

    def request(
        self, actor, company_id, invoice_id, phone, idempotency_key, amount_minor=None
    ):
        inst = _human(actor)
        co = self.v.company._company(actor, company_id, write=True)
        if not isinstance(idempotency_key, str) or not 8 <= len(idempotency_key) <= 80:
            raise ValidationFailed(
                "idempotency_key (8-80 characters) is required, so a repeated tap never charges twice"
            )
        phone = normalise_phone(phone)
        inv, outstanding = self._invoice(company_id, invoice_id)
        amount = outstanding if amount_minor is None else amount_minor
        if (
            isinstance(amount, bool)
            or not isinstance(amount, int)
            or amount <= 0
            or amount > outstanding
        ):
            raise ValidationFailed(
                f"amount must be a whole number of minor units from 1 to the outstanding {outstanding}"
            )
        old = self.db.one(
            "SELECT * FROM payment_requests WHERE institution_id=? AND idempotency_key=?",
            (inst, idempotency_key),
        )
        if old:
            if (old["invoice_id"], old["amount_minor"], old["phone"]) != (
                invoice_id,
                amount,
                phone,
            ):
                raise Conflict(
                    "this idempotency_key was already used for a different payment"
                )
            return self._view(old)
        if self.db.one(
            "SELECT 1 x FROM payment_requests WHERE invoice_id=? AND status='PENDING'",
            (invoice_id,),
        ):
            raise Conflict(
                "a payment for this invoice is already waiting for the customer"
            )
        cfg, sec = self._cfg(inst)
        prov = (cfg.get("provider") or "SANDBOX").upper()
        status, code, desc, checkout = PENDING, None, None, None
        if prov == "SANDBOX":
            checkout = "SBX-" + secrets.token_hex(8)
        elif prov == "DARAJA":
            if co["currency"] != "KES" or amount % 100:
                raise ValidationFailed(
                    "M-Pesa takes Kenyan shillings in whole units: the company currency must be KES and the amount a multiple of 100 cents"
                )
            try:
                checkout = self._stk_push(
                    inst, cfg, sec, phone, amount // 100, invoice_id, inv["number"]
                )
            except ExternalError as e:
                status, code, desc = FAILED, "NOSEND", str(e)
        else:
            raise Conflict("the payment connection names an unknown provider")
        with self.db.tx():
            rid = self.db.insert(
                "payment_requests",
                id=new_id(),
                institution_id=inst,
                company_id=company_id,
                invoice_id=invoice_id,
                amount_minor=amount,
                currency=co["currency"],
                phone=phone,
                provider=prov,
                checkout_id=checkout,
                idempotency_key=idempotency_key,
                status=status,
                result_code=code,
                result_desc=desc,
                created_by=actor.user_id,
                created_at=now(),
                updated_at=now(),
            )
            self._event(rid, inst, "REQUESTED", {"provider": prov, "status": status})
            record(
                self.db,
                actor,
                "payment.request",
                "payment_request",
                rid,
                {
                    "invoice": invoice_id,
                    "amount_minor": amount,
                    "provider": prov,
                    "status": status,
                },
            )
        return self._view(
            self.db.one("SELECT * FROM payment_requests WHERE id=?", (rid,))
        )

    # ---- Daraja ----------------------------------------------------------------------------------------------------
    def _daraja_token(self, cfg, sec):
        basic = base64.b64encode(
            f"{cfg['consumer_key']}:{sec['consumer_secret']}".encode()
        ).decode()
        r = self.v.outbound.request(
            "GET",
            cfg["base_url"].rstrip("/")
            + "/oauth/v1/generate?grant_type=client_credentials",
            {"Authorization": "Basic " + basic},
        )
        if not r.ok or not r.json().get("access_token"):
            raise ExternalError(f"M-Pesa refused the credentials ({r.status})")
        return r.json()["access_token"]

    def _password(self, cfg, sec):
        ts = self.clock().strftime("%Y%m%d%H%M%S")
        return ts, base64.b64encode(
            (cfg["shortcode"] + sec["passkey"] + ts).encode()
        ).decode()

    def _stk_push(self, inst, cfg, sec, phone, whole, invoice_id, number):
        code = self.db.one("SELECT code FROM institutions WHERE id=?", (inst,))["code"]
        tok = self._daraja_token(cfg, sec)
        ts, pw = self._password(cfg, sec)
        cb = cfg["callback_url"].rstrip("/") + f"/{code}/{sec['callback_token']}"
        r = self.v.outbound.request(
            "POST",
            cfg["base_url"].rstrip("/") + "/mpesa/stkpush/v1/processrequest",
            {"Authorization": "Bearer " + tok},
            json_body={
                "BusinessShortCode": cfg["shortcode"],
                "Password": pw,
                "Timestamp": ts,
                "TransactionType": "CustomerPayBillOnline",
                "Amount": whole,
                "PartyA": phone,
                "PartyB": cfg["shortcode"],
                "PhoneNumber": phone,
                "CallBackURL": cb,
                "AccountReference": str(number)[:12],
                "TransactionDesc": "Lab invoice"[:13],
            },
        )
        d = r.json() if r.body else {}
        if (
            not r.ok
            or str(d.get("ResponseCode")) != "0"
            or not d.get("CheckoutRequestID")
        ):
            raise ExternalError(
                "M-Pesa did not accept the request: "
                + str(
                    d.get("errorMessage") or d.get("ResponseDescription") or r.status
                )[:120]
            )
        return d["CheckoutRequestID"]

    def callback(self, institution_code, token, payload):
        """Public. The path token proves the caller knows the secret in the payment connection; everything else is re-checked against our own record."""
        inst_row = self.db.one(
            "SELECT id FROM institutions WHERE code=?", (institution_code,)
        )
        if not inst_row:
            raise NotFound("institution")
        inst = inst_row["id"]
        cfg, sec = self._cfg(inst)
        if not sec.get("callback_token") or not hmac.compare_digest(
            str(token), sec["callback_token"]
        ):
            raise Forbidden("callback not accepted")
        try:
            cb = payload["Body"]["stkCallback"]
            checkout, rc = cb["CheckoutRequestID"], str(cb["ResultCode"])
        except (KeyError, TypeError):
            raise ValidationFailed("not an M-Pesa callback")
        meta = {
            i.get("Name"): i.get("Value")
            for i in ((cb.get("CallbackMetadata") or {}).get("Item") or [])
            if isinstance(i, dict)
        }
        req = self.db.one(
            "SELECT * FROM payment_requests WHERE checkout_id=? AND institution_id=?",
            (checkout, inst),
        )
        if not req:
            self._event(
                None, inst, "UNKNOWN_CHECKOUT", {"checkout": str(checkout)[:80]}
            )
            return {"accepted": True}  # the provider must not retry forever
        status = (
            SUCCESS
            if rc == "0"
            else CANCELLED
            if rc == "1032"
            else TIMEOUT
            if rc == "1037"
            else FAILED
        )
        return self._settle(
            req,
            status,
            rc,
            str(cb.get("ResultDesc", ""))[:200],
            meta.get("MpesaReceiptNumber"),
            meta.get("Amount"),
        )

    def refresh(self, actor, request_id):
        """Ask the provider what happened to a request that is still pending (a lost callback)."""
        inst = _human(actor)
        req = self._mine(actor, inst, request_id)
        if req["status"] != PENDING or req["provider"] != "DARAJA":
            return self._view(req)
        cfg, sec = self._cfg(inst)
        tok = self._daraja_token(cfg, sec)
        ts, pw = self._password(cfg, sec)
        r = self.v.outbound.request(
            "POST",
            cfg["base_url"].rstrip("/") + "/mpesa/stkpushquery/v1/query",
            {"Authorization": "Bearer " + tok},
            json_body={
                "BusinessShortCode": cfg["shortcode"],
                "Password": pw,
                "Timestamp": ts,
                "CheckoutRequestID": req["checkout_id"],
            },
        )
        d = r.json() if r.body else {}
        rc = d.get("ResultCode")
        if rc is None:
            return self._view(req)  # still being processed
        rc = str(rc)
        status = (
            SUCCESS
            if rc == "0"
            else CANCELLED
            if rc == "1032"
            else TIMEOUT
            if rc == "1037"
            else FAILED
        )
        self._settle(req, status, rc, str(d.get("ResultDesc", ""))[:200], None, None)
        return self._view(
            self.db.one("SELECT * FROM payment_requests WHERE id=?", (request_id,))
        )

    # ---- sandbox ------------------------------------------------------------------------------------------------------
    def complete_sandbox(self, actor, request_id):
        """The sandbox 'customer answers'. Phones ending 0000 fail (insufficient funds), 1111 cancel, 9999 time out; any other succeeds."""
        inst = _human(actor)
        req = self._mine(actor, inst, request_id)
        if req["provider"] != "SANDBOX":
            raise Conflict(
                "only sandbox payments are answered here; a live provider calls the Lab back"
            )
        if req["status"] != PENDING:
            return self._view(req)
        st, code, desc = SANDBOX_RULES.get(
            req["phone"][-4:],
            (SUCCESS, "0", "The service request is processed successfully."),
        )
        self._settle(
            req,
            st,
            code,
            desc,
            ("SBXR" + hashlib.sha256(req["id"].encode()).hexdigest()[:8].upper())
            if st == SUCCESS
            else None,
            None,
            actor=actor,
        )
        return self._view(
            self.db.one("SELECT * FROM payment_requests WHERE id=?", (request_id,))
        )

    # ---- settle -------------------------------------------------------------------------------------------------------
    def _settle(
        self, req, status, code, desc, provider_receipt, paid_whole, actor=None
    ):
        inst = req["institution_id"]
        with self.db.tx():
            cur = self.db.one(
                "SELECT status FROM payment_requests WHERE id=?", (req["id"],)
            )
            if cur["status"] != PENDING:  # a repeated callback changes nothing
                self._event(req["id"], inst, "DUPLICATE_RESULT", {"code": code})
                return self._view(req)
            if (
                status == SUCCESS
                and paid_whole is not None
                and req["provider"] == "DARAJA"
                and int(float(paid_whole) * 100) != req["amount_minor"]
            ):
                status, desc = (
                    FAILED,
                    f"the provider reports {paid_whole} paid but {req['amount_minor'] / 100:g} was requested; no receipt was posted",
                )
                self._event(
                    req["id"], inst, "AMOUNT_MISMATCH", {"reported": paid_whole}
                )
            receipt_id, note = None, desc
            if status == SUCCESS:
                try:
                    receipt_id = self._post_receipt(req, provider_receipt)
                except Exception as e:  # noqa: BLE001 - closed period, missing account ...
                    note = (
                        (desc or "")
                        + f" | paid, but the receipt could not be posted yet: {str(e)[:120]}"
                    )
            self.db.run(
                "UPDATE payment_requests SET status=?,result_code=?,result_desc=?,provider_receipt=?,receipt_id=?,updated_at=? WHERE id=?",
                (status, code, note, provider_receipt, receipt_id, now(), req["id"]),
            )
            self._event(
                req["id"],
                inst,
                "RESULT",
                {"status": status, "code": code, "receipt": receipt_id},
            )
            record(
                self.db,
                actor or Actor(req["created_by"], inst, "student"),
                "payment.result",
                "payment_request",
                req["id"],
                {"status": status, "receipt_id": receipt_id},
            )
        return self._view(
            self.db.one("SELECT * FROM payment_requests WHERE id=?", (req["id"],))
        )

    def _post_receipt(self, req, ref):
        u = self.db.one("SELECT * FROM users WHERE id=?", (req["created_by"],))
        owner = Actor(u["id"], u["institution_id"], u["role"])
        inv = self.db.one(
            "SELECT party_id FROM sl_documents WHERE id=?", (req["invoice_id"],)
        )
        return self.v.subledger.customer_receipt(
            owner,
            req["company_id"],
            inv["party_id"],
            self.clock().date().isoformat(),
            req["amount_minor"],
            "1000",
            [{"invoice_id": req["invoice_id"], "amount": req["amount_minor"]}],
            ref or req["checkout_id"],
        )

    def retry_receipt(self, actor, request_id):
        inst = _human(actor)
        req = self._mine(actor, inst, request_id)
        if req["status"] != SUCCESS or req["receipt_id"]:
            raise Conflict("only a paid request without a receipt can be retried")
        with self.db.tx():
            rid = self._post_receipt(req, req["provider_receipt"])
            self.db.run(
                "UPDATE payment_requests SET receipt_id=?,updated_at=? WHERE id=?",
                (rid, now(), request_id),
            )
            record(
                self.db,
                actor,
                "payment.receipt_retry",
                "payment_request",
                request_id,
                {"receipt_id": rid},
            )
        return self._view(
            self.db.one("SELECT * FROM payment_requests WHERE id=?", (request_id,))
        )

    def _mine(self, actor, inst, request_id):
        r = self.db.one(
            "SELECT * FROM payment_requests WHERE id=? AND institution_id=?",
            (request_id, inst),
        )
        if (
            not r
            or (actor.role == "student" and r["created_by"] != actor.user_id)
            or (actor.role != "student" and not actor.can("company.manage"))
        ):
            raise NotFound("payment request")
        return r

    def get(self, actor, request_id):
        inst = _human(actor)
        r = self._mine(actor, inst, request_id)
        ev = [
            {"kind": e["kind"], "at": e["created_at"]}
            for e in self.db.all(
                "SELECT * FROM payment_events WHERE request_id=? ORDER BY created_at",
                (request_id,),
            )
        ]
        return {**self._view(r), "events": ev}

    def list(self, actor, company_id=None):
        inst = _human(actor)
        q, a = "SELECT * FROM payment_requests WHERE institution_id=?", [inst]
        if actor.role == "student":
            q, a = q + " AND created_by=?", a + [actor.user_id]
        elif not actor.can("company.manage"):
            raise Forbidden("not allowed")
        if company_id:
            q, a = q + " AND company_id=?", a + [company_id]
        return [
            self._view(r)
            for r in self.db.all(q + " ORDER BY created_at DESC LIMIT 200", tuple(a))
        ]


# ===================================================================================================== IN002 OneRoster
class OneRosterService:
    SCOPE = "https://purl.imsglobal.org/spec/or/v1p1/scope/roster-core.readonly"

    def __init__(self, v):
        self.v, self.db = v, v.db

    def _admin(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("the roster is managed by signed-in administrators")
        require(actor, "user.manage")
        return require_institution(actor)

    def _token(self, cfg, sec):
        r = self.v.outbound.request(
            "POST",
            cfg["token_url"],
            form={
                "grant_type": "client_credentials",
                "client_id": cfg["client_id"],
                "client_secret": sec.get("client_secret", ""),
                "scope": self.SCOPE,
            },
        )
        if not r.ok or not r.json().get("access_token"):
            raise ExternalError(
                f"the roster service refused the credentials ({r.status})"
            )
        return r.json()["access_token"]

    def fetch(self, actor):
        inst = self._admin(actor)
        cfg, sec = self.v.connectors.load(inst, "ONEROSTER")
        tok = self._token(cfg, sec)
        size = max(10, min(500, int(cfg.get("page_size") or 100)))
        base = cfg["base_url"].rstrip("/") + "/ims/oneroster/v1p1"
        path = (
            f"/schools/{urllib.parse.quote(cfg['org_sourced_id'], safe='')}/students"
            if cfg.get("org_sourced_id")
            else "/users"
        )
        users, offset = [], 0
        for _ in range(100):
            q = {"limit": size, "offset": offset}
            if path == "/users":
                q["filter"] = "role='student'"
            r = self.v.outbound.request(
                "GET",
                base + path + "?" + urllib.parse.urlencode(q),
                {"Authorization": "Bearer " + tok},
            )
            if not r.ok:
                raise ExternalError(f"the roster service answered {r.status}")
            page = r.json().get("users") or []
            users += page
            if len(page) < size:
                break
            offset += size
        else:
            raise ExternalError(
                "the roster service returned more than 100 pages; narrow it with an organisation id"
            )
        return users

    @staticmethod
    def to_csv(users):
        out, errors = io.StringIO(), []
        w = csv.writer(out, lineterminator="\n")
        w.writerow(
            ["admission_no", "name", "email", "programme_code", "cohort", "status"]
        )
        seen = set()
        for u in users:
            sid = u.get("sourcedId") or ""
            adm = (u.get("identifier") or sid).strip()
            name = " ".join(
                x for x in (u.get("givenName"), u.get("familyName")) if x
            ).strip()
            email = (u.get("email") or "").strip().lower()
            if not adm or not name or not email or adm in seen:
                errors.append(
                    {
                        "sourcedId": sid,
                        "problem": "missing identifier, name or e-mail"
                        if not (adm and name and email)
                        else "duplicate identifier",
                    }
                )
                continue
            seen.add(adm)
            gone = u.get("status") == "tobedeleted" or u.get("enabledUser") is False
            w.writerow(
                [
                    _safe(adm),
                    _safe(name),
                    email,
                    "",
                    "",
                    "WITHDRAWN" if gone else "ACTIVE",
                ]
            )
        return out.getvalue(), errors

    def sync(self, actor, confirm_bulk=False):
        inst = self._admin(actor)
        status, detail, applied, errs = "FAILED", "", 0, []
        try:
            users = self.fetch(actor)
            text, errs = self.to_csv(users)
            if len(users) - len(errs) <= 0:
                raise Conflict(
                    "the roster service returned no usable students; nothing was applied"
                )
            res = self.v.sis_schedule.run(
                actor, csv_text=text, confirm_bulk=confirm_bulk
            )
            status, detail, applied = (
                res["status"],
                res["detail"],
                res.get("applied", 0),
            )
        except ExternalError as e:
            detail = str(e)
        with self.db.tx():
            rid = self.db.insert(
                "oneroster_runs",
                id=new_id(),
                institution_id=inst,
                fetched=len(locals().get("users", [])),
                applied=applied,
                errors=dumps(errs[:50]),
                status=status,
                run_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "oneroster.sync",
                "institution",
                inst,
                {"status": status, "skipped": len(errs)},
            )
        return {
            "run_id": rid,
            "status": status,
            "detail": detail,
            "applied": applied,
            "skipped": errs[:50],
        }

    def runs(self, actor):
        inst = self._admin(actor)
        return [
            {**dict(r), "errors": loads(r["errors"])}
            for r in self.db.all(
                "SELECT * FROM oneroster_runs WHERE institution_id=? ORDER BY created_at DESC LIMIT 50",
                (inst,),
            )
        ]


# ===================================================================================================== IN007 provider attendance
def _dt(s):
    s = (s or "").strip()
    for f in (
        "%m/%d/%Y %I:%M:%S %p",
        "%m/%d/%Y, %I:%M:%S %p",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%dT%H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%Y-%m-%d %H:%M",
        "%b %d, %Y %I:%M:%S %p",
    ):
        try:
            return datetime.strptime(s, f).replace(tzinfo=UTC)
        except ValueError:
            continue
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=UTC)
    except ValueError:
        return None


def _mins(s):
    """'45', '1h 2m 3s', '0:45:00' -> whole minutes."""
    s = (s or "").strip().lower()
    if re.fullmatch(r"\d+", s):
        return int(s)
    m = re.fullmatch(r"(\d+):(\d{2}):(\d{2})", s)
    if m:
        return int(m[1]) * 60 + int(m[2])
    t = 0
    for n, u in re.findall(r"(\d+)\s*([hms])", s):
        t += int(n) * {"h": 60, "m": 1, "s": 0}[u]
    return t


def parse_provider_report(data):
    """Bytes of a Zoom participants report, a Teams attendance summary (tab-separated, often UTF-16) or a Google Meet attendance report -> (source, rows).
    rows: {email, name, minutes, first_join}. Same person joining twice is added up by the caller."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = data.decode("utf-16")
    else:
        text = data.decode("utf-8-sig", "replace")
    if len(text) > 2_000_000:
        raise ValidationFailed("report larger than 2 MB")
    delim = "\t" if any(l.count("\t") >= 2 for l in text.splitlines()[:60]) else ","
    rows = list(csv.reader(io.StringIO(text), delimiter=delim))
    # Teams puts a "1. Summary" block before the table: find the header line
    hi = next(
        (
            i
            for i, r in enumerate(rows)
            if any(re.search(r"e-?mail|participant id", c, re.I) for c in r)
        ),
        None,
    )
    if hi is None:
        raise ValidationFailed(
            "this does not look like a Zoom, Teams or Meet attendance report (no e-mail column)"
        )
    head = [c.strip().lower() for c in rows[hi]]
    col = lambda *names: next(
        (i for i, h in enumerate(head) if any(n in h for n in names)), None
    )
    ie, ij = (
        col("user email", "e-mail", "email", "participant id"),
        col("join time", "first join", "time joined"),
    )
    idur, iname = (
        col("duration", "in-meeting"),
        col("name (original", "full name", "first name", "name"),
    )
    ilast = col("last name")
    if "first name" in head and ilast is not None:
        source = "MEET"
    elif "in-meeting duration" in " ".join(head) or "participant id (upn)" in " ".join(
        head
    ):
        source = "TEAMS"
    else:
        source = "ZOOM"
    out = []
    for r in rows[hi + 1 :]:
        if not r or len(r) <= (ie or 0):
            continue
        email = (r[ie] if ie is not None else "").strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            continue
        name = " ".join(
            x.strip()
            for x in (
                (r[iname] if iname is not None and iname < len(r) else ""),
                (
                    r[ilast]
                    if source == "MEET" and ilast is not None and ilast < len(r)
                    else ""
                ),
            )
            if x.strip()
        )
        out.append(
            {
                "email": email,
                "name": name[:120],
                "minutes": _mins(r[idur]) if idur is not None and idur < len(r) else 0,
                "first_join": _dt(r[ij]) if ij is not None and ij < len(r) else None,
            }
        )
    return source, out


class ProviderAttendance:
    MIN_PRESENT = 10  # minutes in the room to count as present

    def __init__(self, v):
        self.v, self.db = v, v.db

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in staff only")
        require(actor, "company.manage")
        return require_institution(actor)

    def _apply(self, actor, inst, video, source, rows, min_present):
        by = {}
        for r in rows:
            e = by.setdefault(r["email"], {"minutes": 0, "first": None})
            e["minutes"] += r["minutes"]
            if r["first_join"] and (e["first"] is None or r["first_join"] < e["first"]):
                e["first"] = r["first_join"]
        students = {
            u["email"].lower(): u["id"]
            for u in self.db.all(
                "SELECT id,email FROM users WHERE institution_id=? AND role='student' AND active=1",
                (inst,),
            )
        }
        start = _parse(video["starts_at"])
        matched, unmatched, kept = 0, [], []
        with self.db.tx():
            for email, e in sorted(by.items()):
                sid = students.get(email)
                if not sid:
                    unmatched.append(email)
                    continue
                old = self.db.one(
                    "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
                    (video["id"], sid),
                )
                if (
                    old
                    and old["source"] == "STAFF"
                    and not (old["note"] or "").startswith("import:")
                ):
                    kept.append(email)
                    continue
                first = e["first"] or start
                self.db.run(
                    "INSERT INTO live_attendance(video_id,student_id,institution_id,first_seen,last_seen,minutes,present,source,marked_by,note,updated_at) VALUES (?,?,?,?,?,?,?,'STAFF',?,?,?) "
                    "ON CONFLICT(video_id,student_id) DO UPDATE SET first_seen=excluded.first_seen,last_seen=excluded.last_seen,minutes=excluded.minutes,present=excluded.present,"
                    "source='STAFF',marked_by=excluded.marked_by,note=excluded.note,updated_at=excluded.updated_at",
                    (
                        video["id"],
                        sid,
                        inst,
                        _iso(first),
                        _iso(first + timedelta(minutes=e["minutes"])),
                        min(720, e["minutes"]),
                        int(e["minutes"] >= min_present),
                        actor.user_id,
                        f"import:{source}",
                        now(),
                    ),
                )
                matched += 1
            iid = self.db.insert(
                "attendance_imports",
                id=new_id(),
                institution_id=inst,
                video_id=video["id"],
                source=source,
                rows=len(rows),
                matched=matched,
                unmatched=dumps(unmatched[:200]),
                imported_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "attendance.import",
                "video",
                video["id"],
                {
                    "source": source,
                    "rows": len(rows),
                    "matched": matched,
                    "unmatched": len(unmatched),
                },
            )
        return {
            "import_id": iid,
            "source": source,
            "rows": len(rows),
            "matched": matched,
            "unmatched": unmatched[:200],
            "kept_staff_marks": kept,
        }

    def _video(self, inst, video_id):
        v = self.db.one(
            "SELECT * FROM video_resources WHERE id=? AND institution_id=?",
            (video_id, inst),
        )
        if not v or v["kind"] != "LIVE" or not v["starts_at"]:
            raise NotFound("live session")
        return v

    def import_report(self, actor, video_id, data, min_present=None):
        inst = self._staff(actor)
        video = self._video(inst, video_id)
        mp = self.MIN_PRESENT if min_present is None else min_present
        if isinstance(mp, bool) or not isinstance(mp, int) or not 1 <= mp <= 240:
            raise ValidationFailed("min_present is whole minutes from 1 to 240")
        source, rows = parse_provider_report(data)
        if not rows:
            raise ValidationFailed(
                "the report has no participants with an e-mail address"
            )
        return self._apply(actor, inst, video, source, rows, mp)

    def pull_zoom(self, actor, video_id, meeting_id, min_present=None):
        inst = self._staff(actor)
        video = self._video(inst, video_id)
        if not re.fullmatch(r"[A-Za-z0-9_=\-/+]{5,64}", str(meeting_id or "")):
            raise ValidationFailed("meeting_id looks wrong")
        cfg, sec = self.v.connectors.load(inst, "ZOOM")
        basic = base64.b64encode(
            f"{cfg['client_id']}:{sec.get('client_secret', '')}".encode()
        ).decode()
        r = self.v.outbound.request(
            "POST",
            cfg["token_url"],
            {"Authorization": "Basic " + basic},
            form={"grant_type": "account_credentials", "account_id": cfg["account_id"]},
        )
        if not r.ok or not r.json().get("access_token"):
            raise ExternalError(f"Zoom refused the credentials ({r.status})")
        tok, rows, nxt = r.json()["access_token"], [], ""
        for _ in range(20):
            url = (
                cfg["api_base"].rstrip("/")
                + f"/report/meetings/{urllib.parse.quote(str(meeting_id), safe='')}/participants?page_size=300"
                + (f"&next_page_token={urllib.parse.quote(nxt)}" if nxt else "")
            )
            p = self.v.outbound.request("GET", url, {"Authorization": "Bearer " + tok})
            if not p.ok:
                raise ExternalError(f"Zoom answered {p.status}")
            d = p.json()
            for x in d.get("participants", []):
                if x.get("user_email"):
                    rows.append(
                        {
                            "email": x["user_email"].strip().lower(),
                            "name": x.get("name", ""),
                            "minutes": int(x.get("duration", 0)) // 60,
                            "first_join": _dt(x.get("join_time")),
                        }
                    )
            nxt = d.get("next_page_token") or ""
            if not nxt:
                break
        if not rows:
            raise ValidationFailed(
                "Zoom returned no participants with an e-mail address"
            )
        return self._apply(
            actor,
            inst,
            video,
            "ZOOM_API",
            rows,
            self.MIN_PRESENT if min_present is None else min_present,
        )

    def imports(self, actor, video_id):
        inst = self._staff(actor)
        return [
            {**dict(r), "unmatched": loads(r["unmatched"])}
            for r in self.db.all(
                "SELECT * FROM attendance_imports WHERE video_id=? AND institution_id=? ORDER BY created_at DESC",
                (video_id, inst),
            )
        ]


# ===================================================================================================== IN008 fines + ISBN
class LibraryFines:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in staff only")
        require(actor, "company.manage")
        return require_institution(actor)

    def set_policy(
        self,
        actor,
        per_day_minor,
        cap_minor,
        grace_days=0,
        block_at_minor=None,
        currency="KES",
    ):
        inst = self._staff(actor)
        require(actor, "user.manage")
        ok = lambda x, lo: isinstance(x, int) and not isinstance(x, bool) and x >= lo
        if not (
            ok(per_day_minor, 0)
            and ok(cap_minor, 0)
            and ok(grace_days, 0)
            and grace_days <= 30
            and (block_at_minor is None or ok(block_at_minor, 1))
        ):
            raise ValidationFailed(
                "per_day_minor, cap_minor, grace_days (0-30) and block_at_minor must be whole numbers"
            )
        if per_day_minor and cap_minor < per_day_minor:
            raise ValidationFailed("the cap must be at least one day's fine")
        if not re.fullmatch(r"[A-Z]{3}", str(currency)):
            raise ValidationFailed("currency is a three-letter code")
        block = block_at_minor if block_at_minor is not None else max(1, cap_minor)
        with self.db.tx():
            self.db.run(
                "INSERT INTO library_fine_policy(institution_id,per_day_minor,cap_minor,grace_days,block_at_minor,currency,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET "
                "per_day_minor=excluded.per_day_minor,cap_minor=excluded.cap_minor,grace_days=excluded.grace_days,block_at_minor=excluded.block_at_minor,currency=excluded.currency,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (
                    inst,
                    per_day_minor,
                    cap_minor,
                    grace_days,
                    block,
                    currency,
                    actor.user_id,
                    now(),
                ),
            )
            record(
                self.db,
                actor,
                "library.fine_policy",
                "institution",
                inst,
                {"per_day": per_day_minor, "cap": cap_minor, "grace": grace_days},
            )
        return self.policy(actor)

    def policy(self, actor):
        inst = _human(actor)
        r = self.db.one(
            "SELECT * FROM library_fine_policy WHERE institution_id=?", (inst,)
        )
        return (
            dict(r)
            if r
            else {
                "institution_id": inst,
                "per_day_minor": 0,
                "cap_minor": 0,
                "grace_days": 0,
                "block_at_minor": 0,
                "currency": "KES",
                "fines_on": False,
            }
        )

    def assess(self, inst, loan, returned_at, actor):
        """Called when a copy comes back. Whole days past the due date, minus grace, times the daily rate, up to the cap. No policy, or a zero rate, means no fine."""
        p = self.db.one(
            "SELECT * FROM library_fine_policy WHERE institution_id=?", (inst,)
        )
        if not p or not p["per_day_minor"]:
            return None
        days = (
            (returned_at - _parse(loan["due_at"])).days
            if returned_at > _parse(loan["due_at"])
            else 0
        )
        chargeable = days - p["grace_days"]
        if chargeable <= 0:
            return None
        amount = min(p["cap_minor"], chargeable * p["per_day_minor"])
        fid = self.db.insert(
            "library_fines",
            id=new_id(),
            institution_id=inst,
            loan_id=loan["id"],
            student_id=loan["student_id"],
            item_id=loan["item_id"],
            days_late=days,
            amount_minor=amount,
            status="OPEN",
            assessed_at=_iso(returned_at),
        )
        record(
            self.db,
            actor,
            "library.fine",
            "library_fine",
            fid,
            {"student": loan["student_id"], "days_late": days, "amount_minor": amount},
        )
        return {"fine_id": fid, "amount_minor": amount, "days_late": days}

    def owed(self, inst, student_id):
        return self.db.one(
            "SELECT COALESCE(SUM(amount_minor),0) s FROM library_fines WHERE institution_id=? AND student_id=? AND status='OPEN'",
            (inst, student_id),
        )["s"]

    def blocked(self, inst, student_id):
        p = self.db.one(
            "SELECT block_at_minor,per_day_minor FROM library_fine_policy WHERE institution_id=?",
            (inst,),
        )
        return bool(
            p
            and p["per_day_minor"]
            and self.owed(inst, student_id) >= p["block_at_minor"]
        )

    def list(self, actor, student_id=None, status=None):
        inst = _human(actor)
        q, a = (
            "SELECT f.*,u.name student_name,i.title FROM library_fines f JOIN users u ON u.id=f.student_id JOIN library_items i ON i.id=f.item_id WHERE f.institution_id=?",
            [inst],
        )
        if actor.role == "student":
            q, a = q + " AND f.student_id=?", a + [actor.user_id]
        else:
            self._staff(actor)
            if student_id:
                q, a = q + " AND f.student_id=?", a + [student_id]
        if status in ("OPEN", "PAID", "WAIVED"):
            q, a = q + " AND f.status=?", a + [status]
        return [
            dict(r)
            for r in self.db.all(q + " ORDER BY f.assessed_at DESC LIMIT 300", tuple(a))
        ]

    def settle(self, actor, fine_id, how, note=None):
        inst = self._staff(actor)
        if how not in ("PAID", "WAIVED"):
            raise ValidationFailed("how must be PAID or WAIVED")
        note = _text(note, "note", 300, required=(how == "WAIVED"))
        with self.db.tx():
            n = self.db.run(
                "UPDATE library_fines SET status=?,settled_at=?,settled_by=?,note=? WHERE id=? AND institution_id=? AND status='OPEN'",
                (how, now(), actor.user_id, note, fine_id, inst),
            ).rowcount
            if n != 1:
                raise Conflict("this fine is not open (or does not exist)")
            record(
                self.db,
                actor,
                "library.fine_" + how.lower(),
                "library_fine",
                fine_id,
                {"note": note},
            )
        return dict(self.db.one("SELECT * FROM library_fines WHERE id=?", (fine_id,)))

    # ---- ISBN lookup ------------------------------------------------------------------------------------------------------
    def lookup_isbn(self, actor, isbn):
        inst = self._staff(actor)
        n = isbn13(isbn)
        if not n:
            raise ValidationFailed("not a valid ISBN-10 or ISBN-13 (check digit)")
        cfg, _ = self.v.connectors.load(inst, "ISBN")
        url = cfg["url_template"].replace("{isbn}", urllib.parse.quote(n))
        r = self.v.outbound.request("GET", url)
        if r.status == 404:
            raise NotFound("this ISBN in the catalogue service")
        if not r.ok:
            raise ExternalError(f"the catalogue service answered {r.status}")
        d, fmt = r.json(), (cfg.get("format") or "openlibrary").lower()
        if fmt == "googlebooks":
            it = (d.get("items") or [None])[0]
            if not it:
                raise NotFound("this ISBN in the catalogue service")
            vi = it.get("volumeInfo", {})
            out = {
                "title": vi.get("title"),
                "authors": ", ".join(vi.get("authors", [])),
                "publisher": vi.get("publisher"),
                "year": _year(vi.get("publishedDate")),
            }
        else:
            e = d.get(f"ISBN:{n}") or (d if "title" in d else None)
            if not e:
                raise NotFound("this ISBN in the catalogue service")
            out = {
                "title": e.get("title"),
                "authors": ", ".join(
                    a.get("name", "") if isinstance(a, dict) else str(a)
                    for a in e.get("authors", [])
                ),
                "publisher": ", ".join(
                    p.get("name", "") if isinstance(p, dict) else str(p)
                    for p in e.get("publishers", [])
                ),
                "year": _year(e.get("publish_date")),
            }
        return {"isbn": n, **{k: (v if v else None) for k, v in out.items()}}

    def enrich_item(self, actor, item_id):
        """Fills only blank fields of a catalogue item from the lookup; never overwrites what staff typed."""
        inst = self._staff(actor)
        it = self.db.one(
            "SELECT * FROM library_items WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (item_id, inst),
        )
        if not it:
            raise NotFound("catalogue item")
        if not it["isbn"]:
            raise Conflict("the item has no ISBN to look up")
        found = self.lookup_isbn(actor, it["isbn"])
        new = {
            k: found[k]
            for k in ("authors", "publisher", "year")
            if found.get(k) and not it[k]
        }
        if new:
            with self.db.tx():
                self.db.run(
                    "UPDATE library_items SET "
                    + ",".join(f"{k}=?" for k in new)
                    + " WHERE id=?",
                    tuple(new.values()) + (item_id,),
                )
                record(
                    self.db,
                    actor,
                    "library.enrich",
                    "library_item",
                    item_id,
                    {"filled": sorted(new)},
                )
        return {"item_id": item_id, "filled": new, "looked_up": found}


def _year(s):
    m = re.search(r"(1[5-9]\d\d|20\d\d)", str(s or ""))
    return int(m[1]) if m else None


# ===================================================================================================== AD012 verified references
OFFICIAL_HOSTS = (
    "tveta.go.ke",
    "tvetcdacc.go.ke",
    "cdacc.go.ke",
    "knqa.go.ke",
    "kicd.ac.ke",
    "education.go.ke",
)


class CurriculumReferences:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _hosts(self):
        import os

        extra = [
            h.strip().lower()
            for h in os.environ.get("VBL_OFFICIAL_HOSTS", "").split(",")
            if h.strip()
        ]
        return tuple(OFFICIAL_HOSTS) + tuple(extra)

    def _mapping(self, inst, mapping_id):
        m = self.db.one(
            "SELECT * FROM competency_mappings WHERE id=? AND institution_id=?",
            (mapping_id, inst),
        )
        if not m:
            raise NotFound("mapping")
        return m

    def propose(
        self, actor, mapping_id, reference_code, document_title, source_url, edition
    ):
        require(actor, "competency.manage")
        inst = _human(actor)
        self._mapping(inst, mapping_id)
        code, title, ed = (
            _text(reference_code, "reference_code", 80),
            _text(document_title, "document_title", 200),
            _text(edition, "edition", 40),
        )
        u = urllib.parse.urlparse(source_url or "")
        host = (u.hostname or "").lower()
        if u.scheme != "https" or not any(
            host == h or host.endswith("." + h) for h in self._hosts()
        ):
            raise ValidationFailed(
                "source_url must be an https link on an official host: "
                + ", ".join(self._hosts())
            )
        with self.db.tx():
            rid = self.db.insert(
                "curriculum_references",
                id=new_id(),
                institution_id=inst,
                mapping_id=mapping_id,
                reference_code=code,
                document_title=title,
                source_url=source_url,
                edition=ed,
                status="PROPOSED",
                proposed_by=actor.user_id,
                proposed_at=now(),
            )
            record(
                self.db,
                actor,
                "curriculum.ref_propose",
                "competency_mapping",
                mapping_id,
                {"reference": rid, "code": code},
            )
        return self.get(actor, rid)

    def get(self, actor, ref_id):
        inst = _human(actor)
        r = self.db.one(
            "SELECT * FROM curriculum_references WHERE id=? AND institution_id=?",
            (ref_id, inst),
        )
        if not r:
            raise NotFound("reference")
        return dict(r)

    def verify(self, actor, ref_id, note, check_link=True):
        """A second person confirms the reference against the published document. The mapping's official_reference is written from this record only."""
        require(actor, "user.manage")
        inst = _human(actor)
        r = self.get(actor, ref_id)
        if r["status"] != "PROPOSED":
            raise Conflict("only a proposed reference can be verified")
        if r["proposed_by"] == actor.user_id:
            raise Forbidden("someone other than the proposer must verify the reference")
        note = _text(note, "note", 400)
        link = None
        if check_link:
            try:
                resp = self.v.outbound.request(
                    "GET", r["source_url"], {"Accept": "*/*"}, timeout=10
                )
                link = resp.status
            except ExternalError as e:
                raise Conflict(
                    "the source link could not be reached, so it was not verified: "
                    + str(e)
                )
            if link >= 400:
                raise Conflict(
                    f"the source link answered {link}, so it was not verified"
                )
        text = f"{r['reference_code']} - {r['document_title']} ({r['edition']})"
        with self.db.tx():
            self.db.run(
                "UPDATE curriculum_references SET status='RETIRED' WHERE mapping_id=? AND status='VERIFIED'",
                (r["mapping_id"],),
            )
            self.db.run(
                "UPDATE curriculum_references SET status='VERIFIED',verified_by=?,verified_at=?,note=? WHERE id=?",
                (
                    actor.user_id,
                    now(),
                    (note + (f" [link {link}]" if link else ""))[:500],
                    ref_id,
                ),
            )
            self.db.run(
                "UPDATE competency_mappings SET official_reference=? WHERE id=?",
                (text[:500], r["mapping_id"]),
            )
            record(
                self.db,
                actor,
                "curriculum.ref_verify",
                "competency_mapping",
                r["mapping_id"],
                {"reference": ref_id, "link_status": link},
            )
        return self.get(actor, ref_id)

    def reject(self, actor, ref_id, note):
        require(actor, "user.manage")
        r = self.get(actor, ref_id)
        if r["status"] != "PROPOSED":
            raise Conflict("only a proposed reference can be rejected")
        with self.db.tx():
            self.db.run(
                "UPDATE curriculum_references SET status='REJECTED',verified_by=?,verified_at=?,note=? WHERE id=?",
                (actor.user_id, now(), _text(note, "note", 400), ref_id),
            )
            record(
                self.db,
                actor,
                "curriculum.ref_reject",
                "competency_mapping",
                r["mapping_id"],
                {"reference": ref_id},
            )
        return self.get(actor, ref_id)

    def retire(self, actor, ref_id, note):
        require(actor, "user.manage")
        r = self.get(actor, ref_id)
        if r["status"] != "VERIFIED":
            raise Conflict("only a verified reference can be retired")
        with self.db.tx():
            self.db.run(
                "UPDATE curriculum_references SET status='RETIRED',note=? WHERE id=?",
                (_text(note, "note", 400), ref_id),
            )
            self.db.run(
                "UPDATE competency_mappings SET official_reference='' WHERE id=?",
                (r["mapping_id"],),
            )
            record(
                self.db,
                actor,
                "curriculum.ref_retire",
                "competency_mapping",
                r["mapping_id"],
                {"reference": ref_id},
            )
        return self.get(actor, ref_id)

    def list(self, actor, status=None, mapping_id=None):
        inst = _human(actor)
        require(actor, "competency.manage")
        q, a = "SELECT * FROM curriculum_references WHERE institution_id=?", [inst]
        for col, val in (("status", status), ("mapping_id", mapping_id)):
            if val:
                q, a = q + f" AND {col}=?", a + [val]
        return [
            dict(r)
            for r in self.db.all(q + " ORDER BY proposed_at DESC LIMIT 300", tuple(a))
        ]

    def coverage(self, actor):
        """Every mapping with whether its reference is verified, typed by hand only, or absent."""
        inst = _human(actor)
        require(actor, "competency.manage")
        ver = {
            r["mapping_id"]
            for r in self.db.all(
                "SELECT mapping_id FROM curriculum_references WHERE institution_id=? AND status='VERIFIED'",
                (inst,),
            )
        }
        rows = []
        for m in self.db.all(
            "SELECT m.id,m.competency_id,c.code,m.occupational_task,m.official_reference FROM competency_mappings m JOIN competencies c ON c.id=m.competency_id WHERE m.institution_id=? ORDER BY c.code",
            (inst,),
        ):
            state = (
                "VERIFIED"
                if m["id"] in ver
                else "TYPED_NOT_VERIFIED"
                if (m["official_reference"] or "").strip()
                else "NONE"
            )
            rows.append(
                {
                    "mapping_id": m["id"],
                    "competency_code": m["code"],
                    "task": m["occupational_task"],
                    "official_reference": m["official_reference"] or None,
                    "state": state,
                }
            )
        n = len(rows)
        return {
            "mappings": n,
            "verified": sum(r["state"] == "VERIFIED" for r in rows),
            "typed_not_verified": sum(r["state"] == "TYPED_NOT_VERIFIED" for r in rows),
            "none": sum(r["state"] == "NONE" for r in rows),
            "items": rows,
        }


# ===================================================================================================== VBI027 rubric map
class PortalRubricMap:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _rubric(self, inst, competency_id):
        r = self.db.one(
            "SELECT * FROM rubrics WHERE competency_id=? AND institution_id=? ORDER BY version DESC LIMIT 1",
            (competency_id, inst),
        )
        if not r:
            raise NotFound("rubric for this competency")
        return r

    def set_map(self, actor, competency_id, items):
        require(actor, "competency.manage")
        inst = _human(actor)
        rub = self._rubric(inst, competency_id)
        ids = {c["id"] for c in loads(rub["criteria"])}
        if not isinstance(items, list) or not items or len(items) > 100:
            raise ValidationFailed(
                "items: a list of {criterion_id, portal_criterion_id, max_points}"
            )
        seen, portal_seen = set(), set()
        for it in items:
            cid, pid, mp = (
                (it or {}).get("criterion_id"),
                (it or {}).get("portal_criterion_id"),
                (it or {}).get("max_points"),
            )
            if cid not in ids:
                raise ValidationFailed(
                    f"criterion {cid!r} is not in the competency's current rubric"
                )
            if (
                not isinstance(pid, str)
                or not 1 <= len(pid) <= 80
                or isinstance(mp, bool)
                or not isinstance(mp, int)
                or not 1 <= mp <= 1000
            ):
                raise ValidationFailed(
                    "portal_criterion_id is text and max_points a whole number from 1 to 1000"
                )
            if cid in seen or pid in portal_seen:
                raise ValidationFailed(
                    "each Lab criterion and each portal criterion may appear once"
                )
            seen.add(cid)
            portal_seen.add(pid)
        with self.db.tx():
            self.db.run(
                "DELETE FROM portal_rubric_maps WHERE institution_id=? AND competency_id=?",
                (inst, competency_id),
            )
            for it in items:
                self.db.insert(
                    "portal_rubric_maps",
                    id=new_id(),
                    institution_id=inst,
                    competency_id=competency_id,
                    criterion_id=it["criterion_id"],
                    portal_criterion_id=it["portal_criterion_id"],
                    max_points=it["max_points"],
                    created_by=actor.user_id,
                    created_at=now(),
                )
            record(
                self.db,
                actor,
                "portal.rubric_map",
                "competency",
                competency_id,
                {"criteria": len(items), "unmapped": sorted(ids - seen)},
            )
        return self.get_map(actor, competency_id)

    def get_map(self, actor, competency_id):
        inst = _human(actor)
        rub = self._rubric(inst, competency_id)
        rows = self.db.all(
            "SELECT criterion_id,portal_criterion_id,max_points FROM portal_rubric_maps WHERE institution_id=? AND competency_id=?",
            (inst, competency_id),
        )
        mapped = {r["criterion_id"] for r in rows}
        return {
            "competency_id": competency_id,
            "items": [dict(r) for r in rows],
            "unmapped_criteria": [
                c["id"] for c in loads(rub["criteria"]) if c["id"] not in mapped
            ],
        }

    def scores(self, inst, competency_id, criteria_results):
        """For the outbound event: None when the competency has no map; otherwise one entry per mapped criterion (met -> full points, not met -> 0).
        A criterion with no mapping is left out and named in `unmapped`, so the portal never receives a number the Lab did not decide."""
        rows = self.db.all(
            "SELECT criterion_id,portal_criterion_id,max_points FROM portal_rubric_maps WHERE institution_id=? AND competency_id=?",
            (inst, competency_id),
        )
        if not rows:
            return None
        res = (
            criteria_results
            if isinstance(criteria_results, dict)
            else loads(criteria_results)
        )
        sc = [
            {
                "portalCriterionId": r["portal_criterion_id"],
                "labCriterionId": r["criterion_id"],
                "met": bool(res.get(r["criterion_id"])),
                "points": r["max_points"] if res.get(r["criterion_id"]) else 0,
                "maxPoints": r["max_points"],
            }
            for r in rows
            if r["criterion_id"] in res
        ]
        return {
            "rubricScores": sc,
            "rubricTotal": sum(s["points"] for s in sc),
            "rubricMax": sum(s["maxPoints"] for s in sc),
            "rubricUnmapped": sorted(set(res) - {r["criterion_id"] for r in rows}),
        }
