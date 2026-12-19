// Integration store: the ONLY database the integration layer owns. VBL's SQLite file and VTL's JSON store are never
// touched from here; this holds the identity map, event log, deliveries, exchange records and the audit chain.
// Uses node:sqlite (built in to Node >= 22.5), so no third-party dependency is added.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SCHEMA = `
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL; PRAGMA wal_autocheckpoint=1000;
CREATE TABLE IF NOT EXISTS identities(
  unified_id TEXT PRIMARY KEY, institution_code TEXT NOT NULL, role TEXT NOT NULL,
  vbl_user_id TEXT NOT NULL, vtl_user_id TEXT, portal_user_id TEXT, registration_number TEXT,
  cohort_id TEXT, programme_id TEXT, account_status TEXT NOT NULL DEFAULT 'active',
  vtl_role_override TEXT, display_name TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(institution_code, vbl_user_id));
CREATE UNIQUE INDEX IF NOT EXISTS ux_identity_portal ON identities(portal_user_id) WHERE portal_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_identity_reg ON identities(institution_code, registration_number) WHERE registration_number IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS identity_immutable BEFORE UPDATE OF unified_id, vbl_user_id, institution_code, created_at ON identities
  BEGIN SELECT RAISE(ABORT,'identity identifiers are immutable'); END;
CREATE TRIGGER IF NOT EXISTS identity_no_delete BEFORE DELETE ON identities BEGIN SELECT RAISE(ABORT,'identities are never deleted; set account_status instead'); END;
CREATE TABLE IF NOT EXISTS events(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, source TEXT NOT NULL,
  institution_code TEXT NOT NULL, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL, payload TEXT NOT NULL, payload_sha256 TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_events_type ON events(type, seq);
CREATE TRIGGER IF NOT EXISTS events_append_only BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'events are append-only'); END;
CREATE TABLE IF NOT EXISTS subscriptions(name TEXT PRIMARY KEY, url TEXT NOT NULL, secret TEXT NOT NULL, types TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deliveries(
  id INTEGER PRIMARY KEY AUTOINCREMENT, event_seq INTEGER NOT NULL REFERENCES events(seq), subscription TEXT NOT NULL REFERENCES subscriptions(name),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','dead')), attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL, last_error TEXT, acked_at TEXT, UNIQUE(event_seq, subscription));
CREATE INDEX IF NOT EXISTS ix_deliveries_due ON deliveries(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY, seen_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS revoked_tokens(token_hash TEXT PRIMARY KEY, revoked_at TEXT NOT NULL, exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records(
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, rkey TEXT NOT NULL, institution_code TEXT NOT NULL, unified_id TEXT,
  source TEXT NOT NULL, event_seq INTEGER REFERENCES events(seq), payload TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(kind, rkey));
CREATE INDEX IF NOT EXISTS ix_records_owner ON records(kind, unified_id);
CREATE TABLE IF NOT EXISTS webhook_secrets(institution_id TEXT PRIMARY KEY, institution_code TEXT NOT NULL, secret TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cursors(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS issued_tokens(token_hash TEXT PRIMARY KEY, unified_id TEXT NOT NULL, lab TEXT NOT NULL, exp INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_issued_owner ON issued_tokens(unified_id);
CREATE TABLE IF NOT EXISTS audit_log(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_audit_action ON audit_log(action);
CREATE TRIGGER IF NOT EXISTS audit_append_only BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit log is append-only'); END;
DROP INDEX IF EXISTS ix_records_owner;
-- INT-169 (PRD-PRF-03): indexes for the hot read paths found by the query-plan review (tests/unit/batch2-store.test.mjs keeps them honest)
CREATE INDEX IF NOT EXISTS ix_records_owner_id ON records(kind, unified_id, id);
CREATE INDEX IF NOT EXISTS ix_records_inst_id ON records(kind, institution_code, id);
CREATE INDEX IF NOT EXISTS ix_records_subject ON records(unified_id);
CREATE INDEX IF NOT EXISTS ix_events_inst ON events(institution_code, seq);
CREATE INDEX IF NOT EXISTS ix_events_subject ON events(json_extract(payload,'$.data.unified_id'));
CREATE INDEX IF NOT EXISTS ix_nonces_seen ON nonces(seen_at);
CREATE INDEX IF NOT EXISTS ix_revoked_exp ON revoked_tokens(exp);
CREATE INDEX IF NOT EXISTS ix_issued_exp ON issued_tokens(exp);
CREATE INDEX IF NOT EXISTS ix_audit_target ON audit_log(target);
CREATE INDEX IF NOT EXISTS ix_audit_actor ON audit_log(actor);
-- INT-165 (PRD-SEC-02): shared fixed-window counters so more than one gateway can enforce one limit through the same database file
CREATE TABLE IF NOT EXISTS rate_windows(bucket TEXT NOT NULL, key TEXT NOT NULL, window_start INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(bucket, key));
CREATE INDEX IF NOT EXISTS ix_rate_start ON rate_windows(window_start);
-- INT-173 (PRD-OPS-10): audit archive segments; the log itself stays append-only, the table only records which ranges were archived and their file hashes
CREATE TABLE IF NOT EXISTS audit_archives(id INTEGER PRIMARY KEY AUTOINCREMENT, first_seq INTEGER NOT NULL, last_seq INTEGER NOT NULL, row_count INTEGER NOT NULL, last_hash TEXT NOT NULL, file_name TEXT NOT NULL, file_sha256 TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS archives_append_only BEFORE UPDATE ON audit_archives BEGIN SELECT RAISE(ABORT,'archive register is append-only'); END;
CREATE TRIGGER IF NOT EXISTS archives_no_delete BEFORE DELETE ON audit_archives BEGIN SELECT RAISE(ABORT,'archive register is append-only'); END;
-- INT-190: pending OIDC authorisation requests (state is stored hashed; one use; 10 minutes)
CREATE TABLE IF NOT EXISTS oidc_pending(state_hash TEXT PRIMARY KEY, nonce TEXT NOT NULL, verifier TEXT NOT NULL, exp INTEGER NOT NULL, return_to TEXT);
`;

export class Store {
  constructor(path = ":memory:") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }
  run(sql, ...p) {
    return this.db.prepare(sql).run(...p);
  }
  get(sql, ...p) {
    return this.db.prepare(sql).get(...p);
  }
  all(sql, ...p) {
    return this.db.prepare(sql).all(...p);
  }
  tx(fn) {
    // re-entrant: the outermost call is a real transaction, nested calls are savepoints (audit.record inside identity creation, etc.)
    const depth = this.depth || 0,
      sp = `sp${depth}`;
    this.depth = depth + 1;
    this.db.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
    try {
      const r = fn();
      this.db.exec(depth === 0 ? "COMMIT" : `RELEASE ${sp}`);
      return r;
    } catch (e) {
      try {
        this.db.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
      } catch {
        /* already rolled back */
      }
      throw e;
    } finally {
      this.depth = depth;
    }
  }
  // INT-169: EXPLAIN QUERY PLAN rows as plain text, used by the plan guard test and by the capacity report
  plan(sql, ...p) {
    return this.db
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...p)
      .map((r) => r.detail);
  }
  checkpoint() {
    return this.db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
  }
  close() {
    try {
      this.db.close();
    } catch {
      /* closed */
    }
  }
}
