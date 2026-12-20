# Migration and rollback
1. Back up the database. 2. Review `001_poe_core.up.sql` against the real schema (naming, roles, extensions). 3. Run in a transaction (file wraps itself) on staging first.
4. Verify: `\dt poe.*` shows 11 tables; try `UPDATE poe.decision ...` - must raise "append-only".
5. Adapt and run `002_host_foreign_keys.template.sql` (NOT VALID then VALIDATE).
**Rollback:** `001_poe_core.down.sql` drops schema `poe` CASCADE - this destroys all PoE data; only run before go-live or after exporting. The migration touches no host table, so rollback cannot affect existing LMS data.
**Unverified:** SQL has not been run (no PostgreSQL available in the build environment).
