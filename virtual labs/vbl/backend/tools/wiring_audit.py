"""Batch 24 wiring audit.  Usage (from backend/):  PYTHONPATH=.:tests python3 tools/wiring_audit.py [--write]

For every feature code marked built/partial in registry/feature_status.json this decides, from evidence in the code and
not from the registry's own prose:
  backing    DEDICATED  - at least one dedicated service method (named in IMPL below) exists in the live container
             REGISTER   - implemented by a declarative register kind (tagged with the code in the kind definitions)
             TESTSUITE  - engineering/test codes backed by named test files
             NONE       - nothing found (a gap)
  behaviour  for REGISTER codes: WIRED when the kind has validation/transition/create hooks or is read by a service
             method outside the generic engine; CRUD when it is only stored and listed
  tested     number of backing methods / kinds referenced by name in tests/
  printable  the document types (PrintService) that serve the code, directly or through the register record sheet
Every IMPL entry is verified: a renamed/removed method makes this tool fail loudly instead of silently rotting."""

import csv, glob, inspect, json, os, re, sys

sys.path[:0] = [".", "tests"]
os.environ.setdefault("VBL_SECRET", "audit")
from vbl.container import VBL
from vbl import audit as audit_mod
from vbl.services import enterprise_kinds as ek, registers as rg
from vbl.services.printing import REPORTS, RECORD_SHEET_CODES

GENERIC = {
    "create",
    "get",
    "list",
    "update",
    "transition",
    "add_comment",
    "list_comments",
    "history",
    "expiring",
    "attach",
}


def expand(spec):
    out = []
    for part in spec.replace(" ", "").split(","):
        m = re.match(r"^([A-Z]+)(\d+)-(?:[A-Z]+)?(\d+)$", part)
        if m:
            pre, a, b = m.group(1), int(m.group(2)), int(m.group(3))
            w = len(m.group(2))
            out += [f"{pre}{n:0{w}d}" for n in range(a, b + 1)]
        elif part:
            out.append(part)
    return out


IMPL_TEXT = """
VB001: company.generate_company trade.generate_transaction_history
VB002: company.create_company company.update_profile
VB003: company.add_department company.add_position company.org_structure
VB004: company.add_employee company.update_employee company.set_employee_status
VB005: company.add_customer company.update_customer subledger.statement
VB006: company.add_supplier company.update_supplier subledger.statement
VB007: company.add_product company.update_product inventory.stock_card
BM011: trade.create_quotation trade.convert_quotation
BM012: trade.create_sales_order trade.deliver trade.cancel_order
BM013: trade.invoice_delivery
BM014: enterprise.resolve_complaint
BM020: trade.create_requisition trade.decide_requisition
BM021: procurement.create_rfq procurement.compare_quotes procurement.award_quote
BM022: procurement.evaluate_supplier procurement.supplier_scorecard
BM023: trade.create_purchase_order
BM024: trade.receive_goods
BM025: procurement.list_procurement_exceptions procurement.resolve_exception
BM030: inventory.stock_card inventory.valuation inventory.integrity
BM031: inventory.set_reorder inventory.reorder_report trade.raise_reorder_requisition
BM032: inventory.count_stock
BM040: enterprise.campaign_results
BM041: enterprise.simulate_campaign
BM042: enterprise.marketing_report
BM051: enterprise.complete_onboarding_step
BM064: enterprise.record_minutes enterprise.open_actions
BM070: enterprise.management_dashboard
AC001: accounting.post_opening_balances ledger_controls.set_current_fiscal_year
AC010-AC013: subledger.customer_invoice subledger.customer_receipt subledger.customer_credit_note subledger.supplier_debit_note subledger.supplier_invoice
AC015: trade.deliver trade.receive_goods
AC016: enterprise.pay_expense_claim
AC017: banking.generate_statement banking.import_statement
AC022: accounting.ledger accounting.post_journal
AC051: banking.cashbook banking.import_statement
AD010: platform.create_programme platform.create_unit platform.list_programmes
AD012: competency.add_mapping competency.list_mappings
AU011: assurance.create_engagement assurance.start_fieldwork assurance.close_engagement
CO005-CO006: enterprise.add_comment enterprise.list_comments
PA002-PA003: platform.list_roles
SXSEC006-SXSEC007: settings.authenticate_api_key settings.authorize_api_key gateway.authenticate
SXSEC001: secctl.mfa_enroll secctl.mfa_confirm secctl.mfa_disable secctl.mfa_admin_reset secctl.login
SXSEC004: secctl.list_devices secctl.trust_device secctl.revoke_device
SXSEC005: secctl.scan_suspicious_logins secctl.list_security_events
SXSEC010: secctl.register_secret secctl.rotate_secret secctl.secrets_due
SXSEC011-SXSEC012: secctl.check_upload secctl.register_scanner secctl.list_uploads
SXSEC016: secctl.set_retention_rule secctl.retention_report secctl.apply_retention
SXSEC017: secctl.request_export secctl.decide_export secctl.fulfil_export
SXSEC018: secctl.record_consent secctl.consent_status secctl.withdrawn
SXSEC020: secctl.create_backup secctl.verify_backup secctl.list_backups
SXSEC013: settings.check_rate_limit gateway.throttle_login
API003: apiread.students apiread.student apiread.cohorts
API004: apiread.companies apiread.company apiread.org
API005: apiread.accounts apiread.periods apiread.journals apiread.journal apiread.trial_balance apiread.profit_and_loss apiread.balance_sheet apiread.ledger
API006: apiread.customers apiread.sales_documents apiread.receivables apiread.receivables_ageing
API007: apiread.suppliers apiread.procurement_documents apiread.payables apiread.procurement_exceptions apiread.supplier_scorecard apiread.commitments
API008: apiread.products apiread.stock_valuation apiread.stock_card apiread.reorder_report
API009: apiread.employees apiread.payroll_runs apiread.payroll_run
API010: apiread.programmes apiread.units apiread.competencies apiread.competency_mappings apiread.competency_status
API011: apiread.portfolio apiread.evidence apiread.evidence_verify
API012: apiread.rubric apiread.decisions apiread.attempts
API013: apiread.placements apiread.placement_records apiread.employers
API014: apiread.scenario_templates apiread.scenario_runs apiread.scenario_library registers.start_run registers.submit_stage registers.replay_run
API016: apiread.analytics_evidence apiread.analytics_assessment apiread.analytics_coverage apiread.analytics_kpis apiread.analytics_cohort apiread.analytics_attachment apiread.analytics_scenarios apiread.analytics_simulation
API017: webhooks.create_subscription webhooks.list_subscriptions webhooks.update_subscription webhooks.rotate_secret webhooks.dispatch webhooks.deliver_due webhooks.redeliver webhooks.list_deliveries webhooks.send_test webhooks.health
PA007: scenario_library.create_entry scenario_library.publish scenario_library.new_version scenario_library.retire scenario_library.platform_list scenario_library.platform_overview scenario_library.install_standard
SX013: scenario_library.analyse_definition scenario_library.preview_template scenario_library.import_entry scenario_library.catalogue
TX013: scenario_library.install_standard scenario_library.import_entry
BM054: scenario_library.install_standard scenario_library.import_entry
PA015: integration.platform_overview integration.requeue_all_dead_letter
BI014: analytics.attachment_analytics
BI015: analytics.scenario_analytics
BI017: analytics.simulation_performance
SXSEC008: secctl.mfa_enroll integration.issue_credential webhooks.create_subscription
API001: gateway.authenticate
API019: settings.check_rate_limit gateway.authenticate
AI060: settings.ai_enabled gateway.require_ai ai.converse
VB100: team.add_member team.assign_member team.remove_member team.list_members team.team_overview
VB101: team.send_message team.inbox team.thread team.mark_read
VB102: team.create_request team.transition_request team.get_request team.list_requests team.workflow_report
AI041-AI042: ai.remember ai.recall ai.forget
AI043: ai.define_actor ai.list_actors ai.can_do
AI044: ai.create_prompt ai.approve_prompt ai.activate_prompt ai.list_prompts ai.render_prompt
AI045: ai.validate_output
AI046: ai.hallucination_check
AI047-AI048: ai.can_do ai.list_proposals ai.decide_proposal ai.converse
AI049: ai.get_conversation ai.verify_conversation
AI050: ai.set_budget ai.budget_status ai.spend
AI051-AI052: ai.set_route ai.route_for ai.converse
AI053-AI054: ai.converse
AI055: ai.build_context
AI056-AI057: ai.add_eval_case ai.run_evals
AI058: ai.list_reviews ai.decide_review
AI059: ai.transparency
BI016: ai.usage_analytics
API015: ai.converse ai.list_actors ai.usage_analytics
IN010: exchange.export_journals exchange.export_chart ledger_controls.export_financial_data
IN013: webhooks.create_subscription webhooks.dispatch webhooks.deliver_due
IN014: integration.sso_exchange
IN015: exchange.validate exchange.commit exchange.list_jobs exchange.templates
IN005: team.calendar_ics
IN004: email.configure email.send email.deliver_due email.suppress email.list_outbox email.requeue
IN011: exchange.export_hr_roster exchange.export_payroll_register
AI027: coach.recommend coach.set_difficulty coach.profile
AI028: coach.hint coach.hints_used
AI001-AI005: personas.start personas.say personas.close personas.get personas.list
AI006: personas.observation
AI007-AI015: personas.start personas.say personas.close personas.get personas.list
AI018-AI025: personas.start personas.say personas.close personas.get personas.list
AI026: personas.director_plan
AI016: nego.start nego.offer nego.abandon nego.get nego.list
AI017: nego.start nego.offer nego.abandon nego.get nego.list
AI029: assist.socratic_questions
AI030: assist.feedback_draft
AI031: assist.classify_evidence
AI032: assist.summarise_evidence
AI033: assist.rubric_check
AI034: assist.score_conversation
AI035: assist.analyse_decisions
IN001: lms.link_course lms.list_links lms.unlink_course lms.export_gradebook
AI036: sim.news
AI037: sim.market
AI038: sim.competitors sim.set_stance
AI039: sim.create_world sim.advance sim.economy sim.verify
AI040: sim.trigger_crisis sim.respond sim.crises sim.report
IN002: sis.validate sis.apply sis.link sis.list_records sis.reconcile sis.export_results
IN006: storage.put storage.get storage.list storage.delete storage.usage storage.set_quota
IN007: links.add_video links.list_videos links.record_progress links.video_report
IN008: links.add_item links.search links.import_catalog links.set_reading links.reading_list links.shelf_add
AC020: accounting.create_account accounting.seed_default_chart
AC021: accounting.post_journal accounting.reverse_journal
AC023: accounting.trial_balance
AC030-AC031: subledger.customer_invoice subledger.customer_receipt
AC032-AC033: subledger.statement subledger.ageing
AC034: enterprise.approve_write_off enterprise.expected_credit_loss
AC040-AC041: subledger.supplier_invoice trade.post_supplier_invoice subledger.supplier_payment
AC042-AC043: subledger.statement subledger.ageing
AC050: banking.cashbook
AC052: banking.match banking.submit_reconciliation banking.check_against_key
AC053: banking.generate_statement banking.raise_dispute banking.resolve_dispute
AC060-AC063: pettycash.open_float pettycash.record_voucher pettycash.replenish pettycash.count_cash pettycash.change_imprest
AC070-AC073: payroll.process_payroll payroll.adjust_line payroll.approve_payroll payroll.pay_payroll
AC080-AC085: assets.acquire_asset assets.run_depreciation assets.transfer_asset assets.dispose_asset assets.reconcile assets.list_assets
AC090-AC093: inventory.stock_card inventory.count_stock inventory.valuation
AC100: accounting.profit_and_loss
AC101: accounting.balance_sheet
AC102: enterprise.supporting_schedules
AC103: enterprise.run_fs_review_checks
AC110-AC114: budget.create_budget budget.approve_budget budget.variance
AC120-AC124: analytics.ratio_analysis analytics.trend_analysis analytics.profitability_analysis analytics.liquidity_analysis analytics.efficiency_analysis
AC125: analytics.management_report management.management_report
AC130-AC133: enterprise.control_summary enterprise.check_authorization enterprise.documentation_check
AC134: analytics.exception_detection ledger_controls.detect_backdated_transactions
SC001-SC003: registers.validate_template registers.random_run registers.calibrate_difficulty
SC004-SC007: registers.overdue_runs registers.student_workload registers.submit_stage registers.start_run
CE001-CE002: competency.create_competency competency.update_competency competency.add_mapping
CE003: competency.status
CE010-CE011: competency.capture_evidence competency.verify_evidence
CE012-CE013: competency.portfolio competency.export_portfolio
AS001: assessment.create_rubric assessment.list_rubric_versions
AS002: assessment.pending analytics.assessor_performance
AS003-AS004: assessment.start_review assessment.decide assessment.submit
AS005: assessment.history registers.decision_trail
AT001-AT004: registers.suggest_placements registers.placement_monitoring registers.complete_placement
AD001-AD004: analytics.student_dashboard analytics.trainer_dashboard analytics.programme_dashboard analytics.practical_skills_analytics
AD011: registers.scenario_library
SEC001: platform.list_roles platform.actor_from_token
SEC002: audit.list_events audit.verify_chain
SEC003: assessment.decide
SEC004: competency.add_version competency.get_evidence
SEC005: platform.actor_from_token
EO001: company.suspend_company company.reactivate_company company.archive_company company.lifecycle_status
EO002: enterprise.calendar
EO003: accounting.create_period accounting.close_period accounting.reopen_period
EO004-EO008: enterprise.branch_report enterprise.cost_centre_report enterprise.profit_centre_report enterprise.business_unit_report
EO009: enterprise.policy_compliance
EO010: enterprise.approver_for
EO011: enterprise.active_delegate
EO012: enterprise.start_process
EO013: enterprise.evaluate_rules
EO014: enterprise.advance_workflow
EO015: enterprise.run_escalations
SL002: enterprise.qualify_lead
SL003: enterprise.assign_lead enterprise.auto_assign_lead
SL004-SL005: enterprise.pipeline_forecast
SL006: enterprise.territory_performance
SL007-SL008: enterprise.target_attainment enterprise.sales_dashboard
SL009: enterprise.simulate_commission
SL010: enterprise.refresh_segment enterprise.segment_customers
SL012: procurement.request_credit_limit_change procurement.decide_credit_limit_change
SL015-SL016: enterprise.renew_contract
SL017-SL018: enterprise.run_recurring_billing
SL019: enterprise.receive_return
SL020: enterprise.pay_refund subledger.customer_refund
SL021-SL023: enterprise.invoice_from_prices enterprise.price_for
SL024: enterprise.sales_forecast
SL025: enterprise.sales_dashboard
PR001: enterprise.procurement_budget_check
PR002: enterprise.annual_schedule
PR008: trade.three_way_match
PR009: trade.decide_requisition
PR010: enterprise.procurement_budget_check
PR011: procurement.ratify_emergency_po
PR012: enterprise.evaluate_rfq enterprise.award_rfq
PR014: enterprise.scorecard
PR016: enterprise.ship_back
PR017: enterprise.procurement_analytics
PR018: enterprise.procurement_red_flags enterprise.raise_fraud_cases
PR019: procurement.scan_duplicate_purchase_orders
PR020: enterprise.procurement_red_flags
WH001-WH003: enterprise.warehouse_stock enterprise.bin_put enterprise.bin_take enterprise.bin_contents
WH004: enterprise.find_sku
WH005-WH007: enterprise.dispatch_goods
WH008: enterprise.send_transfer enterprise.receive_transfer
WH009: enterprise.dispatch_goods
WH013-WH014: enterprise.available_qty
WH015: enterprise.stock_forecast
WH018: enterprise.write_off_damaged
WH019: enterprise.obsolete_stock_report
WH020: enterprise.warehouse_analytics
AX001: accounting.create_monthly_periods
AX002: accounting.close_checklist accounting.close_year_with_checklist
AX003: accounting.close_period accounting.reopen_period
AX004: journal_workflow.draft_journal journal_workflow.approve_draft journal_workflow.reject_draft
AX005: journal_workflow.create_template journal_workflow.apply_template
AX006: journal_workflow.create_recurring journal_workflow.generate_due
AX007: journal_workflow.create_accrual
AX008: journal_workflow.create_prepayment journal_workflow.release_prepayment
AX009: journal_workflow.schedule_reversal journal_workflow.execute_due_reversals
AX010: journal_workflow.post_adjusting_journal
AX011: ledger_controls.open_suspense_item ledger_controls.clear_suspense_item ledger_controls.designate_suspense_account
AX012-AX013: subledger.reconcile_to_control
AX014: enterprise.gl_reconciliation
AX015: accounting.ledger
AX016-AX017: ledger_controls.journal_source_document trade.trace
AX018: ledger_controls.compare_periods
AX019: ledger_controls.compare_fiscal_years
AX020: accounting.close_year
AX021: ledger_controls.rollover_fiscal_year
AX022-AX023: accounting.integrity_check
AX024: analytics.exception_detection
AX025: ledger_controls.detect_backdated_transactions
AX026: ledger_controls.detect_unauthorized_postings
AX027: accounting.reverse_journal
AX028: ledger_controls.correct_journal
AX029: ledger_controls.simulate_adjustment
AX030: ledger_controls.export_financial_data
TX001: tax.create_tax_code tax.set_active
TX002-TX003: tax.set_rate tax.create_tax_code
TX004-TX005: tax.compute_tax
TX006-TX007: tax.post_taxed_transaction
TX008: tax.reclassify_from_document
TX009: tax.reconcile
TX010: tax.liability_report
TX011: tax.adjust_tax
TX012: tax.compute_tax
TX014: tax.statutory_calendar
TX015: tax.list_rates tax.set_rate
TR001: treasury.cash_position
TR002: treasury.daily_cash_report
TR003: treasury.register_account treasury.set_account_status
TR004: treasury.cash_transfer
TR005: treasury.cash_forecast
TR006: treasury.liquidity_forecast
TR007-TR009: treasury.schedule_payment treasury.schedule_receipt treasury.approve_schedule treasury.execute_schedule
TR010: treasury.treasury_scenario
MA001: management.classify_account
MA002-MA004: management.fixed_cost_analysis management.variable_cost_analysis management.contribution_analysis
MA005: management.break_even_analysis
MA006: management.margin_analysis
MA007-MA008: management.product_profitability management.department_profitability
MA009-MA010: management.allocate_cost management.abc_costing
MA011-MA014: management.relevant_cost_analysis management.make_or_buy management.pricing_decision management.capacity_decision
MA015: management.management_report
AU001-AU002: assurance.create_engagement assurance.add_objective
AU003: assurance.assess_risk
AU004: assurance.compute_materiality
AU005: assurance.add_evidence
AU006: assurance.sample_transactions
AU007: assurance.add_working_paper
AU008-AU010: assurance.record_finding assurance.add_recommendation assurance.record_followup
AU012: assurance.assess_fraud_risk
AU013-AU015: assurance.test_control assurance.substantive_test assurance.review_audit_trail
HR001: enterprise.workforce_gap
HR010: enterprise.position_fit
HR012-HR013: enterprise.apply_hr_inputs
HR014: enterprise.pay_expense_claim
HR018: enterprise.workforce_analytics
HR019: enterprise.approve_payroll_run
PM009: enterprise.project_status_report enterprise.project_status
DM005: enterprise.retention_due
DM006: enterprise.search_documents enterprise.search_company
DM009: enterprise.dispose_document enterprise.disposal_due
DM010: enterprise.history
CO004: enterprise.my_notifications
CO007: enterprise.sync_calendar_tasks
CO009-CO010: enterprise.record_minutes enterprise.open_actions enterprise.overdue_actions
SX001-SX004: registers.validate_template registers.start_run registers.submit_stage
SX005-SX007: registers.submit_stage registers.reset_run
SX008: registers.replay_run
SX009: registers.compare_runs
SX010: registers.calibrate_difficulty
SX011: registers.start_run registers.random_run
SX012: registers.validate_template
SX015: registers.revise_scenario
SX016: registers.scenario_analytics
SX019: registers.overdue_runs
SX020: registers.start_run
LM007-LM008: registers.learning_progress registers.objective_coverage
LM010: registers.can_start_unit
LM011: registers.recommend_next
LM015: registers.search_learning
AXA011: registers.allocate_assessor
AXA014: registers.draw_sample
AXA016: registers.evidence_completeness
AXA017: registers.decision_trail
AXA019: analytics.assessment_analytics
AXA020: registers.quality_dashboard
QA001: registers.quality_dashboard
QA003: registers.draw_sample
QA004: analytics.assessor_performance
QA005: analytics.consistency_analysis
QA006: analytics.coverage_analysis
QA007: registers.programme_quality_indicators
QA008: registers.evidence_completeness
QA009: registers.audit_readiness
ATX004: registers.suggest_placements
ATX008-ATX009: registers.promote_workplace_evidence
ATX011: registers.placement_monitoring
ATX013: registers.extend_placement
ATX014: registers.complete_placement
ATX015: registers.employer_rating
BI001: enterprise.management_dashboard
BI002: analytics.liquidity_analysis
BI003: enterprise.sales_dashboard
BI004: enterprise.procurement_analytics
BI005: enterprise.warehouse_analytics
BI006: enterprise.workforce_analytics
BI007: analytics.student_skills_dashboard
BI008: analytics.competency_heatmap
BI009: analytics.evidence_analytics
BI010: analytics.assessment_analytics
BI011: analytics.cohort_analytics
BI012: analytics.trainer_analytics
BI013: analytics.assessor_performance
BI018: analytics.business_kpis
AC014: trade.create_purchase_order trade.po_accounting trade.commitments_report trade.receive_goods
AC024: errors.error_catalogue errors.log_error errors.suggest_correction errors.correct_error errors.write_off_error errors.compare_prepared_trial_balance errors.diagnose_difference
PA002: platform.list_roles platform.set_role_permission platform.clear_role_permission platform.list_role_overrides platform.role_override_history
PA003: platform.permission_catalogue platform.set_role_permission platform.with_overrides platform.my_permissions
API001: gateway.authenticate gateway.throttle_login gateway.require_ai gateway.record_exception
API002: secctl.login platform.refresh_token platform.revoke_token platform.my_permissions
BI019: enterprise.run_saved_report
BI020: enterprise.run_due_reports
SXSEC002: platform.list_sessions platform.revoke_token platform.refresh_token
SXSEC003: platform.create_user platform.reset_password
SXSEC014: platform.login
SXSEC015: platform.list_security_alerts platform.acknowledge_alert
SXSEC019: platform.actor_from_token
PA001: platform.create_user platform.update_user platform.reset_password
PA004-PA005: platform.create_programme platform.update_programme platform.create_unit platform.update_unit
PA006: competency.create_competency competency.update_competency
PA008: assessment.create_rubric
PA009: registers.apply_company_template
PA010-PA014: settings.set_config settings.get_config settings.set_flag settings.list_flags
PA016: settings.create_api_key settings.revoke_api_key
PA017-PA019: settings.health settings.job_monitor settings.list_errors
PA020: audit.list_events printing.render
VBI001-VBI007: integration.handle_portal_event integration.create_course_mapping integration.portal_student_id_for
VBI008-VBI010: integration.sso_exchange integration.issue_credential integration.verify_against_any_active_credential
VBI011-VBI017: integration.handle_portal_event integration.record_outbound_event integration.sign_outbound integration.requeue_dead_letter_event integration.dead_letter_events
VBI018-VBI035: assessment.emit_decision_events assessment.resync_unsent_decisions integration.portal_confirmation_for
VBI037-VBI047: integration.dashboard integration.mark_outbound_sent integration.revoke_credential
"""

# domains whose features are runtime/engineering behaviour (auth, rate limits, sync protocols, test harnesses), not documents someone prints
PRINT_NA_DOMAINS = {
    "Security",
    "Security Expansion",
    "API & Integration",
    "External System Integration",
    "Testing & Engineering",
    "AI Simulation",
    "Virtual Business Lab Integration (MAU main portal)",
}

TEST_CODES = {
    "VBI048": "tests/test_contract.py contracts/vbl-portal-events.json",
    "VBI049": "tests/test_sync_worker_e2e.py",
    "VBI050": "tools/dr_replay_failed_events.py",
    "TE001": "tests/*.py",
    "TE006": "tests/test_accounting.py tests/test_subledger.py",
    "TE007": "tests/test_security.py",
    "TE008": "tests/test_evidence_assessment.py",
    "TE009": "tests/test_evidence_assessment.py",
    "TE012": "tests/test_tenancy.py",
    "TE016": "tests/test_batch25.py",
    "TE017": "tests/test_batch25.py",
    "TE003": "tests/test_batch26_http.py",
    "TE018": "tests/test_batch26_http.py contracts/vbl-portal-events.json",
    "API018": "tests/test_batch26_http.py",
    "API020": "tests/test_batch26_http.py",
    "SXSEC009": "tests/test_batch27_http.py",
    "TE005": "tests/test_batch27_http.py",
    "TE010": "tests/test_determinism.py",
    "TE013": "tests/test_batch27_http.py",
    "TE014": "tests/test_batch27_http.py tools/loadtest.py",
    "TE004": "tests/test_batch32_app.py tests/js/unit.test.mjs tests/js/integration.test.mjs",
    "TE019": "tests/test_accessibility.py tests/test_batch32_app.py",
    "TE020": "tests/test_batch27_http.py tools/smoke_test.py",
    "TE011": "tests/test_ai_regression.py tools/ai_regression.py tests/data/ai_corpus.json",
    "TE002": "tests/httpkit.py tests/test_batch26_http.py tests/test_batch27_http.py tests/test_batch31_http.py",
    "TE015": "tests/test_security.py tests/test_batch27_http.py tests/test_batch31_http.py",
}


# kinds that carry no "# CODE" tag in their definitions -> the codes they implement (every kind named here is checked to exist)
KIND_EXTRA = {
    "lead": "SL001-SL003",
    "price_list_item": "SL022 SL023",
    "customer_contract": "SL015 SL016",
    "supplier_contract": "PR006 PR007",
    "batch": "WH005 WH006 WH007",
    "cycle_count": "WH016 WH017",
    "project": "PM001 PM006 PM010",
    "project_task": "PM003 PM005",
    "document": "DM001 DM003 DM004 DM007 DM008",
    "channel_post": "CO001 CO002",
    "meeting": "CO007 CO009",
    "decision": "BM072 BM073",
    "management_problem": "BM071",
    "subscription": "SL017 SL018",
    "rfq_quote": "BM021",
    "business_process": "EO012",
    "workflow_definition": "EO014",
    "workflow_instance": "EO014",
    "continuity_plan": "EO020",
    "continuity_drill": "EO020",
    "internal_control": "AC130 AC131 AC132 AC133",
    "control_scenario": "AC135",
    "control_scenario_response": "AC135",
    "policy_ack": "EO009",
    "progress_item": "LM007 LM008",
    "employer": "ATX001 ATX002 AT003",
    "workplace_evidence": "ATX008 ATX009",
    "assessment_event": "AXA001-AXA010",
    "scenario_template": "SX014 SX017 SX018 SX001",
    "scenario_run": "SX017 SX018 SX005",
}


def parse_impl():
    out = {}
    for line in IMPL_TEXT.strip().splitlines():
        spec, ms = line.split(":", 1)
        for c in expand(spec):
            out.setdefault(c, []).extend(ms.split())
    return out


def load_kind_codes():
    codes = {}
    for k, spec in KIND_EXTRA.items():
        for part in spec.split():
            for c in expand(part):
                codes.setdefault(c, set()).add(k)
    for fn in (
        "vbl/services/enterprise_kinds.py",
        "vbl/services/enterprise_kinds21.py",
        "vbl/services/registers.py",
    ):
        last = None
        for line in open(fn):
            m = re.match(r'\s*"([a-z_0-9]+)":\s*[KPR]\(', line)
            if m:
                last = m.group(1)
            for tag in re.findall(r"#\s*((?:[A-Z]{2,5}\d{3}[,/ ]*)+)\s*$", line):
                for cc in re.findall(r"[A-Z]{2,5}\d{3}", tag):
                    if last:
                        codes.setdefault(cc, set()).add(last)
    return codes


def kind_behaviour(v, kind, _seen=()):
    """WIRED when the kind has a hook, is read by a service method beyond the generic engine, or is referenced (ref:) by a kind that has a validate hook."""
    for other, spec in {**ek.KINDS, **rg.KINDS}.items():
        if any(
            isinstance(t, str) and t.rstrip("!") == f"ref:{kind}"
            for t in spec["fields"].values()
        ):
            if any(
                hasattr(o, f"_{p}_{other}")
                for o in (v.enterprise, v.registers)
                for p in "vtd"
            ):
                return "WIRED"
            if (
                other not in _seen
                and kind_behaviour(v, other, _seen + (kind,)) == "WIRED"
            ):  # e.g. wh_location -> wh_bin -> bin_put
                return "WIRED"
    hooks = [f"_{p}_{kind}" for p in "tvcd"] + [f"_on_{kind}", f"_after_{kind}"]
    owner_objs = (v.enterprise, v.registers)
    for o in owner_objs:
        if any(hasattr(o, h) for h in hooks):
            return "WIRED"
    ref = re.compile(r"[\"']" + re.escape(kind) + r"[\"']")
    for fn in glob.glob("vbl/services/*.py"):
        base = os.path.basename(fn)
        if base.startswith("enterprise_kinds") or base in (
            "printing.py",
            "printing_reports.py",
        ):
            continue
        src = open(fn).read()
        n = len(ref.findall(src))
        if base == "registers.py":
            n -= len(re.findall(r"^\s{4}\"" + kind + r"\": [PRK]\(", src, re.M))
        if n > 0:
            return "WIRED"
    return "CRUD"


def main(write=False):
    v = VBL()
    status = json.load(open("../registry/feature_status.json"))
    reg = {r["code"]: r for r in json.load(open("../feature_registry.json"))}
    impl, kcodes = parse_impl(), load_kind_codes()
    services = {n: o for n, o in vars(v).items() if n != "db"}
    services["audit"] = audit_mod
    from vbl.gateway import Gateway

    services["gateway"] = Gateway(v)
    bad_kinds = [k for k in KIND_EXTRA if k not in {**ek.KINDS, **rg.KINDS}]
    assert not bad_kinds, f"KIND_EXTRA names unknown kinds: {bad_kinds}"
    missing = []
    for c, ms in impl.items():
        for m in ms:
            svc, meth = m.split(".", 1)
            if svc not in services or not hasattr(services[svc], meth):
                missing.append((c, m))
    test_src = "\n".join(open(f).read() for f in glob.glob("tests/test_*.py"))
    kinds_all = {**ek.KINDS, **rg.KINDS}
    printable_by_code = {}
    for r in REPORTS.values():
        for c in r["covers"]:
            printable_by_code.setdefault(c, set()).add(r["name"])
    rows = []
    for code in sorted(status, key=lambda c: list(reg).index(c) if c in reg else 9999):
        st = status[code]["status"]
        if st == "unbuilt":
            continue
        ms = [
            m
            for m in impl.get(code, [])
            if m.split(".")[0] in services
            and hasattr(services[m.split(".")[0]], m.split(".", 1)[1])
        ]
        ks = sorted(kcodes.get(code, []))
        if ms:
            backing = "DEDICATED"
        elif ks:
            backing = "REGISTER"
        elif code in TEST_CODES:
            backing = "TESTSUITE"
        else:
            backing = "NONE"
        beh = ""
        if ks:
            bs = [kind_behaviour(v, k) for k in ks]
            beh = "WIRED" if "WIRED" in bs else "CRUD"
        tfiles = [
            f
            for pat in TEST_CODES.get(code, "").split()
            for f in glob.glob(
                os.path.join("..", pat) if pat.startswith("contracts") else pat
            )
        ]
        if code in TEST_CODES and not tfiles:
            backing = "NONE"  # the evidence files this code claims are not in the tree
        tested = (
            len(tfiles)
            + sum(
                1
                for m in ms
                if re.search(r"\b" + re.escape(m.split(".", 1)[1]) + r"\b", test_src)
            )
            + sum(1 for k in ks if f'"{k}"' in test_src)
        )
        pr = set(printable_by_code.get(code, set()))
        if code in RECORD_SHEET_CODES:
            pr.add("record_sheet")
        if ks and any(k in kinds_all for k in ks):
            pr.add("record_sheet")
            pr.add("register_report")
        rows.append(
            dict(
                code=code,
                title=reg.get(code, {}).get("title", ""),
                registry_status=st,
                backing=backing,
                methods=" ".join(ms),
                kinds=" ".join(ks),
                behaviour=beh,
                tested=tested,
                printable="YES"
                if pr
                else (
                    "N/A"
                    if reg.get(code, {}).get("domain") in PRINT_NA_DOMAINS
                    else "NO"
                ),
                printable_via=" ".join(sorted(pr)),
            )
        )
    summ = {}
    for r in rows:
        key = r["backing"] + ("/" + r["behaviour"] if r["behaviour"] else "")
        summ[key] = summ.get(key, 0) + 1
    print(
        f"audited {len(rows)} built/partial codes; unverifiable impl references: {missing}"
    )
    print("backing:", dict(sorted(summ.items())))
    pc = {k: sum(1 for r in rows if r["printable"] == k) for k in ("YES", "N/A", "NO")}
    print("printable:", pc)
    print(
        "untested (backing found but never referenced in tests):",
        sum(1 for r in rows if r["backing"] != "NONE" and r["tested"] == 0),
    )
    gaps = [r["code"] for r in rows if r["backing"] == "NONE"]
    crud = [
        r["code"]
        for r in rows
        if r["behaviour"] == "CRUD" and r["backing"] == "REGISTER"
    ]
    nopr = [r["code"] for r in rows if r["printable"] == "NO"]
    print("NO BACKING:", gaps)
    print("CRUD ONLY:", crud)
    print("NOT PRINTABLE:", nopr)
    if write:
        with open("../registry/wiring_matrix.csv", "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        print("wrote ../registry/wiring_matrix.csv")
    return rows, missing


if __name__ == "__main__":
    rows, missing = main("--write" in sys.argv)
    sys.exit(1 if missing else 0)
