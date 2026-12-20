"""Migration 16 for the ADM tables (unwired - see ../README.md)."""
from silas.core.db import Migration

ADM_CODES = [f"ADM{n:03d}" for n in range(1, 31)]

M16_ADM = Migration(16, "adm_administration", ADM_CODES, [
    """CREATE TABLE adm_moderation(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, conversation_id TEXT NOT NULL, message_id TEXT, reporter_id TEXT, subject_user_id TEXT, reason TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'other', status TEXT NOT NULL DEFAULT 'open', action TEXT, decided_by TEXT, decided_at REAL, note TEXT, created_at REAL NOT NULL)""",
    "CREATE INDEX ix_adm_mod ON adm_moderation(tenant_id, status, created_at)",
    "CREATE TABLE adm_conversation_views(id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, conversation_id TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL, created_at REAL NOT NULL)",
    "CREATE TABLE adm_feedback_review(feedback_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'reviewed', note TEXT, reviewed_by TEXT, reviewed_at REAL NOT NULL)",
    "CREATE TABLE adm_prompts(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, key TEXT NOT NULL, description TEXT, current_version INTEGER, created_by TEXT, created_at REAL NOT NULL)",
    "CREATE UNIQUE INDEX ux_adm_prompt ON adm_prompts(tenant_id, key)",
    """CREATE TABLE adm_prompt_versions(id TEXT PRIMARY KEY, prompt_id TEXT NOT NULL, tenant_id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, variables TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'draft', change_note TEXT, created_by TEXT, approved_by TEXT, approved_at REAL, created_at REAL NOT NULL)""",
    "CREATE UNIQUE INDEX ux_adm_promptver ON adm_prompt_versions(prompt_id, version)",
    "CREATE TABLE adm_eval_suites(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, task TEXT NOT NULL DEFAULT 'chat', cases TEXT NOT NULL DEFAULT '[]', created_by TEXT, created_at REAL NOT NULL)",
    "CREATE UNIQUE INDEX ux_adm_suite ON adm_eval_suites(tenant_id, name)",
    """CREATE TABLE adm_eval_runs(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, suite TEXT NOT NULL, model_id TEXT NOT NULL, model_name TEXT, score REAL NOT NULL, passed INTEGER NOT NULL, total INTEGER NOT NULL,
        avg_ms REAL, tokens INTEGER, results TEXT NOT NULL DEFAULT '[]', ran_by TEXT, ran_at REAL NOT NULL)""",
    "CREATE INDEX ix_adm_evalrun ON adm_eval_runs(tenant_id, suite, ran_at)",
    "CREATE TABLE adm_feature_log(id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, feature TEXT NOT NULL, action TEXT NOT NULL, rollout REAL, reason TEXT, actor TEXT, created_at REAL NOT NULL)",
    "CREATE INDEX ix_adm_flog ON adm_feature_log(tenant_id, feature, created_at)",
    """CREATE TABLE adm_maintenance(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, starts_at REAL NOT NULL, ends_at REAL NOT NULL, mode TEXT NOT NULL DEFAULT 'notice',
        status TEXT NOT NULL DEFAULT 'scheduled', created_by TEXT, created_at REAL NOT NULL, cancelled_by TEXT)""",
    "CREATE INDEX ix_adm_maint ON adm_maintenance(tenant_id, status, starts_at)",
    "CREATE TABLE adm_reports(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, kind TEXT NOT NULL, period_start REAL, period_end REAL, content TEXT NOT NULL, created_by TEXT, created_at REAL NOT NULL)",
    "CREATE TABLE adm_config_exports(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, created_by TEXT, checksum TEXT NOT NULL, sections TEXT NOT NULL, size INTEGER NOT NULL, created_at REAL NOT NULL)",
    "CREATE TABLE adm_user_notes(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, note TEXT NOT NULL, author TEXT NOT NULL, created_at REAL NOT NULL)",
], ["DROP TABLE adm_user_notes", "DROP TABLE adm_config_exports", "DROP TABLE adm_reports", "DROP TABLE adm_maintenance", "DROP TABLE adm_feature_log", "DROP TABLE adm_eval_runs", "DROP TABLE adm_eval_suites",
    "DROP TABLE adm_prompt_versions", "DROP TABLE adm_prompts", "DROP TABLE adm_feedback_review", "DROP TABLE adm_conversation_views", "DROP TABLE adm_moderation"])
