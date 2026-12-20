-- ROLLBACK for 001. Destroys ALL PoE data in schema poe. Take a backup first (see docs/MIGRATION_AND_ROLLBACK.md).
BEGIN;
DROP SCHEMA IF EXISTS poe CASCADE;
COMMIT;
