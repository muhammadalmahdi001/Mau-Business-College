"""Batch 21: more declarative kinds for the register engine (merged into enterprise_kinds.KINDS on import).
Same spec language as enterprise_kinds.py."""

from .enterprise_kinds import K, APPROVAL, KINDS

LIFE_S = ("DRAFT", "ACTIVE", "RETIRED")
LIFE_F = {"DRAFT": ("ACTIVE",), "ACTIVE": ("RETIRED",)}


def L(fields, **kw):
    """Draft -> active -> retired lifecycle."""
    return K(fields, LIFE_S, LIFE_F, editable=("DRAFT", "ACTIVE"), **kw)


K21 = {
    # ---- CRM / HR ----------------------------------------------------------------------------------------
    "crm_interaction": K(
        {
            "customer": "cust!",
            "channel": "enum:CALL|EMAIL|MEETING|VISIT|OTHER!",
            "summary": "text!",
            "date": "date!",
            "follow_up_date": "date",
            "owner": "emp",
        },
        ("OPEN", "DONE"),
        {"OPEN": ("DONE",)},
    ),  # BM010
    "workforce_plan": K(
        {
            "department": "dept!",
            "fiscal_year": "int!",
            "position": "pos",
            "planned_headcount": "int!",
            "justification": "text!",
        },
        key=("department", "fiscal_year", "position"),
        **APPROVAL,
    ),  # HR001
    "employment_contract": K(
        {
            "employee": "emp!",
            "contract_type": "enum:PERMANENT|FIXED_TERM|CASUAL|PROBATION!",
            "start_date": "date!",
            "end_date": "date",
            "salary_minor": "money",
            "terms": "text",
        },
        ("DRAFT", "ACTIVE", "EXPIRED", "TERMINATED"),
        {"DRAFT": ("ACTIVE",), "ACTIVE": ("EXPIRED", "TERMINATED")},
        reason=("TERMINATED",),
        stamp=("TERMINATED",),
        editable=("DRAFT",),
    ),  # HR007
    "employee_record": K(
        {
            "employee": "emp!",
            "category": "enum:PERSONAL|EDUCATION|EXPERIENCE|NEXT_OF_KIN|BANK|OTHER!",
            "title": "text!",
            "details": "text!",
        }
    ),  # HR008
    "succession_plan": K(
        {
            "position": "pos!",
            "incumbent": "emp",
            "successor": "emp!",
            "readiness": "enum:READY_NOW|ONE_TO_TWO_YEARS|THREE_PLUS_YEARS!",
            "development_plan": "text",
        },
        key=("position", "successor"),
    ),  # HR011
    "payroll_approval": K(
        {"run": "text!"},
        ("PREPARED", "REVIEWED", "APPROVED", "REJECTED"),
        {"PREPARED": ("REVIEWED",), "REVIEWED": ("APPROVED", "REJECTED")},
        sod=("REVIEWED", "APPROVED", "REJECTED"),
        reason=("REJECTED",),
        key=("run",),
        guarded=("APPROVED",),
        editable=(),
    ),  # HR019
    "hr_document": K(
        {
            "employee": "emp!",
            "doc_type": "enum:CONTRACT|ID|CERTIFICATE|WARNING|APPRAISAL|OTHER!",
            "title": "text!",
            "expiry_date": "date",
            "notes": "text",
        }
    ),  # HR020
    # ---- Sales -------------------------------------------------------------------------------------------
    "customer_segment": K(
        {"name": "text!", "criteria": "text!", "min_annual_sales_minor": "money"},
        key=("name",),
    ),  # SL010
    "segment_member": K(
        {"segment": "ref:customer_segment!", "customer": "cust!"},
        key=("segment", "customer"),
    ),
    "credit_assessment": K(
        {
            "customer": "cust!",
            "requested_limit_minor": "money!",
            "years_trading": "int!",
            "avg_days_to_pay": "int!",
            "payment_history": "enum:GOOD|FAIR|POOR!",
        },
        ("ASSESSED", "APPROVED", "REJECTED"),
        {"ASSESSED": ("APPROVED", "REJECTED")},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        editable=("ASSESSED",),
    ),  # SL011
    "customer_onboarding": K(
        {"customer": "cust!", "steps": "textlist!"},
        ("IN_PROGRESS", "COMPLETED"),
        {"IN_PROGRESS": ("COMPLETED",)},
        key=("customer",),
    ),  # SL013
    "customer_verification": K(
        {
            "customer": "cust!",
            "id_type": "enum:NATIONAL_ID|PASSPORT|BUSINESS_REG|KRA_PIN!",
            "id_number": "text!",
            "documents": "textlist",
        },
        ("SUBMITTED", "VERIFIED", "REJECTED"),
        {"SUBMITTED": ("VERIFIED", "REJECTED")},
        sod=("VERIFIED", "REJECTED"),
        reason=("REJECTED",),
        editable=("SUBMITTED",),
    ),  # SL014
    "subscription": K(
        {
            "customer": "cust!",
            "product": "prod!",
            "amount_minor": "money!",
            "frequency": "enum:MONTHLY|QUARTERLY|ANNUAL!",
            "start_date": "date!",
            "end_date": "date",
            "next_billing_date": "date",
        },
        ("ACTIVE", "PAUSED", "CANCELLED"),
        {"ACTIVE": ("PAUSED", "CANCELLED"), "PAUSED": ("ACTIVE", "CANCELLED")},
        reason=("CANCELLED",),
    ),  # SL017/018
    "sales_return": K(
        {
            "customer": "cust!",
            "product": "prod!",
            "qty": "int!",
            "reason": "text!",
            "invoice_ref": "text",
            "condition": "enum:RESALEABLE|DAMAGED",
        },
        ("PENDING", "APPROVED", "REJECTED", "RECEIVED"),
        {"PENDING": ("APPROVED", "REJECTED"), "APPROVED": ("RECEIVED",)},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        editable=("PENDING",),
    ),  # SL019
    "refund": K(
        {
            "customer": "cust!",
            "amount_minor": "money!",
            "reason": "text!",
            "method": "enum:BANK|CASH|MPESA!",
            "return_ref": "ref:sales_return",
        },
        ("PENDING", "APPROVED", "REJECTED", "PAID"),
        {"PENDING": ("APPROVED", "REJECTED"), "APPROVED": ("PAID",)},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        stamp=("PAID",),
        editable=("PENDING",),
    ),  # SL020
    # ---- Procurement -------------------------------------------------------------------------------------
    "rfq": K(
        {"title": "text!", "description": "text", "deadline": "date!"},
        ("OPEN", "EVALUATING", "AWARDED", "CANCELLED"),
        {"OPEN": ("EVALUATING", "CANCELLED"), "EVALUATING": ("AWARDED", "OPEN")},
        key=("title",),
        guarded=("AWARDED",),
        reason=("CANCELLED",),
        editable=("OPEN",),
    ),  # PR012
    "rfq_quote": K(
        {
            "rfq": "ref:rfq!",
            "supplier": "supp!",
            "price_minor": "money!",
            "delivery_days": "int!",
            "quality_score": "score15!",
        },
        ("SUBMITTED", "WITHDRAWN"),
        {"SUBMITTED": ("WITHDRAWN",)},
        key=("rfq", "supplier"),
        editable=(),
    ),
    "negotiation": K(
        {
            "supplier": "supp!",
            "subject": "text!",
            "target_minor": "money!",
            "walkaway_minor": "money!",
            "opening_offer_minor": "money!",
            "offer_minor": "money",
        },
        ("OPEN", "AGREED", "FAILED"),
        {"OPEN": ("AGREED", "FAILED")},
        reason=("FAILED",),
        editable=("OPEN",),
    ),  # PR013
    "purchase_return": K(
        {
            "supplier": "supp!",
            "product": "prod!",
            "qty": "int!",
            "reason": "text!",
            "po_ref": "text",
        },
        ("PENDING", "APPROVED", "REJECTED", "SHIPPED_BACK"),
        {"PENDING": ("APPROVED", "REJECTED"), "APPROVED": ("SHIPPED_BACK",)},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        editable=("PENDING",),
    ),  # PR016
    "procurement_fraud_case": K(
        {
            "pattern": "enum:DUPLICATE_INVOICE|SPLIT_ORDER|ROUND_AMOUNT|GHOST_SUPPLIER|KICKBACK|OTHER!",
            "description": "text!",
            "supplier": "supp",
            "amount_minor": "money",
        },
        ("RAISED", "INVESTIGATING", "CONFIRMED", "DISMISSED"),
        {"RAISED": ("INVESTIGATING",), "INVESTIGATING": ("CONFIRMED", "DISMISSED")},
        reason=("CONFIRMED", "DISMISSED"),
        editable=("RAISED", "INVESTIGATING"),
    ),  # PR018
    # ---- Warehouse ---------------------------------------------------------------------------------------
    "sku": K(
        {"product": "prod!", "sku_code": "text!", "barcode": "text", "uom": "text"},
        key=("sku_code",),
    ),  # WH004
    "stock_transfer": K(
        {
            "product": "prod!",
            "qty": "int!",
            "from_warehouse": "ref:warehouse!",
            "to_warehouse": "ref:warehouse!",
        },
        ("REQUESTED", "IN_TRANSIT", "RECEIVED", "CANCELLED"),
        {"REQUESTED": ("IN_TRANSIT", "CANCELLED"), "IN_TRANSIT": ("RECEIVED",)},
        reason=("CANCELLED",),
        editable=("REQUESTED",),
    ),  # WH008
    "dispatch": K(
        {
            "reference": "text!",
            "customer": "cust",
            "items": "json!",
            "destination": "text",
            "trade_doc": "text",
            "warehouse": "ref:warehouse",
        },
        ("PLANNED", "DISPATCHED", "CANCELLED"),
        {"PLANNED": ("DISPATCHED", "CANCELLED")},
        key=("reference",),
        reason=("CANCELLED",),
    ),  # WH009
    "pick_list": K(
        {"dispatch": "ref:dispatch!", "picker": "emp"},
        ("OPEN", "PICKED"),
        {"OPEN": ("PICKED",)},
        key=("dispatch",),
    ),  # WH010
    "packing": K(
        {"dispatch": "ref:dispatch!", "packages": "int!", "weight_kg": "num"},
        ("OPEN", "PACKED"),
        {"OPEN": ("PACKED",)},
        key=("dispatch",),
    ),  # WH011
    "delivery": K(
        {
            "dispatch": "ref:dispatch!",
            "driver": "text!",
            "vehicle": "text",
            "scheduled_date": "date!",
        },
        ("SCHEDULED", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"),
        {
            "SCHEDULED": ("OUT_FOR_DELIVERY",),
            "OUT_FOR_DELIVERY": ("DELIVERED", "FAILED"),
            "FAILED": ("SCHEDULED",),
        },
        reason=("DELIVERED", "FAILED"),
        stamp=("DELIVERED",),
        editable=("SCHEDULED",),
    ),  # WH012
    "stock_allocation": K(
        {"product": "prod!", "qty": "int!", "dispatch": "ref:dispatch"},
        ("ACTIVE", "RELEASED", "CONSUMED"),
        {"ACTIVE": ("RELEASED", "CONSUMED")},
        editable=(),
    ),  # WH014
    "damaged_goods": K(
        {
            "product": "prod!",
            "qty": "int!",
            "cause": "enum:TRANSIT|HANDLING|STORAGE|SUPPLIER|OTHER!",
            "description": "text",
        },
        ("REPORTED", "ASSESSED", "WRITTEN_OFF", "RETURNED_TO_SUPPLIER"),
        {
            "REPORTED": ("ASSESSED",),
            "ASSESSED": ("WRITTEN_OFF", "RETURNED_TO_SUPPLIER"),
        },
        guarded=("WRITTEN_OFF",),
        editable=("REPORTED",),
    ),  # WH018
    # ---- Enterprise operations ---------------------------------------------------------------------------
    "business_process": L(
        {
            "name": "text!",
            "department": "dept",
            "owner": "emp",
            "steps": "textlist!",
            "sla_hours": "int",
        },
        key=("name",),
    ),  # EO012
    "business_rule": K(
        {
            "name": "text!",
            "subject": "enum:DISCOUNT|EXPENSE|LEAVE|PURCHASE|CREDIT!",
            "field": "text!",
            "operator": "enum:GT|GTE|LT|LTE|EQ!",
            "threshold": "num!",
            "action": "enum:REQUIRE_APPROVAL|BLOCK|FLAG!",
            "message": "text",
        },
        key=("name",),
    ),  # EO013
    "workflow_definition": L(
        {"name": "text!", "subject": "text!", "stages": "textlist!"}, key=("name",)
    ),  # EO014
    "workflow_instance": K(
        {"definition": "ref:workflow_definition!", "subject_ref": "text!"},
        ("RUNNING", "COMPLETED", "CANCELLED"),
        {"RUNNING": ("COMPLETED", "CANCELLED")},
        guarded=("COMPLETED",),
        reason=("CANCELLED",),
        editable=(),
    ),
    "escalation_rule": K(
        {
            "name": "text!",
            "subject": "enum:TASK|SERVICE_REQUEST|COMPLAINT!",
            "after_hours": "int!",
            "escalate_to": "emp!",
        },
        key=("name",),
    ),  # EO015
    "escalation": K(
        {
            "rule": "ref:escalation_rule!",
            "record": "text!",
            "escalated_to": "emp!",
            "detail": "text",
        },
        ("OPEN", "ACKNOWLEDGED", "RESOLVED"),
        {"OPEN": ("ACKNOWLEDGED",), "ACKNOWLEDGED": ("RESOLVED",)},
        key=("rule", "record"),
        editable=(),
    ),
    "continuity_plan": L(
        {
            "name": "text!",
            "critical_function": "text!",
            "rto_hours": "int!",
            "rpo_hours": "int!",
            "steps": "textlist!",
            "owner": "emp",
        },
        key=("name",),
    ),  # EO020
    "continuity_drill": K(
        {
            "plan": "ref:continuity_plan!",
            "scenario": "enum:OUTAGE|CYBER|FIRE|SUPPLIER_FAILURE|PANDEMIC!",
            "drill_date": "date!",
            "actual_recovery_hours": "num!",
            "observations": "text",
        },
        ("RECORDED",),
        {},
        editable=(),
    ),
    # ---- Accounting controls -----------------------------------------------------------------------------
    "internal_control": K(
        {
            "code": "text!",
            "name": "text!",
            "objective": "text!",
            "control_type": "enum:PREVENTIVE|DETECTIVE|CORRECTIVE!",
            "category": "enum:CONTROL_ENVIRONMENT|AUTHORIZATION|DOCUMENTATION|RECONCILIATION|SEGREGATION|ACCESS|OTHER!",
            "owner": "emp",
            "frequency": "enum:CONTINUOUS|DAILY|WEEKLY|MONTHLY|ANNUAL",
        },
        key=("code",),
    ),  # AC130/132/133
    "control_test": K(
        {
            "control": "ref:internal_control!",
            "tested_on": "date!",
            "result": "enum:EFFECTIVE|DEFICIENT|NOT_APPLICABLE!",
            "evidence": "text!",
            "tester": "emp",
        },
        ("RECORDED",),
        {},
        editable=(),
    ),
    "control_scenario": L(
        {
            "title": "text!",
            "narrative": "text!",
            "control": "ref:internal_control",
            "expected_findings": "textlist!",
        },
        key=("title",),
    ),  # AC135
    "control_scenario_response": K(
        {
            "scenario": "ref:control_scenario!",
            "findings": "textlist!",
            "recommendations": "text",
        },
        ("SUBMITTED",),
        {},
        editable=(),
    ),
    "fs_review": K(
        {
            "period_from": "date!",
            "period_to": "date!",
            "checklist": "json",
            "comments": "text",
        },
        ("DRAFT", "REVIEWED", "SIGNED_OFF"),
        {"DRAFT": ("REVIEWED",), "REVIEWED": ("SIGNED_OFF", "DRAFT")},
        sod=("SIGNED_OFF",),
        editable=("DRAFT",),
    ),  # AC103
    "supplier_recon": K(
        {
            "supplier": "supp!",
            "as_at": "date!",
            "statement_balance_minor": "int!",
            "explanation": "text",
        },
        ("OPEN", "RECONCILED"),
        {"OPEN": ("RECONCILED",)},
        editable=("OPEN",),
    ),  # AC044
    "bad_debt_writeoff": K(
        {"customer": "cust!", "amount_minor": "money!", "reason": "text!"}, **APPROVAL
    ),  # AC034
    # ---- BI ----------------------------------------------------------------------------------------------
    "saved_report": K(
        {
            "name": "text!",
            "source": "enum:ENTERPRISE|FINANCIAL|SALES|PROCUREMENT|INVENTORY|HR!",
            "sections": "textlist",
        },
        key=("name",),
    ),  # BI019
    "report_schedule": K(
        {
            "report": "ref:saved_report!",
            "frequency": "enum:DAILY|WEEKLY|MONTHLY!",
            "next_run": "date!",
            "recipients": "textlist",
        }
    ),  # BI020
}
KINDS.update(K21)

# batch 22: statuses that move money or stock are reachable only through their dedicated (posting) operation
for _k, _g in (
    ("refund", ("PAID",)),
    ("sales_return", ("RECEIVED",)),
    ("purchase_return", ("SHIPPED_BACK",)),
    ("stock_transfer", ("IN_TRANSIT", "RECEIVED")),
    ("dispatch", ("DISPATCHED",)),
    ("bad_debt_writeoff", ("APPROVED",)),
):
    KINDS[_k]["guarded"] = _g
KINDS["discount_request"]["fields"]["amount_minor"] = "money"
