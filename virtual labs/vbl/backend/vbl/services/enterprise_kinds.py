"""Batch 20: declarative register kinds for the generic enterprise engine (enterprise.py).
Field types: text int money pct num score15 bool date dt enum:A|B ref:<kind> emp dept cust supp prod pos user
textlist json; a trailing '!' makes the field required. Statuses/flow define the allowed workflow; `sod` = statuses
that a different human than the creator must enter; `reason` = statuses that need a written reason; `guarded` =
statuses reachable only through a dedicated method; `stamp` = statuses that record '<status>_on' date;
`editable` = statuses in which fields may still be edited (default: any status with an outgoing transition)."""

REG_FLOW = {"ACTIVE": ("INACTIVE",), "INACTIVE": ("ACTIVE",)}


def K(fields, statuses=None, flow=None, **kw):
    d = dict(
        fields=fields,
        statuses=statuses or ("ACTIVE", "INACTIVE"),
        flow=flow if flow is not None else (REG_FLOW if statuses is None else {}),
        key=None,
        sod=(),
        reason=(),
        guarded=(),
        stamp=(),
        editable=None,
        defaults={},
        edit_resets=None,
    )
    d.update(kw)
    d["initial"] = d.get("initial") or d["statuses"][0]
    if d["editable"] is None:
        d["editable"] = tuple(s for s in d["statuses"] if d["flow"].get(s))
    return d


APPROVAL = dict(
    statuses=("PENDING", "APPROVED", "REJECTED"),
    flow={"PENDING": ("APPROVED", "REJECTED")},
    sod=("APPROVED", "REJECTED"),
    reason=("REJECTED",),
)
SWOT_F = {
    k: "textlist!" for k in ("strengths", "weaknesses", "opportunities", "threats")
}
PESTEL_F = {
    k: "textlist!"
    for k in (
        "political",
        "economic",
        "social",
        "technological",
        "environmental",
        "legal",
    )
}
BMC_F = {
    k: "textlist!"
    for k in (
        "customer_segments",
        "value_propositions",
        "channels",
        "customer_relationships",
        "revenue_streams",
        "key_resources",
        "key_activities",
        "key_partners",
        "cost_structure",
    )
}
BP_F = {
    k: "text!"
    for k in (
        "title",
        "executive_summary",
        "mission",
        "market_analysis",
        "marketing_plan",
        "operations_plan",
        "financial_projection",
    )
}

KINDS = {
    # ---- Enterprise operations -------------------------------------------------------------------------
    "branch": K(
        {"code": "text!", "name": "text!", "location": "text"}, key=("code",)
    ),  # EO004
    "cost_centre": K(
        {
            "code": "text!",
            "name": "text!",
            "department": "dept",
            "budget_minor": "money",
        },
        key=("code",),
    ),  # EO006
    "profit_centre": K(
        {"code": "text!", "name": "text!", "revenue_target_minor": "money"},
        key=("code",),
    ),  # EO007
    "business_unit": K(
        {"code": "text!", "name": "text!", "head": "emp"}, key=("code",)
    ),  # EO008
    "dept_budget_owner": K(
        {
            "department": "dept!",
            "owner": "emp!",
            "fiscal_year": "int!",
            "budget_minor": "money!",
        },
        key=("department", "fiscal_year"),
    ),  # EO005
    "policy": K(
        {
            "title": "text!",
            "category": "enum:GOVERNANCE|HR|FINANCE|PROCUREMENT|IT|OTHER!",
            "body": "text!",
            "effective_date": "date",
        },
        ("DRAFT", "ACTIVE", "RETIRED"),
        {"DRAFT": ("ACTIVE",), "ACTIVE": ("RETIRED",)},
        key=("title",),
        editable=("DRAFT", "ACTIVE"),
    ),  # EO009
    "approval_rule": K(
        {
            "document_type": "enum:PURCHASE_ORDER|EXPENSE_CLAIM|JOURNAL|DISCOUNT|LEAVE|PAYMENT!",
            "min_minor": "money!",
            "max_minor": "money",
            "approver_role": "text!",
        }
    ),  # EO010
    "delegation": K(
        {
            "from_employee": "emp!",
            "to_employee": "emp!",
            "start_date": "date!",
            "end_date": "date!",
            "scope": "text",
        },
        ("ACTIVE", "REVOKED"),
        {"ACTIVE": ("REVOKED",)},
        reason=("REVOKED",),
    ),  # EO011
    "task": K(
        {
            "title": "text!",
            "description": "text",
            "assignee": "emp",
            "due_date": "date",
            "priority": "enum:LOW|MEDIUM|HIGH",
        },
        ("OPEN", "IN_PROGRESS", "DONE", "CANCELLED"),
        {
            "OPEN": ("IN_PROGRESS", "CANCELLED"),
            "IN_PROGRESS": ("DONE", "CANCELLED", "OPEN"),
        },
        reason=("CANCELLED",),
        defaults={"priority": "MEDIUM"},
    ),  # EO016
    "service_request": K(
        {
            "title": "text!",
            "description": "text",
            "from_department": "dept!",
            "to_department": "dept!",
            "priority": "enum:LOW|MEDIUM|HIGH",
        },
        ("OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"),
        {
            "OPEN": ("IN_PROGRESS",),
            "IN_PROGRESS": ("RESOLVED",),
            "RESOLVED": ("CLOSED", "IN_PROGRESS"),
        },
        reason=("RESOLVED",),
        defaults={"priority": "MEDIUM"},
    ),  # EO017
    "calendar_event": K(
        {
            "title": "text!",
            "date": "date!",
            "end_date": "date",
            "category": "enum:TAX_DEADLINE|PAYROLL|BOARD|AUDIT|TRAINING|OTHER!",
        },
        ("SCHEDULED", "DONE", "CANCELLED"),
        {"SCHEDULED": ("DONE", "CANCELLED")},
    ),  # EO018
    "risk": K(
        {
            "title": "text!",
            "category": "enum:FINANCIAL|OPERATIONAL|COMPLIANCE|STRATEGIC|PEOPLE|OTHER",
            "likelihood": "score15!",
            "impact": "score15!",
            "owner": "emp",
            "mitigation": "text",
            "project": "ref:project",
        },
        ("IDENTIFIED", "MITIGATING", "ACCEPTED", "CLOSED"),
        {
            "IDENTIFIED": ("MITIGATING", "ACCEPTED", "CLOSED"),
            "MITIGATING": ("CLOSED", "IDENTIFIED"),
            "ACCEPTED": ("CLOSED", "IDENTIFIED"),
        },
        reason=("CLOSED", "ACCEPTED"),
    ),  # EO019 / PM008
    # ---- Sales -----------------------------------------------------------------------------------------
    "territory": K({"name": "text!", "region": "text"}, key=("name",)),  # SL006
    "sales_rep": K(
        {"employee": "emp!", "territory": "ref:territory"}, key=("employee",)
    ),  # SL007
    "lead": K(
        {
            "name": "text!",
            "source": "enum:WALKIN|REFERRAL|WEB|EVENT|COLD_CALL|OTHER!",
            "contact": "text",
            "est_value_minor": "money",
            "assigned_to": "emp",
        },
        ("NEW", "CONTACTED", "QUALIFIED", "DISQUALIFIED", "CONVERTED"),
        {
            "NEW": ("CONTACTED", "QUALIFIED", "DISQUALIFIED"),
            "CONTACTED": ("QUALIFIED", "DISQUALIFIED"),
            "QUALIFIED": ("CONVERTED",),
        },
        guarded=("QUALIFIED", "DISQUALIFIED"),
        reason=("DISQUALIFIED",),
        editable=("NEW", "CONTACTED", "QUALIFIED"),
    ),  # SL001-003
    "opportunity": K(
        {
            "name": "text!",
            "customer": "cust",
            "lead": "ref:lead",
            "value_minor": "money!",
            "probability": "pct!",
            "expected_close": "date!",
            "owner": "emp",
        },
        ("PROSPECT", "PROPOSAL", "NEGOTIATION", "WON", "LOST"),
        {
            "PROSPECT": ("PROPOSAL", "LOST"),
            "PROPOSAL": ("NEGOTIATION", "LOST"),
            "NEGOTIATION": ("WON", "LOST"),
        },
        reason=("LOST",),
        stamp=("WON", "LOST"),
    ),  # SL004
    "sales_target": K(
        {"employee": "emp!", "period": "text!", "target_minor": "money!"},
        key=("employee", "period"),
    ),  # SL008
    "discount_request": K(
        {
            "customer": "cust",
            "document_ref": "text",
            "discount_pct": "pct!",
            "reason": "text!",
        },
        **APPROVAL,
    ),  # SL021
    "price_list": K(
        {"name": "text!", "valid_from": "date!", "valid_to": "date"}, key=("name",)
    ),  # SL022
    "price_list_item": K(
        {"price_list": "ref:price_list!", "product": "prod!", "price_minor": "money!"},
        key=("price_list", "product"),
    ),
    "promotion": K(
        {
            "name": "text!",
            "product": "prod!",
            "discount_pct": "pct!",
            "start_date": "date!",
            "end_date": "date!",
        }
    ),  # SL023
    "customer_contract": K(
        {
            "customer": "cust!",
            "title": "text!",
            "start_date": "date!",
            "end_date": "date!",
            "value_minor": "money",
            "renewed_from": "ref:customer_contract",
        },
        ("DRAFT", "ACTIVE", "RENEWED", "EXPIRED", "TERMINATED"),
        {
            "DRAFT": ("ACTIVE",),
            "ACTIVE": ("EXPIRED", "TERMINATED"),
            "EXPIRED": ("ACTIVE",),
        },
        guarded=("RENEWED",),
        reason=("TERMINATED",),
    ),  # SL015/016
    # ---- Procurement -----------------------------------------------------------------------------------
    "procurement_plan": K(
        {
            "item": "text!",
            "est_cost_minor": "money!",
            "quarter": "enum:Q1|Q2|Q3|Q4!",
            "method": "enum:OPEN_TENDER|RFQ|DIRECT|FRAMEWORK!",
            "fiscal_year": "int!",
            "department": "dept",
        },
        ("PLANNED", "PROCURED", "CANCELLED"),
        {"PLANNED": ("PROCURED", "CANCELLED")},
        reason=("CANCELLED",),
    ),  # PR001
    "supplier_prequal": K(
        {
            "supplier": "supp!",
            "tax_compliance": "bool!",
            "registration_valid": "bool!",
            "references_count": "int!",
            "experience_years": "int!",
        },
        ("PENDING", "QUALIFIED", "REJECTED"),
        {"PENDING": ("QUALIFIED", "REJECTED")},
        reason=("REJECTED",),
    ),  # PR003
    "supplier_onboarding": K(
        {"supplier": "supp!", "bank_verified": "bool", "notes": "text"},
        ("IN_PROGRESS", "COMPLETED", "ABANDONED"),
        {"IN_PROGRESS": ("COMPLETED", "ABANDONED")},
        reason=("ABANDONED",),
    ),  # PR004
    "supplier_risk": K(
        {
            "supplier": "supp!",
            "financial_risk": "score15!",
            "delivery_risk": "score15!",
            "compliance_risk": "score15!",
        }
    ),  # PR005
    "supplier_contract": K(
        {
            "supplier": "supp!",
            "title": "text!",
            "start_date": "date!",
            "end_date": "date!",
            "value_minor": "money",
            "renewed_from": "ref:supplier_contract",
        },
        ("DRAFT", "ACTIVE", "RENEWED", "EXPIRED", "TERMINATED"),
        {
            "DRAFT": ("ACTIVE",),
            "ACTIVE": ("EXPIRED", "TERMINATED"),
            "EXPIRED": ("ACTIVE",),
        },
        guarded=("RENEWED",),
        reason=("TERMINATED",),
    ),  # PR006/007
    "supplier_score": K(
        {
            "supplier": "supp!",
            "period": "text!",
            "quality": "score15!",
            "delivery": "score15!",
            "price": "score15!",
        },
        key=("supplier", "period"),
    ),  # PR014
    "supplier_dispute": K(
        {"supplier": "supp!", "description": "text!", "amount_minor": "money"},
        ("OPEN", "INVESTIGATING", "RESOLVED", "ESCALATED", "CLOSED"),
        {
            "OPEN": ("INVESTIGATING",),
            "INVESTIGATING": ("RESOLVED", "ESCALATED"),
            "ESCALATED": ("RESOLVED",),
            "RESOLVED": ("CLOSED",),
        },
        reason=("RESOLVED", "ESCALATED"),
    ),  # PR015
    # ---- Warehouse -------------------------------------------------------------------------------------
    "warehouse": K(
        {"code": "text!", "name": "text!", "address": "text"}, key=("code",)
    ),  # WH001
    "wh_location": K(
        {"warehouse": "ref:warehouse!", "name": "text!"}, key=("warehouse", "name")
    ),  # WH002
    "wh_bin": K(
        {"location": "ref:wh_location!", "code": "text!", "capacity_units": "int"},
        key=("location", "code"),
    ),  # WH003
    "batch": K(
        {"product": "prod!", "batch_no": "text!", "qty": "int!", "expiry_date": "date"},
        ("AVAILABLE", "QUARANTINED", "EXPIRED", "CONSUMED"),
        {
            "AVAILABLE": ("QUARANTINED", "EXPIRED", "CONSUMED"),
            "QUARANTINED": ("AVAILABLE", "EXPIRED"),
        },
        key=("product", "batch_no"),
        reason=("QUARANTINED",),
    ),  # WH005/007
    "serial_number": K(
        {"product": "prod!", "serial": "text!"},
        ("IN_STOCK", "SOLD", "RETURNED", "DAMAGED"),
        {
            "IN_STOCK": ("SOLD", "DAMAGED"),
            "SOLD": ("RETURNED",),
            "RETURNED": ("IN_STOCK", "DAMAGED"),
        },
        key=("product", "serial"),
        editable=(),
    ),  # WH006
    "cycle_count": K(
        {"product": "prod!", "counted_qty": "int!"},
        ("COUNTED", "INVESTIGATING", "RESOLVED", "CLOSED"),
        {
            "COUNTED": ("INVESTIGATING", "CLOSED"),
            "INVESTIGATING": ("RESOLVED",),
            "RESOLVED": ("CLOSED",),
        },
        reason=("RESOLVED",),
        editable=(),
    ),  # WH016/017
    "stock_reservation": K(
        {"product": "prod!", "qty": "int!", "for_ref": "text"},
        ("ACTIVE", "RELEASED", "FULFILLED"),
        {"ACTIVE": ("RELEASED", "FULFILLED")},
        editable=(),
    ),  # WH013
    # ---- HR --------------------------------------------------------------------------------------------
    "job_analysis": K(
        {
            "position": "pos!",
            "purpose": "text!",
            "duties": "textlist!",
            "qualifications": "textlist!",
        },
        key=("position",),
    ),  # HR002
    "vacancy": K(
        {
            "title": "text!",
            "position": "pos",
            "headcount": "int!",
            "closing_date": "date",
        },
        ("OPEN", "FILLED", "CLOSED"),
        {"OPEN": ("FILLED", "CLOSED")},
    ),  # HR003 / BM050
    "candidate": K(
        {"vacancy": "ref:vacancy!", "name": "text!", "email": "text", "phone": "text"},
        (
            "APPLIED",
            "SHORTLISTED",
            "INTERVIEWED",
            "OFFERED",
            "HIRED",
            "REJECTED",
            "WITHDRAWN",
        ),
        {
            "APPLIED": ("SHORTLISTED", "REJECTED", "WITHDRAWN"),
            "SHORTLISTED": ("INTERVIEWED", "REJECTED", "WITHDRAWN"),
            "INTERVIEWED": ("OFFERED", "REJECTED", "WITHDRAWN"),
            "OFFERED": ("HIRED", "REJECTED", "WITHDRAWN"),
        },
        guarded=("HIRED",),
        reason=("REJECTED",),
    ),  # HR004
    "interview": K(
        {
            "candidate": "ref:candidate!",
            "technical": "score15!",
            "communication": "score15!",
            "cultural_fit": "score15!",
            "comments": "text",
        },
        ("RECORDED",),
        {},
    ),  # HR005
    "offer": K(
        {
            "candidate": "ref:candidate!",
            "salary_minor": "money!",
            "start_date": "date!",
            "expiry_date": "date!",
        },
        ("PENDING", "ACCEPTED", "DECLINED", "EXPIRED"),
        {"PENDING": ("ACCEPTED", "DECLINED", "EXPIRED")},
    ),  # HR006
    "skill": K(
        {"employee": "emp!", "skill": "text!", "level": "score15!"},
        key=("employee", "skill"),
    ),  # HR010
    "training": K(
        {
            "title": "text!",
            "employee": "emp!",
            "date": "date!",
            "hours": "num!",
            "provider": "text",
        },
        ("PLANNED", "COMPLETED", "CANCELLED"),
        {"PLANNED": ("COMPLETED", "CANCELLED")},
    ),  # HR009
    "attendance": K(
        {
            "employee": "emp!",
            "date": "date!",
            "code": "enum:PRESENT|ABSENT|LATE|ON_LEAVE!",
        },
        ("RECORDED",),
        {},
        key=("employee", "date"),
        editable=("RECORDED",),
    ),  # HR012
    "overtime": K(
        {
            "employee": "emp!",
            "date": "date!",
            "hours": "num!",
            "rate_multiplier": "num",
        },
        defaults={"rate_multiplier": 1.5},
        **APPROVAL,
    ),  # HR013
    "leave_request": K(
        {
            "employee": "emp!",
            "leave_type": "enum:ANNUAL|SICK|MATERNITY|PATERNITY|COMPASSIONATE|UNPAID!",
            "start_date": "date!",
            "end_date": "date!",
        },
        ("PENDING", "APPROVED", "REJECTED", "CANCELLED"),
        {"PENDING": ("APPROVED", "REJECTED", "CANCELLED"), "APPROVED": ("CANCELLED",)},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        editable=("PENDING",),
    ),  # BM052
    "performance_review": K(
        {
            "employee": "emp!",
            "period": "text!",
            "reviewer": "emp!",
            "quality": "score15!",
            "productivity": "score15!",
            "teamwork": "score15!",
            "comments": "text",
        },
        ("DRAFT", "SUBMITTED", "ACKNOWLEDGED"),
        {"DRAFT": ("SUBMITTED",), "SUBMITTED": ("ACKNOWLEDGED",)},
        key=("employee", "period"),
        editable=("DRAFT",),
    ),  # BM053
    "onboarding": K(
        {"employee": "emp!", "steps": "textlist!"},
        ("IN_PROGRESS", "COMPLETED"),
        {"IN_PROGRESS": ("COMPLETED",)},
        key=("employee",),
        editable=(),
    ),  # BM051
    "disciplinary": K(
        {"employee": "emp!", "allegation": "text!"},
        ("REPORTED", "INVESTIGATING", "HEARING", "DECIDED", "CLOSED"),
        {
            "REPORTED": ("INVESTIGATING",),
            "INVESTIGATING": ("HEARING",),
            "HEARING": ("DECIDED",),
            "DECIDED": ("CLOSED",),
        },
        reason=("DECIDED",),
    ),  # HR015
    "grievance": K(
        {"employee": "emp!", "subject": "text!", "description": "text!"},
        ("FILED", "ACKNOWLEDGED", "INVESTIGATING", "RESOLVED", "ESCALATED", "CLOSED"),
        {
            "FILED": ("ACKNOWLEDGED",),
            "ACKNOWLEDGED": ("INVESTIGATING",),
            "INVESTIGATING": ("RESOLVED", "ESCALATED"),
            "ESCALATED": ("RESOLVED",),
            "RESOLVED": ("CLOSED",),
        },
        reason=("RESOLVED", "ESCALATED"),
    ),  # HR016
    "employee_exit": K(
        {
            "employee": "emp!",
            "reason_type": "enum:RESIGNATION|TERMINATION|RETIREMENT|END_OF_CONTRACT!",
            "last_day": "date!",
        },
        ("INITIATED", "CLEARANCE", "COMPLETED"),
        {"INITIATED": ("CLEARANCE",), "CLEARANCE": ("COMPLETED",)},
    ),  # HR017
    "expense_claim": K(
        {
            "employee": "emp!",
            "category": "enum:TRAVEL|MEALS|SUPPLIES|COMMUNICATION|OTHER!",
            "amount_minor": "money!",
            "description": "text!",
            "expense_date": "date!",
        },
        ("SUBMITTED", "APPROVED", "REJECTED", "PAID"),
        {"SUBMITTED": ("APPROVED", "REJECTED")},
        sod=("APPROVED", "REJECTED"),
        reason=("REJECTED",),
        guarded=("PAID",),
    ),  # AC016 / HR014
    # ---- Projects --------------------------------------------------------------------------------------
    "project": K(
        {
            "name": "text!",
            "objective": "text",
            "start_date": "date!",
            "end_date": "date!",
            "budget_minor": "money!",
            "manager": "emp",
        },
        ("PLANNING", "ACTIVE", "ON_HOLD", "CLOSED", "CANCELLED"),
        {
            "PLANNING": ("ACTIVE", "CANCELLED"),
            "ACTIVE": ("ON_HOLD", "CLOSED"),
            "ON_HOLD": ("ACTIVE", "CANCELLED"),
        },
        key=("name",),
        reason=("CLOSED", "CANCELLED"),
    ),  # PM001/006/010
    "project_member": K(
        {"project": "ref:project!", "employee": "emp!", "role": "text!"},
        key=("project", "employee"),
    ),  # PM002
    "project_task": K(
        {
            "project": "ref:project!",
            "title": "text!",
            "assignee": "emp",
            "due_date": "date",
            "depends_on": "textlist",
        },
        ("TODO", "IN_PROGRESS", "DONE"),
        {"TODO": ("IN_PROGRESS",), "IN_PROGRESS": ("DONE", "TODO")},
    ),  # PM003/005
    "milestone": K(
        {"project": "ref:project!", "title": "text!", "due_date": "date!"},
        ("PENDING", "ACHIEVED", "MISSED"),
        {"PENDING": ("ACHIEVED", "MISSED")},
        stamp=("ACHIEVED",),
    ),  # PM004
    "project_expense": K(
        {
            "project": "ref:project!",
            "amount_minor": "money!",
            "description": "text!",
            "date": "date!",
        },
        ("RECORDED",),
        {},
        editable=(),
    ),  # PM007
    "project_status_report": K(
        {"project": "ref:project!", "as_of": "date!", "report": "json!"},
        ("ISSUED",),
        {},
        editable=(),
    ),  # PM009
    # ---- Documents -------------------------------------------------------------------------------------
    "doc_category": K(
        {"name": "text!", "retention_years": "int"}, key=("name",)
    ),  # DM002
    "document": K(
        {
            "title": "text!",
            "category": "ref:doc_category!",
            "content": "text",
            "tags": "textlist",
            "classification": "enum:PUBLIC|INTERNAL|CONFIDENTIAL",
            "expiry_date": "date",
            "restricted_to": "textlist",
        },
        ("DRAFT", "IN_REVIEW", "APPROVED", "ARCHIVED"),
        {
            "DRAFT": ("IN_REVIEW",),
            "IN_REVIEW": ("APPROVED", "DRAFT"),
            "APPROVED": ("ARCHIVED",),
        },
        sod=("APPROVED",),
        editable=("DRAFT", "APPROVED"),
        edit_resets={"APPROVED": "DRAFT"},
        defaults={"classification": "INTERNAL"},
    ),  # DM001-010
    # ---- Communication ---------------------------------------------------------------------------------
    "message": K(
        {"recipient": "user!", "subject": "text!", "body": "text!"},
        ("SENT", "READ"),
        {"SENT": ("READ",)},
        editable=(),
    ),  # CO001
    "channel": K({"name": "text!", "department": "dept"}, key=("name",)),  # CO002
    "channel_post": K(
        {"channel": "ref:channel!", "body": "text!"}, ("POSTED",), {}, editable=()
    ),
    "announcement": K(
        {
            "title": "text!",
            "body": "text!",
            "audience": "enum:ALL|DEPARTMENT",
            "department": "dept",
        },
        ("DRAFT", "PUBLISHED", "WITHDRAWN"),
        {"DRAFT": ("PUBLISHED",), "PUBLISHED": ("WITHDRAWN",)},
        defaults={"audience": "ALL"},
    ),  # CO003
    "notification": K(
        {"user": "user!", "text": "text!", "link_ref": "text"},
        ("UNREAD", "READ"),
        {"UNREAD": ("READ",)},
        editable=(),
    ),  # CO004
    "meeting_room": K({"name": "text!", "capacity": "int!"}, key=("name",)),  # CO008
    "meeting": K(
        {
            "title": "text!",
            "start": "dt!",
            "end": "dt!",
            "room": "ref:meeting_room",
            "attendees": "textlist",
            "agenda": "text",
            "minutes": "text",
        },
        ("SCHEDULED", "HELD", "CANCELLED"),
        {"SCHEDULED": ("HELD", "CANCELLED")},
        editable=("SCHEDULED", "HELD"),
        reason=("CANCELLED",),
    ),  # CO007/009
    "action_item": K(
        {
            "meeting": "ref:meeting",
            "description": "text!",
            "owner": "emp!",
            "due_date": "date!",
        },
        ("OPEN", "DONE", "CANCELLED"),
        {"OPEN": ("DONE", "CANCELLED")},
    ),  # CO010
    # ---- Business management ---------------------------------------------------------------------------
    "business_plan": K(
        BP_F,
        ("DRAFT", "SUBMITTED", "REVIEWED"),
        {"DRAFT": ("SUBMITTED",), "SUBMITTED": ("REVIEWED",)},
    ),  # BM001
    "bmc": K(BMC_F, ("DRAFT", "COMPLETED"), {"DRAFT": ("COMPLETED",)}),  # BM002
    "market_research": K(
        {
            "objective": "text!",
            "method": "enum:SURVEY|INTERVIEW|OBSERVATION|DESK_RESEARCH!",
            "sample_size": "int",
            "findings": "text",
        },
        ("PLANNED", "COMPLETED"),
        {"PLANNED": ("COMPLETED",)},
    ),  # BM003
    "swot": K(SWOT_F, ("DRAFT", "COMPLETED"), {"DRAFT": ("COMPLETED",)}),  # BM004
    "pestel": K(PESTEL_F, ("DRAFT", "COMPLETED"), {"DRAFT": ("COMPLETED",)}),  # BM005
    "complaint": K(
        {
            "customer": "cust",
            "description": "text!",
            "severity": "enum:LOW|MEDIUM|HIGH!",
        },
        ("RECEIVED", "INVESTIGATING", "RESOLVED", "CLOSED"),
        {
            "RECEIVED": ("INVESTIGATING",),
            "INVESTIGATING": ("RESOLVED",),
            "RESOLVED": ("CLOSED", "INVESTIGATING"),
        },
        reason=("RESOLVED",),
    ),  # BM014
    "campaign": K(
        {
            "name": "text!",
            "channel": "enum:SOCIAL|EMAIL|RADIO|PRINT|SMS|EVENT!",
            "budget_minor": "money!",
            "start_date": "date!",
            "end_date": "date!",
            "target_audience": "text!",
            "objective": "text",
            "avg_order_minor": "money",
        },
        ("DRAFT", "APPROVED", "RUNNING", "COMPLETED"),
        {"DRAFT": ("APPROVED",), "APPROVED": ("RUNNING",), "RUNNING": ("COMPLETED",)},
        sod=("APPROVED",),
        editable=("DRAFT",),
    ),  # BM040
    "business_email": K(
        {"to": "text!", "cc": "textlist", "subject": "text!", "body": "text!"},
        ("DRAFT", "SENT"),
        {"DRAFT": ("SENT",)},
    ),  # BM060
    "business_letter": K(
        {
            "sender_name": "text!",
            "sender_address": "text!",
            "date": "date!",
            "recipient": "text!",
            "salutation": "text!",
            "body": "text!",
            "closing": "text!",
        },
        ("DRAFT", "SENT"),
        {"DRAFT": ("SENT",)},
    ),  # BM061
    "memo": K(
        {
            "to": "text!",
            "from": "text!",
            "date": "date!",
            "subject": "text!",
            "body": "text!",
        },
        ("DRAFT", "ISSUED"),
        {"DRAFT": ("ISSUED",)},
    ),  # BM062
    "report_doc": K(
        {
            "title": "text!",
            "executive_summary": "text!",
            "findings": "text!",
            "recommendations": "text!",
        },
        ("DRAFT", "SUBMITTED"),
        {"DRAFT": ("SUBMITTED",)},
    ),  # BM063
    "presentation": K(
        {"title": "text!", "slides": "textlist!", "speaker_notes": "text"},
        ("DRAFT", "SUBMITTED"),
        {"DRAFT": ("SUBMITTED",)},
    ),  # BM065
    "management_problem": K(
        {"title": "text!", "description": "text!", "options": "json!"},
        ("OPEN", "DECIDED"),
        {"OPEN": ("DECIDED",)},
        guarded=("DECIDED",),
        editable=("OPEN",),
    ),  # BM071
    "decision": K(
        {
            "problem": "ref:management_problem!",
            "chosen_option": "text!",
            "rationale": "text!",
        },
        ("SUBMITTED",),
        {},
        key=("problem",),
        editable=(),
    ),  # BM072/073
}
