"""SQLite persistence (batch 1). The schema is plain SQL so it ports to PostgreSQL.
Immutability of audit, evidence versions and assessment decisions is enforced by
database triggers, not only by application code."""

import atexit, contextlib, datetime, json, os, sqlite3, threading, time, uuid

SCHEMA_VERSION = 1

SCHEMA = """
CREATE TABLE IF NOT EXISTS schema_meta(version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS institutions(id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, institution_id TEXT REFERENCES institutions(id), email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL, pw_hash TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS programmes(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id),
  code TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(institution_id, code));
CREATE TABLE IF NOT EXISTS units(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, programme_id TEXT NOT NULL REFERENCES programmes(id),
  code TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(programme_id, code));
CREATE TABLE IF NOT EXISTS cohorts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, programme_id TEXT NOT NULL REFERENCES programmes(id),
  name TEXT NOT NULL, UNIQUE(programme_id, name));
CREATE TABLE IF NOT EXISTS cohort_members(cohort_id TEXT NOT NULL REFERENCES cohorts(id), user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(cohort_id,user_id));

CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, industry TEXT, currency TEXT NOT NULL, objectives TEXT, policies TEXT, seed INTEGER, created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED','ARCHIVED')),
  parent_company_id TEXT REFERENCES companies(id), lifecycle_reason TEXT, archived_at TEXT);
CREATE TABLE IF NOT EXISTS departments(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, parent_id TEXT REFERENCES departments(id), UNIQUE(company_id,name));
CREATE TABLE IF NOT EXISTS positions(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  department_id TEXT NOT NULL REFERENCES departments(id), title TEXT NOT NULL, reports_to TEXT REFERENCES positions(id));
CREATE TABLE IF NOT EXISTS employees(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  department_id TEXT REFERENCES departments(id), position_id TEXT REFERENCES positions(id), name TEXT NOT NULL,
  salary_minor INTEGER NOT NULL CHECK(salary_minor>=0), status TEXT NOT NULL DEFAULT 'ACTIVE');
CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, credit_limit_minor INTEGER NOT NULL DEFAULT 0 CHECK(credit_limit_minor>=0),
  balance_minor INTEGER NOT NULL DEFAULT 0, payment_terms_days INTEGER NOT NULL DEFAULT 30, status TEXT NOT NULL DEFAULT 'ACTIVE');
CREATE TABLE IF NOT EXISTS suppliers(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, payment_terms_days INTEGER NOT NULL DEFAULT 30, lead_time_days INTEGER NOT NULL DEFAULT 7, status TEXT NOT NULL DEFAULT 'ACTIVE');
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  sku TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('PRODUCT','SERVICE')),
  price_minor INTEGER NOT NULL CHECK(price_minor>=0), cost_minor INTEGER NOT NULL DEFAULT 0 CHECK(cost_minor>=0),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK(stock_qty>=0), stock_value_minor INTEGER NOT NULL DEFAULT 0 CHECK(stock_value_minor>=0),
  reorder_level INTEGER NOT NULL DEFAULT 0, reorder_qty INTEGER NOT NULL DEFAULT 0, UNIQUE(company_id,sku));

CREATE TABLE IF NOT EXISTS competencies(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, unit_id TEXT NOT NULL REFERENCES units(id),
  code TEXT NOT NULL, title TEXT NOT NULL, description TEXT, learning_outcome TEXT, current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, UNIQUE(institution_id,code));
CREATE TABLE IF NOT EXISTS competency_versions(id TEXT PRIMARY KEY, competency_id TEXT NOT NULL REFERENCES competencies(id),
  version INTEGER NOT NULL, title TEXT NOT NULL, description TEXT, learning_outcome TEXT, reason TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(competency_id,version));
CREATE TRIGGER IF NOT EXISTS cv_no_update BEFORE UPDATE ON competency_versions BEGIN SELECT RAISE(ABORT,'competency_versions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS cv_no_delete BEFORE DELETE ON competency_versions BEGIN SELECT RAISE(ABORT,'competency_versions is append-only'); END;
CREATE TABLE IF NOT EXISTS competency_mappings(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, competency_id TEXT NOT NULL REFERENCES competencies(id),
  occupational_task TEXT NOT NULL, evidence_type TEXT NOT NULL, assessment_requirement TEXT, official_reference TEXT);
CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, student_id TEXT NOT NULL REFERENCES users(id),
  competency_id TEXT NOT NULL REFERENCES competencies(id), company_id TEXT REFERENCES companies(id), title TEXT NOT NULL,
  source_type TEXT NOT NULL, source_ref TEXT NOT NULL, current_version INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence_versions(id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL REFERENCES evidence(id), version INTEGER NOT NULL,
  content TEXT NOT NULL, reason TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL,
  UNIQUE(evidence_id,version));

CREATE TABLE IF NOT EXISTS rubrics(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, competency_id TEXT NOT NULL REFERENCES competencies(id),
  version INTEGER NOT NULL, title TEXT NOT NULL, criteria TEXT NOT NULL, max_attempts INTEGER NOT NULL DEFAULT 3,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(competency_id,version));
CREATE TABLE IF NOT EXISTS assessment_attempts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, evidence_id TEXT NOT NULL REFERENCES evidence(id),
  evidence_version INTEGER NOT NULL, student_id TEXT NOT NULL, competency_id TEXT NOT NULL, rubric_id TEXT NOT NULL REFERENCES rubrics(id),
  attempt_no INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('SUBMITTED','IN_REVIEW','DECIDED')),
  reviewer_id TEXT, submitted_at TEXT NOT NULL, UNIQUE(evidence_id,attempt_no));
CREATE TABLE IF NOT EXISTS assessment_decisions(id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL UNIQUE REFERENCES assessment_attempts(id),
  institution_id TEXT NOT NULL, assessor_id TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('COMPETENT','NOT_YET_COMPETENT')),
  criteria_results TEXT NOT NULL, feedback TEXT, decided_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS audit_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, institution_id TEXT, actor_id TEXT,
  actor_kind TEXT NOT NULL, action TEXT NOT NULL, entity TEXT, entity_id TEXT, detail TEXT NOT NULL, ts TEXT NOT NULL,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL);

CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT,'audit_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT,'audit_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS evv_no_update BEFORE UPDATE ON evidence_versions BEGIN SELECT RAISE(ABORT,'evidence_versions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS evv_no_delete BEFORE DELETE ON evidence_versions BEGIN SELECT RAISE(ABORT,'evidence_versions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS dec_no_update BEFORE UPDATE ON assessment_decisions BEGIN SELECT RAISE(ABORT,'assessment_decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS dec_no_delete BEFORE DELETE ON assessment_decisions BEGIN SELECT RAISE(ABORT,'assessment_decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS att_locked BEFORE UPDATE ON assessment_attempts WHEN OLD.status='DECIDED'
  BEGIN SELECT RAISE(ABORT,'assessment attempt is locked after decision'); END;
CREATE TRIGGER IF NOT EXISTS att_no_delete BEFORE DELETE ON assessment_attempts BEGIN SELECT RAISE(ABORT,'assessment_attempts cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS ev_no_delete BEFORE DELETE ON evidence BEGIN SELECT RAISE(ABORT,'evidence cannot be deleted'); END;
"""

ACCOUNTING_SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  active INTEGER NOT NULL DEFAULT 1, control TEXT CHECK(control IN ('AR','AP')), UNIQUE(company_id,code));
CREATE TABLE IF NOT EXISTS periods(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
  UNIQUE(company_id,name), CHECK(start_date<=end_date));
CREATE TABLE IF NOT EXISTS journals(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  number INTEGER NOT NULL, date TEXT NOT NULL, period_id TEXT NOT NULL REFERENCES periods(id), description TEXT NOT NULL,
  source_type TEXT NOT NULL, source_ref TEXT, reverses_journal_id TEXT UNIQUE REFERENCES journals(id),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,number));
CREATE TABLE IF NOT EXISTS journal_lines(id TEXT PRIMARY KEY, journal_id TEXT NOT NULL REFERENCES journals(id), line_no INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id), debit_minor INTEGER NOT NULL DEFAULT 0, credit_minor INTEGER NOT NULL DEFAULT 0, memo TEXT,
  CHECK(debit_minor>=0 AND credit_minor>=0 AND ((debit_minor>0) <> (credit_minor>0))), UNIQUE(journal_id,line_no));
CREATE TRIGGER IF NOT EXISTS jnl_no_update BEFORE UPDATE ON journals BEGIN SELECT RAISE(ABORT,'journals are immutable; post a reversal'); END;
CREATE TRIGGER IF NOT EXISTS jnl_no_delete BEFORE DELETE ON journals BEGIN SELECT RAISE(ABORT,'journals are immutable; post a reversal'); END;
CREATE TRIGGER IF NOT EXISTS jl_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT,'journal lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jl_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT,'journal lines are immutable'); END;
"""

SUBLEDGER_SCHEMA = """
CREATE TABLE IF NOT EXISTS sl_documents(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  ledger TEXT NOT NULL CHECK(ledger IN ('AR','AP')), party_id TEXT NOT NULL, doc_type TEXT NOT NULL CHECK(doc_type IN ('INVOICE','PAYMENT','CREDIT_NOTE')),
  number TEXT NOT NULL, date TEXT NOT NULL, due_date TEXT, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), reference TEXT,
  journal_id TEXT NOT NULL REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,number));
CREATE TABLE IF NOT EXISTS sl_allocations(id TEXT PRIMARY KEY, company_id TEXT NOT NULL, ledger TEXT NOT NULL,
  settling_doc_id TEXT NOT NULL REFERENCES sl_documents(id), invoice_id TEXT NOT NULL REFERENCES sl_documents(id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0), created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS sld_no_update BEFORE UPDATE ON sl_documents BEGIN SELECT RAISE(ABORT,'subledger documents are immutable; issue a credit note'); END;
CREATE TRIGGER IF NOT EXISTS sld_no_delete BEFORE DELETE ON sl_documents BEGIN SELECT RAISE(ABORT,'subledger documents are immutable; issue a credit note'); END;
CREATE TRIGGER IF NOT EXISTS sla_no_update BEFORE UPDATE ON sl_allocations BEGIN SELECT RAISE(ABORT,'allocations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS sla_no_delete BEFORE DELETE ON sl_allocations BEGIN SELECT RAISE(ABORT,'allocations are immutable'); END;

CREATE TABLE IF NOT EXISTS bank_statements(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  account_id TEXT NOT NULL REFERENCES accounts(id), period_start TEXT NOT NULL, period_end TEXT NOT NULL, opening_minor INTEGER NOT NULL,
  closing_minor INTEGER NOT NULL, seed INTEGER, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bank_lines(id TEXT PRIMARY KEY, statement_id TEXT NOT NULL REFERENCES bank_statements(id), line_no INTEGER NOT NULL,
  date TEXT NOT NULL, description TEXT NOT NULL, reference TEXT, amount_minor INTEGER NOT NULL CHECK(amount_minor<>0), UNIQUE(statement_id,line_no));
CREATE TABLE IF NOT EXISTS bank_statement_keys(statement_id TEXT PRIMARY KEY REFERENCES bank_statements(id), key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reconciliations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, statement_id TEXT NOT NULL REFERENCES bank_statements(id),
  status TEXT NOT NULL CHECK(status IN ('DRAFT','SUBMITTED')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, submitted_at TEXT, snapshot TEXT);
CREATE TABLE IF NOT EXISTS recon_matches(reconciliation_id TEXT NOT NULL REFERENCES reconciliations(id), group_no INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('BANK','BOOK')), line_id TEXT NOT NULL, PRIMARY KEY(reconciliation_id,kind,line_id));
CREATE TRIGGER IF NOT EXISTS bs_no_update BEFORE UPDATE ON bank_statements BEGIN SELECT RAISE(ABORT,'bank statements are immutable'); END;
CREATE TRIGGER IF NOT EXISTS bs_no_delete BEFORE DELETE ON bank_statements BEGIN SELECT RAISE(ABORT,'bank statements are immutable'); END;
CREATE TRIGGER IF NOT EXISTS bl_no_update BEFORE UPDATE ON bank_lines BEGIN SELECT RAISE(ABORT,'bank lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS bl_no_delete BEFORE DELETE ON bank_lines BEGIN SELECT RAISE(ABORT,'bank lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS rc_locked BEFORE UPDATE ON reconciliations WHEN OLD.status='SUBMITTED' BEGIN SELECT RAISE(ABORT,'submitted reconciliation is locked'); END;
CREATE TRIGGER IF NOT EXISTS rc_no_delete BEFORE DELETE ON reconciliations BEGIN SELECT RAISE(ABORT,'reconciliations cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS rm_locked_ins BEFORE INSERT ON recon_matches WHEN (SELECT status FROM reconciliations WHERE id=NEW.reconciliation_id)='SUBMITTED'
  BEGIN SELECT RAISE(ABORT,'submitted reconciliation is locked'); END;
CREATE TRIGGER IF NOT EXISTS rm_locked_del BEFORE DELETE ON recon_matches WHEN (SELECT status FROM reconciliations WHERE id=OLD.reconciliation_id)='SUBMITTED'
  BEGIN SELECT RAISE(ABORT,'submitted reconciliation is locked'); END;
"""

TRADE_SCHEMA = """
CREATE TABLE IF NOT EXISTS trade_documents(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK(kind IN ('QUOTATION','SALES_ORDER','DELIVERY_NOTE','REQUISITION','PURCHASE_ORDER','GOODS_RECEIPT')),
  number TEXT NOT NULL, party_id TEXT, date TEXT NOT NULL, status TEXT NOT NULL, parent_id TEXT REFERENCES trade_documents(id),
  valid_until TEXT, note TEXT, requested_by TEXT, approved_by TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,number));
CREATE TABLE IF NOT EXISTS trade_lines(id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES trade_documents(id), line_no INTEGER NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>0), unit_minor INTEGER NOT NULL CHECK(unit_minor>=0), UNIQUE(doc_id,line_no));
CREATE TABLE IF NOT EXISTS trade_invoices(trade_doc_id TEXT PRIMARY KEY REFERENCES trade_documents(id), sl_document_id TEXT NOT NULL UNIQUE REFERENCES sl_documents(id));
CREATE TABLE IF NOT EXISTS po_invoice_lines(id TEXT PRIMARY KEY, sl_document_id TEXT NOT NULL REFERENCES sl_documents(id), po_id TEXT NOT NULL REFERENCES trade_documents(id),
  product_id TEXT NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>0), unit_minor INTEGER NOT NULL CHECK(unit_minor>=0));
CREATE TABLE IF NOT EXISTS stock_movements(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  product_id TEXT NOT NULL REFERENCES products(id), date TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('OPENING','RECEIPT','DISPATCH','ADJUSTMENT')),
  qty_delta INTEGER NOT NULL, value_delta_minor INTEGER NOT NULL, qty_after INTEGER NOT NULL, value_after_minor INTEGER NOT NULL,
  source_doc_id TEXT, journal_id TEXT REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS tl_no_update BEFORE UPDATE ON trade_lines BEGIN SELECT RAISE(ABORT,'document lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS tl_no_delete BEFORE DELETE ON trade_lines BEGIN SELECT RAISE(ABORT,'document lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS td_no_delete BEFORE DELETE ON trade_documents BEGIN SELECT RAISE(ABORT,'documents cannot be deleted; cancel them'); END;
CREATE TRIGGER IF NOT EXISTS ti_no_update BEFORE UPDATE ON trade_invoices BEGIN SELECT RAISE(ABORT,'invoice links are immutable'); END;
CREATE TRIGGER IF NOT EXISTS ti_no_delete BEFORE DELETE ON trade_invoices BEGIN SELECT RAISE(ABORT,'invoice links are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pil_no_update BEFORE UPDATE ON po_invoice_lines BEGIN SELECT RAISE(ABORT,'invoice match lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pil_no_delete BEFORE DELETE ON po_invoice_lines BEGIN SELECT RAISE(ABORT,'invoice match lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS sm_no_update BEFORE UPDATE ON stock_movements BEGIN SELECT RAISE(ABORT,'stock movements are immutable'); END;
CREATE TRIGGER IF NOT EXISTS sm_no_delete BEFORE DELETE ON stock_movements BEGIN SELECT RAISE(ABORT,'stock movements are immutable'); END;
"""

PAYROLL_SCHEMA = """
CREATE TABLE IF NOT EXISTS petty_cash_floats(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  custodian_id TEXT NOT NULL REFERENCES employees(id), cash_account_id TEXT NOT NULL REFERENCES accounts(id), imprest_minor INTEGER NOT NULL CHECK(imprest_minor>0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CLOSED')), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS petty_cash_vouchers(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, float_id TEXT NOT NULL REFERENCES petty_cash_floats(id),
  number TEXT NOT NULL, date TEXT NOT NULL, payee TEXT NOT NULL, description TEXT NOT NULL, category_account_id TEXT NOT NULL REFERENCES accounts(id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0), replenishment_id TEXT REFERENCES petty_cash_replenishments(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(float_id,number));
CREATE TABLE IF NOT EXISTS petty_cash_replenishments(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, float_id TEXT NOT NULL REFERENCES petty_cash_floats(id),
  date TEXT NOT NULL, journal_id TEXT NOT NULL REFERENCES journals(id), total_minor INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS petty_cash_counts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, float_id TEXT NOT NULL REFERENCES petty_cash_floats(id),
  date TEXT NOT NULL, counted_minor INTEGER NOT NULL CHECK(counted_minor>=0), expected_minor INTEGER NOT NULL, variance_minor INTEGER NOT NULL,
  journal_id TEXT REFERENCES journals(id), reason TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS pcf_no_delete BEFORE DELETE ON petty_cash_floats BEGIN SELECT RAISE(ABORT,'floats cannot be deleted; close them'); END;
CREATE TRIGGER IF NOT EXISTS pcv_no_update BEFORE UPDATE ON petty_cash_vouchers WHEN OLD.replenishment_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'replenished voucher is locked'); END;
CREATE TRIGGER IF NOT EXISTS pcv_no_delete BEFORE DELETE ON petty_cash_vouchers BEGIN SELECT RAISE(ABORT,'vouchers are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pcr_no_update BEFORE UPDATE ON petty_cash_replenishments BEGIN SELECT RAISE(ABORT,'replenishments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pcr_no_delete BEFORE DELETE ON petty_cash_replenishments BEGIN SELECT RAISE(ABORT,'replenishments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pcc_no_update BEFORE UPDATE ON petty_cash_counts BEGIN SELECT RAISE(ABORT,'counts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pcc_no_delete BEFORE DELETE ON petty_cash_counts BEGIN SELECT RAISE(ABORT,'counts are immutable'); END;

CREATE TABLE IF NOT EXISTS payroll_runs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  period_start TEXT NOT NULL, period_end TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','PAID')),
  journal_id TEXT REFERENCES journals(id), payment_journal_id TEXT REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  approved_by TEXT, approved_at TEXT, paid_at TEXT, UNIQUE(company_id,period_start,period_end));
CREATE TABLE IF NOT EXISTS payroll_lines(id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES payroll_runs(id), employee_id TEXT NOT NULL REFERENCES employees(id),
  gross_minor INTEGER NOT NULL CHECK(gross_minor>=0), deductions TEXT NOT NULL DEFAULT '[]', net_minor INTEGER NOT NULL CHECK(net_minor>=0), UNIQUE(run_id,employee_id));
CREATE TRIGGER IF NOT EXISTS pl_locked_upd BEFORE UPDATE ON payroll_lines WHEN (SELECT status FROM payroll_runs WHERE id=OLD.run_id)<>'DRAFT'
  BEGIN SELECT RAISE(ABORT,'payroll run is no longer a draft'); END;
CREATE TRIGGER IF NOT EXISTS pl_locked_del BEFORE DELETE ON payroll_lines WHEN (SELECT status FROM payroll_runs WHERE id=OLD.run_id)<>'DRAFT'
  BEGIN SELECT RAISE(ABORT,'payroll run is no longer a draft'); END;
CREATE TRIGGER IF NOT EXISTS pr_no_delete BEFORE DELETE ON payroll_runs BEGIN SELECT RAISE(ABORT,'payroll runs cannot be deleted'); END;
"""

ASSET_SCHEMA = """
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, department_id TEXT REFERENCES departments(id),
  acquired_date TEXT NOT NULL, cost_minor INTEGER NOT NULL CHECK(cost_minor>0), residual_minor INTEGER NOT NULL DEFAULT 0 CHECK(residual_minor>=0),
  useful_life_months INTEGER NOT NULL CHECK(useful_life_months>0), method TEXT NOT NULL DEFAULT 'STRAIGHT_LINE' CHECK(method IN ('STRAIGHT_LINE')),
  accumulated_depreciation_minor INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','DISPOSED')),
  acquisition_journal_id TEXT NOT NULL REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,code),
  CHECK(residual_minor<=cost_minor));
CREATE TABLE IF NOT EXISTS asset_depreciation_entries(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id), period_end TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  journal_id TEXT NOT NULL REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(asset_id,period_end));
CREATE TABLE IF NOT EXISTS asset_transfers(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id), date TEXT NOT NULL, from_department_id TEXT, to_department_id TEXT NOT NULL REFERENCES departments(id),
  reason TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS asset_disposals(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL UNIQUE REFERENCES assets(id), date TEXT NOT NULL, proceeds_minor INTEGER NOT NULL DEFAULT 0 CHECK(proceeds_minor>=0),
  net_book_value_minor INTEGER NOT NULL, gain_loss_minor INTEGER NOT NULL, journal_id TEXT NOT NULL REFERENCES journals(id),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS as_no_delete BEFORE DELETE ON assets BEGIN SELECT RAISE(ABORT,'assets cannot be deleted; dispose them'); END;
CREATE TRIGGER IF NOT EXISTS ade_no_update BEFORE UPDATE ON asset_depreciation_entries BEGIN SELECT RAISE(ABORT,'depreciation entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS ade_no_delete BEFORE DELETE ON asset_depreciation_entries BEGIN SELECT RAISE(ABORT,'depreciation entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS at_no_update BEFORE UPDATE ON asset_transfers BEGIN SELECT RAISE(ABORT,'transfers are immutable'); END;
CREATE TRIGGER IF NOT EXISTS at_no_delete BEFORE DELETE ON asset_transfers BEGIN SELECT RAISE(ABORT,'transfers are immutable'); END;
CREATE TRIGGER IF NOT EXISTS ad_no_update BEFORE UPDATE ON asset_disposals BEGIN SELECT RAISE(ABORT,'disposals are immutable'); END;
CREATE TRIGGER IF NOT EXISTS ad_no_delete BEFORE DELETE ON asset_disposals BEGIN SELECT RAISE(ABORT,'disposals are immutable'); END;
"""


BUDGET_SCHEMA = """
CREATE TABLE IF NOT EXISTS budgets(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  type TEXT NOT NULL CHECK(type IN ('SALES','PURCHASES','EXPENSE','CASH')), name TEXT NOT NULL,
  period_start TEXT NOT NULL, period_end TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT,
  UNIQUE(company_id,type,period_start,period_end), CHECK(period_start<=period_end));
CREATE TABLE IF NOT EXISTS budget_lines(id TEXT PRIMARY KEY, budget_id TEXT NOT NULL REFERENCES budgets(id),
  account_id TEXT NOT NULL REFERENCES accounts(id), amount_minor INTEGER NOT NULL, UNIQUE(budget_id,account_id));
CREATE TRIGGER IF NOT EXISTS bl_locked_ins BEFORE INSERT ON budget_lines WHEN (SELECT status FROM budgets WHERE id=NEW.budget_id)<>'DRAFT'
  BEGIN SELECT RAISE(ABORT,'budget is no longer a draft'); END;
CREATE TRIGGER IF NOT EXISTS bl_locked_upd BEFORE UPDATE ON budget_lines WHEN (SELECT status FROM budgets WHERE id=OLD.budget_id)<>'DRAFT'
  BEGIN SELECT RAISE(ABORT,'budget is no longer a draft'); END;
CREATE TRIGGER IF NOT EXISTS bl_locked_del BEFORE DELETE ON budget_lines WHEN (SELECT status FROM budgets WHERE id=OLD.budget_id)<>'DRAFT'
  BEGIN SELECT RAISE(ABORT,'budget is no longer a draft'); END;
CREATE TRIGGER IF NOT EXISTS bl_neg_ins BEFORE INSERT ON budget_lines WHEN NEW.amount_minor<0 AND (SELECT type FROM budgets WHERE id=NEW.budget_id)<>'CASH'
  BEGIN SELECT RAISE(ABORT,'only a cash budget may plan a fall (negative amount)'); END;
CREATE TRIGGER IF NOT EXISTS bl_neg_upd BEFORE UPDATE ON budget_lines WHEN NEW.amount_minor<0 AND (SELECT type FROM budgets WHERE id=NEW.budget_id)<>'CASH'
  BEGIN SELECT RAISE(ABORT,'only a cash budget may plan a fall (negative amount)'); END;
CREATE TRIGGER IF NOT EXISTS bg_no_delete BEFORE DELETE ON budgets BEGIN SELECT RAISE(ABORT,'budgets cannot be deleted'); END;
"""

CLOSING_SCHEMA = """
CREATE TABLE IF NOT EXISTS closings(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, journal_id TEXT NOT NULL UNIQUE REFERENCES journals(id),
  net_profit_minor INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,to_date),
  CHECK(from_date<=to_date));
CREATE TRIGGER IF NOT EXISTS cls_no_update BEFORE UPDATE ON closings BEGIN SELECT RAISE(ABORT,'closings are immutable'); END;
CREATE TRIGGER IF NOT EXISTS cls_no_delete BEFORE DELETE ON closings BEGIN SELECT RAISE(ABORT,'closings are immutable'); END;
"""

TAX_SCHEMA = """
CREATE TABLE IF NOT EXISTS tax_codes(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('STANDARD','ZERO_RATED','EXEMPT')),
  direction TEXT NOT NULL CHECK(direction IN ('OUTPUT','INPUT')), control_account_id TEXT NOT NULL REFERENCES accounts(id),
  active INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,code));
CREATE TABLE IF NOT EXISTS tax_rates(id TEXT PRIMARY KEY, tax_code_id TEXT NOT NULL REFERENCES tax_codes(id),
  rate_bp INTEGER NOT NULL CHECK(rate_bp>=0 AND rate_bp<=10000), effective_from TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(tax_code_id,effective_from));
CREATE TABLE IF NOT EXISTS tax_transactions(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  tax_code_id TEXT NOT NULL REFERENCES tax_codes(id), date TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('INCLUSIVE','EXCLUSIVE')),
  base_amount_minor INTEGER NOT NULL, net_minor INTEGER NOT NULL, tax_minor INTEGER NOT NULL, gross_minor INTEGER NOT NULL,
  rate_bp INTEGER NOT NULL, reverse INTEGER NOT NULL DEFAULT 0, journal_id TEXT REFERENCES journals(id), source_ref TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tax_adjustments(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  tax_code_id TEXT NOT NULL REFERENCES tax_codes(id), date TEXT NOT NULL, amount_minor INTEGER NOT NULL, reason TEXT NOT NULL,
  journal_id TEXT NOT NULL REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS txc_no_delete BEFORE DELETE ON tax_codes BEGIN SELECT RAISE(ABORT,'tax codes cannot be deleted; deactivate them'); END;
CREATE TRIGGER IF NOT EXISTS txr_no_update BEFORE UPDATE ON tax_rates BEGIN SELECT RAISE(ABORT,'tax rates are immutable; add a new effective-dated rate'); END;
CREATE TRIGGER IF NOT EXISTS txr_no_delete BEFORE DELETE ON tax_rates BEGIN SELECT RAISE(ABORT,'tax rates are immutable; add a new effective-dated rate'); END;
CREATE TRIGGER IF NOT EXISTS txt_no_update BEFORE UPDATE ON tax_transactions BEGIN SELECT RAISE(ABORT,'tax transactions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS txt_no_delete BEFORE DELETE ON tax_transactions BEGIN SELECT RAISE(ABORT,'tax transactions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS txa_no_update BEFORE UPDATE ON tax_adjustments BEGIN SELECT RAISE(ABORT,'tax adjustments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS txa_no_delete BEFORE DELETE ON tax_adjustments BEGIN SELECT RAISE(ABORT,'tax adjustments are immutable'); END;
"""

MGMT_SCHEMA = """
CREATE TABLE IF NOT EXISTS cost_classifications(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  account_id TEXT NOT NULL REFERENCES accounts(id), classification TEXT NOT NULL CHECK(classification IN ('FIXED','VARIABLE','MIXED')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,account_id));
"""

# ---- batch 20: VBI001-003 identity/staff/course mapping to the MAU main
# portal, VBI014/017 idempotent event ledger (both directions), VBI008/009
# SSO nonce tracking. See docs/VBL_MAIN_PORTAL_INTEGRATION_ARCHITECTURE.md
# (kept in the portal repo) for the full design. Additive only. -------------
INTEGRATION_SCHEMA = """
CREATE TABLE IF NOT EXISTS integration_student_map(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  portal_student_id TEXT NOT NULL UNIQUE, registration_number TEXT NOT NULL, lab_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS integration_staff_map(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  portal_trainer_id TEXT NOT NULL UNIQUE, lab_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS integration_course_map(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  portal_unit_id TEXT NOT NULL UNIQUE, portal_unit_code TEXT NOT NULL, programme_id TEXT NOT NULL REFERENCES programmes(id),
  lab_unit_id TEXT REFERENCES units(id), cohort_id TEXT REFERENCES cohorts(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

-- VBI017: every attempted synchronization, either direction, keyed by an
-- idempotent event_id. Outbound rows (direction='OUT') are written by the
-- domain layer (e.g. AssessmentService.decide) inside the same transaction
-- as the business change; tools/sync_worker.py drains PENDING ones.
-- Inbound rows (direction='IN') are written by handle_portal_event() before
-- it does anything else, so a duplicate delivery is provably a no-op.
CREATE TABLE IF NOT EXISTS integration_events(id TEXT PRIMARY KEY, event_id TEXT NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')), event_type TEXT NOT NULL,
  entity_type TEXT, entity_id TEXT, payload TEXT NOT NULL, payload_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','RECEIVED','FAILED','DEAD_LETTER','DUPLICATE_IGNORED')),
  attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, processed_at TEXT, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS ie_no_delete BEFORE DELETE ON integration_events BEGIN SELECT RAISE(ABORT,'integration events cannot be deleted'); END;

-- VBI009: replay protection for inbound portal-issued SSO assertions —
-- each assertion's nonce may be redeemed at most once.
CREATE TABLE IF NOT EXISTS integration_sso_nonces(nonce TEXT PRIMARY KEY, redeemed_at TEXT NOT NULL);

-- VBI033: the round-trip confirmation of a portal trainer/admin's
-- approve/reject decision on a VBI021 assessment.decided event VBL already
-- sent. One row per externalAssessmentId — a decision can be approved or
-- rejected exactly once per delivery, same "immutable record, new event
-- for any change" discipline as integration_events itself.
CREATE TABLE IF NOT EXISTS integration_portal_confirmations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  external_assessment_id TEXT NOT NULL UNIQUE, portal_status TEXT NOT NULL CHECK(portal_status IN ('APPROVED','REJECTED','REVERSED')),
  portal_reviewer_id TEXT, review_note TEXT, decided_at TEXT NOT NULL, created_at TEXT NOT NULL);

-- VBI010/045: rotating, keyed webhook credentials — see the matching
-- IntegrationCredential model in the portal's schema.prisma for the full
-- rationale (more than one ACTIVE credential per direction is expected
-- during a rotation window).
CREATE TABLE IF NOT EXISTS integration_credentials(id TEXT PRIMARY KEY, key_id TEXT NOT NULL UNIQUE, secret TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('PORTAL_TO_VBL','VBL_TO_PORTAL')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')),
  created_by TEXT, created_at TEXT NOT NULL, revoked_by TEXT, revoked_at TEXT, notes TEXT);

-- VBI025/026/027: which portal Assessment component an APPROVED result
-- posts into, and at what score. Mirrors IntegrationGradebookMapping on
-- the portal side purely for local visibility/reporting — the portal's
-- own table is the one actually used to post the grade.
CREATE TABLE IF NOT EXISTS integration_gradebook_mappings(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  unit_id TEXT NOT NULL UNIQUE REFERENCES units(id), portal_assessment_id TEXT NOT NULL,
  competent_score_percent REAL NOT NULL DEFAULT 100, not_yet_competent_score_percent REAL NOT NULL DEFAULT 0,
  created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

-- VBI028/029: which portal LearningOutcome a Lab competency code maps to,
-- mirrored locally so a Lab-side view can show the mapping without calling
-- the portal. The portal's IntegrationCompetencyMapping is the copy
-- actually used to enrich VirtualLabAssessmentResult on ingest.
CREATE TABLE IF NOT EXISTS integration_competency_mappings(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES units(id), lab_competency_code TEXT NOT NULL, portal_learning_outcome_id TEXT NOT NULL,
  created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(unit_id, lab_competency_code));
"""


BATCH20_SCHEMA = """
CREATE TABLE IF NOT EXISTS ent_records(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL, ref TEXT, data TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(company_id,kind,ref));
CREATE INDEX IF NOT EXISTS ent_kind ON ent_records(company_id,kind,status);
CREATE TABLE IF NOT EXISTS ent_revisions(id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES ent_records(id), version INTEGER NOT NULL,
  data TEXT NOT NULL, status TEXT NOT NULL, changed_by TEXT NOT NULL, reason TEXT, changed_at TEXT NOT NULL, UNIQUE(record_id,version));
CREATE TRIGGER IF NOT EXISTS entrev_no_update BEFORE UPDATE ON ent_revisions BEGIN SELECT RAISE(ABORT,'ent_revisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS entrev_no_delete BEFORE DELETE ON ent_revisions BEGIN SELECT RAISE(ABORT,'ent_revisions is append-only'); END;
CREATE TABLE IF NOT EXISTS ent_comments(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, record_id TEXT NOT NULL REFERENCES ent_records(id),
  author_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
"""


BATCH21_SCHEMA = """
CREATE TABLE IF NOT EXISTS sys_config(institution_id TEXT NOT NULL, namespace TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(institution_id,namespace,key));
CREATE TABLE IF NOT EXISTS feature_flags(institution_id TEXT NOT NULL, name TEXT NOT NULL, enabled INTEGER NOT NULL, rollout_pct INTEGER NOT NULL DEFAULT 100,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(institution_id,name));
CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT,
  revoked_at TEXT, last_used_at TEXT);
CREATE TABLE IF NOT EXISTS rate_limits(bucket TEXT NOT NULL, window_start INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(bucket,window_start));
CREATE TABLE IF NOT EXISTS error_log(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, source TEXT NOT NULL, severity TEXT NOT NULL,
  message TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT);
CREATE TABLE IF NOT EXISTS inst_records(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id), kind TEXT NOT NULL, ref TEXT,
  data TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, UNIQUE(institution_id,kind,ref));
CREATE INDEX IF NOT EXISTS inst_kind ON inst_records(institution_id,kind,status);
CREATE TABLE IF NOT EXISTS inst_revisions(id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES inst_records(id), version INTEGER NOT NULL,
  data TEXT NOT NULL, status TEXT NOT NULL, changed_by TEXT NOT NULL, reason TEXT, changed_at TEXT NOT NULL, UNIQUE(record_id,version));
CREATE TRIGGER IF NOT EXISTS instrev_no_update BEFORE UPDATE ON inst_revisions BEGIN SELECT RAISE(ABORT,'inst_revisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS instrev_no_delete BEFORE DELETE ON inst_revisions BEGIN SELECT RAISE(ABORT,'inst_revisions is append-only'); END;
"""


BATCH22_SCHEMA = """
CREATE TABLE IF NOT EXISTS wh_stock(company_id TEXT NOT NULL REFERENCES companies(id), warehouse_id TEXT NOT NULL REFERENCES ent_records(id),
  product_id TEXT NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>=0), PRIMARY KEY(warehouse_id,product_id));
"""

BATCH23_SCHEMA = """
CREATE TABLE IF NOT EXISTS wh_bin_stock(company_id TEXT NOT NULL REFERENCES companies(id), bin_id TEXT NOT NULL REFERENCES ent_records(id),
  product_id TEXT NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>=0), PRIMARY KEY(bin_id,product_id));
"""


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(
        timespec="microseconds"
    )


def new_id():
    return uuid.uuid4().hex


def loads(s):
    return json.loads(s)


def dumps(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


ASSURANCE_SCHEMA = """
CREATE TABLE IF NOT EXISTS audit_engagements(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  type TEXT NOT NULL CHECK(type IN ('EXTERNAL','INTERNAL')), period_start TEXT NOT NULL, period_end TEXT NOT NULL, scope TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PLANNING' CHECK(status IN ('PLANNING','FIELDWORK','COMPLETE')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, closed_by TEXT, closed_at TEXT, CHECK(period_start<=period_end));
CREATE TRIGGER IF NOT EXISTS aeng_no_delete BEFORE DELETE ON audit_engagements BEGIN SELECT RAISE(ABORT,'engagements cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS audit_objectives(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  description TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS aobj_no_update BEFORE UPDATE ON audit_objectives BEGIN SELECT RAISE(ABORT,'objectives are immutable'); END;
CREATE TRIGGER IF NOT EXISTS aobj_no_delete BEFORE DELETE ON audit_objectives BEGIN SELECT RAISE(ABORT,'objectives are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_risks(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  area TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('FINANCIAL','OPERATIONAL','COMPLIANCE','FRAUD')),
  likelihood INTEGER CHECK(likelihood BETWEEN 1 AND 5), impact INTEGER CHECK(impact BETWEEN 1 AND 5),
  score INTEGER NOT NULL, level TEXT NOT NULL CHECK(level IN ('LOW','MEDIUM','HIGH')), detail TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS arisk_no_update BEFORE UPDATE ON audit_risks BEGIN SELECT RAISE(ABORT,'risk entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS arisk_no_delete BEFORE DELETE ON audit_risks BEGIN SELECT RAISE(ABORT,'risk entries are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_materiality(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  benchmark TEXT NOT NULL CHECK(benchmark IN ('REVENUE','TOTAL_ASSETS','NET_PROFIT')), benchmark_value_minor INTEGER NOT NULL,
  percentage_bp INTEGER NOT NULL, materiality_minor INTEGER NOT NULL, performance_materiality_minor INTEGER NOT NULL,
  trivial_threshold_minor INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS amat_no_update BEFORE UPDATE ON audit_materiality BEGIN SELECT RAISE(ABORT,'materiality calculations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS amat_no_delete BEFORE DELETE ON audit_materiality BEGIN SELECT RAISE(ABORT,'materiality calculations are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_evidence(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  description TEXT NOT NULL, source TEXT NOT NULL, obtained_at TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS aevd_no_update BEFORE UPDATE ON audit_evidence BEGIN SELECT RAISE(ABORT,'audit evidence is immutable'); END;
CREATE TRIGGER IF NOT EXISTS aevd_no_delete BEFORE DELETE ON audit_evidence BEGIN SELECT RAISE(ABORT,'audit evidence is immutable'); END;

CREATE TABLE IF NOT EXISTS audit_samples(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  account_code TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN ('RANDOM','SYSTEMATIC')), population_size INTEGER NOT NULL,
  sample_size INTEGER NOT NULL, seed INTEGER NOT NULL, items TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS asmp_no_update BEFORE UPDATE ON audit_samples BEGIN SELECT RAISE(ABORT,'samples are immutable'); END;
CREATE TRIGGER IF NOT EXISTS asmp_no_delete BEFORE DELETE ON audit_samples BEGIN SELECT RAISE(ABORT,'samples are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_working_papers(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  ref TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(engagement_id,ref));
CREATE TRIGGER IF NOT EXISTS awp_no_update BEFORE UPDATE ON audit_working_papers BEGIN SELECT RAISE(ABORT,'working papers are immutable once filed'); END;
CREATE TRIGGER IF NOT EXISTS awp_no_delete BEFORE DELETE ON audit_working_papers BEGIN SELECT RAISE(ABORT,'working papers are immutable once filed'); END;

CREATE TABLE IF NOT EXISTS audit_findings(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  working_paper_id TEXT REFERENCES audit_working_papers(id), description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS afind_no_update BEFORE UPDATE ON audit_findings BEGIN SELECT RAISE(ABORT,'findings are immutable'); END;
CREATE TRIGGER IF NOT EXISTS afind_no_delete BEFORE DELETE ON audit_findings BEGIN SELECT RAISE(ABORT,'findings are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_recommendations(id TEXT PRIMARY KEY, finding_id TEXT NOT NULL REFERENCES audit_findings(id),
  recommendation TEXT NOT NULL, priority TEXT NOT NULL CHECK(priority IN ('LOW','MEDIUM','HIGH')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS arec_no_update BEFORE UPDATE ON audit_recommendations BEGIN SELECT RAISE(ABORT,'recommendations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS arec_no_delete BEFORE DELETE ON audit_recommendations BEGIN SELECT RAISE(ABORT,'recommendations are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_followups(id TEXT PRIMARY KEY, recommendation_id TEXT NOT NULL REFERENCES audit_recommendations(id),
  status TEXT NOT NULL CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED')), note TEXT, date TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS afu_no_update BEFORE UPDATE ON audit_followups BEGIN SELECT RAISE(ABORT,'follow-up entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS afu_no_delete BEFORE DELETE ON audit_followups BEGIN SELECT RAISE(ABORT,'follow-up entries are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_control_tests(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  control_description TEXT NOT NULL, sample_size INTEGER NOT NULL, exceptions_found INTEGER NOT NULL,
  tolerable_rate_bp INTEGER NOT NULL, deviation_rate_bp INTEGER NOT NULL, conclusion TEXT NOT NULL CHECK(conclusion IN ('EFFECTIVE','NOT_EFFECTIVE')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS actest_no_update BEFORE UPDATE ON audit_control_tests BEGIN SELECT RAISE(ABORT,'control tests are immutable'); END;
CREATE TRIGGER IF NOT EXISTS actest_no_delete BEFORE DELETE ON audit_control_tests BEGIN SELECT RAISE(ABORT,'control tests are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_substantive_tests(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  account_code TEXT NOT NULL, recorded_minor INTEGER NOT NULL, tested_minor INTEGER NOT NULL, variance_minor INTEGER NOT NULL,
  within_tolerance INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS astest_no_update BEFORE UPDATE ON audit_substantive_tests BEGIN SELECT RAISE(ABORT,'substantive tests are immutable'); END;
CREATE TRIGGER IF NOT EXISTS astest_no_delete BEFORE DELETE ON audit_substantive_tests BEGIN SELECT RAISE(ABORT,'substantive tests are immutable'); END;

CREATE TABLE IF NOT EXISTS audit_trail_reviews(id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL REFERENCES audit_engagements(id),
  chain_ok INTEGER NOT NULL, chain_detail TEXT, integrity_ok INTEGER NOT NULL, integrity_issues TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS atr_no_update BEFORE UPDATE ON audit_trail_reviews BEGIN SELECT RAISE(ABORT,'trail reviews are immutable'); END;
CREATE TRIGGER IF NOT EXISTS atr_no_delete BEFORE DELETE ON audit_trail_reviews BEGIN SELECT RAISE(ABORT,'trail reviews are immutable'); END;
"""

TREASURY_SCHEMA = """
CREATE TABLE IF NOT EXISTS treasury_accounts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), bank_name TEXT, account_number TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('BANK','CASH')), status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CLOSED')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS cash_schedules(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK(kind IN ('PAYMENT','RECEIPT')), account_id TEXT NOT NULL REFERENCES accounts(id),
  contra_account_id TEXT NOT NULL REFERENCES accounts(id), counterparty TEXT, description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0), due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','EXECUTED','CANCELLED')),
  journal_id TEXT REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  approved_by TEXT, approved_at TEXT, executed_at TEXT);
CREATE TRIGGER IF NOT EXISTS cashsched_locked BEFORE UPDATE ON cash_schedules WHEN OLD.status IN ('EXECUTED','CANCELLED')
  BEGIN SELECT RAISE(ABORT,'cash schedule is locked once executed or cancelled'); END;
CREATE TRIGGER IF NOT EXISTS cashsched_no_delete BEFORE DELETE ON cash_schedules BEGIN SELECT RAISE(ABORT,'cash schedules cannot be deleted'); END;
"""


JOURNALWF_SCHEMA = """
CREATE TABLE IF NOT EXISTS journal_templates(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, description TEXT, lines_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,name));

CREATE TABLE IF NOT EXISTS journal_drafts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  date TEXT NOT NULL, description TEXT NOT NULL, lines_json TEXT NOT NULL, origin TEXT NOT NULL CHECK(origin IN ('MANUAL','TEMPLATE','RECURRING')),
  origin_ref TEXT, status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','REJECTED')),
  journal_id TEXT REFERENCES journals(id), reject_reason TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT);
CREATE TRIGGER IF NOT EXISTS jdraft_locked BEFORE UPDATE ON journal_drafts WHEN OLD.status IN ('APPROVED','REJECTED')
  BEGIN SELECT RAISE(ABORT,'journal draft is locked once decided'); END;
CREATE TRIGGER IF NOT EXISTS jdraft_no_delete BEFORE DELETE ON journal_drafts BEGIN SELECT RAISE(ABORT,'journal drafts cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS recurring_journals(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, description TEXT NOT NULL, lines_json TEXT NOT NULL, frequency TEXT NOT NULL CHECK(frequency IN ('WEEKLY','MONTHLY','QUARTERLY')),
  next_date TEXT NOT NULL, end_date TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,name));

CREATE TABLE IF NOT EXISTS scheduled_reversals(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  journal_id TEXT NOT NULL UNIQUE REFERENCES journals(id), kind TEXT NOT NULL CHECK(kind IN ('ACCRUAL','PREPAYMENT','GENERAL')),
  reverse_date TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','EXECUTED','CANCELLED')),
  reversal_journal_id TEXT REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, executed_at TEXT);
CREATE TRIGGER IF NOT EXISTS schedrev_locked BEFORE UPDATE ON scheduled_reversals WHEN OLD.status!='PENDING'
  BEGIN SELECT RAISE(ABORT,'scheduled reversal is locked once executed or cancelled'); END;
CREATE TRIGGER IF NOT EXISTS schedrev_no_delete BEFORE DELETE ON scheduled_reversals BEGIN SELECT RAISE(ABORT,'scheduled reversals cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS prepayment_schedules(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  journal_id TEXT NOT NULL REFERENCES journals(id), prepaid_account_id TEXT NOT NULL REFERENCES accounts(id),
  expense_account_id TEXT NOT NULL REFERENCES accounts(id), total_minor INTEGER NOT NULL CHECK(total_minor>0),
  periods_count INTEGER NOT NULL CHECK(periods_count>0), released_periods INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','COMPLETE')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS prepay_no_delete BEFORE DELETE ON prepayment_schedules BEGIN SELECT RAISE(ABORT,'prepayment schedules cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS prepayment_releases(id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES prepayment_schedules(id),
  seq INTEGER NOT NULL, amount_minor INTEGER NOT NULL, journal_id TEXT NOT NULL REFERENCES journals(id), date TEXT NOT NULL, UNIQUE(schedule_id,seq));
CREATE TRIGGER IF NOT EXISTS prelease_no_update BEFORE UPDATE ON prepayment_releases BEGIN SELECT RAISE(ABORT,'prepayment releases are immutable'); END;
CREATE TRIGGER IF NOT EXISTS prelease_no_delete BEFORE DELETE ON prepayment_releases BEGIN SELECT RAISE(ABORT,'prepayment releases are immutable'); END;

CREATE TABLE IF NOT EXISTS adjustments(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  journal_id TEXT NOT NULL UNIQUE REFERENCES journals(id), category TEXT NOT NULL CHECK(category IN ('ACCRUAL','PREPAYMENT','RECLASSIFICATION','ERROR_CORRECTION','OTHER')),
  reason TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS adj_no_update BEFORE UPDATE ON adjustments BEGIN SELECT RAISE(ABORT,'adjustments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS adj_no_delete BEFORE DELETE ON adjustments BEGIN SELECT RAISE(ABORT,'adjustments are immutable'); END;
"""

# ---- batch 16: AX011 suspense, AX018/019 period & multi-year comparison, AX025/026 anomaly detection,
# AX028 error correction, AX029 adjustment simulation, AX030 export -------------------------------------------
LEDGER_CONTROLS_SCHEMA = """
CREATE TABLE IF NOT EXISTS suspense_accounts(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL UNIQUE REFERENCES companies(id),
  account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS suspense_items(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  journal_id TEXT NOT NULL REFERENCES journals(id), suspense_side TEXT NOT NULL CHECK(suspense_side IN ('debit','credit')),
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0), description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLEARED')),
  cleared_journal_id TEXT REFERENCES journals(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, cleared_at TEXT);
CREATE TRIGGER IF NOT EXISTS susitem_locked BEFORE UPDATE ON suspense_items WHEN OLD.status!='OPEN'
  BEGIN SELECT RAISE(ABORT,'suspense item is locked once cleared'); END;
CREATE TRIGGER IF NOT EXISTS susitem_no_delete BEFORE DELETE ON suspense_items BEGIN SELECT RAISE(ABORT,'suspense items cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS fiscal_years(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, is_current INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,name), CHECK(start_date<=end_date));

CREATE TABLE IF NOT EXISTS journal_corrections(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  original_journal_id TEXT NOT NULL UNIQUE REFERENCES journals(id), reversal_journal_id TEXT NOT NULL REFERENCES journals(id),
  correction_journal_id TEXT NOT NULL REFERENCES journals(id), reason TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS jcorr_no_update BEFORE UPDATE ON journal_corrections BEGIN SELECT RAISE(ABORT,'journal corrections are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jcorr_no_delete BEFORE DELETE ON journal_corrections BEGIN SELECT RAISE(ABORT,'journal corrections are immutable'); END;

CREATE TABLE IF NOT EXISTS financial_data_exports(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, format TEXT NOT NULL CHECK(format IN ('json','csv')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS fdexp_no_update BEFORE UPDATE ON financial_data_exports BEGIN SELECT RAISE(ABORT,'export log is immutable'); END;
CREATE TRIGGER IF NOT EXISTS fdexp_no_delete BEFORE DELETE ON financial_data_exports BEGIN SELECT RAISE(ABORT,'export log is immutable'); END;
"""

# ---- batch 18: BM021 RFQ, BM022 supplier evaluation, PR011 emergency PO ratification,
# PR019 duplicate-PO detection, BM025 procurement exceptions log, SL012 credit-limit workflow ------------------
PROCUREMENT_SCHEMA = """
CREATE TABLE IF NOT EXISTS rfqs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  number TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','AWARDED','CANCELLED')),
  requisition_id TEXT REFERENCES trade_documents(id), valid_until TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(company_id,number));
CREATE TABLE IF NOT EXISTS rfq_lines(id TEXT PRIMARY KEY, rfq_id TEXT NOT NULL REFERENCES rfqs(id), line_no INTEGER NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>0), UNIQUE(rfq_id,line_no));
CREATE TRIGGER IF NOT EXISTS rfql_no_update BEFORE UPDATE ON rfq_lines BEGIN SELECT RAISE(ABORT,'RFQ lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS rfql_no_delete BEFORE DELETE ON rfq_lines BEGIN SELECT RAISE(ABORT,'RFQ lines are immutable'); END;

CREATE TABLE IF NOT EXISTS rfq_requests(id TEXT PRIMARY KEY, rfq_id TEXT NOT NULL REFERENCES rfqs(id),
  supplier_id TEXT NOT NULL REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SUBMITTED','AWARDED','REJECTED')),
  UNIQUE(rfq_id,supplier_id));

CREATE TABLE IF NOT EXISTS rfq_quotes(id TEXT PRIMARY KEY, rfq_id TEXT NOT NULL REFERENCES rfqs(id),
  supplier_id TEXT NOT NULL REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','AWARDED','REJECTED')),
  total_minor INTEGER NOT NULL CHECK(total_minor>=0), submitted_by TEXT NOT NULL, submitted_at TEXT NOT NULL, UNIQUE(rfq_id,supplier_id));
CREATE TABLE IF NOT EXISTS rfq_quote_lines(id TEXT PRIMARY KEY, quote_id TEXT NOT NULL REFERENCES rfq_quotes(id),
  product_id TEXT NOT NULL REFERENCES products(id), unit_minor INTEGER NOT NULL CHECK(unit_minor>=0));
CREATE TRIGGER IF NOT EXISTS rfqq_no_update BEFORE UPDATE ON rfq_quote_lines BEGIN SELECT RAISE(ABORT,'quote lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS rfqq_no_delete BEFORE DELETE ON rfq_quote_lines BEGIN SELECT RAISE(ABORT,'quote lines are immutable'); END;

CREATE TABLE IF NOT EXISTS supplier_evaluations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  supplier_id TEXT NOT NULL REFERENCES suppliers(id), price_score INTEGER NOT NULL CHECK(price_score BETWEEN 1 AND 5),
  quality_score INTEGER NOT NULL CHECK(quality_score BETWEEN 1 AND 5), delivery_score INTEGER NOT NULL CHECK(delivery_score BETWEEN 1 AND 5),
  service_score INTEGER NOT NULL CHECK(service_score BETWEEN 1 AND 5), total_bp INTEGER NOT NULL, notes TEXT,
  evaluated_by TEXT NOT NULL, evaluated_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS supeval_no_update BEFORE UPDATE ON supplier_evaluations BEGIN SELECT RAISE(ABORT,'supplier evaluations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS supeval_no_delete BEFORE DELETE ON supplier_evaluations BEGIN SELECT RAISE(ABORT,'supplier evaluations are immutable'); END;

CREATE TABLE IF NOT EXISTS procurement_exceptions(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL CHECK(code IN ('EMERGENCY_PO','DUPLICATE_PO')), po_id TEXT NOT NULL REFERENCES trade_documents(id), detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED')), resolution_note TEXT, resolved_by TEXT, resolved_at TEXT,
  created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS pexc_locked BEFORE UPDATE ON procurement_exceptions WHEN OLD.status!='OPEN'
  BEGIN SELECT RAISE(ABORT,'exception is already resolved'); END;
CREATE TRIGGER IF NOT EXISTS pexc_no_delete BEFORE DELETE ON procurement_exceptions BEGIN SELECT RAISE(ABORT,'exceptions cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS emergency_ratifications(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  po_id TEXT NOT NULL UNIQUE REFERENCES trade_documents(id), reason TEXT NOT NULL, ratified_by TEXT NOT NULL, ratified_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS eratify_no_update BEFORE UPDATE ON emergency_ratifications BEGIN SELECT RAISE(ABORT,'ratifications are immutable'); END;
CREATE TRIGGER IF NOT EXISTS eratify_no_delete BEFORE DELETE ON emergency_ratifications BEGIN SELECT RAISE(ABORT,'ratifications are immutable'); END;

CREATE TABLE IF NOT EXISTS credit_limit_requests(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  customer_id TEXT NOT NULL REFERENCES customers(id), current_limit_minor INTEGER NOT NULL, requested_limit_minor INTEGER NOT NULL CHECK(requested_limit_minor>=0),
  reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
  requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_reason TEXT);
CREATE TRIGGER IF NOT EXISTS clreq_locked BEFORE UPDATE ON credit_limit_requests WHEN OLD.status!='PENDING'
  BEGIN SELECT RAISE(ABORT,'credit limit request already decided'); END;
CREATE TRIGGER IF NOT EXISTS clreq_no_delete BEFORE DELETE ON credit_limit_requests BEGIN SELECT RAISE(ABORT,'credit limit requests cannot be deleted'); END;
"""

# ---- batch 19: AC001 opening balances, AX016/017 source-document resolution, AS003 review annotations,
# AX002 close checklist, EO001 company lifecycle, EO003 fiscal year-end rollover, SXSEC002 session
# revocation/refresh/device tracking, SXSEC015 login alerting, AC051 statement import, AC053 dispute/
# follow-up workflow, VB001 deterministic transaction history -------------------------------------------
BATCH19_SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT NOT NULL REFERENCES users(id),
  device TEXT, issued_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, revoked_by TEXT);
CREATE TRIGGER IF NOT EXISTS sess_no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'sessions cannot be deleted; revoke them'); END;

CREATE TABLE IF NOT EXISTS security_alerts(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('ACCOUNT_LOCKED','REPEATED_FAILURES')), detail TEXT NOT NULL, created_at TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0, acknowledged_by TEXT, acknowledged_at TEXT);
CREATE TRIGGER IF NOT EXISTS secalert_no_delete BEFORE DELETE ON security_alerts BEGIN SELECT RAISE(ABORT,'security alerts cannot be deleted'); END;

CREATE TABLE IF NOT EXISTS assessment_annotations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, attempt_id TEXT NOT NULL REFERENCES assessment_attempts(id),
  criterion_id TEXT, author_id TEXT NOT NULL, comment TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS asan_no_update BEFORE UPDATE ON assessment_annotations BEGIN SELECT RAISE(ABORT,'annotations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS asan_no_delete BEFORE DELETE ON assessment_annotations BEGIN SELECT RAISE(ABORT,'annotations are immutable'); END;

CREATE TABLE IF NOT EXISTS bank_disputes(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  reconciliation_id TEXT NOT NULL REFERENCES reconciliations(id), bank_line_id TEXT, ledger_line_id TEXT, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','FOLLOWED_UP','RESOLVED')), notes TEXT NOT NULL DEFAULT '',
  raised_by TEXT NOT NULL, raised_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT);
CREATE TRIGGER IF NOT EXISTS bdisp_locked BEFORE UPDATE ON bank_disputes WHEN OLD.status='RESOLVED'
  BEGIN SELECT RAISE(ABORT,'dispute is already resolved'); END;
CREATE TRIGGER IF NOT EXISTS bdisp_no_delete BEFORE DELETE ON bank_disputes BEGIN SELECT RAISE(ABORT,'disputes cannot be deleted'); END;
"""


BATCH24_SCHEMA = """
CREATE TABLE IF NOT EXISTS print_log(
  id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id), company_id TEXT,
  doc_type TEXT NOT NULL, subject TEXT, params TEXT NOT NULL, content_hash TEXT NOT NULL, verification TEXT NOT NULL,
  pages INTEGER NOT NULL, bytes INTEGER NOT NULL, printed_by TEXT NOT NULL REFERENCES users(id), printed_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS print_log_ix ON print_log(institution_id, doc_type, printed_at);
CREATE INDEX IF NOT EXISTS print_log_ver ON print_log(verification);
CREATE TRIGGER IF NOT EXISTS pl_no_update BEFORE UPDATE ON print_log BEGIN SELECT RAISE(ABORT,'print_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS pl_no_delete BEFORE DELETE ON print_log BEGIN SELECT RAISE(ABORT,'print_log is append-only'); END;
"""

BATCH25_SCHEMA = """
CREATE TABLE IF NOT EXISTS mfa_factors(user_id TEXT PRIMARY KEY REFERENCES users(id), institution_id TEXT, secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, confirmed_at TEXT, last_step INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS trusted_devices(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT NOT NULL REFERENCES users(id), device TEXT NOT NULL,
  trusted_at TEXT NOT NULL, revoked_at TEXT, UNIQUE(user_id,device));
CREATE TABLE IF NOT EXISTS sec_events(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT, kind TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(user_id,kind,detail));
CREATE TABLE IF NOT EXISTS sec_uploads(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT, filename TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('CLEAN','QUARANTINED','REJECTED')), reason TEXT, scanner TEXT, scanned_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS retention_rules(institution_id TEXT NOT NULL, subject TEXT NOT NULL, days INTEGER NOT NULL CHECK(days>0), updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL, PRIMARY KEY(institution_id,subject));
CREATE TABLE IF NOT EXISTS consents(id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT NOT NULL REFERENCES users(id), purpose TEXT NOT NULL,
  granted INTEGER NOT NULL, recorded_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS consents_no_update BEFORE UPDATE ON consents BEGIN SELECT RAISE(ABORT,'consents is append-only'); END;
CREATE TRIGGER IF NOT EXISTS consents_no_delete BEFORE DELETE ON consents BEGIN SELECT RAISE(ABORT,'consents is append-only'); END;
CREATE TABLE IF NOT EXISTS export_requests(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, requested_by TEXT NOT NULL, subject_user_id TEXT NOT NULL,
  reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('REQUESTED','APPROVED','REJECTED','FULFILLED')), decided_by TEXT, decided_at TEXT,
  fulfilled_at TEXT, export_sha256 TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backup_records(id TEXT PRIMARY KEY, created_by TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL,
  table_counts TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('VERIFIED','FAILED')), detail TEXT, created_at TEXT NOT NULL, last_verified_at TEXT);
CREATE TABLE IF NOT EXISTS secret_inventory(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, name TEXT NOT NULL, fingerprint TEXT NOT NULL, owner TEXT,
  rotate_every_days INTEGER NOT NULL CHECK(rotate_every_days>0), last_rotated_at TEXT NOT NULL, created_by TEXT NOT NULL, UNIQUE(institution_id,name));
"""

BATCH26_SCHEMA = """
CREATE TABLE IF NOT EXISTS role_overrides(institution_id TEXT NOT NULL, role TEXT NOT NULL, permission TEXT NOT NULL,
  effect TEXT NOT NULL CHECK(effect IN ('GRANT','DENY')), reason TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL,
  PRIMARY KEY(institution_id, role, permission));
CREATE TABLE IF NOT EXISTS role_override_log(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, role TEXT NOT NULL, permission TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('GRANT','DENY','CLEAR')), reason TEXT, actor_id TEXT NOT NULL, at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS role_override_log_no_update BEFORE UPDATE ON role_override_log BEGIN SELECT RAISE(ABORT,'role_override_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS role_override_log_no_delete BEFORE DELETE ON role_override_log BEGIN SELECT RAISE(ABORT,'role_override_log is append-only'); END;
CREATE TABLE IF NOT EXISTS accounting_errors(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, kind TEXT NOT NULL,
  journal_id TEXT, description TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>=0), affects_trial_balance INTEGER NOT NULL,
  discovered_on TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('OPEN','CORRECTED','WRITTEN_OFF')), correction_journal_id TEXT, resolution TEXT,
  logged_by TEXT NOT NULL, created_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT);
"""

BATCH27_SCHEMA = """
CREATE TABLE IF NOT EXISTS webhook_subscriptions(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL,
  description TEXT, secret TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('ACTIVE','PAUSED','DISABLED','DELETED')), disabled_reason TEXT,
  from_seq INTEGER NOT NULL, consecutive_dead INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS webhook_deliveries(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, subscription_id TEXT NOT NULL REFERENCES webhook_subscriptions(id),
  event_id TEXT NOT NULL, event_type TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','DELIVERED','DEAD')), attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL,
  last_status INTEGER, last_error TEXT, created_at TEXT NOT NULL, delivered_at TEXT, UNIQUE(subscription_id, event_id));
CREATE INDEX IF NOT EXISTS webhook_due ON webhook_deliveries(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS webhook_cursor(id INTEGER PRIMARY KEY CHECK(id=1), last_seq INTEGER NOT NULL);
INSERT OR IGNORE INTO webhook_cursor(id,last_seq) VALUES(1,0);
CREATE TABLE IF NOT EXISTS scenario_library(id TEXT PRIMARY KEY, key TEXT NOT NULL, version_no INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
  domain TEXT NOT NULL, difficulty TEXT NOT NULL, definition TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('DRAFT','PUBLISHED','RETIRED')),
  retired_reason TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT, UNIQUE(key, version_no));
CREATE TABLE IF NOT EXISTS scenario_library_imports(id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES scenario_library(id), institution_id TEXT NOT NULL,
  template_id TEXT NOT NULL, unmatched_competencies TEXT NOT NULL, imported_by TEXT NOT NULL, imported_at TEXT NOT NULL);
"""

BATCH28_SCHEMA = """
CREATE TABLE IF NOT EXISTS company_members(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id), department_id TEXT REFERENCES departments(id), title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('ACTIVE','REMOVED')), added_by TEXT NOT NULL, added_at TEXT NOT NULL, removed_at TEXT, UNIQUE(company_id,user_id));
CREATE INDEX IF NOT EXISTS company_members_user ON company_members(user_id, status);
CREATE TABLE IF NOT EXISTS dept_messages(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  thread_id TEXT NOT NULL, from_user TEXT NOT NULL, from_dept TEXT, to_dept TEXT, subject TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dept_messages_co ON dept_messages(company_id, to_dept);
CREATE TABLE IF NOT EXISTS dept_message_reads(message_id TEXT NOT NULL REFERENCES dept_messages(id), user_id TEXT NOT NULL, read_at TEXT NOT NULL, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS dept_requests(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', from_dept TEXT NOT NULL, to_dept TEXT NOT NULL, status TEXT NOT NULL,
  assignee TEXT, due_date TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT);
CREATE INDEX IF NOT EXISTS dept_requests_co ON dept_requests(company_id, status);
CREATE TABLE IF NOT EXISTS dept_request_events(id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES dept_requests(id), actor_id TEXT NOT NULL,
  from_status TEXT, to_status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_prompts(id TEXT PRIMARY KEY, institution_id TEXT, key TEXT NOT NULL, version_no INTEGER NOT NULL, body TEXT NOT NULL,
  variables TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('DRAFT','APPROVED','ACTIVE','RETIRED')), body_hash TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, UNIQUE(institution_id,key,version_no));
CREATE TABLE IF NOT EXISTS ai_actors(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, key TEXT NOT NULL, role_name TEXT NOT NULL, capabilities TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(institution_id,key));
CREATE TABLE IF NOT EXISTS ai_routes(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, task TEXT NOT NULL, models TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(institution_id,task));
CREATE TABLE IF NOT EXISTS ai_conversations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, user_id TEXT NOT NULL, company_id TEXT, actor_key TEXT NOT NULL,
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_turns(id TEXT PRIMARY KEY, seq INTEGER NOT NULL, conversation_id TEXT NOT NULL REFERENCES ai_conversations(id), institution_id TEXT NOT NULL,
  speaker TEXT NOT NULL, content TEXT NOT NULL, model TEXT, prompt_key TEXT, prompt_version INTEGER, flags TEXT NOT NULL DEFAULT '[]', tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0, cost_micro INTEGER NOT NULL DEFAULT 0, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_memory(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('ROLE','COMPANY')), subject_id TEXT NOT NULL,
  actor_key TEXT NOT NULL, fact TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_budgets(institution_id TEXT PRIMARY KEY, monthly_cap_micro INTEGER NOT NULL, alert_pct INTEGER NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_reviews(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, turn_id TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','REJECTED')), reviewer TEXT, note TEXT, created_at TEXT NOT NULL, decided_at TEXT);
CREATE TABLE IF NOT EXISTS ai_proposals(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, conversation_id TEXT, actor_key TEXT NOT NULL, action TEXT NOT NULL,
  payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PROPOSED','ACCEPTED','REJECTED')), decided_by TEXT, decided_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_eval_cases(id TEXT PRIMARY KEY, institution_id TEXT, name TEXT NOT NULL, actor_key TEXT NOT NULL, input TEXT NOT NULL, checks TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_eval_runs(id TEXT PRIMARY KEY, institution_id TEXT, prompt_key TEXT, provider TEXT NOT NULL, passed INTEGER NOT NULL, failed INTEGER NOT NULL,
  detail TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS import_jobs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL
  CHECK(status IN ('VALIDATED','COMMITTED','REJECTED')), total INTEGER NOT NULL, valid INTEGER NOT NULL, errors TEXT NOT NULL, rows TEXT NOT NULL, mapping TEXT NOT NULL,
  source_hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, committed_at TEXT);
"""

BATCH29_SCHEMA = """
CREATE TABLE IF NOT EXISTS email_settings(institution_id TEXT PRIMARY KEY, from_address TEXT NOT NULL, from_name TEXT, enabled INTEGER NOT NULL DEFAULT 1,
  hourly_cap INTEGER NOT NULL, allowed_domains TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS email_outbox(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, to_address TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  kind TEXT NOT NULL, ref TEXT, status TEXT NOT NULL CHECK(status IN ('QUEUED','SENT','FAILED','CANCELLED')), attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL, last_error TEXT, message_id TEXT NOT NULL, created_by TEXT, created_ts INTEGER NOT NULL, created_at TEXT NOT NULL, sent_at TEXT);
CREATE INDEX IF NOT EXISTS email_due ON email_outbox(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS email_suppressions(institution_id TEXT NOT NULL, address TEXT NOT NULL, reason TEXT NOT NULL, source TEXT NOT NULL, created_by TEXT,
  created_at TEXT NOT NULL, PRIMARY KEY(institution_id, address));
"""

BATCH30_SCHEMA = """
CREATE TABLE IF NOT EXISTS sim_worlds(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, name TEXT NOT NULL, seed INTEGER NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('CALM','NORMAL','HARSH')), sectors TEXT NOT NULL, month INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('ACTIVE','CLOSED')), stance TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sim_months(world_id TEXT NOT NULL REFERENCES sim_worlds(id), month INTEGER NOT NULL, core TEXT NOT NULL, player TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY(world_id, month));
CREATE TABLE IF NOT EXISTS sim_feed(id TEXT PRIMARY KEY, world_id TEXT NOT NULL REFERENCES sim_worlds(id), institution_id TEXT NOT NULL, month INTEGER NOT NULL,
  kind TEXT NOT NULL, headline TEXT NOT NULL, data TEXT NOT NULL, importance INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sim_feed_world ON sim_feed(world_id, month);
CREATE TABLE IF NOT EXISTS sim_crises(id TEXT PRIMARY KEY, world_id TEXT NOT NULL REFERENCES sim_worlds(id), institution_id TEXT NOT NULL, company_id TEXT NOT NULL,
  month INTEGER NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, options TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('OPEN','RESOLVED','EXPIRED')), expires_month INTEGER NOT NULL, choice TEXT, score INTEGER, rationale TEXT,
  responded_by TEXT, responded_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hint_uses(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, run_id TEXT NOT NULL, student_id TEXT NOT NULL, stage_id TEXT NOT NULL,
  tier INTEGER NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(run_id, stage_id, tier));
CREATE TABLE IF NOT EXISTS difficulty_profiles(institution_id TEXT NOT NULL, student_id TEXT NOT NULL, level TEXT NOT NULL CHECK(level IN ('EASY','MEDIUM','HARD')),
  set_by TEXT NOT NULL, reason TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(institution_id, student_id));
CREATE TABLE IF NOT EXISTS sis_records(institution_id TEXT NOT NULL, admission_no TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, programme_code TEXT, cohort TEXT,
  status TEXT NOT NULL CHECK(status IN ('ACTIVE','WITHDRAWN','GRADUATED','DEFERRED')), user_id TEXT, updated_at TEXT NOT NULL, PRIMARY KEY(institution_id, admission_no));
CREATE UNIQUE INDEX IF NOT EXISTS sis_user ON sis_records(institution_id, user_id) WHERE user_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sis_syncs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('VALIDATED','APPLIED')), total INTEGER NOT NULL,
  adds INTEGER NOT NULL, changes INTEGER NOT NULL, unchanged INTEGER NOT NULL, errors TEXT NOT NULL, rows TEXT NOT NULL, source_hash TEXT NOT NULL, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, applied_at TEXT);
CREATE TABLE IF NOT EXISTS stored_files(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, owner_id TEXT NOT NULL, company_id TEXT, name TEXT NOT NULL, content_type TEXT NOT NULL,
  size INTEGER NOT NULL, sha256 TEXT NOT NULL, backend TEXT NOT NULL, key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('ACTIVE','DELETED')), created_at TEXT NOT NULL, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS stored_files_inst ON stored_files(institution_id, status);
CREATE TABLE IF NOT EXISTS storage_quota(institution_id TEXT PRIMARY KEY, quota_bytes INTEGER NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS video_resources(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, unit_id TEXT, title TEXT NOT NULL, provider TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('RECORDED','LIVE')), url TEXT NOT NULL, embed_url TEXT, duration_s INTEGER, starts_at TEXT,
  status TEXT NOT NULL CHECK(status IN ('PUBLISHED','HIDDEN')), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS video_progress(video_id TEXT NOT NULL REFERENCES video_resources(id), student_id TEXT NOT NULL, institution_id TEXT NOT NULL,
  seconds INTEGER NOT NULL, completed INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(video_id, student_id));
CREATE TABLE IF NOT EXISTS library_items(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, title TEXT NOT NULL, authors TEXT, kind TEXT NOT NULL, isbn TEXT, url TEXT,
  publisher TEXT, year INTEGER, tags TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('ACTIVE','RETIRED')), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reading_list(institution_id TEXT NOT NULL, unit_id TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES library_items(id), required INTEGER NOT NULL,
  PRIMARY KEY(unit_id, item_id));
CREATE TABLE IF NOT EXISTS library_shelf(student_id TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES library_items(id), institution_id TEXT NOT NULL, note TEXT,
  created_at TEXT NOT NULL, PRIMARY KEY(student_id, item_id));
"""

BATCH31_SCHEMA = """
CREATE TABLE IF NOT EXISTS assist_outputs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, kind TEXT NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL,
  requested_by TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PROPOSED','ACCEPTED','REJECTED')), decided_by TEXT, decided_at TEXT, note TEXT,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS assist_outputs_inst ON assist_outputs(institution_id, kind, status);
CREATE TABLE IF NOT EXISTS negotiations(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, student_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('SUPPLIER','CUSTOMER')), item TEXT NOT NULL, quantity INTEGER NOT NULL, list_minor INTEGER NOT NULL, seed INTEGER NOT NULL,
  opening_minor INTEGER NOT NULL, limit_minor INTEGER NOT NULL, current_minor INTEGER NOT NULL, patience INTEGER NOT NULL, rounds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('OPEN','DEAL','WALKED_AWAY','ABANDONED')), deal_minor INTEGER, score INTEGER, created_at TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS negotiation_rounds(id TEXT PRIMARY KEY, negotiation_id TEXT NOT NULL REFERENCES negotiations(id), round_no INTEGER NOT NULL,
  student_minor INTEGER NOT NULL, reply TEXT NOT NULL, counter_minor INTEGER, outcome TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(negotiation_id, round_no));
CREATE TRIGGER IF NOT EXISTS neg_rounds_no_update BEFORE UPDATE ON negotiation_rounds BEGIN SELECT RAISE(ABORT,'negotiation_rounds is append-only'); END;
CREATE TRIGGER IF NOT EXISTS neg_rounds_no_delete BEFORE DELETE ON negotiation_rounds BEGIN SELECT RAISE(ABORT,'negotiation_rounds is append-only'); END;
CREATE TABLE IF NOT EXISTS lms_links(institution_id TEXT NOT NULL, unit_id TEXT NOT NULL REFERENCES units(id), lms_course_id TEXT NOT NULL, lms_name TEXT NOT NULL,
  linked_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(institution_id, unit_id), UNIQUE(institution_id, lms_course_id));
"""

# ---- batch 41: forgot-password (SXSEC003). Only the SHA-256 of a reset token is stored; a token works once, for 30 minutes.
BATCH41_SCHEMA = """
CREATE TABLE IF NOT EXISTS password_resets(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), institution_id TEXT, token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, superseded_at TEXT);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id, created_at);
CREATE TRIGGER IF NOT EXISTS pwreset_no_delete BEFORE DELETE ON password_resets BEGIN SELECT RAISE(ABORT,'password resets cannot be deleted'); END;
"""


BATCH48_SCHEMA = """
CREATE TABLE IF NOT EXISTS persona_sessions(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, student_id TEXT NOT NULL, persona_key_code TEXT NOT NULL,
  seed INTEGER NOT NULL, assessed INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL CHECK(status IN ('OPEN','RESOLVED','WALKED_OUT','UNRESOLVED','ABANDONED')),
  mood INTEGER NOT NULL, turns INTEGER NOT NULL, flags TEXT NOT NULL, score INTEGER, created_at TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS persona_turns(id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES persona_sessions(id), turn_no INTEGER NOT NULL, speaker TEXT NOT NULL,
  text TEXT NOT NULL, intents TEXT NOT NULL, mood_after INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(session_id, turn_no));
CREATE TRIGGER IF NOT EXISTS persona_turns_no_update BEFORE UPDATE ON persona_turns BEGIN SELECT RAISE(ABORT,'persona_turns is append-only'); END;
CREATE TRIGGER IF NOT EXISTS persona_turns_no_delete BEFORE DELETE ON persona_turns BEGIN SELECT RAISE(ABORT,'persona_turns is append-only'); END;
"""

BATCH49_SCHEMA = """
CREATE TABLE IF NOT EXISTS erasure_requests(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, subject_user_id TEXT NOT NULL, requested_by TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('REQUESTED','APPROVED','REJECTED','COMPLETED')), decided_by TEXT, decided_at TEXT, decision_reason TEXT,
  executed_by TEXT, executed_at TEXT, report TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS erasure_subject ON erasure_requests(institution_id, subject_user_id);
CREATE TABLE IF NOT EXISTS feedback_releases(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, attempt_id TEXT NOT NULL UNIQUE, drafted_text TEXT NOT NULL, final_text TEXT NOT NULL,
  edited INTEGER NOT NULL, released_by TEXT NOT NULL, student_id TEXT NOT NULL, released_at TEXT NOT NULL, read_at TEXT);
CREATE TABLE IF NOT EXISTS negotiation_terms(negotiation_id TEXT PRIMARY KEY REFERENCES negotiations(id), standard_days INTEGER NOT NULL, volume_tiers TEXT NOT NULL,
  agreed_days INTEGER, agreed_quantity INTEGER, agreed_volume_bp INTEGER);
CREATE TABLE IF NOT EXISTS negotiation_round_terms(negotiation_id TEXT NOT NULL REFERENCES negotiations(id), round_no INTEGER NOT NULL, payment_days INTEGER NOT NULL,
  quantity INTEGER NOT NULL, volume_bp INTEGER NOT NULL, effective_minor INTEGER NOT NULL, PRIMARY KEY(negotiation_id, round_no));
CREATE TABLE IF NOT EXISTS persona_endorsements(session_id TEXT PRIMARY KEY REFERENCES persona_sessions(id), institution_id TEXT NOT NULL, competency_id TEXT NOT NULL,
  assessor_note TEXT NOT NULL, endorsed_by TEXT NOT NULL, endorsed_at TEXT NOT NULL, evidence_id TEXT, promoted_at TEXT);
"""

BATCH50_SCHEMA = """
CREATE TABLE IF NOT EXISTS live_attendance(video_id TEXT NOT NULL REFERENCES video_resources(id), student_id TEXT NOT NULL, institution_id TEXT NOT NULL, first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL, minutes INTEGER NOT NULL, present INTEGER NOT NULL, source TEXT NOT NULL CHECK(source IN ('SELF','STAFF')), marked_by TEXT, note TEXT,
  updated_at TEXT NOT NULL, PRIMARY KEY(video_id, student_id));
CREATE TABLE IF NOT EXISTS library_copies(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES library_items(id), copy_no TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('AVAILABLE','ON_LOAN','WITHDRAWN')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(item_id, copy_no));
CREATE TABLE IF NOT EXISTS library_loans(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, copy_id TEXT NOT NULL REFERENCES library_copies(id), item_id TEXT NOT NULL,
  student_id TEXT NOT NULL, loaned_at TEXT NOT NULL, due_at TEXT NOT NULL, returned_at TEXT, renewals INTEGER NOT NULL DEFAULT 0, loaned_by TEXT NOT NULL, returned_by TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS loan_open_copy ON library_loans(copy_id) WHERE returned_at IS NULL;
CREATE INDEX IF NOT EXISTS loan_student ON library_loans(institution_id, student_id, returned_at);
CREATE TABLE IF NOT EXISTS library_holds(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES library_items(id), student_id TEXT NOT NULL,
  placed_at TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('WAITING','READY','FULFILLED','CANCELLED')), updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS hold_open ON library_holds(item_id, student_id) WHERE status IN ('WAITING','READY');
CREATE TABLE IF NOT EXISTS sis_schedule(institution_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, absent_policy TEXT NOT NULL CHECK(absent_policy IN ('REPORT','WITHDRAW')),
  enabled_by TEXT NOT NULL, last_run_at TEXT, last_hash TEXT, last_status TEXT, last_detail TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lms_grades(institution_id TEXT NOT NULL, unit_id TEXT NOT NULL, student_id TEXT NOT NULL, lms_percent REAL NOT NULL, source_hash TEXT NOT NULL,
  imported_by TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY(unit_id, student_id));
"""

BUDGET_NEG_TRIGGERS = """
CREATE TRIGGER IF NOT EXISTS bl_neg_ins BEFORE INSERT ON budget_lines WHEN NEW.amount_minor<0 AND (SELECT type FROM budgets WHERE id=NEW.budget_id)<>'CASH'
  BEGIN SELECT RAISE(ABORT,'only a cash budget may plan a fall (negative amount)'); END;
CREATE TRIGGER IF NOT EXISTS bl_neg_upd BEFORE UPDATE ON budget_lines WHEN NEW.amount_minor<0 AND (SELECT type FROM budgets WHERE id=NEW.budget_id)<>'CASH'
  BEGIN SELECT RAISE(ABORT,'only a cash budget may plan a fall (negative amount)'); END;
"""

# ---- batch 45: period lock stage, statement-review sign-off. (AI answer flags reuse ai_reviews; see Database._migrate45.)
BATCH45_SCHEMA = """
CREATE TABLE IF NOT EXISTS period_locks(period_id TEXT PRIMARY KEY REFERENCES periods(id), institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  locked_by TEXT NOT NULL, locked_at TEXT NOT NULL, reason TEXT);
CREATE TABLE IF NOT EXISTS period_lock_log(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, period_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('LOCK','UNLOCK')), by_user TEXT NOT NULL, reason TEXT, at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS period_lock_log_no_update BEFORE UPDATE ON period_lock_log BEGIN SELECT RAISE(ABORT,'period_lock_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS period_lock_log_no_delete BEFORE DELETE ON period_lock_log BEGIN SELECT RAISE(ABORT,'period_lock_log is append-only'); END;
CREATE TABLE IF NOT EXISTS statement_signoffs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL REFERENCES companies(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('APPROVED','CHANGES_REQUESTED')), note TEXT,
  checks TEXT NOT NULL, all_ok INTEGER NOT NULL, reviewer_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS statement_signoffs_co ON statement_signoffs(company_id, to_date);
CREATE TRIGGER IF NOT EXISTS statement_signoffs_no_update BEFORE UPDATE ON statement_signoffs BEGIN SELECT RAISE(ABORT,'sign-offs are immutable'); END;
CREATE TRIGGER IF NOT EXISTS statement_signoffs_no_delete BEFORE DELETE ON statement_signoffs BEGIN SELECT RAISE(ABORT,'sign-offs cannot be deleted'); END;
"""


NO_ID_TABLES = {
    "oidc_states",
    "external_identities",
    "lti_nonces",
}  # keyed by their own columns
BATCH52_SCHEMA = """
CREATE TABLE IF NOT EXISTS connector_settings(institution_id TEXT NOT NULL, kind TEXT NOT NULL, config TEXT NOT NULL, secrets TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY(institution_id, kind));
CREATE TABLE IF NOT EXISTS model_calls(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, user_id TEXT, task TEXT NOT NULL, model TEXT NOT NULL, tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0, cost_micro INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL, error TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oidc_states(state TEXT PRIMARY KEY, institution_id TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'LOGIN',
  user_id TEXT, created_at TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS external_identities(issuer TEXT NOT NULL, subject TEXT NOT NULL, institution_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), email TEXT,
  created_at TEXT NOT NULL, last_login TEXT, PRIMARY KEY(issuer, subject));
CREATE INDEX IF NOT EXISTS ext_ident_user ON external_identities(user_id);
CREATE TABLE IF NOT EXISTS lti_launches(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, user_id TEXT NOT NULL, lms_user TEXT NOT NULL, context_id TEXT, resource_link_id TEXT,
  lineitem_url TEXT, lineitems_url TEXT, ags_scopes TEXT, unit_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lti_nonces(nonce TEXT PRIMARY KEY, institution_id TEXT NOT NULL, state TEXT, created_at TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS lti_passbacks(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, launch_id TEXT NOT NULL REFERENCES lti_launches(id), student_id TEXT NOT NULL,
  score REAL NOT NULL, max_score REAL NOT NULL, status TEXT NOT NULL CHECK(status IN ('SENT','FAILED')), error TEXT, sent_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payment_requests(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, company_id TEXT NOT NULL, invoice_id TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  currency TEXT NOT NULL, phone TEXT NOT NULL, provider TEXT NOT NULL, checkout_id TEXT, idempotency_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PENDING','SUCCESS','FAILED','CANCELLED','TIMEOUT')),
  result_code TEXT, result_desc TEXT, provider_receipt TEXT, receipt_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(institution_id, idempotency_key));
CREATE INDEX IF NOT EXISTS pay_checkout ON payment_requests(checkout_id);
CREATE TABLE IF NOT EXISTS payment_events(id TEXT PRIMARY KEY, request_id TEXT, institution_id TEXT, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oneroster_runs(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, fetched INTEGER NOT NULL, applied INTEGER NOT NULL, errors TEXT NOT NULL, status TEXT NOT NULL, run_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attendance_imports(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, video_id TEXT NOT NULL, source TEXT NOT NULL, rows INTEGER NOT NULL, matched INTEGER NOT NULL,
  unmatched TEXT NOT NULL, imported_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS library_fine_policy(institution_id TEXT PRIMARY KEY, per_day_minor INTEGER NOT NULL, cap_minor INTEGER NOT NULL, grace_days INTEGER NOT NULL, block_at_minor INTEGER NOT NULL,
  currency TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS library_fines(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, loan_id TEXT NOT NULL UNIQUE, student_id TEXT NOT NULL, item_id TEXT NOT NULL, days_late INTEGER NOT NULL,
  amount_minor INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('OPEN','PAID','WAIVED')), assessed_at TEXT NOT NULL, settled_at TEXT, settled_by TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS curriculum_references(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, mapping_id TEXT NOT NULL, reference_code TEXT NOT NULL, document_title TEXT NOT NULL,
  source_url TEXT NOT NULL, edition TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PROPOSED','VERIFIED','REJECTED','RETIRED')), proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL,
  verified_by TEXT, verified_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS portal_rubric_maps(id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, competency_id TEXT NOT NULL, criterion_id TEXT NOT NULL, portal_criterion_id TEXT NOT NULL,
  max_points INTEGER NOT NULL CHECK(max_points>0), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(institution_id, competency_id, criterion_id));
"""


class Database:
    """SQLite. With VBL_DB_SEALED=1 (batch 52, SXSEC008) the working copy lives in memory and the only file on disk is `<path>.sealed`: the whole database,
    encrypted with the data key, rewritten atomically every VBL_DB_SEAL_INTERVAL seconds (default 15) when something changed, and on exit. The cost is
    honest: a crash can lose up to one interval of writes, and the database must fit in memory."""

    def __init__(self, path=":memory:", sealed=None):
        sealed = (os.environ.get("VBL_DB_SEALED") == "1") if sealed is None else sealed
        self.sealed_path = (path + ".sealed") if sealed and path != ":memory:" else None
        self._saved_changes, self.last_sealed_at, self.last_sealed_bytes, self._stop = (
            -1,
            None,
            0,
            threading.Event(),
        )
        self.conn = sqlite3.connect(
            ":memory:" if self.sealed_path else path,
            check_same_thread=False,
            isolation_level=None,
        )
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.lock = threading.RLock()
        self._depth = 0
        if self.sealed_path:
            self._open_sealed()
        self.conn.executescript(SCHEMA)
        self.conn.executescript(ACCOUNTING_SCHEMA)
        self.conn.executescript(SUBLEDGER_SCHEMA)
        self.conn.executescript(TRADE_SCHEMA)
        self.conn.executescript(PAYROLL_SCHEMA)
        self.conn.executescript(ASSET_SCHEMA)
        self.conn.executescript(BUDGET_SCHEMA)
        self.conn.executescript(CLOSING_SCHEMA)
        self.conn.executescript(TAX_SCHEMA)
        self.conn.executescript(MGMT_SCHEMA)
        self.conn.executescript(ASSURANCE_SCHEMA)
        self.conn.executescript(TREASURY_SCHEMA)
        self.conn.executescript(JOURNALWF_SCHEMA)
        self.conn.executescript(LEDGER_CONTROLS_SCHEMA)
        self.conn.executescript(PROCUREMENT_SCHEMA)
        self.conn.executescript(BATCH19_SCHEMA)
        self.conn.executescript(INTEGRATION_SCHEMA)
        self.conn.executescript(BATCH20_SCHEMA)
        self.conn.executescript(BATCH21_SCHEMA)
        self.conn.executescript(BATCH22_SCHEMA)
        self.conn.executescript(BATCH23_SCHEMA)
        self.conn.executescript(BATCH24_SCHEMA)
        self.conn.executescript(BATCH25_SCHEMA)
        self.conn.executescript(BATCH26_SCHEMA)
        self.conn.executescript(BATCH27_SCHEMA)
        self.conn.executescript(BATCH28_SCHEMA)
        self.conn.executescript(BATCH29_SCHEMA)
        self.conn.executescript(BATCH30_SCHEMA)
        self.conn.executescript(BATCH31_SCHEMA)
        self.conn.executescript(BATCH41_SCHEMA)
        self.conn.executescript(BATCH45_SCHEMA)
        self.conn.executescript(BATCH48_SCHEMA)
        self.conn.executescript(BATCH49_SCHEMA)
        self.conn.executescript(BATCH50_SCHEMA)
        self.conn.executescript(BATCH52_SCHEMA)
        self._migrate45()
        self._migrate48()
        self._migrate49()
        self._migrate50()

        if not self.one("SELECT version FROM schema_meta"):
            self.conn.execute(
                "INSERT INTO schema_meta(version) VALUES (?)", (SCHEMA_VERSION,)
            )
        if self.sealed_path:
            self.sealed_save(force=True)
            threading.Thread(
                target=self._sealer, daemon=True, name="vbl-db-sealer"
            ).start()
            atexit.register(self._seal_at_exit)

    # ---- batch 52 (SXSEC008): the sealed database file -----------------------------------------------------------------
    def _open_sealed(self):
        from . import crypto

        if crypto.plaintext_mode():
            raise RuntimeError(
                "VBL_DB_SEALED=1 needs the 'cryptography' package and a data key; it would otherwise write the database in the clear"
            )
        if not hasattr(self.conn, "deserialize"):
            raise RuntimeError(
                "VBL_DB_SEALED=1 needs Python 3.11 or newer (sqlite3 serialize/deserialize)"
            )
        crypto.seal_bytes(b"probe")  # fails early when no key is configured
        if os.path.exists(self.sealed_path):
            with open(self.sealed_path, "rb") as f:
                raw = f.read()
            if not crypto.is_sealed_bytes(raw):
                raise RuntimeError(
                    self.sealed_path + " is not a sealed database; refusing to open it"
                )
            self.conn.deserialize(crypto.unseal_bytes(raw))

    def sealed_save(self, force=False):
        if not self.sealed_path:
            return False
        from . import crypto

        with self.lock:
            if self._depth:  # never snapshot in the middle of a transaction
                return False
            ch = self.conn.total_changes
            if not force and ch == self._saved_changes:
                return False
            blob = crypto.seal_bytes(self.conn.serialize())
            tmp = self.sealed_path + ".tmp"
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(blob)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.sealed_path)
            self._saved_changes, self.last_sealed_at, self.last_sealed_bytes = (
                ch,
                now(),
                len(blob),
            )
        return True

    def _seal_at_exit(self):
        try:
            self.sealed_save(force=True)
        except (
            OSError
        ):  # the directory is gone (a test, a removed volume): nothing to protect
            pass

    def close(self):
        """Final sealed save, then stop the background sealer. Safe to call twice."""
        self._stop.set()
        if self.sealed_path:
            self._seal_at_exit()
            atexit.unregister(self._seal_at_exit)

    def _sealer(self):
        interval = max(1.0, float(os.environ.get("VBL_DB_SEAL_INTERVAL", "15")))
        while not self._stop.wait(interval):
            try:
                self.sealed_save()
            except Exception:  # noqa: BLE001 - keep trying; status shows the last good save
                pass

    def sealed_status(self):
        return {
            "sealed": bool(self.sealed_path),
            "file": self.sealed_path,
            "last_sealed_at": self.last_sealed_at,
            "bytes": self.last_sealed_bytes,
            "unsaved_changes": bool(self.sealed_path)
            and self.conn.total_changes != self._saved_changes,
            "max_loss_seconds": float(os.environ.get("VBL_DB_SEAL_INTERVAL", "15"))
            if self.sealed_path
            else 0,
        }

    def _migrate45(self):
        """Adds the columns that let a person flag an AI answer into the existing review queue (idempotent; no CHECK is touched)."""
        cols = {
            r[1] for r in self.conn.execute("PRAGMA table_info(ai_reviews)").fetchall()
        }
        if "source" not in cols:
            self.conn.execute(
                "ALTER TABLE ai_reviews ADD COLUMN source TEXT NOT NULL DEFAULT 'AUTO'"
            )
        if "flagged_by" not in cols:
            self.conn.execute("ALTER TABLE ai_reviews ADD COLUMN flagged_by TEXT")

    def _migrate48(self):
        """Batch 48: a cash budget plans the movement in cash, which can be a fall. Older files carry CHECK(amount_minor>=0) on budget_lines; SQLite cannot drop
        a CHECK, so the table is rebuilt once (rows, ids and the lock triggers kept). The rule moves to two triggers: only a CASH budget may hold a negative line."""
        row = self.conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='budget_lines'"
        ).fetchone()
        if not row or "amount_minor>=0" not in row[0].replace(" ", ""):
            return
        trig = [
            r[0]
            for r in self.conn.execute(
                "SELECT sql FROM sqlite_master WHERE type='trigger' AND tbl_name='budget_lines'"
            ).fetchall()
        ]
        names = [
            r[0]
            for r in self.conn.execute(
                "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='budget_lines'"
            ).fetchall()
        ]
        self.conn.execute("PRAGMA foreign_keys=OFF")
        try:
            for n in names:
                self.conn.execute(f"DROP TRIGGER IF EXISTS {n}")
            self.conn.execute("ALTER TABLE budget_lines RENAME TO budget_lines_old48")
            self.conn.execute(
                "CREATE TABLE budget_lines(id TEXT PRIMARY KEY, budget_id TEXT NOT NULL REFERENCES budgets(id), account_id TEXT NOT NULL REFERENCES accounts(id),"
                " amount_minor INTEGER NOT NULL, UNIQUE(budget_id,account_id))"
            )
            self.conn.execute(
                "INSERT INTO budget_lines(id,budget_id,account_id,amount_minor) SELECT id,budget_id,account_id,amount_minor FROM budget_lines_old48"
            )
            self.conn.execute("DROP TABLE budget_lines_old48")
            for sql in trig:
                self.conn.execute(sql)
            self.conn.executescript(BUDGET_NEG_TRIGGERS)
        finally:
            self.conn.execute("PRAGMA foreign_keys=ON")

    def _migrate49(self):
        """Batch 49 (IN011): an employee gets a number that is unique within the company, so a roster can be exported, edited and imported back as an update.
        Older files gain the column and every existing employee is numbered E0001... in creation order; new rows are numbered by a trigger."""
        cols = [
            r[1] for r in self.conn.execute("PRAGMA table_info(employees)").fetchall()
        ]
        if "employee_no" not in cols:
            self.conn.execute("ALTER TABLE employees ADD COLUMN employee_no TEXT")
        self.conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS emp_no_unique ON employees(company_id, employee_no)"
        )
        self.conn.execute(
            "CREATE TRIGGER IF NOT EXISTS emp_no_auto AFTER INSERT ON employees WHEN NEW.employee_no IS NULL BEGIN UPDATE employees SET employee_no="
            "'E'||printf('%04d',(SELECT COALESCE(MAX(CAST(SUBSTR(employee_no,2) AS INTEGER)),0)+1 FROM employees WHERE company_id=NEW.company_id AND employee_no GLOB 'E[0-9]*')) "
            "WHERE id=NEW.id; END"
        )
        for r in self.conn.execute(
            "SELECT id,company_id FROM employees WHERE employee_no IS NULL ORDER BY rowid"
        ).fetchall():
            n = self.conn.execute(
                "SELECT COALESCE(MAX(CAST(SUBSTR(employee_no,2) AS INTEGER)),0)+1 FROM employees WHERE company_id=? AND employee_no GLOB 'E[0-9]*'",
                (r[1],),
            ).fetchone()[0]
            self.conn.execute(
                "UPDATE employees SET employee_no=? WHERE id=?", (f"E{n:04d}", r[0])
            )

    def _migrate50(self):
        """Batch 50 (SXSEC008): a backup can be stored encrypted; older files gain the flag (existing rows are plain copies)."""
        cols = {
            r[1]
            for r in self.conn.execute("PRAGMA table_info(backup_records)").fetchall()
        }
        if "encrypted" not in cols:
            self.conn.execute(
                "ALTER TABLE backup_records ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0"
            )

    @contextlib.contextmanager
    def tx(self):
        """Nestable transaction: outermost block commits, any exception rolls everything back."""
        with self.lock:
            if self._depth == 0:
                self.conn.execute("BEGIN")
            self._depth += 1
            try:
                yield self
            except BaseException:
                self._depth -= 1
                if self._depth == 0:
                    self.conn.execute("ROLLBACK")
                raise
            else:
                self._depth -= 1
                if self._depth == 0:
                    self.conn.execute("COMMIT")

    def run(self, sql, args=()):
        with self.lock:
            return self.conn.execute(sql, args)

    def one(self, sql, args=()):
        with self.lock:
            r = self.conn.execute(sql, args).fetchone()
            return dict(r) if r else None

    def all(self, sql, args=()):
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def insert(self, table, **vals):
        if table not in NO_ID_TABLES:
            vals.setdefault("id", new_id())
        cols = ",".join(vals)
        self.run(
            f"INSERT INTO {table}({cols}) VALUES ({','.join('?' * len(vals))})",
            tuple(vals.values()),
        )
        return vals.get("id")
