"""Batch 36 - the operational write routes the web app was blocked on.

Sales and purchase documents (order-to-cash, procure-to-pay, RFQs), receivables/payables postings, stock count and reorder levels,
master data (customers, suppliers, products, employees, departments), payroll, bank reconciliation, petty cash, fixed assets, budgets, tax.
Handlers hold no rules: each calls one existing service as the signed-in person. The service enforces permission, tenant isolation,
period state, segregation of duties and audit. Amounts are integer minor units; ids are strings.
"""

from ..errors import ValidationFailed
from .routes import API, Resp, need, page, route

C = f"{API}/companies/{{company_id}}"
LINES = (list, True)
STR, INT = (str, True), (int, True)


def _co(c):
    return c.params["company_id"]


def _p(c, name):
    return c.params[name]


def W(method, path, summary, tag, call, body=None, query=(), status=200, paged=False):
    """Register one route: call(c, company_id) -> result. 201 for creations."""
    if isinstance(
        body, tuple
    ):  # a GET: the sixth positional argument is its query names
        body, query = None, body

    def handler(c):
        out = call(c, _co(c))
        if paged:
            return page(c, out)
        return Resp(out, status) if status != 200 else out

    handler.__name__ = "ops_" + "".join(
        ch if ch.isalnum() else "_"
        for ch in (method + path).replace("{", "").replace("}", "")
    )
    route(
        method,
        C + path,
        summary,
        tag,
        body=body,
        query=tuple(query) + (("limit", "offset") if paged else ()),
    )(handler)


def _year(v):
    if not v.isdigit() or not 1990 <= int(v) <= 2100:
        raise ValidationFailed("year must be a four-digit year")
    return int(v)


def b(c, key, default=None):
    return c.body.get(key, default)


def q(c, key):
    return c.query.get(key)


# ===================================================================================== sales (order-to-cash)
S = "Sales documents"
W(
    "POST",
    "/sales/quotations",
    "Create a quotation",
    S,
    lambda c, co: {
        "id": c.v.trade.create_quotation(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["lines"],
            b(c, "valid_days", 30),
        )
    },
    {"customer_id": STR, "date": STR, "lines": LINES, "valid_days": (int, False)},
    status=201,
)
W(
    "POST",
    "/sales/quotations/{quotation_id}/convert",
    "Convert an open quotation into a sales order",
    S,
    lambda c, co: {
        "id": c.v.trade.convert_quotation(
            c.actor, co, _p(c, "quotation_id"), c.body["date"]
        )
    },
    {"date": STR},
    status=201,
)
W(
    "POST",
    "/sales/orders",
    "Create a sales order",
    S,
    lambda c, co: {
        "id": c.v.trade.create_sales_order(
            c.actor, co, c.body["customer_id"], c.body["date"], c.body["lines"]
        )
    },
    {"customer_id": STR, "date": STR, "lines": LINES},
    status=201,
)
W(
    "POST",
    "/sales/orders/{order_id}/cancel",
    "Cancel an order that has no deliveries",
    S,
    lambda c, co: (
        c.v.trade.cancel_order(c.actor, co, _p(c, "order_id")),
        {"status": "CANCELLED"},
    )[1],
)
W(
    "POST",
    "/sales/orders/{order_id}/deliver",
    "Deliver (all or some lines): stock out at average cost",
    S,
    lambda c, co: {
        "id": c.v.trade.deliver(
            c.actor, co, _p(c, "order_id"), c.body["date"], b(c, "lines")
        )
    },
    {"date": STR, "lines": (list, False)},
    status=201,
)
W(
    "POST",
    "/sales/deliveries/{delivery_id}/invoice",
    "Invoice a delivery (Dr receivables, Cr revenue, optional tax)",
    S,
    lambda c, co: c.v.trade.invoice_delivery(
        c.actor,
        co,
        _p(c, "delivery_id"),
        c.body["date"],
        b(c, "revenue_account", "4000"),
        b(c, "due_date"),
        b(c, "tax_code"),
    ),
    {
        "date": STR,
        "revenue_account": (str, False),
        "due_date": (str, False),
        "tax_code": (str, False),
    },
    status=201,
)
W(
    "GET",
    "/trade/documents/{doc_id}",
    "One sales or purchasing document with its lines and total",
    S,
    lambda c, co: c.v.trade.get(c.actor, co, _p(c, "doc_id")),
)
W(
    "GET",
    "/trade/documents/{doc_id}/trace",
    "Follow a document back and forward through its chain",
    S,
    lambda c, co: c.v.trade.trace(c.actor, co, _p(c, "doc_id")),
)

# ---- receivables / payables postings --------------------------------------------------------------------------------------------------
R = "Receivables"
W(
    "POST",
    "/receivables/invoices",
    "Post a customer invoice by amount",
    R,
    lambda c, co: {
        "id": c.v.subledger.customer_invoice(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "revenue_account", "4000"),
            b(c, "due_date"),
            b(c, "reference"),
        )
    },
    {
        "customer_id": STR,
        "date": STR,
        "amount_minor": INT,
        "revenue_account": (str, False),
        "due_date": (str, False),
        "reference": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/receivables/receipts",
    "Receive money from a customer (allocate now or leave on account)",
    R,
    lambda c, co: {
        "id": c.v.subledger.customer_receipt(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "bank_account", "1000"),
            b(c, "allocations"),
            b(c, "reference"),
        )
    },
    {
        "customer_id": STR,
        "date": STR,
        "amount_minor": INT,
        "bank_account": (str, False),
        "allocations": (list, False),
        "reference": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/receivables/refunds",
    "Refund a customer",
    R,
    lambda c, co: {
        "id": c.v.subledger.customer_refund(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "bank_account", "1000"),
            b(c, "credit_note_id"),
            b(c, "reference"),
        )
    },
    {
        "customer_id": STR,
        "date": STR,
        "amount_minor": INT,
        "bank_account": (str, False),
        "credit_note_id": (str, False),
        "reference": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/receivables/credit-notes",
    "Issue a customer credit note",
    R,
    lambda c, co: {
        "id": c.v.subledger.customer_credit_note(
            c.actor,
            co,
            c.body["customer_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "revenue_account", "4000"),
            b(c, "allocations"),
            b(c, "reference"),
            b(c, "tax_code"),
        )
    },
    {
        "customer_id": STR,
        "date": STR,
        "amount_minor": INT,
        "revenue_account": (str, False),
        "allocations": (list, False),
        "reference": (str, False),
        "tax_code": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/receivables/{doc_id}/allocate",
    "Apply the on-account part of a receipt or credit note to invoices (allocations: [{invoice_id, amount}])",
    R,
    lambda c, co: (
        c.v.subledger.allocate(c.actor, co, _p(c, "doc_id"), c.body["allocations"]),
        {"status": "allocated"},
    )[1],
    {"allocations": LINES},
)
W(
    "GET",
    "/receivables/statement",
    "Customer statement",
    R,
    lambda c, co: c.v.subledger.statement(
        c.actor, co, "AR", need(c, "party_id"), need(c, "from_date"), need(c, "to_date")
    ),
    ("party_id", "from_date", "to_date"),
)
P = "Payables"
W(
    "POST",
    "/payables/invoices",
    "Post a supplier invoice by amount",
    P,
    lambda c, co: {
        "id": c.v.subledger.supplier_invoice(
            c.actor,
            co,
            c.body["supplier_id"],
            c.body["date"],
            c.body["amount_minor"],
            c.body["invoice_number"],
            b(c, "debit_account", "5000"),
            b(c, "due_date"),
        )
    },
    {
        "supplier_id": STR,
        "date": STR,
        "amount_minor": INT,
        "invoice_number": STR,
        "debit_account": (str, False),
        "due_date": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/payables/payments",
    "Pay a supplier",
    P,
    lambda c, co: {
        "id": c.v.subledger.supplier_payment(
            c.actor,
            co,
            c.body["supplier_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "bank_account", "1000"),
            b(c, "allocations"),
            b(c, "reference"),
        )
    },
    {
        "supplier_id": STR,
        "date": STR,
        "amount_minor": INT,
        "bank_account": (str, False),
        "allocations": (list, False),
        "reference": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/payables/debit-notes",
    "Record a supplier debit note",
    P,
    lambda c, co: {
        "id": c.v.subledger.supplier_debit_note(
            c.actor,
            co,
            c.body["supplier_id"],
            c.body["date"],
            c.body["amount_minor"],
            b(c, "credit_account", "5000"),
            b(c, "allocations"),
            b(c, "reference"),
            b(c, "tax_code"),
        )
    },
    {
        "supplier_id": STR,
        "date": STR,
        "amount_minor": INT,
        "credit_account": (str, False),
        "allocations": (list, False),
        "reference": (str, False),
        "tax_code": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/payables/{doc_id}/allocate",
    "Apply the on-account part of a payment or debit note to invoices (allocations: [{invoice_id, amount}])",
    P,
    lambda c, co: (
        c.v.subledger.allocate(c.actor, co, _p(c, "doc_id"), c.body["allocations"]),
        {"status": "allocated"},
    )[1],
    {"allocations": LINES},
)
W(
    "GET",
    "/payables/ageing",
    "Payables ageing",
    P,
    lambda c, co: c.v.subledger.ageing(c.actor, co, "AP", need(c, "as_at")),
    ("as_at",),
)
W(
    "GET",
    "/payables/statement",
    "Supplier statement",
    P,
    lambda c, co: c.v.subledger.statement(
        c.actor, co, "AP", need(c, "party_id"), need(c, "from_date"), need(c, "to_date")
    ),
    ("party_id", "from_date", "to_date"),
)

# ===================================================================================== purchasing (procure-to-pay)
PU = "Purchasing"
W(
    "POST",
    "/purchasing/requisitions",
    "Raise a purchase requisition",
    PU,
    lambda c, co: {
        "id": c.v.trade.create_requisition(
            c.actor, co, c.body["date"], c.body["lines"], b(c, "note", "")
        )
    },
    {"date": STR, "lines": LINES, "note": (str, False)},
    status=201,
)
W(
    "POST",
    "/purchasing/requisitions/reorder",
    "Raise a requisition for every product at or below its reorder level",
    PU,
    lambda c, co: {
        "id": c.v.trade.raise_reorder_requisition(c.actor, co, c.body["date"])
    },
    {"date": STR},
    status=201,
)
W(
    "POST",
    "/purchasing/requisitions/{requisition_id}/decide",
    "Approve or reject a requisition (a different person from the requester)",
    PU,
    lambda c, co: (
        c.v.trade.decide_requisition(
            c.actor, co, _p(c, "requisition_id"), c.body["approve"], b(c, "reason", "")
        ),
        {"status": "APPROVED" if c.body["approve"] else "REJECTED"},
    )[1],
    {"approve": (bool, True), "reason": (str, False)},
)
W(
    "POST",
    "/purchasing/orders",
    "Create a purchase order",
    PU,
    lambda c, co: {
        "id": c.v.trade.create_purchase_order(
            c.actor,
            co,
            c.body["supplier_id"],
            c.body["date"],
            c.body["lines"],
            b(c, "requisition_id"),
            b(c, "emergency_reason"),
        )
    },
    {
        "supplier_id": STR,
        "date": STR,
        "lines": LINES,
        "requisition_id": (str, False),
        "emergency_reason": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/purchasing/orders/{po_id}/receive",
    "Receive goods against a purchase order",
    PU,
    lambda c, co: {
        "id": c.v.trade.receive_goods(
            c.actor, co, _p(c, "po_id"), c.body["date"], b(c, "lines")
        )
    },
    {"date": STR, "lines": (list, False)},
    status=201,
)
W(
    "POST",
    "/purchasing/orders/{po_id}/match",
    "Three-way match preview: order, receipts and supplier invoice",
    PU,
    lambda c, co: c.v.trade.three_way_match(
        c.actor, co, _p(c, "po_id"), c.body["lines"]
    ),
    {"lines": LINES},
)
W(
    "POST",
    "/purchasing/orders/{po_id}/invoice",
    "Post a supplier invoice against an order (only if the three-way match agrees)",
    PU,
    lambda c, co: c.v.trade.post_supplier_invoice(
        c.actor,
        co,
        _p(c, "po_id"),
        c.body["invoice_number"],
        c.body["date"],
        c.body["lines"],
        b(c, "due_date"),
        b(c, "tax_code"),
    ),
    {
        "invoice_number": STR,
        "date": STR,
        "lines": LINES,
        "due_date": (str, False),
        "tax_code": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/purchasing/orders/{po_id}/ratify",
    "Ratify an emergency purchase order",
    PU,
    lambda c, co: (
        c.v.procurement.ratify_emergency_po(
            c.actor, co, _p(c, "po_id"), c.body["reason"]
        ),
        {"status": "ratified"},
    )[1],
    {"reason": STR},
)
W(
    "POST",
    "/purchasing/rfqs",
    "Open a request for quotation",
    PU,
    lambda c, co: {
        "id": c.v.procurement.create_rfq(
            c.actor,
            co,
            c.body["date"],
            c.body["lines"],
            c.body["supplier_ids"],
            b(c, "valid_days", 14),
            b(c, "requisition_id"),
        )
    },
    {
        "date": STR,
        "lines": LINES,
        "supplier_ids": (list, True),
        "valid_days": (int, False),
        "requisition_id": (str, False),
    },
    status=201,
)
W(
    "GET",
    "/purchasing/rfqs/{rfq_id}",
    "One RFQ with its quotes",
    PU,
    lambda c, co: c.v.procurement.get_rfq(c.actor, co, _p(c, "rfq_id")),
)
W(
    "POST",
    "/purchasing/rfqs/{rfq_id}/quotes",
    "Record a supplier's quote",
    PU,
    lambda c, co: {
        "id": c.v.procurement.submit_quote(
            c.actor, co, _p(c, "rfq_id"), c.body["supplier_id"], c.body["lines"]
        )
    },
    {"supplier_id": STR, "lines": LINES},
    status=201,
)
W(
    "GET",
    "/purchasing/rfqs/{rfq_id}/compare",
    "Compare the quotes received",
    PU,
    lambda c, co: c.v.procurement.compare_quotes(c.actor, co, _p(c, "rfq_id")),
)
W(
    "POST",
    "/purchasing/rfqs/{rfq_id}/award",
    "Award the RFQ to one supplier: creates the purchase order",
    PU,
    lambda c, co: c.v.procurement.award_quote(
        c.actor, co, _p(c, "rfq_id"), c.body["supplier_id"], b(c, "emergency_reason")
    ),
    {"supplier_id": STR, "emergency_reason": (str, False)},
    status=201,
)
W(
    "POST",
    "/purchasing/rfqs/{rfq_id}/cancel",
    "Cancel an RFQ",
    PU,
    lambda c, co: (
        c.v.procurement.cancel_rfq(c.actor, co, _p(c, "rfq_id")),
        {"status": "CANCELLED"},
    )[1],
)
W(
    "POST",
    "/suppliers/{supplier_id}/evaluations",
    "Score a supplier",
    PU,
    lambda c, co: {
        "id": c.v.procurement.evaluate_supplier(
            c.actor,
            co,
            _p(c, "supplier_id"),
            c.body["price_score"],
            c.body["quality_score"],
            c.body["delivery_score"],
            c.body["service_score"],
            b(c, "notes", ""),
        )
    },
    {
        "price_score": INT,
        "quality_score": INT,
        "delivery_score": INT,
        "service_score": INT,
        "notes": (str, False),
    },
    status=201,
)
W(
    "POST",
    "/purchasing/duplicate-scan",
    "Scan for duplicate purchase orders",
    PU,
    lambda c, co: c.v.procurement.scan_duplicate_purchase_orders(
        c.actor, co, b(c, "window_days", 7), b(c, "log", False)
    ),
    {"window_days": (int, False), "log": (bool, False)},
)
W(
    "POST",
    "/purchasing/exceptions/{exception_id}/resolve",
    "Resolve a procurement exception",
    PU,
    lambda c, co: (
        c.v.procurement.resolve_exception(
            c.actor, co, _p(c, "exception_id"), c.body["resolution_note"]
        ),
        {"status": "resolved"},
    )[1],
    {"resolution_note": STR},
)
W(
    "POST",
    "/customers/{customer_id}/credit-limit-requests",
    "Ask for a higher credit limit",
    S,
    lambda c, co: {
        "id": c.v.procurement.request_credit_limit_change(
            c.actor,
            co,
            _p(c, "customer_id"),
            c.body["requested_limit_minor"],
            c.body["reason"],
        )
    },
    {"requested_limit_minor": INT, "reason": STR},
    status=201,
)
W(
    "POST",
    "/credit-limit-requests/{request_id}/decide",
    "Approve or reject a credit limit change",
    S,
    lambda c, co: (
        c.v.procurement.decide_credit_limit_change(
            c.actor, co, _p(c, "request_id"), c.body["approve"], b(c, "reason", "")
        ),
        {"status": "decided"},
    )[1],
    {"approve": (bool, True), "reason": (str, False)},
)

# ===================================================================================== master data and stock
M = "Company master data"
W(
    "POST",
    "/customers",
    "Add a customer",
    M,
    lambda c, co: {
        "id": c.v.company.add_customer(
            c.actor,
            co,
            c.body["name"],
            b(c, "credit_limit_minor", 0),
            b(c, "payment_terms_days", 30),
        )
    },
    {
        "name": STR,
        "credit_limit_minor": (int, False),
        "payment_terms_days": (int, False),
    },
    status=201,
)
W(
    "PUT",
    "/customers/{customer_id}",
    "Edit a customer",
    M,
    lambda c, co: (
        c.v.company.update_customer(c.actor, co, _p(c, "customer_id"), **c.body),
        {"status": "updated"},
    )[1],
    "object",
)
W(
    "POST",
    "/suppliers",
    "Add a supplier",
    M,
    lambda c, co: {
        "id": c.v.company.add_supplier(
            c.actor,
            co,
            c.body["name"],
            b(c, "payment_terms_days", 30),
            b(c, "lead_time_days", 7),
        )
    },
    {"name": STR, "payment_terms_days": (int, False), "lead_time_days": (int, False)},
    status=201,
)
W(
    "PUT",
    "/suppliers/{supplier_id}",
    "Edit a supplier",
    M,
    lambda c, co: (
        c.v.company.update_supplier(c.actor, co, _p(c, "supplier_id"), **c.body),
        {"status": "updated"},
    )[1],
    "object",
)
W(
    "POST",
    "/products",
    "Add a product or service",
    M,
    lambda c, co: {
        "id": c.v.company.add_product(
            c.actor,
            co,
            c.body["sku"],
            c.body["name"],
            c.body["price_minor"],
            b(c, "cost_minor", 0),
            b(c, "stock_qty", 0),
            b(c, "kind", "PRODUCT"),
        )
    },
    {
        "sku": STR,
        "name": STR,
        "price_minor": INT,
        "cost_minor": (int, False),
        "stock_qty": (int, False),
        "kind": (str, False),
    },
    status=201,
)
W(
    "PUT",
    "/products/{product_id}",
    "Edit a product",
    M,
    lambda c, co: (
        c.v.company.update_product(c.actor, co, _p(c, "product_id"), **c.body),
        {"status": "updated"},
    )[1],
    "object",
)
W(
    "POST",
    "/employees",
    "Add an employee",
    M,
    lambda c, co: {
        "id": c.v.company.add_employee(
            c.actor,
            co,
            c.body["name"],
            c.body["salary_minor"],
            b(c, "department_id"),
            b(c, "position_id"),
        )
    },
    {
        "name": STR,
        "salary_minor": INT,
        "department_id": (str, False),
        "position_id": (str, False),
    },
    status=201,
)
W(
    "PUT",
    "/employees/{employee_id}",
    "Edit an employee",
    M,
    lambda c, co: (
        c.v.company.update_employee(
            c.actor,
            co,
            _p(c, "employee_id"),
            b(c, "name"),
            b(c, "salary_minor"),
            b(c, "department_id"),
            b(c, "position_id"),
        ),
        {"status": "updated"},
    )[1],
    {
        "name": (str, False),
        "salary_minor": (int, False),
        "department_id": (str, False),
        "position_id": (str, False),
    },
)
W(
    "PUT",
    "/employees/{employee_id}/status",
    "Change an employee's status",
    M,
    lambda c, co: (
        c.v.company.set_employee_status(
            c.actor, co, _p(c, "employee_id"), c.body["status"]
        ),
        {"status": c.body["status"]},
    )[1],
    {"status": STR},
)
W(
    "POST",
    "/departments",
    "Add a department",
    M,
    lambda c, co: {
        "id": c.v.company.add_department(c.actor, co, c.body["name"], b(c, "parent_id"))
    },
    {"name": STR, "parent_id": (str, False)},
    status=201,
)
W(
    "POST",
    "/positions",
    "Add a position",
    M,
    lambda c, co: {
        "id": c.v.company.add_position(
            c.actor, co, c.body["department_id"], c.body["title"], b(c, "reports_to")
        )
    },
    {"department_id": STR, "title": STR, "reports_to": (str, False)},
    status=201,
)
W(
    "GET",
    "/org-structure",
    "Departments with their positions",
    M,
    lambda c, co: c.v.company.org_structure(c.actor, co),
)

K = "Inventory"
W(
    "POST",
    "/inventory/counts",
    "Stock count: books the shortage or surplus as an adjustment",
    K,
    lambda c, co: c.v.inventory.count_stock(
        c.actor,
        co,
        c.body["product_id"],
        c.body["counted_qty"],
        c.body["date"],
        c.body["reason"],
    ),
    {"product_id": STR, "counted_qty": INT, "date": STR, "reason": STR},
    status=201,
)
W(
    "PUT",
    "/products/{product_id}/reorder",
    "Set the reorder level and quantity",
    K,
    lambda c, co: (
        c.v.inventory.set_reorder(
            c.actor, co, _p(c, "product_id"), c.body["level"], c.body["qty"]
        ),
        {"status": "set"},
    )[1],
    {"level": INT, "qty": INT},
)
W(
    "POST",
    "/inventory/opening-stock",
    "Capitalise the opening stock into the ledger",
    K,
    lambda c, co: (
        c.v.inventory.capitalise_opening_stock(c.actor, co, c.body["date"])
        or {"status": "capitalised"}
    ),
    {"date": STR},
    status=201,
)
W(
    "GET",
    "/inventory/integrity",
    "Check stock records against the ledger",
    K,
    lambda c, co: c.v.inventory.integrity(c.actor, co),
)

# ===================================================================================== payroll
PR = "Payroll"
W(
    "POST",
    "/payroll/runs",
    "Process payroll for a period (draft)",
    PR,
    lambda c, co: {
        "id": c.v.payroll.process_payroll(
            c.actor,
            co,
            c.body["period_start"],
            c.body["period_end"],
            b(c, "employee_ids"),
        )
    },
    {"period_start": STR, "period_end": STR, "employee_ids": (list, False)},
    status=201,
)
W(
    "POST",
    "/payroll/runs/{run_id}/adjust",
    "Adjust one employee's line in a draft run",
    PR,
    lambda c, co: (
        c.v.payroll.adjust_line(
            c.actor,
            co,
            _p(c, "run_id"),
            c.body["employee_id"],
            b(c, "gross_minor"),
            b(c, "deductions"),
        ),
        {"status": "adjusted"},
    )[1],
    {"employee_id": STR, "gross_minor": (int, False), "deductions": (list, False)},
)
W(
    "POST",
    "/payroll/runs/{run_id}/approve",
    "Approve a run: books the payroll expense and liabilities",
    PR,
    lambda c, co: (
        c.v.payroll.approve_payroll(c.actor, co, _p(c, "run_id"), c.body["date"]),
        {"status": "APPROVED"},
    )[1],
    {"date": STR},
)
W(
    "POST",
    "/payroll/runs/{run_id}/pay",
    "Pay an approved run from the bank",
    PR,
    lambda c, co: (
        c.v.payroll.pay_payroll(
            c.actor, co, _p(c, "run_id"), c.body["date"], b(c, "bank_account", "1000")
        ),
        {"status": "PAID"},
    )[1],
    {"date": STR, "bank_account": (str, False)},
)

# ===================================================================================== bank reconciliation
BK = "Bank reconciliation"
W(
    "GET",
    "/bank/cashbook",
    "Cashbook of a bank account",
    BK,
    lambda c, co: c.v.banking.cashbook(
        c.actor, co, need(c, "account_code"), q(c, "from_date"), q(c, "to_date")
    ),
    ("account_code", "from_date", "to_date"),
)
W(
    "POST",
    "/bank/statements/generate",
    "Generate a practice bank statement from the cashbook",
    BK,
    lambda c, co: {
        "id": c.v.banking.generate_statement(
            c.actor,
            co,
            c.body["account_code"],
            c.body["period_start"],
            c.body["period_end"],
            c.body["seed"],
        )
    },
    {"account_code": STR, "period_start": STR, "period_end": STR, "seed": INT},
    status=201,
)
W(
    "POST",
    "/bank/statements/import",
    "Import a bank statement",
    BK,
    lambda c, co: {
        "id": c.v.banking.import_statement(
            c.actor,
            co,
            c.body["account_code"],
            c.body["period_start"],
            c.body["period_end"],
            c.body["lines"],
        )
    },
    {"account_code": STR, "period_start": STR, "period_end": STR, "lines": LINES},
    status=201,
)
W(
    "GET",
    "/bank/statements/{statement_id}",
    "A bank statement with its lines",
    BK,
    lambda c, co: c.v.banking.get_statement(c.actor, co, _p(c, "statement_id")),
)
W(
    "POST",
    "/bank/reconciliations",
    "Start a reconciliation of a statement",
    BK,
    lambda c, co: {
        "id": c.v.banking.start_reconciliation(c.actor, co, c.body["statement_id"])
    },
    {"statement_id": STR},
    status=201,
)
W(
    "GET",
    "/bank/reconciliations/{recon_id}",
    "Reconciliation view: unmatched lines on both sides and the reconciling items",
    BK,
    lambda c, co: c.v.banking.view(c.actor, co, _p(c, "recon_id")),
)
W(
    "POST",
    "/bank/reconciliations/{recon_id}/match",
    "Match bank lines with cashbook lines",
    BK,
    lambda c, co: c.v.banking.match(
        c.actor,
        co,
        _p(c, "recon_id"),
        c.body["bank_line_ids"],
        c.body["ledger_line_ids"],
    ),
    {"bank_line_ids": (list, True), "ledger_line_ids": (list, True)},
    status=201,
)
W(
    "POST",
    "/bank/reconciliations/{recon_id}/unmatch",
    "Undo one match group",
    BK,
    lambda c, co: (
        c.v.banking.unmatch(c.actor, co, _p(c, "recon_id"), c.body["group_no"]),
        {"status": "unmatched"},
    )[1],
    {"group_no": INT},
)
W(
    "POST",
    "/bank/reconciliations/{recon_id}/submit",
    "Submit the reconciliation (books the adjustments)",
    BK,
    lambda c, co: c.v.banking.submit_reconciliation(
        c.actor, co, _p(c, "recon_id"), b(c, "competency_id")
    ),
    {"competency_id": (str, False)},
)
W(
    "POST",
    "/bank/reconciliations/{recon_id}/check",
    "Check a submitted reconciliation against the answer key (staff)",
    BK,
    lambda c, co: c.v.banking.check_against_key(c.actor, co, _p(c, "recon_id")),
)
W(
    "POST",
    "/bank/reconciliations/{recon_id}/disputes",
    "Raise a dispute about an unmatched item",
    BK,
    lambda c, co: {
        "id": c.v.banking.raise_dispute(
            c.actor,
            co,
            _p(c, "recon_id"),
            c.body["reason"],
            b(c, "bank_line_id"),
            b(c, "ledger_line_id"),
        )
    },
    {"reason": STR, "bank_line_id": (str, False), "ledger_line_id": (str, False)},
    status=201,
)
W(
    "GET",
    "/bank/disputes",
    "Reconciliation disputes",
    BK,
    lambda c, co: c.v.banking.list_disputes(c.actor, co, q(c, "status")),
    ("status",),
    paged=True,
)
W(
    "POST",
    "/bank/disputes/{dispute_id}/followups",
    "Add a follow-up note",
    BK,
    lambda c, co: {
        "id": c.v.banking.add_followup(
            c.actor, co, _p(c, "dispute_id"), c.body["note"]
        ),
        "status": "FOLLOWED_UP",
    },
    {"note": STR},
    status=201,
)
W(
    "POST",
    "/bank/disputes/{dispute_id}/resolve",
    "Resolve a dispute",
    BK,
    lambda c, co: (
        c.v.banking.resolve_dispute(
            c.actor, co, _p(c, "dispute_id"), c.body["resolution_note"]
        ),
        {"status": "resolved"},
    )[1],
    {"resolution_note": STR},
)

# ===================================================================================== petty cash
PC = "Petty cash"
W(
    "GET",
    "/petty-cash/floats",
    "Petty cash floats",
    PC,
    lambda c, co: c.v.pettycash.list_floats(c.actor, co),
    paged=True,
)
W(
    "POST",
    "/petty-cash/floats",
    "Open an imprest float",
    PC,
    lambda c, co: {
        "id": c.v.pettycash.open_float(
            c.actor,
            co,
            c.body["custodian_employee_id"],
            c.body["imprest_minor"],
            b(c, "cash_account", "1010"),
            b(c, "bank_account", "1000"),
            b(c, "date"),
        )
    },
    {
        "custodian_employee_id": STR,
        "imprest_minor": INT,
        "cash_account": (str, False),
        "bank_account": (str, False),
        "date": (str, False),
    },
    status=201,
)
W(
    "GET",
    "/petty-cash/floats/{float_id}",
    "Float status: imprest, vouchers outstanding, cash that should be in the box",
    PC,
    lambda c, co: c.v.pettycash.float_status(c.actor, co, _p(c, "float_id")),
)
W(
    "PUT",
    "/petty-cash/floats/{float_id}/imprest",
    "Change the imprest amount",
    PC,
    lambda c, co: (
        c.v.pettycash.change_imprest(
            c.actor, co, _p(c, "float_id"), c.body["new_imprest_minor"], c.body["date"]
        )
        or {"status": "changed"}
    ),
    {"new_imprest_minor": INT, "date": STR},
)
W(
    "POST",
    "/petty-cash/floats/{float_id}/close",
    "Close a float",
    PC,
    lambda c, co: (
        c.v.pettycash.close_float(c.actor, co, _p(c, "float_id"), c.body["date"])
        or {"status": "CLOSED"}
    ),
    {"date": STR},
)
W(
    "GET",
    "/petty-cash/floats/{float_id}/vouchers",
    "Vouchers of a float",
    PC,
    lambda c, co: c.v.pettycash.list_vouchers(
        c.actor, co, _p(c, "float_id"), q(c, "unreplenished") == "true"
    ),
    ("unreplenished",),
    paged=True,
)
W(
    "POST",
    "/petty-cash/floats/{float_id}/vouchers",
    "Record a petty cash voucher",
    PC,
    lambda c, co: {
        "id": c.v.pettycash.record_voucher(
            c.actor,
            co,
            _p(c, "float_id"),
            c.body["date"],
            c.body["payee"],
            c.body["description"],
            c.body["category_account"],
            c.body["amount_minor"],
        )
    },
    {
        "date": STR,
        "payee": STR,
        "description": STR,
        "category_account": STR,
        "amount_minor": INT,
    },
    status=201,
)
W(
    "POST",
    "/petty-cash/floats/{float_id}/replenish",
    "Replenish the float from the bank",
    PC,
    lambda c, co: c.v.pettycash.replenish(
        c.actor, co, _p(c, "float_id"), c.body["date"], b(c, "bank_account", "1000")
    ),
    {"date": STR, "bank_account": (str, False)},
    status=201,
)
W(
    "POST",
    "/petty-cash/floats/{float_id}/counts",
    "Count the cash in the box",
    PC,
    lambda c, co: c.v.pettycash.count_cash(
        c.actor,
        co,
        _p(c, "float_id"),
        c.body["counted_minor"],
        c.body["date"],
        b(c, "reason", ""),
    ),
    {"counted_minor": (int, True), "date": STR, "reason": (str, False)},
    status=201,
)

# ===================================================================================== fixed assets
FA = "Fixed assets"
W(
    "GET",
    "/fixed-assets",
    "Fixed asset register",
    FA,
    lambda c, co: c.v.assets.list_assets(c.actor, co, q(c, "status")),
    ("status",),
    paged=True,
)
W(
    "POST",
    "/fixed-assets",
    "Acquire an asset",
    FA,
    lambda c, co: {
        "id": c.v.assets.acquire_asset(
            c.actor,
            co,
            c.body["code"],
            c.body["name"],
            c.body["category"],
            c.body["acquired_date"],
            c.body["cost_minor"],
            c.body["useful_life_months"],
            b(c, "residual_minor", 0),
            b(c, "department_id"),
            b(c, "funding_account", "1000"),
        )
    },
    {
        "code": STR,
        "name": STR,
        "category": STR,
        "acquired_date": STR,
        "cost_minor": INT,
        "useful_life_months": INT,
        "residual_minor": (int, False),
        "department_id": (str, False),
        "funding_account": (str, False),
    },
    status=201,
)
W(
    "GET",
    "/fixed-assets/reconcile",
    "Register against the ledger",
    FA,
    lambda c, co: c.v.assets.reconcile(c.actor, co),
)
W(
    "POST",
    "/fixed-assets/depreciation",
    "Run depreciation up to a month end",
    FA,
    lambda c, co: c.v.assets.run_depreciation(c.actor, co, c.body["period_end"]),
    {"period_end": STR},
    status=201,
)
W(
    "GET",
    "/fixed-assets/{asset_id}",
    "One asset",
    FA,
    lambda c, co: c.v.assets.get_asset(c.actor, co, _p(c, "asset_id")),
)
W(
    "GET",
    "/fixed-assets/{asset_id}/schedule",
    "Depreciation schedule",
    FA,
    lambda c, co: c.v.assets.depreciation_schedule(c.actor, co, _p(c, "asset_id")),
)
W(
    "POST",
    "/fixed-assets/{asset_id}/transfer",
    "Transfer to another department",
    FA,
    lambda c, co: (
        c.v.assets.transfer_asset(
            c.actor,
            co,
            _p(c, "asset_id"),
            c.body["to_department_id"],
            c.body["date"],
            b(c, "reason", ""),
        )
        or {"status": "transferred"}
    ),
    {"to_department_id": STR, "date": STR, "reason": (str, False)},
)
W(
    "POST",
    "/fixed-assets/{asset_id}/dispose",
    "Dispose of an asset (gain or loss on disposal)",
    FA,
    lambda c, co: c.v.assets.dispose_asset(
        c.actor,
        co,
        _p(c, "asset_id"),
        c.body["date"],
        b(c, "proceeds_minor", 0),
        b(c, "proceeds_account", "1000"),
    ),
    {"date": STR, "proceeds_minor": (int, False), "proceeds_account": (str, False)},
    status=201,
)

# ===================================================================================== budgets
BU = "Budgets"
W(
    "GET",
    "/budgets",
    "Budgets",
    BU,
    lambda c, co: c.v.budget.list_budgets(c.actor, co, q(c, "type"), q(c, "status")),
    ("type", "status"),
    paged=True,
)
W(
    "POST",
    "/budgets",
    "Create a budget (SALES, PURCHASES, EXPENSE or CASH)",
    BU,
    lambda c, co: {
        "id": c.v.budget.create_budget(
            c.actor,
            co,
            c.body["type"],
            c.body["name"],
            c.body["period_start"],
            c.body["period_end"],
            c.body["lines"],
        )
    },
    {"type": STR, "name": STR, "period_start": STR, "period_end": STR, "lines": LINES},
    status=201,
)
W(
    "GET",
    "/budgets/{budget_id}",
    "One budget",
    BU,
    lambda c, co: c.v.budget.get_budget(c.actor, co, _p(c, "budget_id")),
)
W(
    "PUT",
    "/budgets/{budget_id}/lines",
    "Change one line while the budget is a draft",
    BU,
    lambda c, co: (
        c.v.budget.update_line(
            c.actor, co, _p(c, "budget_id"), c.body["account"], c.body["amount_minor"]
        )
        or {"status": "updated"}
    ),
    {"account": STR, "amount_minor": INT},
)
W(
    "POST",
    "/budgets/{budget_id}/approve",
    "Approve a budget",
    BU,
    lambda c, co: (
        c.v.budget.approve_budget(c.actor, co, _p(c, "budget_id"))
        or {"status": "APPROVED"}
    ),
)
W(
    "GET",
    "/budgets/{budget_id}/variance",
    "Budget against actual",
    BU,
    lambda c, co: c.v.budget.variance(c.actor, co, _p(c, "budget_id")),
)

# ===================================================================================== tax
TX = "Tax"
W(
    "GET",
    "/tax/codes",
    "Tax codes",
    TX,
    lambda c, co: c.v.tax.list_tax_codes(c.actor, co),
    paged=True,
)
W(
    "POST",
    "/tax/codes",
    "Create a tax code",
    TX,
    lambda c, co: {
        "id": c.v.tax.create_tax_code(
            c.actor,
            co,
            c.body["code"],
            c.body["name"],
            c.body["category"],
            c.body["direction"],
            c.body["control_account"],
        )
    },
    {
        "code": STR,
        "name": STR,
        "category": STR,
        "direction": STR,
        "control_account": STR,
    },
    status=201,
)
W(
    "PUT",
    "/tax/codes/{tax_code}/active",
    "Activate or deactivate a tax code",
    TX,
    lambda c, co: (
        c.v.tax.set_active(c.actor, co, _p(c, "tax_code"), c.body["active"])
        or {"status": "set"}
    ),
    {"active": (bool, True)},
)
W(
    "GET",
    "/tax/codes/{tax_code}/rates",
    "Rates of a tax code",
    TX,
    lambda c, co: c.v.tax.list_rates(c.actor, co, _p(c, "tax_code")),
)
W(
    "POST",
    "/tax/codes/{tax_code}/rates",
    "Set a rate from a date (basis points: 1600 = 16%)",
    TX,
    lambda c, co: (
        c.v.tax.set_rate(
            c.actor, co, _p(c, "tax_code"), c.body["rate_bp"], c.body["effective_from"]
        )
        or {"status": "set"}
    ),
    {"rate_bp": INT, "effective_from": STR},
    status=201,
)
W(
    "POST",
    "/tax/compute",
    "Compute tax on an amount (does not post)",
    TX,
    lambda c, co: c.v.tax.compute_tax(
        c.actor,
        co,
        c.body["tax_code"],
        c.body["amount_minor"],
        c.body["mode"],
        c.body["as_at"],
    ),
    {"tax_code": STR, "amount_minor": INT, "mode": STR, "as_at": STR},
)
W(
    "POST",
    "/tax/transactions",
    "Post a taxed transaction",
    TX,
    lambda c, co: c.v.tax.post_taxed_transaction(
        c.actor,
        co,
        c.body["tax_code"],
        c.body["date"],
        c.body["nominal_account"],
        c.body["cash_account"],
        c.body["amount_minor"],
        c.body["mode"],
        c.body["description"],
        b(c, "source_ref"),
    ),
    {
        "tax_code": STR,
        "date": STR,
        "nominal_account": STR,
        "cash_account": STR,
        "amount_minor": INT,
        "mode": STR,
        "description": STR,
        "source_ref": (str, False),
    },
    status=201,
)
W(
    "GET",
    "/tax/transactions",
    "Tax transactions",
    TX,
    lambda c, co: c.v.tax.list_transactions(
        c.actor, co, q(c, "tax_code"), q(c, "from_date"), q(c, "to_date")
    ),
    ("tax_code", "from_date", "to_date"),
    paged=True,
)
W(
    "POST",
    "/tax/adjustments",
    "Adjust a tax balance with a reason",
    TX,
    lambda c, co: c.v.tax.adjust_tax(
        c.actor,
        co,
        c.body["tax_code"],
        c.body["date"],
        c.body["amount_minor"],
        c.body["offset_account"],
        c.body["reason"],
    ),
    {
        "tax_code": STR,
        "date": STR,
        "amount_minor": INT,
        "offset_account": STR,
        "reason": STR,
    },
    status=201,
)
W(
    "GET",
    "/tax/codes/{tax_code}/reconcile",
    "Tax transactions against the control account",
    TX,
    lambda c, co: c.v.tax.reconcile(c.actor, co, _p(c, "tax_code")),
)
W(
    "GET",
    "/tax/liability",
    "Tax liability for a period",
    TX,
    lambda c, co: c.v.tax.liability_report(
        c.actor, co, need(c, "from_date"), need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
W(
    "GET",
    "/tax/calendar",
    "Statutory filing calendar for a year",
    TX,
    lambda c, co: c.v.tax.statutory_calendar(c.actor, co, _year(need(c, "year"))),
    ("year",),
)
