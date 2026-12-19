"""Batch 24: the individual printable documents. Each builder is `fn(P, actor, company_id, params) -> Doc` where P is the
PrintService. Builders only call existing domain services as the requesting actor (no direct reads of other tenants)."""

from ..pdf import Doc, fmt_money
from ..errors import NotFound, ValidationFailed
from .printing import PURCH_KINDS, REPORTS, SALES_KINDS, SL_TITLES, _need, report


def _co(P, actor, cid):
    return P.v.company.get_company(actor, cid)


# ======================================================================= trade documents (quotation .. goods receipt)
def _trade(P, actor, cid, p, kinds, code):
    (doc_id,) = _need(p, "doc_id")
    d = P.v.trade.get(actor, cid, doc_id)
    if d["kind"] not in kinds:
        raise ValidationFailed(f"not a {'/'.join(kinds.values())}")
    sales = d["kind"] in SALES_KINDS
    party = P.party_name("customers" if sales else "suppliers", d["party_id"])
    doc = Doc(
        kinds[d["kind"]],
        None,
        d["number"],
        f"Status: {d['status']}",
        watermark="CANCELLED" if d["status"] == "CANCELLED" else None,
    )
    parent = (
        P.db.one(
            "SELECT number, kind FROM trade_documents WHERE id=?", (d["parent_id"],)
        )
        if d["parent_id"]
        else None
    )
    doc.meta(
        [
            ("Customer" if sales else "Supplier", party or None),
            ("Date", d["date"]),
            ("Valid until", d.get("valid_until")),
            ("Raised from", f"{parent['number']}" if parent else None),
            ("Note", d.get("note")),
        ]
    )
    doc.section("Lines")
    rows = [
        [
            l["line_no"],
            l["sku"],
            l["name"],
            l["qty"],
            l["unit_minor"],
            l["qty"] * l["unit_minor"],
        ]
        for l in d["lines"]
    ]
    doc.table(
        ["#", "SKU", "Description", "Qty", "Unit price", "Amount"],
        rows,
        money_cols=(4, 5),
        right_cols=(3,),
        totals=[
            "",
            "",
            "Total",
            sum(l["qty"] for l in d["lines"]),
            "",
            d["total_minor"],
        ],
        widths=[24, 55, 190, 40, 80, 90],
    )
    doc.signatures(
        ["Prepared by", "Approved by"]
        if d["kind"] in ("PURCHASE_ORDER", "REQUISITION")
        else ["Issued by", "Received by"]
    )
    return doc


for _k, _t in {**SALES_KINDS, **PURCH_KINDS}.items():
    _codes = {
        "QUOTATION": ("BM011",),
        "SALES_ORDER": ("BM012",),
        "DELIVERY_NOTE": ("AC015", "WH009"),
        "REQUISITION": ("BM020", "PR009"),
        "PURCHASE_ORDER": ("BM023", "AC014"),
        "GOODS_RECEIPT": ("BM024",),
    }[_k]
    report("trade_" + _k.lower(), _t, ("doc_id",), _codes)(
        lambda P, a, c, p, _k=_k: _trade(
            P, a, c, p, {_k: {**SALES_KINDS, **PURCH_KINDS}[_k]}, None
        )
    )


@report(
    "document_trace",
    "Document trail (order-to-cash / procure-to-pay)",
    ("doc_id",),
    ("AX016", "AX017", "PR008", "BM013"),
)
def document_trace(P, actor, cid, p):
    (doc_id,) = _need(p, "doc_id")
    t = P.v.trade.trace(actor, cid, doc_id)
    doc = Doc(
        "Document trail",
        None,
        t["number"],
        "Every linked document, stock movement, invoice and settlement",
    )
    rows = []

    def walk(n, depth=0):
        rows.append(
            [
                "  " * depth + n["number"],
                n["kind"],
                n["status"],
                n["date"],
                "; ".join(f"{s['kind']} {s['qty_delta']:+d}" for s in n["stock"]),
            ]
        )
        for i in n["invoices"]:
            rows.append(
                [
                    "  " * (depth + 1) + i["number"],
                    i["type"] + " (" + i["ledger"] + ")",
                    f"J{i['journal_number']}",
                    "",
                    "; ".join(
                        f"{x['number']} {fmt_money(x['amount_minor'])}"
                        for x in i["settled_by"]
                    ),
                ]
            )
        for c in n["children"]:
            walk(c, depth + 1)

    walk(t)
    doc.table(["Document", "Kind", "Status", "Date", "Stock / settlements"], rows)
    return doc


# ======================================================================= subledger documents
@report(
    "sl_document",
    "Invoice / receipt / credit note / payment voucher",
    ("doc_id",),
    (
        "AC010",
        "AC011",
        "AC012",
        "AC013",
        "AC030",
        "AC031",
        "AC040",
        "AC041",
        "BM013",
        "TX008",
        "SL020",
    ),
)
def sl_document(P, actor, cid, p):
    (doc_id,) = _need(p, "doc_id")
    d = None
    for led in ("AR", "AP"):
        d = next(
            (
                x
                for x in P.v.subledger.list_documents(actor, cid, led)
                if x["id"] == doc_id
            ),
            None,
        )
        if d:
            break
    if not d:
        raise NotFound("document")
    party = P.party_name(
        "customers" if d["ledger"] == "AR" else "suppliers", d["party_id"]
    )
    doc = Doc(
        SL_TITLES[(d["ledger"], d["doc_type"])],
        None,
        d["number"],
        f"Reference: {d['reference'] or '-'}",
    )
    doc.meta(
        [
            ("Customer" if d["ledger"] == "AR" else "Supplier", party),
            ("Date", d["date"]),
            ("Due date", d["due_date"]),
            (
                "Journal",
                P.db.one("SELECT number FROM journals WHERE id=?", (d["journal_id"],))[
                    "number"
                ],
            ),
        ]
    )
    doc.table(
        ["Description", "Amount"],
        [
            [
                f"{SL_TITLES[(d['ledger'], d['doc_type'])]} {d['number']}",
                d["amount_minor"],
            ]
        ],
        money_cols=(1,),
        totals=["Total", d["amount_minor"]],
        widths=[380, 120],
    )
    if d["doc_type"] == "INVOICE":
        al = P.db.all(
            "SELECT p.number,p.doc_type,p.date,a.amount_minor FROM sl_allocations a JOIN sl_documents p ON p.id=a.settling_doc_id WHERE a.invoice_id=? ORDER BY p.date",
            (doc_id,),
        )
        doc.section("Settled by")
        doc.table(
            ["Document", "Type", "Date", "Amount"],
            [[x["number"], x["doc_type"], x["date"], x["amount_minor"]] for x in al],
            money_cols=(3,),
            empty="Not yet settled.",
        )
        doc.meta([("Outstanding", fmt_money(d["outstanding_minor"]))])
    else:
        al = P.db.all(
            "SELECT i.number,a.amount_minor FROM sl_allocations a JOIN sl_documents i ON i.id=a.invoice_id WHERE a.settling_doc_id=?",
            (doc_id,),
        )
        doc.section("Applied to")
        doc.table(
            ["Invoice", "Amount"],
            [[x["number"], x["amount_minor"]] for x in al],
            money_cols=(1,),
            empty="Held on account.",
        )
        doc.meta([("Unallocated", fmt_money(d["unallocated_minor"]))])
    doc.signatures(["Prepared by", "Authorised by"])
    return doc


def _statement(ledger, party_table, who):
    def fn(P, actor, cid, p):
        pid, f, t = _need(p, "party_id", "from_date", "to_date")
        s = P.v.subledger.statement(actor, cid, ledger, pid, f, t)
        doc = Doc(
            f"{who} statement", None, None, f"{s['party']['name']}  |  {f} to {t}"
        )
        doc.table(
            ["Date", "Number", "Type", "Reference", "Debit", "Credit", "Balance"],
            [
                [
                    r["date"],
                    r["number"],
                    r["type"],
                    r["reference"] or "",
                    r["debit_minor"],
                    r["credit_minor"],
                    r["balance_minor"],
                ]
                for r in s["rows"]
            ],
            money_cols=(4, 5, 6),
            totals=["", "", "", "Closing balance", "", "", s["closing_minor"]],
        )
        doc.meta(
            [
                ("Opening balance", fmt_money(s["opening_minor"])),
                ("Closing balance", fmt_money(s["closing_minor"])),
            ]
        )
        return doc

    return fn


report(
    "customer_statement",
    "Customer statement",
    ("party_id", "from_date", "to_date"),
    ("AC032", "VB005"),
)(_statement("AR", "customers", "Customer"))
report(
    "supplier_statement",
    "Supplier statement",
    ("party_id", "from_date", "to_date"),
    ("AC042", "VB006", "AC044"),
)(_statement("AP", "suppliers", "Supplier"))


def _ageing(ledger, who):
    def fn(P, actor, cid, p):
        (as_at,) = _need(p, "as_at")
        a = P.v.subledger.ageing(actor, cid, ledger, as_at)
        doc = Doc(f"{who} ageing", None, None, f"As at {as_at}", landscape_=True)
        b = ("current", "d1_30", "d31_60", "d61_90", "d90_plus", "unapplied")
        doc.table(
            ["Party", "Current", "1-30", "31-60", "61-90", "90+", "Unapplied", "Total"],
            [[r["party"]] + [r[k] for k in b] + [r["total_minor"]] for r in a["rows"]],
            money_cols=tuple(range(1, 8)),
            totals=["Total"]
            + [a["totals"][k] for k in b]
            + [a["totals"]["total_minor"]],
        )
        rec = P.v.subledger.reconcile_to_control(actor, cid, ledger)
        doc.section("Control account reconciliation")
        doc.data(rec)
        return doc

    return fn


report("receivables_ageing", "Receivables ageing", ("as_at",), ("AC033", "AX013"))(
    _ageing("AR", "Receivables")
)
report("payables_ageing", "Payables ageing", ("as_at",), ("AC043", "AX013"))(
    _ageing("AP", "Payables")
)


# ======================================================================= general ledger & statements
@report(
    "journal_voucher",
    "Journal voucher",
    ("journal_id",),
    ("AC021", "AX004", "AX009", "AX017", "AX027"),
)
def journal_voucher(P, actor, cid, p):
    (jid,) = _need(p, "journal_id")
    j = P.v.accounting.get_journal(actor, cid, jid)
    doc = Doc(
        "Journal voucher",
        None,
        f"J{j['number']}",
        j["description"],
        watermark="REVERSED" if j.get("reversed_by") else None,
    )
    doc.meta(
        [
            ("Date", j["date"]),
            ("Source", j["source_type"]),
            ("Source ref", j["source_ref"]),
            ("Reverses", j["reverses_journal_id"] and "another journal"),
        ]
    )
    td, tc = (
        sum(l["debit_minor"] for l in j["lines"]),
        sum(l["credit_minor"] for l in j["lines"]),
    )
    doc.table(
        ["#", "Account", "Name", "Memo", "Debit", "Credit"],
        [
            [
                l["line_no"],
                l["account"],
                l["account_name"],
                l["memo"],
                l["debit_minor"],
                l["credit_minor"],
            ]
            for l in j["lines"]
        ],
        money_cols=(4, 5),
        totals=["", "", "", "Totals", td, tc],
    )
    doc.signatures(["Prepared by", "Approved by"])
    return doc


@report(
    "journal_register",
    "Journal register",
    ("limit",),
    ("AC021", "AX015", "AX023", "AX024"),
)
def journal_register(P, actor, cid, p):
    js = P.v.accounting.list_journals(actor, cid, limit=int(p.get("limit") or 200))
    doc = Doc("Journal register", None, None, f"{len(js)} journals", landscape_=True)
    doc.table(
        ["No.", "Date", "Description", "Source"],
        [[j["number"], j["date"], j["description"], j["source_type"]] for j in js],
        right_cols=(0,),
    )
    return doc


@report("chart_of_accounts", "Chart of accounts", (), ("AC020", "AX012"))
def chart_of_accounts(P, actor, cid, p):
    a = P.v.accounting.list_accounts(actor, cid)
    doc = Doc("Chart of accounts")
    doc.table(
        ["Code", "Name", "Type", "Control", "Active"],
        [
            [
                x["code"],
                x["name"],
                x["type"],
                x["control"] or "",
                "Yes" if x["active"] else "No",
            ]
            for x in a
        ],
    )
    return doc


@report("trial_balance", "Trial balance", ("as_at",), ("AC023", "AX022"))
def trial_balance(P, actor, cid, p):
    tb = P.v.accounting.trial_balance(actor, cid, p.get("as_at") or None)
    doc = Doc("Trial balance", None, None, f"As at {p.get('as_at') or 'today'}")
    rows = [
        [r["code"], r["name"], r["type"], r["debit_minor"], r["credit_minor"]]
        for r in tb["rows"]
    ]
    doc.table(
        ["Code", "Account", "Type", "Debit", "Credit"],
        rows,
        money_cols=(3, 4),
        totals=["", "Totals", "", sum(r[3] for r in rows), sum(r[4] for r in rows)],
    )
    return doc


@report(
    "general_ledger",
    "General ledger account",
    ("account_code", "from_date", "to_date"),
    ("AC022", "AX015", "AC050"),
)
def general_ledger(P, actor, cid, p):
    (code,) = _need(p, "account_code")
    l = P.v.accounting.ledger(
        actor, cid, code, p.get("from_date") or None, p.get("to_date") or None
    )
    doc = Doc(
        "General ledger",
        None,
        code,
        f"{l['account']['name']}  |  {l['account']['type']}",
    )
    doc.meta(
        [
            ("Opening balance", fmt_money(l["opening_minor"])),
            ("Closing balance", fmt_money(l["closing_minor"])),
        ]
    )
    doc.table(
        ["Date", "No.", "Description", "Source", "Debit", "Credit", "Balance"],
        [
            [
                e["date"],
                e["number"],
                e["description"],
                e["source_type"],
                e["debit_minor"],
                e["credit_minor"],
                e["balance_minor"],
            ]
            for e in l["entries"]
        ],
        money_cols=(4, 5, 6),
        right_cols=(1,),
    )
    return doc


@report(
    "cashbook", "Cashbook", ("account_code", "from_date", "to_date"), ("AC050", "AC051")
)
def cashbook(P, actor, cid, p):
    code = p.get("account_code") or "1000"
    c = P.v.banking.cashbook(
        actor, cid, code, p.get("from_date") or None, p.get("to_date") or None
    )
    doc = Doc("Cashbook", None, code, c["account"]["name"])
    doc.meta(
        [
            ("Opening", fmt_money(c["opening_minor"])),
            ("Closing", fmt_money(c["closing_minor"])),
        ]
    )
    doc.table(
        ["Date", "No.", "Description", "Receipts", "Payments", "Balance"],
        [
            [
                e["date"],
                e["number"],
                e["description"],
                e["receipt_minor"],
                e["payment_minor"],
                e["balance_minor"],
            ]
            for e in c["entries"]
        ],
        money_cols=(3, 4, 5),
        right_cols=(1,),
    )
    return doc


@report(
    "income_statement",
    "Statement of profit or loss",
    ("from_date", "to_date"),
    ("AC100", "AC102", "AC103"),
)
def income_statement(P, actor, cid, p):
    f, t = _need(p, "from_date", "to_date")
    r = P.v.accounting.profit_and_loss(actor, cid, f, t)
    doc = Doc("Statement of profit or loss", None, None, f"{f} to {t}")
    doc.section("Revenue")
    doc.table(
        ["Code", "Account", "Amount"],
        [[x["code"], x["name"], x["amount_minor"]] for x in r["revenue"]],
        money_cols=(2,),
        totals=["", "Total revenue", r["total_revenue_minor"]],
    )
    doc.section("Expenses")
    doc.table(
        ["Code", "Account", "Amount"],
        [[x["code"], x["name"], x["amount_minor"]] for x in r["expenses"]],
        money_cols=(2,),
        totals=["", "Total expenses", r["total_expenses_minor"]],
    )
    doc.meta([("Net profit / (loss)", fmt_money(r["net_profit_minor"]))])
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "balance_sheet",
    "Statement of financial position",
    ("as_at",),
    ("AC101", "AC102", "AC103"),
)
def balance_sheet(P, actor, cid, p):
    (at,) = _need(p, "as_at")
    b = P.v.accounting.balance_sheet(actor, cid, at)
    doc = Doc(
        "Statement of financial position",
        None,
        None,
        f"As at {at}",
        watermark=None if b["balanced"] else "NOT BALANCED",
    )
    for title, key, tot in (
        ("Assets", "assets", "total_assets_minor"),
        ("Liabilities", "liabilities", "total_liabilities_minor"),
        ("Equity", "equity", "total_equity_minor"),
    ):
        doc.section(title)
        rows = [[x["code"], x["name"], x["amount_minor"]] for x in b[key]]
        if key == "equity":
            rows.append(["", "Current period earnings", b["current_earnings_minor"]])
        doc.table(
            ["Code", "Account", "Amount"],
            rows,
            money_cols=(2,),
            totals=["", "Total " + title.lower(), b[tot]],
        )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "close_checklist",
    "Year-end close checklist",
    ("to_date",),
    ("AX002", "AX020", "AX021", "EO003"),
)
def close_checklist(P, actor, cid, p):
    (to,) = _need(p, "to_date")
    c = P.v.accounting.close_checklist(actor, cid, to)
    doc = Doc(
        "Year-end close checklist",
        None,
        None,
        f"To {to}  |  {'READY' if c['ready_to_close'] else 'NOT READY'}",
    )
    doc.data(c["items"] if isinstance(c["items"], list) else c)
    doc.signatures(["Prepared by", "Approved by"])
    return doc


@report("period_register", "Accounting periods", (), ("AX001", "AX003", "EO003"))
def period_register(P, actor, cid, p):
    doc = Doc("Accounting periods")
    doc.table(
        ["Name", "Start", "End", "Status"],
        [
            [x["name"], x["start_date"], x["end_date"], x["status"]]
            for x in P.v.accounting.list_periods(actor, cid)
        ],
    )
    return doc


@report(
    "integrity_report", "Accounting integrity report", (), ("AX022", "AX023", "TE006")
)
def integrity_report(P, actor, cid, p):
    doc = Doc("Accounting integrity report")
    doc.data(P.v.accounting.integrity_check(actor, cid))
    return doc


# ======================================================================= payroll, assets, petty cash
@report(
    "payroll_register",
    "Payroll register",
    ("run_id",),
    ("AC070", "AC071", "AC072", "AC073", "HR019"),
)
def payroll_register(P, actor, cid, p):
    (rid,) = _need(p, "run_id")
    r = P.v.payroll.get_run(actor, cid, rid)
    doc = Doc(
        "Payroll register",
        None,
        f"{r['period_start']}..{r['period_end']}",
        f"Status: {r['status']}",
        watermark="DRAFT" if r["status"] == "DRAFT" else None,
        landscape_=True,
    )
    doc.table(
        ["Employee", "Gross", "Deductions", "Net"],
        [
            [
                l["employee_name"],
                l["gross_minor"],
                sum(d.get("amount_minor", 0) for d in l["deductions"]),
                l["net_minor"],
            ]
            for l in r["lines"]
        ],
        money_cols=(1, 2, 3),
        totals=[
            "Totals",
            r["total_gross_minor"],
            r["total_gross_minor"] - r["total_net_minor"],
            r["total_net_minor"],
        ],
    )
    doc.signatures(["Prepared by", "Reviewed by", "Approved by"])
    return doc


@report("payslip", "Payslip", ("run_id", "employee_id"), ("AC070", "AC071", "AC072"))
def payslip(P, actor, cid, p):
    rid, eid = _need(p, "run_id", "employee_id")
    r = P.v.payroll.get_run(actor, cid, rid)
    l = next((x for x in r["lines"] if x["employee_id"] == eid), None)
    if not l:
        raise NotFound("payslip")
    doc = Doc(
        "Payslip",
        None,
        None,
        f"{l['employee_name']}  |  {r['period_start']} to {r['period_end']}",
        watermark="DRAFT" if r["status"] == "DRAFT" else None,
    )
    rows = [["Gross pay", l["gross_minor"]]] + [
        [
            f"Less: {d.get('name', d.get('type', 'deduction'))}",
            -d.get("amount_minor", 0),
        ]
        for d in l["deductions"]
    ]
    doc.table(
        ["Item", "Amount"],
        rows,
        money_cols=(1,),
        totals=["Net pay", l["net_minor"]],
        widths=[380, 120],
    )
    return doc


@report("asset_register", "Fixed asset register", (), ("AC080", "AC081", "AC085"))
def asset_register(P, actor, cid, p):
    doc = Doc("Fixed asset register", landscape_=True)
    rows = []
    for a in P.v.assets.list_assets(actor, cid):
        rows.append(
            [
                a["code"],
                a["name"],
                a["category"],
                a["acquired_date"],
                a["cost_minor"],
                a["accumulated_depreciation_minor"],
                a["cost_minor"] - a["accumulated_depreciation_minor"],
                a["status"],
            ]
        )
    doc.table(
        ["Code", "Name", "Category", "Acquired", "Cost", "Acc. depn", "NBV", "Status"],
        rows,
        money_cols=(4, 5, 6),
        totals=[
            "",
            "Totals",
            "",
            "",
            sum(r[4] for r in rows),
            sum(r[5] for r in rows),
            sum(r[6] for r in rows),
            "",
        ],
    )
    rec = P.v.assets.reconcile(actor, cid)
    doc.section("Register to ledger reconciliation")
    doc.data(rec)
    return doc


@report(
    "depreciation_schedule",
    "Depreciation schedule",
    ("asset_id",),
    ("AC082", "AC083", "AC084"),
)
def depreciation_schedule(P, actor, cid, p):
    (aid,) = _need(p, "asset_id")
    a = P.v.assets.get_asset(actor, cid, aid)
    doc = Doc(
        "Depreciation schedule",
        None,
        a["code"],
        f"{a['name']}  |  {a['method']}  |  {a['useful_life_months']} months",
    )
    doc.meta(
        [
            ("Cost", fmt_money(a["cost_minor"])),
            ("Residual", fmt_money(a["residual_minor"])),
            ("Accumulated", fmt_money(a["accumulated_depreciation_minor"])),
            ("Net book value", fmt_money(a["net_book_value_minor"])),
        ]
    )
    doc.table(
        ["Period end", "Depreciation", "Net book value"],
        [
            [s["period_end"], s["amount_minor"], s["net_book_value_minor"]]
            for s in P.v.assets.depreciation_schedule(actor, cid, aid)
        ],
        money_cols=(1, 2),
    )
    return doc


@report(
    "petty_cash_voucher",
    "Petty cash voucher",
    ("float_id", "voucher_id"),
    ("AC060", "AC061"),
)
def petty_cash_voucher(P, actor, cid, p):
    fid, vid = _need(p, "float_id", "voucher_id")
    v = next(
        (x for x in P.v.pettycash.list_vouchers(actor, cid, fid) if x["id"] == vid),
        None,
    )
    if not v:
        raise NotFound("voucher")
    doc = Doc("Petty cash voucher", None, v["number"])
    doc.meta(
        [
            ("Date", v["date"]),
            ("Payee", v["payee"]),
            ("Expense account", f"{v['category_code']} {v['category_name']}"),
            ("Description", v["description"]),
        ]
    )
    doc.table(
        ["Description", "Amount"],
        [[v["description"], v["amount_minor"]]],
        money_cols=(1,),
        totals=["Total", v["amount_minor"]],
        widths=[380, 120],
    )
    doc.signatures(["Paid to (signature)", "Custodian", "Approved by"])
    return doc


@report(
    "petty_cash_report",
    "Petty cash float report",
    ("float_id",),
    ("AC060", "AC061", "AC062", "AC063"),
)
def petty_cash_report(P, actor, cid, p):
    (fid,) = _need(p, "float_id")
    s = P.v.pettycash.float_status(actor, cid, fid)
    doc = Doc("Petty cash float report", None, s["float"].get("id", "")[:8].upper())
    doc.meta(
        [
            ("Imprest", fmt_money(s["float"].get("imprest_minor"))),
            ("Cash on hand", fmt_money(s["cash_on_hand_minor"])),
            ("Vouchers outstanding", fmt_money(s["outstanding_minor"])),
        ]
    )
    doc.table(
        ["No.", "Date", "Payee", "Account", "Amount", "Replenished"],
        [
            [
                v["number"],
                v["date"],
                v["payee"],
                v["category_code"],
                v["amount_minor"],
                "Yes" if v["replenishment_id"] else "No",
            ]
            for v in P.v.pettycash.list_vouchers(actor, cid, fid)
        ],
        money_cols=(4,),
    )
    doc.signatures(["Custodian", "Reviewed by"])
    return doc


# ======================================================================= inventory
@report(
    "stock_valuation",
    "Inventory valuation",
    (),
    ("AC092", "BM030", "AC090", "AC091", "WH020"),
)
def stock_valuation(P, actor, cid, p):
    v = P.v.inventory.valuation(actor, cid)
    doc = Doc(
        "Inventory valuation",
        landscape_=True,
        watermark=None if v["reconciled"] else "UNRECONCILED",
    )
    keys = [
        k
        for k in (v["rows"][0] if v["rows"] else {})
        if not k.endswith("_id") and k != "id"
    ]
    doc.data(v["rows"])
    doc.meta(
        [
            ("Total value", fmt_money(v["total_value_minor"])),
            ("Ledger balance", fmt_money(v["ledger_balance_minor"])),
            ("Reconciled", "Yes" if v["reconciled"] else "No"),
        ]
    )
    return doc


@report(
    "stock_card", "Stock card", ("product_id",), ("BM030", "AC090", "AC093", "WH005")
)
def stock_card(P, actor, cid, p):
    (pid,) = _need(p, "product_id")
    prod = next(
        (x for x in P.v.company.list_products(actor, cid) if x["id"] == pid), None
    )
    if not prod:
        raise NotFound("product")
    doc = Doc("Stock card", None, prod["sku"], prod["name"])
    doc.table(
        ["Date", "Kind", "Qty", "Qty after", "Value change", "Value after"],
        [
            [
                m["date"],
                m["kind"],
                m["qty_delta"],
                m["qty_after"],
                m["value_delta_minor"],
                m["value_after_minor"],
            ]
            for m in P.v.inventory.stock_card(actor, cid, pid)
        ],
        money_cols=(4, 5),
        right_cols=(2, 3),
    )
    return doc


@report("reorder_report", "Reorder report", (), ("BM031",))
def reorder_report(P, actor, cid, p):
    doc = Doc("Reorder report")
    doc.data(P.v.inventory.reorder_report(actor, cid))
    return doc


@report(
    "stock_count_sheet", "Physical stock count sheet", (), ("BM032", "AC091", "WH016")
)
def stock_count_sheet(P, actor, cid, p):
    prods = [x for x in P.v.company.list_products(actor, cid) if x["kind"] == "PRODUCT"]
    doc = Doc(
        "Physical stock count sheet",
        subtitle="Count, record and sign. System quantity is shown for the supervisor copy.",
    )
    doc.table(
        ["SKU", "Product", "System qty", "Counted qty", "Variance"],
        [[x["sku"], x["name"], x["stock_qty"], "", ""] for x in prods],
        right_cols=(2,),
    )
    doc.signatures(["Counted by", "Checked by"])
    return doc


# ======================================================================= banking, treasury
@report(
    "bank_reconciliation",
    "Bank reconciliation statement",
    ("recon_id",),
    ("AC052", "AC053", "AC017", "AC051"),
)
def bank_reconciliation(P, actor, cid, p):
    (rid,) = _need(p, "recon_id")
    v = P.v.banking.view(actor, cid, rid)
    r = v["reconciliation"]
    doc = Doc(
        "Bank reconciliation",
        None,
        r["id"][:8].upper(),
        f"Status: {r['status']}",
        watermark="DRAFT" if r["status"] == "DRAFT" else None,
    )
    unm_bank = [l for l in v["bank_lines"] if not l["group"]]
    unm_book = [l for l in v["book_lines"] if not l["group"]]
    doc.meta(
        [
            ("Statement closing balance", fmt_money(v["statement_closing_minor"])),
            ("Matched bank lines", sum(1 for l in v["bank_lines"] if l["group"])),
            ("Unmatched bank lines", len(unm_bank)),
            ("Unmatched book lines", len(unm_book)),
        ]
    )
    doc.section("Unmatched on bank statement")
    doc.table(
        ["Date", "Description", "Reference", "Amount"],
        [
            [l["date"], l["description"], l["reference"], l["amount_minor"]]
            for l in unm_bank
        ],
        money_cols=(3,),
        empty="None.",
    )
    doc.section("Unmatched in cashbook")
    doc.table(
        ["Date", "No.", "Description", "Amount"],
        [
            [l["date"], l["number"], l["description"], l["amount_minor"]]
            for l in unm_book
        ],
        money_cols=(3,),
        empty="None.",
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report("cash_position", "Cash position", ("as_at",), ("TR001", "TR002", "TR003"))
def cash_position(P, actor, cid, p):
    c = P.v.treasury.cash_position(actor, cid, p.get("as_at") or None)
    doc = Doc("Cash position", None, None, f"As at {c['as_at']}")
    doc.data(c["accounts"])
    doc.meta([("Total cash", fmt_money(c["total_minor"]))])
    return doc


@report(
    "cash_forecast",
    "Cash forecast",
    ("as_at", "horizon_end"),
    ("TR005", "TR006", "TR007", "TR008", "AC113"),
)
def cash_forecast(P, actor, cid, p):
    a, h = _need(p, "as_at", "horizon_end")
    f = P.v.treasury.cash_forecast(actor, cid, a, h)
    doc = Doc(
        "Cash forecast",
        None,
        None,
        f"{a} to {h}",
        watermark="SHORTFALL" if f["any_shortfall"] else None,
    )
    doc.meta(
        [
            ("Opening", fmt_money(f["opening_minor"])),
            ("Lowest projected", fmt_money(f["lowest_projected_minor"])),
        ]
    )
    doc.data(f["days"])
    return doc


@report(
    "cash_schedules",
    "Scheduled payments and receipts",
    ("kind",),
    ("TR007", "TR008", "TR009"),
)
def cash_schedules(P, actor, cid, p):
    doc = Doc("Scheduled payments and receipts")
    doc.data(P.v.treasury.list_schedules(actor, cid, kind=p.get("kind") or None))
    return doc


# ======================================================================= budgets, tax, management accounting
@report(
    "budget_variance",
    "Budget variance report",
    ("budget_id",),
    ("AC110", "AC111", "AC112", "AC113", "AC114"),
)
def budget_variance(P, actor, cid, p):
    (bid,) = _need(p, "budget_id")
    b = P.v.budget.get_budget(actor, cid, bid)
    v = P.v.budget.variance(actor, cid, bid)
    doc = Doc(
        "Budget variance",
        None,
        b["name"],
        f"{b['type']}  |  {b['period_start']} to {b['period_end']}  |  {b['status']}",
        watermark="DRAFT" if b["status"] == "DRAFT" else None,
    )
    doc.data(v["rows"])
    doc.meta(
        [
            ("Total budget", fmt_money(v["total_budget_minor"])),
            ("Total actual", fmt_money(v["total_actual_minor"])),
            ("Variance", fmt_money(v["total_variance_minor"])),
        ]
    )
    doc.signatures(["Prepared by", "Approved by"])
    return doc


@report(
    "tax_liability",
    "Tax liability report",
    ("from_date", "to_date"),
    ("TX010", "TX009", "TX006", "TX007", "TX011"),
)
def tax_liability(P, actor, cid, p):
    f, t = _need(p, "from_date", "to_date")
    r = P.v.tax.liability_report(actor, cid, f, t)
    doc = Doc("Tax liability", None, None, f"{f} to {t}")
    doc.data(r["codes"])
    doc.meta(
        [
            ("Output tax", fmt_money(r["output_tax_minor"])),
            ("Input tax", fmt_money(r["input_tax_minor"])),
            ("Net payable", fmt_money(r["net_payable_minor"])),
        ]
    )
    return doc


@report("tax_calendar", "Statutory calendar", ("year",), ("TX014",))
def tax_calendar(P, actor, cid, p):
    (y,) = _need(p, "year")
    doc = Doc("Statutory filing calendar", None, str(y))
    doc.data(P.v.tax.statutory_calendar(actor, cid, int(y)))
    return doc


@report("tax_codes", "Tax configuration", (), ("TX001", "TX002", "TX003", "TX015"))
def tax_codes(P, actor, cid, p):
    doc = Doc("Tax configuration")
    codes = P.v.tax.list_tax_codes(actor, cid)
    doc.data(codes)
    for c in codes:
        doc.section(f"Rates for {c['code']}")
        doc.data(P.v.tax.list_rates(actor, cid, c["code"]))
    return doc


def _mgmt(title, fn, codes, params=("from_date", "to_date")):
    def b(P, actor, cid, p):
        a = _need(p, *params)
        doc = Doc(title, None, None, f"{a[0]} to {a[-1]}" if len(a) > 1 else None)
        doc.data(fn(P.v)(actor, cid, *a))
        return doc

    return b


report(
    "management_accounting_report",
    "Management accounting report",
    ("from_date", "to_date"),
    ("MA015", "AC125", "MA001", "MA002", "MA003", "MA004", "MA006", "MA007"),
)(_mgmt("Management accounting report", lambda v: v.management.management_report, ()))
report("break_even", "Break-even analysis", ("from_date", "to_date"), ("MA005",))(
    _mgmt("Break-even analysis", lambda v: v.management.break_even_analysis, ())
)
report(
    "ratio_analysis",
    "Ratio analysis",
    ("from_date", "to_date"),
    ("AC120", "AC122", "AC123", "AC124"),
)(_mgmt("Ratio analysis", lambda v: v.analytics.ratio_analysis, ()))
report("business_kpis", "Business KPI report", ("from_date", "to_date"), ("BI018",))(
    _mgmt("Business KPI report", lambda v: v.analytics.business_kpis, ())
)
report(
    "trend_analysis",
    "Trend analysis",
    ("from_date", "to_date"),
    ("AC121", "AX018", "AX019"),
)(_mgmt("Trend analysis", lambda v: v.analytics.trend_analysis, ()))
report(
    "profitability_analysis",
    "Profitability analysis",
    ("from_date", "to_date"),
    ("AC122", "MA008"),
)(_mgmt("Profitability analysis", lambda v: v.analytics.profitability_analysis, ()))
report("liquidity_analysis", "Liquidity analysis", ("as_at",), ("AC123", "BI002"))(
    _mgmt(
        "Liquidity analysis", lambda v: v.analytics.liquidity_analysis, (), ("as_at",)
    )
)
report(
    "efficiency_analysis", "Efficiency analysis", ("from_date", "to_date"), ("AC124",)
)(_mgmt("Efficiency analysis", lambda v: v.analytics.efficiency_analysis, ()))
report(
    "exception_detection",
    "Exception detection report",
    ("from_date", "to_date"),
    ("AC134", "AX023", "AX024", "AX025", "AX026", "PR019", "PR020"),
)(_mgmt("Exception detection", lambda v: v.analytics.exception_detection, ()))


# ======================================================================= audit & assurance
@report(
    "audit_report",
    "Audit engagement report",
    ("engagement_id",),
    (
        "AU001",
        "AU002",
        "AU003",
        "AU004",
        "AU005",
        "AU006",
        "AU007",
        "AU008",
        "AU009",
        "AU010",
        "AU011",
        "AU012",
        "AU013",
        "AU014",
        "AU015",
    ),
)
def audit_report(P, actor, cid, p):
    (eid,) = _need(p, "engagement_id")
    A = P.v.assurance
    e = A.get_engagement(actor, cid, eid)
    doc = Doc(
        "Audit engagement report",
        None,
        e["id"][:8].upper(),
        f"{e['type']}  |  {e['period_start']} to {e['period_end']}  |  {e['status']}",
        watermark="IN PROGRESS" if e["status"] != "CLOSED" else None,
    )
    doc.meta([("Scope", e["scope"])])
    for title, fn in (
        ("Objectives", A.list_objectives),
        ("Risk assessment", A.list_risks),
        ("Evidence", A.list_evidence),
        ("Working papers", A.list_working_papers),
        ("Findings", A.list_findings),
        ("Control tests", A.list_control_tests),
        ("Substantive tests", A.list_substantive_tests),
        ("Audit trail reviews", A.list_trail_reviews),
    ):
        rows = fn(actor, cid, eid)
        doc.section(title)
        doc.data(rows) if rows else doc.para("None recorded.", small=True)
    try:
        mat = A.get_materiality(actor, cid, eid)
    except NotFound:
        mat = None
    if mat:
        doc.section("Materiality")
        doc.data(mat)
    doc.signatures(["Audit lead", "Reviewer"])
    return doc


# ======================================================================= enterprise analytics (company scope)
def _ent(title, method, params, codes, empty_ok=True):
    def b(P, actor, cid, p):
        a = _need(p, *params) if params else []
        doc = Doc(
            title,
            None,
            None,
            "; ".join(f"{k}={p[k]}" for k in params) if params else None,
        )
        doc.data(getattr(P.v.enterprise, method)(actor, cid, *a))
        return doc

    report(method, title, params, codes)(b)


_ent(
    "Management dashboard",
    "management_dashboard",
    ("today",),
    ("BM070", "BI001", "BI018"),
)
_ent(
    "Sales performance dashboard",
    "sales_dashboard",
    ("from_date", "to_date"),
    ("SL025", "BI003", "SL008"),
)
_ent("Sales pipeline forecast", "pipeline_forecast", (), ("SL005", "SL004"))
_ent("Sales forecast", "sales_forecast", ("as_of",), ("SL024",))
_ent("Target attainment", "target_attainment", ("period",), ("SL008", "SL007"))
_ent(
    "Customer 360 view",
    "customer_360",
    ("customer_id",),
    ("BM010", "SL014", "SL010", "SL019", "SL020"),
)
_ent(
    "Employee file",
    "employee_file",
    ("employee_id",),
    ("HR008", "HR009", "HR010", "BM053", "HR015", "HR017"),
)
_ent("HR alerts", "hr_alerts", ("as_of",), ("HR007", "HR020", "BI006", "HR018"))
_ent("Policy compliance", "policy_compliance", ("policy_id",), ("EO009",))
_ent("Overdue actions", "overdue_actions", ("today",), ("CO010", "EO015"))
_ent("Open action items", "open_actions", ("as_of",), ("CO009", "CO010", "BM064"))
_ent(
    "Service request SLA report", "service_request_sla", ("as_of",), ("EO017", "EO015")
)
_ent(
    "Supplier scorecard",
    "scorecard",
    ("supplier_id",),
    ("PR014", "BM022", "PR017", "BI004"),
)
_ent("Marketing report", "marketing_report", (), ("BM042", "BM040", "BM041"))
_ent("Campaign results", "campaign_results", ("campaign_id",), ("BM040",))
_ent(
    "Cost centre report",
    "cost_centre_report",
    ("cc", "from_date", "to_date"),
    ("EO006", "EO005"),
)
_ent("Profit centre report", "profit_centre_report", ("pc", "period"), ("EO007",))
_ent(
    "Business unit report",
    "business_unit_report",
    ("unit_id", "from_date", "to_date"),
    ("EO008",),
)
_ent("Branch report", "branch_report", ("branch_id",), ("EO004",))
_ent(
    "Project status",
    "project_status",
    ("project_id",),
    ("PM001", "PM002", "PM003", "PM004", "PM006", "PM007", "PM008", "PM009", "PM010"),
)
_ent(
    "Annual procurement schedule",
    "annual_schedule",
    ("fiscal_year",),
    ("PR002", "PR001", "PR007"),
)
_ent(
    "Vacancy pipeline",
    "vacancy_pipeline",
    ("vacancy_id",),
    ("HR003", "HR004", "HR005", "HR006", "BM050"),
)
_ent("Document retention due", "retention_due", ("today",), ("DM009", "DM005"))
_ent("Document disposal due", "disposal_due", ("as_of",), ("DM009",))
_ent("Stale grievances", "stale_grievances", ("as_of",), ("HR016",))
_ent(
    "Business calendar",
    "calendar",
    ("from_date", "to_date"),
    ("EO002", "EO018", "CO007", "TX014"),
)
_ent("Company search", "search_company", ("q",), ("DM006", "DM007"))


# ======================================================================= institution scope (learning, assessment, quality)
def _inst(title, owner, method, params, codes):
    def b(P, actor, cid, p):
        a = _need(p, *params) if params else []
        doc = Doc(
            title,
            "Institution report",
            None,
            "; ".join(f"{k}={p[k]}" for k in params) if params else None,
        )
        doc.data(getattr(getattr(P.v, owner), method)(actor, *a))
        return doc

    report(method, title, params, codes, scope="institution")(b)


_inst("Student dashboard", "analytics", "student_dashboard", (), ("AD001", "BI007"))
_inst("Trainer dashboard", "analytics", "trainer_dashboard", (), ("AD002", "BI012"))
_inst(
    "Programme dashboard",
    "analytics",
    "programme_dashboard",
    ("programme_id",),
    ("AD003", "AD010"),
)
_inst(
    "Practical skills analytics",
    "analytics",
    "practical_skills_analytics",
    (),
    ("AD004",),
)
_inst(
    "Assessor performance",
    "analytics",
    "assessor_performance",
    (),
    ("BI013", "QA004", "AS002"),
)
_inst(
    "Assessment consistency analysis",
    "analytics",
    "consistency_analysis",
    (),
    ("QA005",),
)
_inst(
    "Competency coverage analysis",
    "analytics",
    "coverage_analysis",
    (),
    ("QA006", "AD012"),
)
_inst(
    "Competency heatmap", "analytics", "competency_heatmap", ("cohort_id",), ("BI008",)
)
_inst("Evidence analytics", "analytics", "evidence_analytics", (), ("BI009",))
_inst(
    "Assessment analytics", "analytics", "assessment_analytics", (), ("BI010", "AXA019")
)
_inst("Cohort analytics", "analytics", "cohort_analytics", ("cohort_id",), ("BI011",))
_inst(
    "Student skills dashboard",
    "analytics",
    "student_skills_dashboard",
    ("student_id",),
    ("BI007",),
)
_inst("Trainer analytics", "analytics", "trainer_analytics", (), ("BI012",))
_inst(
    "Quality assurance dashboard",
    "registers",
    "quality_dashboard",
    (),
    ("QA001", "AXA020"),
)
_inst(
    "Programme quality indicators",
    "registers",
    "programme_quality_indicators",
    ("programme_id",),
    ("QA007",),
)
_inst("Audit readiness report", "registers", "audit_readiness", (), ("QA009",))
_inst(
    "Evidence completeness",
    "registers",
    "evidence_completeness",
    ("student_id", "competency_id"),
    ("QA008", "AXA016"),
)
_inst(
    "Assessment decision trail",
    "registers",
    "decision_trail",
    ("attempt_id",),
    ("AXA017", "AS005"),
)
_inst(
    "Employer rating",
    "registers",
    "employer_rating",
    ("employer_id",),
    ("ATX015", "ATX001"),
)
_inst(
    "Placement monitoring",
    "registers",
    "placement_monitoring",
    ("placement_id",),
    ("ATX011", "ATX006", "AT001", "AT002", "ATX014"),
)
_inst(
    "Unit learning pack",
    "registers",
    "unit_pack",
    ("unit_id",),
    ("LM002", "LM003", "LM004", "LM005", "LM006"),
)
_inst("Course overview", "registers", "course_overview", ("course_id",), ("LM001",))
_inst(
    "Learning progress",
    "registers",
    "learning_progress",
    ("student_id", "unit_id"),
    ("LM007", "LM008"),
)
_inst(
    "Scenario analytics",
    "registers",
    "scenario_analytics",
    (),
    ("SX016", "BI015", "BI017"),
)
_inst(
    "Scenario library", "registers", "scenario_library", (), ("AD011", "SX001", "SC001")
)


@report(
    "scenario_run_report",
    "Scenario run replay",
    ("run_id",),
    ("SX008", "SC007", "SX005", "SX006", "SX007", "SX011", "SX019", "SX020"),
    scope="institution",
)
def scenario_run_report(P, actor, cid, p):
    (rid,) = _need(p, "run_id")
    doc = Doc("Scenario run replay", "Institution report", rid[:8].upper())
    doc.data(P.v.registers.replay_run(actor, rid))
    return doc


@report(
    "scenario_comparison",
    "Scenario run comparison",
    ("run_a", "run_b"),
    ("SX009",),
    scope="institution",
)
def scenario_comparison(P, actor, cid, p):
    a, b = _need(p, "run_a", "run_b")
    doc = Doc("Scenario run comparison", "Institution report")
    doc.data(P.v.registers.compare_runs(actor, a, b))
    return doc


@report(
    "portfolio",
    "Competency evidence portfolio",
    ("student_id",),
    ("CE012", "CE013", "CE003", "CE010", "CE011", "AXA006"),
    scope="institution",
)
def portfolio(P, actor, cid, p):
    (sid,) = _need(p, "student_id")
    ex = P.v.competency.export_portfolio(actor, sid)
    st = ex.get("student") or {}
    doc = Doc(
        "Competency evidence portfolio",
        "Institution report",
        None,
        f"{st.get('name', '')}  |  {st.get('email', '')}",
    )
    doc.para(
        "Each evidence item below carries its content hash so that a printed portfolio can be checked against the Lab record.",
        small=True,
    )
    doc.data(ex["items"])
    doc.signatures(["Student", "Assessor", "Quality assurance"])
    return doc


@report(
    "audit_explorer",
    "Audit log extract",
    ("action", "entity", "limit"),
    ("PA020", "SEC002", "VBI041", "AX023"),
    scope="institution",
)
def audit_explorer(P, actor, cid, p):
    from .. import audit

    ev = audit.list_events(
        P.db,
        actor,
        action=p.get("action") or None,
        entity=p.get("entity") or None,
        limit=int(p.get("limit") or 200),
    )
    ok, bad = audit.verify_chain(P.db)
    doc = Doc(
        "Audit log extract",
        "Institution report",
        None,
        f"{len(ev)} events  |  hash chain {'intact' if ok else 'BROKEN at seq ' + str(bad)}",
        landscape_=True,
        watermark=None if ok else "CHAIN BROKEN",
    )
    doc.table(
        ["Seq", "Time", "Action", "Entity", "Actor"],
        [
            [
                e["seq"],
                str(e["ts"])[:19],
                e["action"],
                f"{e['entity'] or ''} {str(e['entity_id'] or '')[:8]}",
                (e["actor_id"] or "system")[:8],
            ]
            for e in ev
        ],
        right_cols=(0,),
    )
    return doc


# ======================================================================= batch 24 additions: master data, registers, governance
@report(
    "company_profile",
    "Company profile and organisation",
    (),
    ("VB001", "VB002", "VB003", "EO001", "AC001"),
)
def company_profile(P, actor, cid, p):
    c = P.v.company.get_company(actor, cid)
    doc = Doc(
        "Company profile",
        None,
        None,
        f"{c['industry']}  |  {c['currency']}  |  {c['status']}",
    )
    doc.meta(
        [
            ("Objectives", c["objectives"]),
            ("Policies", c["policies"]),
            ("Lifecycle", P.v.company.lifecycle_status(actor, cid)),
        ]
    )
    doc.section("Organisation structure")
    rows = []
    for d in P.v.company.org_structure(actor, cid):
        pos = d.get("positions") or []
        rows.append([d["name"], "; ".join(x.get("title", "") for x in pos) or "-"])
    doc.table(["Department", "Positions"], rows, widths=[160, 350])
    return doc


@report("employee_directory", "Employee directory", (), ("VB004", "AC070"))
def employee_directory(P, actor, cid, p):
    deps = {d["id"]: d["name"] for d in P.v.company.org_structure(actor, cid)}
    doc = Doc("Employee directory", landscape_=True)
    es = P.v.company.list_employees(actor, cid)
    doc.table(
        ["Name", "Department", "Status", "Monthly salary"],
        [
            [
                e["name"],
                deps.get(e["department_id"], ""),
                e["status"],
                e["salary_minor"],
            ]
            for e in es
        ],
        money_cols=(3,),
        totals=["", "", "Payroll base", sum(e["salary_minor"] for e in es)],
    )
    return doc


@report("customer_list", "Customer list", (), ("VB005", "SL012"))
def customer_list(P, actor, cid, p):
    cs = P.v.company.list_customers(actor, cid)
    doc = Doc("Customer list", landscape_=True)
    doc.table(
        ["Customer", "Status", "Terms (days)", "Credit limit", "Balance"],
        [
            [
                c["name"],
                c["status"],
                c["payment_terms_days"],
                c["credit_limit_minor"],
                c["balance_minor"],
            ]
            for c in cs
        ],
        money_cols=(3, 4),
        right_cols=(2,),
    )
    return doc


@report("supplier_list", "Supplier list", (), ("VB006", "PR004"))
def supplier_list(P, actor, cid, p):
    ss = P.v.company.list_suppliers(actor, cid)
    doc = Doc("Supplier list")
    doc.table(
        ["Supplier", "Status", "Terms (days)", "Lead time (days)"],
        [
            [s["name"], s["status"], s["payment_terms_days"], s["lead_time_days"]]
            for s in ss
        ],
        right_cols=(2, 3),
    )
    return doc


@report("product_catalogue", "Product and service catalogue", (), ("VB007", "WH004"))
def product_catalogue(P, actor, cid, p):
    ps = P.v.company.list_products(actor, cid)
    doc = Doc("Product and service catalogue", landscape_=True)
    doc.table(
        ["SKU", "Name", "Kind", "Price", "Cost", "In stock", "Reorder level"],
        [
            [
                x["sku"],
                x["name"],
                x["kind"],
                x["price_minor"],
                x["cost_minor"],
                x["stock_qty"],
                x["reorder_level"],
            ]
            for x in ps
        ],
        money_cols=(3, 4),
        right_cols=(5, 6),
    )
    return doc


@report("rfq_comparison", "RFQ quote comparison", ("rfq_id",), ("BM021", "PR012"))
def rfq_comparison(P, actor, cid, p):
    (rid,) = _need(p, "rfq_id")
    doc = Doc("RFQ quote comparison", None, rid[:8].upper())
    doc.data(P.v.procurement.compare_quotes(actor, cid, rid))
    doc.signatures(["Prepared by", "Approved by"])
    return doc


@report(
    "procurement_exceptions",
    "Procurement exceptions",
    ("status",),
    ("BM025", "PR011", "PR019", "PR020"),
)
def procurement_exceptions(P, actor, cid, p):
    doc = Doc("Procurement exceptions")
    doc.data(
        P.v.procurement.list_procurement_exceptions(actor, cid, p.get("status") or None)
    )
    return doc


@report("credit_limit_requests", "Credit limit requests", (), ("SL012", "SL011"))
def credit_limit_requests(P, actor, cid, p):
    rows = P.db.all(
        "SELECT r.*, c.name customer FROM credit_limit_requests r JOIN customers c ON c.id=r.customer_id WHERE r.company_id=? ORDER BY r.requested_at",
        (cid,),
    )
    doc = Doc("Credit limit requests", landscape_=True)
    doc.table(
        ["Customer", "Current limit", "Requested", "Status", "Reason"],
        [
            [
                r["customer"],
                r["current_limit_minor"],
                r["requested_limit_minor"],
                r["status"],
                r["reason"],
            ]
            for r in rows
        ],
        money_cols=(1, 2),
    )
    return doc


@report(
    "control_summary",
    "Internal control summary",
    (),
    ("AC130", "AC131", "AC132", "AC133", "AC135"),
)
def control_summary(P, actor, cid, p):
    doc = Doc("Internal control summary")
    doc.data(P.v.enterprise.control_summary(actor, cid))
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "gl_reconciliation",
    "General ledger reconciliation",
    (),
    ("AX014", "AX012", "AX013"),
)
def gl_reconciliation(P, actor, cid, p):
    doc = Doc("General ledger reconciliation")
    doc.data(P.v.enterprise.gl_reconciliation(actor, cid))
    return doc


@report(
    "journal_workflow_report",
    "Journal workflow register",
    (),
    ("AX004", "AX005", "AX006", "AX007", "AX008", "AX009", "AX010"),
)
def journal_workflow_report(P, actor, cid, p):
    W = P.v.journal_workflow
    doc = Doc("Journal workflow register", landscape_=True)
    for title, fn in (
        ("Drafts awaiting approval", W.list_drafts),
        ("Templates", W.list_templates),
        ("Recurring journals", W.list_recurring),
        ("Scheduled reversals", W.list_scheduled_reversals),
        ("Adjusting journals", W.list_adjustments),
    ):
        rows = fn(actor, cid)
        doc.section(title)
        doc.data(rows) if rows else doc.para("None.", small=True)
    return doc


@report("suspense_report", "Suspense account report", (), ("AX011",))
def suspense_report(P, actor, cid, p):
    L = P.v.ledger_controls
    doc = Doc("Suspense account report")
    doc.data(L.list_suspense_items(actor, cid))
    return doc


@report(
    "corrections_and_adjustments",
    "Corrections, adjustments and exports",
    (),
    ("AX028", "AX029", "AX030"),
)
def corrections_and_adjustments(P, actor, cid, p):
    L = P.v.ledger_controls
    doc = Doc("Corrections and exports log")
    doc.section("Journal corrections")
    rows = L.list_corrections(actor, cid)
    doc.data(rows) if rows else doc.para("None.", small=True)
    doc.section("Financial data exports")
    rows = L.list_exports(actor, cid)
    doc.data(rows) if rows else doc.para("None.", small=True)
    return doc


@report("continuity_readiness", "Business continuity readiness", ("as_of",), ("EO020",))
def continuity_readiness(P, actor, cid, p):
    (as_of,) = _need(p, "as_of")
    r = P.v.enterprise.continuity_readiness(
        actor, cid, as_of, int(p.get("max_age_days") or 365)
    )
    doc = Doc(
        "Business continuity readiness",
        None,
        None,
        f"As of {as_of}  |  {r['ready']} ready, {r['not_ready']} not ready",
        watermark=None if not r["not_ready"] else "ACTION NEEDED",
    )
    doc.data(r["plans"])
    doc.signatures(["Business continuity owner", "Approved by"])
    return doc


@report(
    "aged_stock_forecast",
    "Stock forecast and obsolete stock",
    ("as_of",),
    ("WH015", "WH019", "WH017", "WH007"),
)
def aged_stock_forecast(P, actor, cid, p):
    (as_of,) = _need(p, "as_of")
    doc = Doc("Stock forecast and obsolete stock", None, None, f"As of {as_of}")
    doc.section("Forecast")
    doc.data(P.v.enterprise.stock_forecast(actor, cid, as_of))
    doc.section("Obsolete stock")
    doc.data(P.v.enterprise.obsolete_stock_report(actor, cid, as_of))
    return doc


@report(
    "warehouse_analytics",
    "Warehouse performance",
    ("as_of",),
    ("WH020", "BI005", "WH009", "WH012"),
)
def warehouse_analytics(P, actor, cid, p):
    (as_of,) = _need(p, "as_of")
    doc = Doc("Warehouse performance", None, None, f"As of {as_of}")
    doc.data(P.v.enterprise.warehouse_analytics(actor, cid, as_of))
    return doc


@report(
    "procurement_analytics",
    "Procurement analytics",
    ("from_date", "to_date"),
    ("PR017", "BI004", "PR018"),
)
def procurement_analytics(P, actor, cid, p):
    f, t = _need(p, "from_date", "to_date")
    doc = Doc("Procurement analytics", None, None, f"{f} to {t}")
    doc.data(P.v.enterprise.procurement_analytics(actor, cid, f, t))
    doc.section("Red flags")
    doc.data(P.v.enterprise.procurement_red_flags(actor, cid, f, t))
    return doc


@report(
    "workforce_report",
    "Workforce plan and analytics",
    ("fiscal_year",),
    ("HR001", "HR018", "BI006"),
)
def workforce_report(P, actor, cid, p):
    (fy,) = _need(p, "fiscal_year")
    doc = Doc("Workforce plan and analytics", None, str(fy))
    doc.section("Plan versus actual")
    doc.data(P.v.enterprise.workforce_gap(actor, cid, int(fy)))
    doc.section("Analytics")
    doc.data(P.v.enterprise.workforce_analytics(actor, cid))
    return doc


@report(
    "supporting_schedules",
    "Financial statement supporting schedules",
    ("as_at",),
    ("AC102", "AC103"),
)
def supporting_schedules(P, actor, cid, p):
    (at,) = _need(p, "as_at")
    doc = Doc("Supporting schedules", None, None, f"As at {at}")
    doc.data(P.v.enterprise.supporting_schedules(actor, cid, at))
    return doc


@report(
    "period_comparison",
    "Period comparison",
    ("period_a", "period_b"),
    ("AX018", "AX019"),
)
def period_comparison(P, actor, cid, p):
    a, b = _need(p, "period_a", "period_b")
    doc = Doc("Period comparison")
    doc.data(P.v.ledger_controls.compare_periods(actor, cid, a, b))
    return doc


@report(
    "system_health_report",
    "System health and configuration",
    (),
    ("PA010", "PA011", "PA012", "PA013", "PA014", "PA016", "PA017", "PA018", "PA019"),
    scope="institution",
)
def system_health_report(P, actor, cid, p):
    S = P.v.settings
    doc = Doc("System health and configuration", "Institution report")
    doc.section("Health")
    doc.data(S.health(actor))
    doc.section("Background jobs")
    doc.data(S.job_monitor(actor))
    doc.section("Open errors by source")
    rows = S.error_summary(actor)
    doc.data(rows) if rows else doc.para("None.", small=True)
    doc.section("Configuration")
    rows = S.list_config(actor)
    doc.data(rows) if rows else doc.para("None.", small=True)
    doc.section("Feature flags")
    rows = S.list_flags(actor)
    doc.data(rows) if rows else doc.para("None.", small=True)
    doc.section("API keys (secrets are never shown)")
    rows = S.list_api_keys(actor)
    doc.data(rows) if rows else doc.para("None.", small=True)
    return doc


@report(
    "user_register",
    "User register",
    ("role",),
    ("PA001", "PA002", "PA003", "SEC001"),
    scope="institution",
)
def user_register(P, actor, cid, p):
    us = P.v.platform.list_users(actor, p.get("role") or None)
    doc = Doc("User register", "Institution report", None, f"{len(us)} user(s)")
    doc.table(
        ["Name", "Email", "Role", "Active"],
        [
            [u["name"], u["email"], u["role"], "Yes" if u.get("active", 1) else "No"]
            for u in us
        ],
    )
    return doc


@report(
    "programme_structure",
    "Programme, unit and competency structure",
    (),
    ("PA004", "PA005", "PA006", "AD010", "AD012", "CE001", "CE002"),
    scope="institution",
)
def programme_structure(P, actor, cid, p):
    doc = Doc("Programme structure", "Institution report")
    for pr in P.v.platform.list_programmes(actor):
        doc.section(f"{pr['code']}  {pr['name']}")
        for u in P.v.platform.list_units(actor, pr["id"]):
            comps = P.v.competency.list_competencies(actor, u["id"])
            doc.para(f"{u['code']}  {u['name']}", small=True)
            doc.table(
                ["Code", "Competency", "Mapped tasks", "Official reference"],
                [
                    [
                        c["code"],
                        c["title"],
                        len(P.v.competency.list_mappings(actor, c["id"])),
                        "; ".join(
                            m.get("official_reference") or "-"
                            for m in P.v.competency.list_mappings(actor, c["id"])
                        ),
                    ]
                    for c in comps
                ],
                right_cols=(2,),
                empty="No competencies.",
            )
    return doc


@report(
    "rubric_sheet",
    "Assessment rubric",
    ("competency_id",),
    ("AS001", "PA008", "AS003"),
    scope="institution",
)
def rubric_sheet(P, actor, cid, p):
    (cp,) = _need(p, "competency_id")
    r = P.v.assessment.get_rubric(actor, cp)
    doc = Doc(
        "Assessment rubric",
        "Institution report",
        f"v{r.get('version', '')}",
        r.get("title"),
    )
    doc.meta([("Max attempts", r.get("max_attempts"))])
    doc.table(
        ["Criterion", "Description"],
        [[c["id"], c["description"]] for c in r.get("criteria", [])],
        widths=[120, 390],
    )
    doc.signatures(["Assessor", "Moderator"])
    return doc


@report(
    "assessment_history",
    "Evidence assessment history",
    ("evidence_id",),
    ("AS004", "AS005", "AS003", "SEC003", "SEC004"),
    scope="institution",
)
def assessment_history(P, actor, cid, p):
    (ev,) = _need(p, "evidence_id")
    doc = Doc("Evidence assessment history", "Institution report", ev[:8].upper())
    doc.data(P.v.assessment.history(actor, ev))
    versions = P.v.competency.get_evidence(actor, ev)
    doc.section("Evidence record")
    doc.data(versions)
    return doc


@report(
    "integration_dashboard",
    "Portal integration dashboard",
    (),
    ("VBI037", "VBI038", "VBI039", "VBI040", "VBI041", "VBI046", "VBI017"),
    scope="institution",
)
def integration_dashboard(P, actor, cid, p):
    doc = Doc("Portal integration dashboard", "Institution report")
    doc.data(P.v.integration.dashboard(actor))
    return doc


@report(
    "study_pack",
    "Learner study pack",
    ("unit_id",),
    ("LM013", "LM014", "LM007"),
    scope="institution",
)
def study_pack(P, actor, cid, p):
    sp = P.v.registers.study_pack(actor, actor.user_id, p.get("unit_id") or None)
    doc = Doc(
        "Learner study pack", "Institution report", None, "Private to the learner"
    )
    doc.section("Notes")
    doc.table(
        ["Date", "Note"],
        [[str(n["created_at"])[:10], n["body"]] for n in sp["notes"]],
        widths=[80, 430],
        empty="No notes.",
    )
    doc.section("Bookmarks")
    doc.table(
        ["Item", "Label"],
        [[b["item"], b["label"] or ""] for b in sp["bookmarks"]],
        empty="No bookmarks.",
    )
    if sp["progress"]:
        doc.section("Progress")
        doc.data(sp["progress"])
    return doc


# ======================================================================= calculators, tax transactions, security
CALCULATORS = {  # name -> (service, method, argument names, codes). Allow-list: only these may be invoked through `calculation_sheet`.
    "allocate_cost": (
        "management",
        "allocate_cost",
        ("total_cost_minor", "bases"),
        ("MA009",),
    ),
    "abc_costing": (
        "management",
        "abc_costing",
        ("cost_pools", "cost_objects"),
        ("MA010",),
    ),
    "relevant_cost_analysis": (
        "management",
        "relevant_cost_analysis",
        ("costs",),
        ("MA011",),
    ),
    "make_or_buy": (
        "management",
        "make_or_buy",
        (
            "qty",
            "make_variable_cost_per_unit_minor",
            "buy_price_per_unit_minor",
            "avoidable_fixed_cost_minor",
        ),
        ("MA012",),
    ),
    "pricing_decision": (
        "management",
        "pricing_decision",
        ("cost_per_unit_minor", "method", "markup_bp", "target_margin_bp"),
        ("MA013",),
    ),
    "capacity_decision": (
        "management",
        "capacity_decision",
        ("capacity_units", "products"),
        ("MA014",),
    ),
    "treasury_scenario": (
        "treasury",
        "treasury_scenario",
        ("opening_minor", "flows", "minimum_buffer_minor"),
        ("TR010",),
    ),
    "procurement_budget_check": (
        "enterprise",
        "procurement_budget_check",
        ("department", "fiscal_year", "amount_minor"),
        ("PR010",),
    ),
    "simulate_commission": (
        "enterprise",
        "simulate_commission",
        ("sales_minor", "tiers"),
        ("SL009",),
    ),
    "compute_tax": (
        "tax",
        "compute_tax",
        ("tax_code", "amount_minor", "mode", "as_at"),
        ("TX004", "TX005", "TX012"),
    ),
}


@report(
    "calculation_sheet",
    "Calculation / decision worksheet",
    ("calculator", "args"),
    (
        "MA009",
        "MA010",
        "MA011",
        "MA012",
        "MA013",
        "MA014",
        "TR010",
        "TX004",
        "TX005",
        "TX012",
        "PR010",
        "SL009",
    ),
)
def calculation_sheet(P, actor, cid, p):
    (name, args) = _need(p, "calculator", "args")
    if name not in CALCULATORS:
        raise ValidationFailed(
            "unknown calculator; choose one of: " + ", ".join(sorted(CALCULATORS))
        )
    if not isinstance(args, dict):
        raise ValidationFailed("args must be an object")
    svc, meth, names, _ = CALCULATORS[name]
    unknown = set(args) - set(names)
    if unknown:
        raise ValidationFailed("unknown argument(s): " + ", ".join(sorted(unknown)))
    fn = getattr(getattr(P.v, svc), meth)
    result = (
        fn(actor, **args) if name == "simulate_commission" else fn(actor, cid, **args)
    )  # the service validates and authorises, exactly as on screen
    doc = Doc(
        name.replace("_", " ").capitalize() + " worksheet",
        None,
        None,
        "Inputs and result exactly as computed by the service",
    )
    doc.section("Inputs")
    doc.data(args)
    doc.section("Result")
    doc.data(result)
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "tax_transactions",
    "Tax transaction register",
    ("tax_code", "from_date", "to_date"),
    ("TX006", "TX007", "TX008", "TX009", "TX011", "TX012", "TX004", "TX005"),
)
def tax_transactions(P, actor, cid, p):
    rows = P.v.tax.list_transactions(
        actor,
        cid,
        p.get("tax_code") or None,
        p.get("from_date") or None,
        p.get("to_date") or None,
    )
    doc = Doc(
        "Tax transaction register",
        landscape_=True,
        subtitle=f"{len(rows)} transaction(s)",
    )
    doc.data(rows)
    return doc


@report(
    "security_report",
    "Security events and sessions",
    ("limit",),
    ("SXSEC014", "SXSEC015", "SXSEC002", "SEC002", "SEC005", "SXSEC019"),
    scope="institution",
)
def security_report(P, actor, cid, p):
    from .. import audit

    ok, bad = audit.verify_chain(P.db)
    doc = Doc(
        "Security events and sessions",
        "Institution report",
        None,
        f"Audit hash chain {'intact' if ok else 'BROKEN at seq ' + str(bad)}",
        watermark=None if ok else "CHAIN BROKEN",
    )
    doc.section("Security alerts")
    alerts = P.v.platform.list_security_alerts(actor)
    doc.data(alerts) if alerts else doc.para("None.", small=True)
    doc.section("Your active sessions")
    ss = P.v.platform.list_sessions(actor)
    doc.data(ss) if ss else doc.para("None.", small=True)
    return doc


@report(
    "scenario_template_pack",
    "Scenario template pack",
    ("template_id",),
    (
        "SX001",
        "SX002",
        "SX003",
        "SX004",
        "SX005",
        "SX006",
        "SX010",
        "SX012",
        "SX015",
        "SX018",
        "SC001",
        "SC002",
        "SC003",
        "SC004",
        "SC005",
        "SC006",
    ),
    scope="institution",
)
def scenario_template_pack(P, actor, cid, p):
    (tid,) = _need(p, "template_id")
    t = P.v.registers.get(actor, tid)
    if t["kind"] != "scenario_template":
        raise ValidationFailed("not a scenario template")
    doc = Doc(
        "Scenario template pack",
        "Institution report",
        tid[:8].upper(),
        t["data"].get("title"),
    )
    doc.data(t["data"])
    problems = P.v.registers.validate_template(t["data"])
    doc.section("Integrity validation")
    doc.bullets(problems) if problems else doc.para(
        "No structural problems: the template is publishable.", small=True
    )
    doc.signatures(["Author", "Reviewer (publishing)"])
    return doc


@report(
    "cash_transfers",
    "Cash transfer register",
    ("from_date", "to_date"),
    ("TR004", "TR003"),
)
def cash_transfers(P, actor, cid, p):
    f, t = p.get("from_date") or "0000-01-01", p.get("to_date") or "9999-12-31"
    rows = P.db.all(
        "SELECT j.number, j.date, j.description, (SELECT COALESCE(SUM(credit_minor),0) FROM journal_lines WHERE journal_id=j.id) amount_minor "
        "FROM journals j WHERE j.company_id=? AND j.source_ref='treasury.transfer' AND j.date>=? AND j.date<=? ORDER BY j.date, j.number",
        (cid, f, t),
    )
    doc = Doc("Cash transfer register", subtitle=f"{len(rows)} transfer(s)")
    doc.table(
        ["Journal", "Date", "Description", "Amount"],
        [[r["number"], r["date"], r["description"], r["amount_minor"]] for r in rows],
        money_cols=(3,),
        right_cols=(0,),
        totals=["", "", "Total", sum(r["amount_minor"] for r in rows)],
        empty="No transfers.",
    )
    return doc


# ======================================================================= batch 26 additions
@report("po_commitments", "Purchase order commitments and GRNI", ("as_at",), ("AC014",))
def po_commitments(P, actor, cid, p):
    r = P.v.trade.commitments_report(actor, cid, p.get("as_at") or None)
    doc = Doc(
        "Purchase order commitments",
        subtitle=f"As at {r['as_at'] or 'today'}  |  GRNI {'reconciles to the ledger' if r['reconciled'] else 'DOES NOT reconcile'}",
        landscape_=True,
        watermark=None if r["reconciled"] else "GRNI DIFFERENCE",
    )
    doc.table(
        [
            "PO",
            "Date",
            "Supplier",
            "Status",
            "Ordered",
            "Received",
            "Invoiced",
            "Open commitment",
            "GRNI",
        ],
        [
            [
                o["number"],
                o["date"],
                o["supplier"] or "",
                o["status"],
                o["ordered_minor"],
                o["received_minor"],
                o["invoiced_minor"],
                o["commitment_minor"],
                o["grni_at_date_minor"],
            ]
            for o in r["orders"]
        ],
        money_cols=(4, 5, 6, 7, 8),
        totals=[
            "",
            "",
            "",
            "Total",
            sum(o["ordered_minor"] for o in r["orders"]),
            sum(o["received_minor"] for o in r["orders"]),
            sum(o["invoiced_minor"] for o in r["orders"]),
            r["open_commitment_minor"],
            r["grni_from_orders_minor"],
        ],
        empty="No purchase orders.",
    )
    doc.section("Tie-out to the ledger")
    doc.table(
        ["Measure", "Amount"],
        [
            [
                "GRNI from purchase orders (received, not yet invoiced)",
                r["grni_from_orders_minor"],
            ],
            ["GRNI clearing account in the trial balance", r["grni_ledger_minor"]],
            ["Difference", r["difference_minor"]],
        ],
        money_cols=(1,),
    )
    doc.para(
        "An open commitment is an order not yet received: it is not in the ledger. GRNI is stock received but not yet invoiced: it is a liability in the ledger until the matched supplier invoice moves it to payables.",
        small=True,
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "accounting_errors_register", "Accounting errors register", ("status",), ("AC024",)
)
def accounting_errors_register(P, actor, cid, p):
    rows = P.v.errors.list_errors(actor, cid, p.get("status") or None)
    summ = P.v.errors.error_summary(actor, cid)
    doc = Doc(
        "Accounting errors register",
        subtitle=f"{summ['total']} logged  |  {summ['open']} open",
        landscape_=True,
    )
    doc.table(
        [
            "Discovered",
            "Kind",
            "Description",
            "Amount",
            "Status",
            "Correcting journal",
            "Resolution",
        ],
        [
            [
                r["discovered_on"],
                r["kind"].replace("_", " ").title(),
                r["description"],
                r["amount_minor"],
                r["status"],
                (r["correction_journal_id"] or "")[:8],
                r["resolution"] or "",
            ]
            for r in rows
        ],
        money_cols=(3,),
        empty="No errors logged.",
    )
    doc.section("Kinds of error")
    doc.table(
        ["Kind", "Shows on trial balance?", "Correction"],
        [
            [c["name"], "yes" if c["affects_trial_balance"] else "no", c["correction"]]
            for c in P.v.errors.error_catalogue()
        ],
    )
    doc.signatures(["Prepared by", "Approved by"])
    return doc


@report(
    "role_matrix", "Roles and permissions", (), ("PA002", "PA003"), scope="institution"
)
def role_matrix(P, actor, cid, p):
    roles = P.v.platform.list_roles(actor)
    over = P.v.platform.list_role_overrides(actor)
    perms = P.v.platform.permission_catalogue(actor)
    doc = Doc(
        "Roles and permissions",
        "Institution report",
        None,
        f"{len(over)} change(s) from the standard matrix",
        landscape_=True,
    )
    names = sorted(roles)
    doc.table(
        ["Permission"] + [n.replace("_", " ") for n in names],
        [[x] + ["yes" if x in roles[n] else "" for n in names] for x in perms],
    )
    doc.section("Changes from the standard matrix")
    doc.table(
        ["Role", "Permission", "Effect", "Reason", "Set at"],
        [
            [
                o["role"],
                o["permission"],
                o["effect"],
                o["reason"],
                str(o["set_at"])[:16],
            ]
            for o in over
        ],
        empty="None: every role uses the standard matrix.",
    )
    doc.signatures(["Prepared by", "Approved by"])
    return doc


# ======================================================================= batch 27 additions
def _kv(doc, title, pairs):
    doc.section(title)
    doc.table(
        ["Measure", "Value"], [[k, "" if v is None else str(v)] for k, v in pairs]
    )


@report(
    "attachment_analytics",
    "Industrial attachment analytics",
    (),
    ("BI014",),
    scope="institution",
)
def attachment_analytics(P, actor, cid, p):
    x = P.v.analytics.attachment_analytics(actor)
    doc = Doc(
        "Industrial attachment analytics",
        "Institution report",
        None,
        f"{x['placements']['total']} placement(s)",
        landscape_=True,
    )
    pl = x["placements"]
    _kv(
        doc,
        "Placements",
        [
            ("Total", pl["total"]),
            ("By status", pl["by_status"]),
            ("Completion rate %", pl["completion_rate_pct"]),
            ("Average duration (days)", pl["avg_duration_days"]),
            ("Average hours per week", pl["avg_hours_per_week"]),
            ("Students placed", pl["students"]),
        ],
    )
    _kv(
        doc,
        "Attendance and logbooks",
        [
            ("Hours logged", x["attendance"]["total_hours"]),
            ("Hours verified", x["attendance"]["verified_hours"]),
            ("Verified %", x["attendance"]["verified_pct"]),
            ("Logbook entries", x["logbooks"]["entries"]),
            ("Signed off % of submitted", x["logbooks"]["signed_off_pct"]),
            ("Tasks verified % of decided", x["tasks"]["verified_pct_of_decided"]),
        ],
    )
    _kv(
        doc,
        "Safety and quality",
        [
            ("Incidents", x["incidents"]["total"]),
            ("Open incidents", x["incidents"]["open"]),
            ("Open HIGH incidents", x["incidents"]["open_high"]),
            (
                "Employer feedback (n / average)",
                f"{x['employer_feedback']['n']} / {x['employer_feedback']['avg_rating']}",
            ),
            (
                "Supervisor assessments average",
                x["supervisor_assessments"]["avg_rating"],
            ),
        ],
    )
    doc.section("Placements per employer")
    doc.table(
        ["Employer", "Placements"],
        [[k, v] for k, v in x["employers"]["placements_per_employer"].items()],
        empty="No placements.",
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "scenario_usage",
    "Scenario usage and performance",
    (),
    ("BI015",),
    scope="institution",
)
def scenario_usage(P, actor, cid, p):
    x = P.v.analytics.scenario_analytics(actor)
    doc = Doc(
        "Scenario usage and performance",
        "Institution report",
        None,
        f"{x['templates']['total']} template(s), {x['runs']['total']} run(s)",
        landscape_=True,
    )
    doc.table(
        [
            "Scenario",
            "Ver",
            "Status",
            "Domain",
            "Level",
            "Runs",
            "Done",
            "Aband.",
            "Compl. %",
            "Avg score",
            "Late %",
        ],
        [
            [
                t["title"],
                t["version"],
                t["status"],
                t["domain"],
                t["difficulty"],
                t["runs"],
                t["completed"],
                t["abandoned"],
                t["completion_rate_pct"],
                t["avg_score"],
                t["late_stage_pct"],
            ]
            for t in x["per_template"]
        ],
        empty="No scenarios.",
    )
    doc.section("By domain")
    doc.table(
        ["Domain", "Templates", "Runs", "Completed"],
        [
            [d, v["templates"], v["runs"], v["completed"]]
            for d, v in x["by_domain"].items()
        ],
        empty="None.",
    )
    if x["never_run_published"]:
        doc.para(
            f"{len(x['never_run_published'])} published scenario(s) have never been run.",
            small=True,
        )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "simulation_performance",
    "Simulation performance",
    ("programme_id",),
    ("BI017",),
    scope="institution",
)
def simulation_performance(P, actor, cid, p):
    x = P.v.analytics.simulation_performance(actor, p.get("programme_id") or None)
    s = x["score"]
    doc = Doc(
        "Simulation performance",
        "Institution report",
        None,
        f"{x['completed_runs']} completed run(s), {x['students']} student(s)",
    )
    _kv(
        doc,
        "Scores",
        [
            ("Runs", s["n"]),
            ("Mean", s["mean"]),
            ("Median", s["median"]),
            ("Lowest / highest", f"{s['min']} / {s['max']}"),
            ("25th / 75th percentile", f"{s['p25']} / {s['p75']}"),
        ],
    )
    doc.section("By difficulty")
    doc.table(
        ["Level", "Runs", "Mean", "Median"],
        [[d, v["n"], v["mean"], v["median"]] for d, v in x["by_difficulty"].items()],
    )
    doc.section("Students")
    doc.table(
        ["Student", "Runs", "Best", "Average", "Percentile"],
        [
            [r["student_id"][:8], r["runs"], r["best"], r["avg"], r["percentile"]]
            for r in x["students_ranked"]
        ],
        empty="No completed runs.",
    )
    im = x["improvement"]
    doc.para(
        f"Retried runs: {im['retried_runs']}; improved: {im['improved']}; average change: {im['avg_change']}.",
        small=True,
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report(
    "scenario_library_catalogue",
    "Scenario library catalogue",
    (),
    ("PA007", "SX013", "TX013", "BM054"),
    scope="institution",
)
def scenario_library_catalogue(P, actor, cid, p):
    rows = P.v.scenario_library.catalogue(actor)
    doc = Doc(
        "Scenario library catalogue",
        "Institution report",
        None,
        f"{len(rows)} published scenario(s)",
        landscape_=True,
    )
    doc.table(
        ["Key", "Title", "Domain", "Level", "Version", "Stages", "Published"],
        [
            [
                r["key"],
                r["title"],
                r["domain"],
                r["difficulty"],
                r["version_no"],
                r["stages"],
                str(r["published_at"])[:10],
            ]
            for r in rows
        ],
        empty="No published scenarios.",
    )
    doc.para(
        "Import a scenario to create a draft template in this institution; a second person must publish it before students can run it.",
        small=True,
    )
    doc.signatures(["Prepared by"])
    return doc


@report(
    "webhook_deliveries",
    "Webhook deliveries",
    ("status",),
    ("API017",),
    scope="institution",
)
def webhook_deliveries(P, actor, cid, p):
    h = P.v.webhooks.health(actor)
    rows = P.v.webhooks.list_deliveries(actor, None, p.get("status") or None, 500)
    doc = Doc(
        "Webhook deliveries",
        "Institution report",
        None,
        f"{h['subscriptions']} subscription(s); pending {h['pending']}, dead {h['dead']}",
        landscape_=True,
    )
    doc.table(
        ["Created", "Event", "Status", "Attempts", "HTTP", "Last error"],
        [
            [
                str(r["created_at"])[:19],
                r["event_type"],
                r["status"],
                r["attempts"],
                r["last_status"] or "",
                r["last_error"] or "",
            ]
            for r in rows
        ],
        empty="No deliveries.",
    )
    doc.section("Subscriptions")
    doc.table(
        ["URL", "Events", "Status", "Reason"],
        [
            [s["url"], ", ".join(s["events"]), s["status"], s["disabled_reason"] or ""]
            for s in P.v.webhooks.list_subscriptions(actor)
        ],
        empty="None.",
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


# ======================================================================= batch 28 additions
@report("team_roster", "Team roster and department cover", (), ("VB100",))
def team_roster(P, actor, cid, p):
    x = P.v.team.team_overview(actor, cid)
    c = _co(P, actor, cid)
    doc = Doc(
        "Team roster",
        subtitle=f"{c['name']}  |  {x['size']} of {x['capacity']} places used",
    )
    doc.table(
        ["Name", "Department", "Role / title"],
        [[m["name"], m["department"] or "", m["title"]] for m in x["members"]],
        empty="No members.",
    )
    doc.section("Department cover")
    doc.table(
        ["Department", "People"],
        [
            [d["department"], ", ".join(d["members"]) or "NOBODY"]
            for d in x["departments"]
        ],
        empty="No departments.",
    )
    doc.signatures(["Team lead", "Trainer"])
    return doc


@report("team_messages", "Department message log", (), ("VB101",))
def team_messages(P, actor, cid, p):
    rows = P.v.team.inbox(actor, cid, limit=500)
    doc = Doc(
        "Department message log",
        subtitle=f"{_co(P, actor, cid)['name']}  |  {len(rows)} message(s) visible to the requester",
        landscape_=True,
    )
    doc.table(
        ["Sent", "From", "To", "Sender", "Subject"],
        [
            [
                str(m["created_at"])[:16],
                m["from_department"] or "",
                m["to_department"] or "All",
                m["sender"],
                m["subject"],
            ]
            for m in rows
        ],
        empty="No messages.",
    )
    doc.signatures(["Prepared by"])
    return doc


@report("team_workflow", "Interdepartmental request register", (), ("VB102",))
def team_workflow(P, actor, cid, p):
    rep = P.v.team.workflow_report(actor, cid)
    rows = P.v.team.list_requests(actor, cid)
    doc = Doc(
        "Interdepartmental requests",
        subtitle=f"{_co(P, actor, cid)['name']}  |  {rep['total']} request(s), {len(rep['overdue'])} overdue",
        landscape_=True,
    )
    doc.table(
        ["Raised", "Kind", "Title", "From", "To", "Status", "Due"],
        [
            [
                str(r["created_at"])[:10],
                r["kind"].replace("_", " ").title(),
                r["title"],
                r["from_department"],
                r["to_department"],
                r["status"],
                r["due_date"] or "",
            ]
            for r in rows
        ],
        empty="No requests.",
    )
    doc.section("Flows between departments")
    doc.table(
        ["From", "To", "Open", "Done", "Rejected", "Cancelled"],
        [
            [f["from"], f["to"], f["open"], f["done"], f["rejected"], f["cancelled"]]
            for f in rep["flows"]
        ],
        empty="None.",
    )
    doc.signatures(["Prepared by", "Reviewed by"])
    return doc


@report("ai_usage", "AI usage and cost", ("month",), ("BI016",), scope="institution")
def ai_usage(P, actor, cid, p):
    x = P.v.ai.usage_analytics(actor, p.get("month") or None)
    doc = Doc(
        "AI usage and cost",
        "Institution report",
        None,
        f"{x['month']}  |  {x['ai_turns']} AI answer(s)",
    )
    _kv(
        doc,
        "Month",
        [
            ("Conversations", x["conversations"]),
            ("AI answers", x["ai_turns"]),
            ("Active users", x["active_users"]),
            ("Tokens in / out", f"{x['tokens_in']} / {x['tokens_out']}"),
            ("Cost (micro-units)", x["cost_micro"]),
            ("Answers withheld by safety checks", x["held"]),
            ("Fallback model used", x["fallbacks"]),
            ("Reviews waiting", x["pending_reviews"]),
            ("Budget state", x["budget"]["state"]),
        ],
    )
    doc.section("By AI actor")
    doc.table(
        ["Actor", "Answers", "Cost"],
        [[r["actor_key"], r["turns"], r["cost_micro"]] for r in x["by_actor"]],
        empty="None.",
    )
    doc.section("By model")
    doc.table(
        ["Model", "Answers", "Cost"],
        [[r["model"], r["turns"], r["cost_micro"]] for r in x["by_model"]],
        empty="None.",
    )
    doc.signatures(["Prepared by"])
    return doc
