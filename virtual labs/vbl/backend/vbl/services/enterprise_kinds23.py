"""Batch 23: field additions and new kinds needed to wire the batch 20-22 registers end to end."""

from .enterprise_kinds import KINDS, K
from . import enterprise_kinds21  # noqa: F401

F = lambda kind, **fields: KINDS[kind]["fields"].update(fields)
F("price_list", segment="ref:customer_segment")
F("lead", territory="ref:territory")
F("opportunity", profit_centre="ref:profit_centre")
F("expense_claim", cost_centre="ref:cost_centre")
F("project_expense", cost_centre="ref:cost_centre")
F("cost_centre", business_unit="ref:business_unit", branch="ref:branch")
F("profit_centre", business_unit="ref:business_unit", branch="ref:branch")
F("warehouse", branch="ref:branch")
F("training", skill="text", skill_level="score15")
F("job_analysis", required_skills="textlist")
F("disciplinary", outcome="enum:NO_ACTION|WARNING|SUSPENSION|TERMINATION")
F("procurement_fraud_case", document="text")
F("sales_return", serial="text")
F("crm_interaction", task="text")
F("payroll_approval", run="text!")
KINDS["project_expense"].update(
    statuses=("RECORDED", "PAID"),
    flow={"RECORDED": ("PAID",)},
    guarded=("PAID",),
    stamp=("PAID",),
)
KINDS["policy_ack"] = K(
    {"policy": "ref:policy!", "employee": "emp!"},
    ("ACKNOWLEDGED",),
    {},
    key=("policy", "employee"),
    editable=(),
)
F("lead", campaign="ref:campaign")
F("complaint", refund="ref:refund", resolution="text")
F("document", linked_record="text", disposed_on="date")
KINDS["document"]["statuses"] = (
    "DRAFT",
    "IN_REVIEW",
    "APPROVED",
    "ARCHIVED",
    "DISPOSED",
)
KINDS["document"]["flow"]["ARCHIVED"] = ("DISPOSED",)
KINDS["document"]["guarded"] = ("DISPOSED",)
KINDS["escalation_rule"]["fields"]["subject"] = (
    "enum:TASK|SERVICE_REQUEST|COMPLAINT|ACTION_ITEM!"
)
F("grievance", employee_against="emp")
