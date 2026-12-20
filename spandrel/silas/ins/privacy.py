"""INS data in the privacy hub: questions asked, declared profile, service requests, workflow cases, drafts, reports and reading receipts.

Rules specific to institutional data
* questions were stored with personal identifiers removed; crisis questions were never stored as text, so they cannot be exported - and are not recoverable;
* service requests are records the office relies on, so erasure *anonymises* their text and keeps the status and timings;
* closed workflow cases are institutional records (an approval is evidence for the people who approved) and are kept; open cases must be cancelled first;
* decision briefs a person owns belong to the institution; they are exported and kept.
"""
from __future__ import annotations

from ..core.db import Database
from ..core.privacy_hub import DataSet, Provider
from ..core.security import Principal


def ins_provider(app) -> Provider:
    def datasets(p: Principal) -> list[DataSet]:
        u, t = p.user_id, p.tenant_id
        return [
            DataSet("questions", "ins_questions", "tenant_id=? AND user_id=?", [t, u], json_cols=("sources", "structured", "secondary_domains"), drop_cols=("normalized",)),
            DataSet("declared_profile", "ins_profiles", "tenant_id=? AND user_id=?", [t, u], json_cols=("data",)),
            DataSet("request_events", "ins_request_events", "request_id IN (SELECT id FROM ins_requests WHERE tenant_id=? AND requester_id=?) AND visible_to_requester=1", [t, u], json_cols=("detail",), erase="delete"),
            DataSet("requests", "ins_requests", "tenant_id=? AND requester_id=?", [t, u], json_cols=("data",), erase="anonymise",
                    anonymise={"subject": "[erased at the requester's request]", "body": "[erased at the requester's request]", "data": "{}", "resolution": None},
                    keep_reason="the office needs the status and timings of its service; the text is anonymised"),
            DataSet("case_steps_about_me", "ins_case_steps", "case_id IN (SELECT id FROM ins_cases WHERE tenant_id=? AND subject_user_id=?)", [t, u], json_cols=("data",), erase="keep", keep_reason="steps record decisions other people made"),
            DataSet("cases_about_me", "ins_cases", "tenant_id=? AND subject_user_id=?", [t, u], json_cols=("data", "current_steps"), erase="keep", keep_reason="closed cases are institutional records; the Registrar's retention rules apply"),
            DataSet("document_drafts", "ins_drafts", "tenant_id=? AND user_id=?", [t, u], json_cols=("params", "checks")),
            DataSet("reports", "ins_reports", "tenant_id=? AND user_id=?", [t, u], json_cols=("content", "figures", "gaps")),
            DataSet("reading_receipts", "ins_announcement_reads", "tenant_id=? AND user_id=?", [t, u]),
            DataSet("decision_briefs_owned", "ins_decisions", "tenant_id=? AND owner_id=?", [t, u], json_cols=("brief", "analysis"), erase="keep", keep_reason="decision briefs are institutional records; the decision log is kept for accountability"),
        ]

    def blockers(db: Database, p: Principal) -> list[str]:
        out = []
        n = db.scalar("SELECT COUNT(*) FROM ins_cases WHERE tenant_id=? AND subject_user_id=? AND status='open'", [p.tenant_id, p.user_id], default=0)
        if n:
            out.append(f"{n} open workflow case(s) about you must be completed or cancelled first")
        m = db.scalar("SELECT COUNT(*) FROM ins_requests WHERE tenant_id=? AND requester_id=? AND status IN ('open','in_progress','waiting_requester')", [p.tenant_id, p.user_id], default=0)
        if m:
            out.append(f"{m} open service request(s) must be resolved or cancelled first")
        return out

    return Provider("institution", "College services", "Questions to the institutional assistant, declared profile, service requests, workflow cases, drafts and reports.", datasets, blockers,
                    notes=["Crisis-related questions are never stored as text, so there is nothing to export.", "Closed workflow cases and decision briefs are college records and stay with the college."],
                    retention="Questions are purged after the retention period set by the college (180 days by default).")
