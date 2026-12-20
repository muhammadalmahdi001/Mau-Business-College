# ADM (administration) - written, NOT wired, NEVER RUN. Test before anything else.

Files: dashboards.py (ADM001, 012-017), users.py (003-005), aimodels.py (006-008), modules.py (009-011), content.py (018-021, 023), evaluation.py (022), common.py, schema_adm.py (migration 16 + ALL tables).
Not written yet: operations (024 logs, 025 backups, 026 maintenance, 029 config export), registers (027, 028), reports (030), install, routes, tests, register entries.

## To start (in this order)
1. Copy the .py files (not schema_adm.py) into `silas/adm/` (they use `..` relative imports, so they cannot be imported from this folder). Add `silas/adm/__init__.py`.
2. Append `M16_ADM` from schema_adm.py to `silas/core/schema7.py`, import it in `core/schema.py` and add it to ALL_MIGRATIONS. Update the hard-coded migration lists in tests/test_core_platform.py and tests/test_traceability.py.
3. Add permissions `adm.use` (staff, registrar, admin), `adm.moderate` (registrar, admin), `adm.admin` (admin) to `core/security.py`.
4. Write an `adm/install.py` that builds `app.adm` (attributes the code already expects: `app.adm.modules`, `app.adm.maintenance`), then `api/routes_adm.py`, and register both like SEC/INTG.
5. Write tests for every class, run each file alone (`python -m unittest tests.<name>`).

## Guesses that WILL be wrong somewhere - verify each against the real code
- column names assumed: documents.approval_state / updated_at, chunks.active, message_feedback (rating, tags, comment, message_id), messages.model / superseded / seq, jobs.run_at / kind / status,
  scheduled_tasks (enabled, last_run, last_status, next_run), health_checks.service, exceptions.status, ai_sessions.expires_at, conversations.user_id
- method names assumed: app.health.uptime_ratio, app.features.known()/is_enabled()/set(feature, bool, tenant_id=, rollout=, actor=), app.features.prereq, model_registry.breaker/invalidate/capability_matrix/
  versions/discover/configure_provider/update_model/set_enabled, model_keys.store(..., created_by=, expires_at=)/revoke/expiring(within_s=), app.models.chat(... require_valid=, max_attempts=, enforce_limits=)
- evaluation.py calls the real model layer; test it with the stub server in tests/fixtures/stub_servers.py
Fix by reading the actual definitions, not by loosening the code to match the guess.
