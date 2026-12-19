"""Batch 24: printable documents (PDF) for the whole Lab.

Design rules
- No second data path: every document is built by calling the existing domain services *as the requesting actor*, so
  RBAC, tenant isolation and student/own-record rules are enforced exactly as for the screen version of the same data.
- Every print is appended to `print_log` (append-only) with a content hash and a short verification code that is also
  printed in the page footer. `reverify` re-renders the document from its logged parameters and says whether the
  paper copy still matches the live data (CURRENT) or the underlying data has since changed (SUPERSEDED).
- Registers (any enterprise / institution record kind) print as a single-record sheet with revision history, and as
  a whole-register listing, so every register-backed feature has a printable form without bespoke code.
"""

import json
from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed

try:  # reportlab is the only third-party dependency in the domain layer, and it is optional:
    from ..pdf import (
        Doc,
        fmt_money,
    )  # without it everything else works and print calls say what to install.

    PDF_AVAILABLE = True
except ImportError:  # pragma: no cover - exercised in tests via a blocked import
    Doc = fmt_money = None
    PDF_AVAILABLE = False
from ..security import require_institution
from . import enterprise_kinds as _ek
from . import enterprise_kinds21, enterprise_kinds23  # noqa: F401  (registers the later kinds)
from . import registers as _reg

SALES_KINDS = {
    "QUOTATION": "Sales Quotation",
    "SALES_ORDER": "Sales Order",
    "DELIVERY_NOTE": "Delivery Note",
}
PURCH_KINDS = {
    "REQUISITION": "Purchase Requisition",
    "PURCHASE_ORDER": "Purchase Order",
    "GOODS_RECEIPT": "Goods Received Note",
}
SL_TITLES = {
    ("AR", "INVOICE"): "Tax Invoice",
    ("AR", "PAYMENT"): "Receipt",
    ("AR", "CREDIT_NOTE"): "Credit Note",
    ("AP", "INVOICE"): "Supplier Invoice",
    ("AP", "PAYMENT"): "Payment Voucher",
    ("AP", "CREDIT_NOTE"): "Debit Note",
}
REPORTS = {}
RECORD_SHEET_CODES = (
    "DM003",
    "DM010",
    "CO005",
    "CO006",
    "SEC004",
)  # revision history and comments appear on every record sheet (plus every code a register kind implements)


def report(name, title, params=(), covers=(), scope="company"):
    """Register a document builder. `params` are the request parameters (all strings); `covers` are feature codes."""

    def deco(fn):
        REPORTS[name] = dict(
            name=name,
            title=title,
            params=tuple(params),
            covers=tuple(covers),
            scope=scope,
            fn=fn,
        )
        return fn

    return deco


def _need(p, *names):
    miss = [n for n in names if p.get(n) in (None, "")]
    if miss:
        raise ValidationFailed("missing parameter(s): " + ", ".join(miss))
    return [p[n] for n in names]


class PrintService:
    def __init__(self, db, vbl):
        self.db, self.v = db, vbl

    # ================= public API =================
    def catalogue(self):
        """Every printable document type with its parameters and the feature codes it serves."""
        out = [
            dict(
                name=r["name"],
                title=r["title"],
                params=list(r["params"]),
                covers=list(r["covers"]),
                scope=r["scope"],
            )
            for r in REPORTS.values()
        ]
        out.append(
            dict(
                name="record_sheet",
                title="Register record sheet",
                params=["record_id"],
                covers=list(RECORD_SHEET_CODES),
                scope="company|institution",
            )
        )
        out.append(
            dict(
                name="register_report",
                title="Register listing",
                params=["kind"],
                covers=["(every register kind)"],
                scope="company|institution",
            )
        )
        return sorted(out, key=lambda r: r["name"])

    def render(self, actor, doc_type, company_id=None, **params):
        for reserved in ("actor", "doc_type", "self"):
            if reserved in params:
                raise ValidationFailed(f"{reserved!r} is not a document parameter")
        """Returns {'pdf': bytes, 'verification': str, 'content_hash': str, 'pages': int, 'filename': str, 'log_id': str}."""
        inst = require_institution(actor)
        if not PDF_AVAILABLE:
            raise Conflict(
                "PDF output needs the optional 'reportlab' package (pip install reportlab); the rest of the Lab works without it"
            )
        if doc_type in ("record_sheet", "register_report"):
            doc = self._register_doc(actor, doc_type, company_id, params)
        else:
            spec = REPORTS.get(doc_type)
            if not spec:
                raise NotFound("document type")
            if spec["scope"] == "company":
                if not company_id:
                    raise ValidationFailed("company_id is required for this document")
                co = self.v.company.get_company(
                    actor, company_id
                )  # access check + header data
            else:
                co = None
            doc = spec["fn"](self, actor, company_id, params)
            if co is not None and not doc.company:
                doc.company, doc.currency = co["name"], co["currency"]
        who = self.db.one("SELECT name FROM users WHERE id=?", (actor.user_id,))
        doc.generated_by = who["name"] if who else actor.user_id
        stamp = now()
        pdf = doc.render(now=stamp[:16].replace("T", " ") + " UTC")
        pages = pdf.count(b"/Type /Page\n") or pdf.count(b"/Type /Page")
        with self.db.tx():
            lid = self.db.insert(
                "print_log",
                institution_id=inst,
                company_id=company_id,
                doc_type=doc_type,
                subject=(doc.number or doc.title)[:120],
                params=dumps(params),
                content_hash=doc.content_hash(),
                verification=doc.verification,
                pages=max(1, pages),
                bytes=len(pdf),
                printed_by=actor.user_id,
                printed_at=stamp,
            )
            record(
                self.db,
                actor,
                "print.render",
                "print_log",
                lid,
                {"doc_type": doc_type, "verification": doc.verification},
            )
        fname = f"{doc_type}-{(doc.number or 'report').replace('/', '-')}-{doc.verification}.pdf"
        return dict(
            pdf=pdf,
            verification=doc.verification,
            content_hash=doc.content_hash(),
            pages=max(1, pages),
            filename=fname,
            log_id=lid,
        )

    def list_prints(self, actor, doc_type=None, limit=100):
        inst = require_institution(actor)
        q, a = "SELECT * FROM print_log WHERE institution_id=?", [inst]
        if not actor.can("audit.read"):
            q += " AND printed_by=?"
            a.append(actor.user_id)
        if doc_type:
            q += " AND doc_type=?"
            a.append(doc_type)
        rows = self.db.all(
            q + " ORDER BY printed_at DESC, rowid DESC LIMIT ?",
            (*a, min(int(limit), 500)),
        )
        for r in rows:
            r["params"] = loads(r["params"])
        return rows

    def lookup(self, actor, verification):
        """Who printed a paper copy carrying this verification code, and when."""
        inst = require_institution(actor)
        r = self.db.one(
            "SELECT * FROM print_log WHERE institution_id=? AND verification=? ORDER BY printed_at LIMIT 1",
            (inst, str(verification).strip().upper()),
        )
        if not r or (r["printed_by"] != actor.user_id and not actor.can("audit.read")):
            raise NotFound("printed copy")
        r["params"] = loads(r["params"])
        return r

    def reverify(self, actor, verification):
        """Re-render from the logged parameters. CURRENT = paper copy still matches live data; SUPERSEDED = data has changed since."""
        r = self.lookup(actor, verification)
        again = self.render(actor, r["doc_type"], r["company_id"], **r["params"])
        return dict(
            verification=r["verification"],
            status="CURRENT"
            if again["content_hash"] == r["content_hash"]
            else "SUPERSEDED",
            printed_at=r["printed_at"],
            printed_by=r["printed_by"],
            doc_type=r["doc_type"],
        )

    # ================= registers =================
    def _kind_spec(self, kind):
        if kind in _ek.KINDS:
            return "company", _ek.KINDS[kind]
        if kind in _reg.KINDS:
            return "institution", _reg.KINDS[kind]
        raise NotFound("register kind")

    def _label(self, name):
        return name.replace("_", " ").strip().capitalize()

    def _fmt_field(self, spec_t, key, val):
        if val is None or val == "":
            return ""
        if key.endswith("_minor") and isinstance(val, int):
            return fmt_money(val)
        if isinstance(val, bool):
            return "Yes" if val else "No"
        if isinstance(val, list):
            return "; ".join(
                str(x)
                if not isinstance(x, dict)
                else ", ".join(f"{k}={x[k]}" for k in x)
                for x in val
            )
        if isinstance(val, dict):
            return ", ".join(f"{k}={x}" for k, x in val.items())
        return str(val)

    def _register_doc(self, actor, doc_type, cid, p):
        if doc_type == "record_sheet":
            (rid,) = _need(p, "record_id")
            row = self.db.one(
                "SELECT kind FROM ent_records WHERE id=?", (rid,)
            ) or self.db.one("SELECT kind FROM inst_records WHERE id=?", (rid,))
            if not row:
                raise NotFound("record")
            scope, spec = self._kind_spec(row["kind"])
            kind = row["kind"]
            if scope == "company":
                cid = (
                    cid
                    or self.db.one(
                        "SELECT company_id FROM ent_records WHERE id=?", (rid,)
                    )["company_id"]
                )
                co = self.v.company.get_company(actor, cid)
                rec = self.v.enterprise.get(actor, cid, rid)
                hist = self.v.enterprise.history(actor, cid, rid)["revisions"]
                comments = self.v.enterprise.list_comments(actor, cid, rid)
            else:
                co, rec = None, self.v.registers.get(actor, rid)
                hist, comments = self.v.registers.history(actor, rid), []
            doc = Doc(
                self._label(kind),
                co["name"] if co else None,
                rid[:8].upper(),
                f"Register record - status {rec['status']}",
                currency=co["currency"] if co else "",
                watermark="DRAFT"
                if rec["status"] in ("DRAFT", "PENDING")
                else (
                    "VOID"
                    if rec["status"] in ("CANCELLED", "REJECTED", "REVOKED")
                    else None
                ),
            )
            doc.meta(
                [
                    ("Status", rec["status"]),
                    ("Version", rec["version"]),
                    ("Created", str(rec["created_at"])[:10]),
                    ("Last updated", str(rec["updated_at"])[:10]),
                ]
            )
            doc.section("Details")
            fields = spec["fields"]
            rows = [
                [self._label(k), self._fmt_field(fields.get(k), k, v)]
                for k, v in rec["data"].items()
                if v not in (None, "")
            ]
            doc.table(
                ["Field", "Value"],
                rows,
                widths=[130, 380],
                empty="No details recorded.",
            )
            if hist:
                doc.section("Revision history")
                doc.table(
                    ["Ver", "Status", "Changed", "Reason"],
                    [
                        [
                            h.get("version"),
                            h.get("status"),
                            str(h.get("changed_at"))[:16],
                            h.get("reason") or "",
                        ]
                        for h in hist
                    ],
                    right_cols=(0,),
                    widths=[30, 90, 110, 280],
                )
            if comments:
                doc.section("Comments")
                doc.table(
                    ["When", "Comment"],
                    [[str(c.get("created_at"))[:16], c.get("body")] for c in comments],
                    widths=[110, 400],
                )
            doc.signatures(
                ["Prepared by", "Approved by"]
                if spec.get("sod")
                else ["Prepared by", "Reviewed by"]
            )
            return doc
        (kind,) = _need(p, "kind")
        scope, spec = self._kind_spec(kind)
        if scope == "company":
            if not cid:
                raise ValidationFailed("company_id is required for this register")
            co = self.v.company.get_company(actor, cid)
            recs = self.v.enterprise.list(actor, cid, kind, status=p.get("status"))
        else:
            co, recs = None, self.v.registers.list(actor, kind, status=p.get("status"))
        cols = [k for k in spec["fields"] if k not in ("description", "body", "notes")][
            :7
        ]
        doc = Doc(
            self._label(kind) + " register",
            co["name"] if co else None,
            None,
            f"{len(recs)} record(s)"
            + (f", status {p['status']}" if p.get("status") else ""),
            currency=co["currency"] if co else "",
            landscape_=len(cols) > 5,
        )
        money = tuple(i + 2 for i, c in enumerate(cols) if c.endswith("_minor"))
        doc.table(
            ["#", "Status"] + [self._label(c) for c in cols],
            [
                [i + 1, r["status"]]
                + [
                    r["data"].get(c)
                    if (c.endswith("_minor") and isinstance(r["data"].get(c), int))
                    else self._fmt_field(None, c, r["data"].get(c))
                    for c in cols
                ]
                for i, r in enumerate(recs)
            ],
            money_cols=money,
            right_cols=money,
            empty="Register is empty.",
        )
        return doc

    # ================= helpers used by the builders =================
    def party_name(self, table, pid):
        r = self.db.one(f"SELECT name FROM {table} WHERE id=?", (pid,)) if pid else None
        return r["name"] if r else ""

    def account_name(self, cid, code):
        r = self.db.one(
            "SELECT name FROM accounts WHERE company_id=? AND code=?", (cid, code)
        )
        return r["name"] if r else ""


if PDF_AVAILABLE:
    from . import printing_reports  # noqa: E402,F401  (registers the document builders)
