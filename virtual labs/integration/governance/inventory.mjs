// @ts-check
// INT-176 (PRD-DAT-01): the personal-data inventory, declared next to the code and CHECKED against the real database schema, so a new
// column cannot be added without being classified. Classes: direct (identifies a person on its own), pseudonymous (an opaque id that
// only the gateway can link), indirect (identifying in combination), credential (derived secret), technical (no personal content).
export const CLASSES = ["direct", "pseudonymous", "indirect", "credential", "technical"];
const T = (purpose, retention, columns) => ({ purpose, retention, columns });
export const INVENTORY = {
  identities: T(
    "Maps one person across VBL, VTL and the portal",
    "life of the account; direct identifiers removed on erasure",
    {
      unified_id: "pseudonymous",
      institution_code: "technical",
      role: "technical",
      vbl_user_id: "pseudonymous",
      vtl_user_id: "pseudonymous",
      portal_user_id: "pseudonymous",
      registration_number: "direct",
      cohort_id: "indirect",
      programme_id: "indirect",
      account_status: "technical",
      vtl_role_override: "technical",
      display_name: "direct",
      created_at: "technical",
      updated_at: "technical",
    },
  ),
  events: T(
    "Append-only log of events exchanged by contract",
    "policy decision (append-only); carries pseudonymous ids",
    {
      seq: "technical",
      event_id: "technical",
      type: "technical",
      source: "technical",
      institution_code: "technical",
      occurred_at: "technical",
      received_at: "technical",
      payload: "pseudonymous",
      payload_sha256: "technical",
    },
  ),
  subscriptions: T("Subscribers that receive events", "until removed", {
    name: "technical",
    url: "technical",
    secret: "credential",
    types: "technical",
    active: "technical",
    created_at: "technical",
  }),
  deliveries: T("Delivery state per event and subscriber", "with the event log", {
    id: "technical",
    event_seq: "technical",
    subscription: "technical",
    status: "technical",
    attempts: "technical",
    next_attempt_at: "technical",
    last_error: "technical",
    acked_at: "technical",
  }),
  nonces: T("Replay protection for signed requests", "two replay windows (minutes)", {
    nonce: "technical",
    seen_at: "technical",
  }),
  revoked_tokens: T("Hashes of ended sessions", "until the token would have expired", {
    token_hash: "credential",
    revoked_at: "technical",
    exp: "technical",
  }),
  records: T(
    "Exchanged records: results, evidence pointers, attendance, notifications, timetable, references",
    "policy decision; notification text and lab event copies redacted on erasure",
    {
      id: "technical",
      kind: "technical",
      rkey: "technical",
      institution_code: "technical",
      unified_id: "pseudonymous",
      source: "technical",
      event_seq: "technical",
      payload: "indirect",
      created_at: "technical",
    },
  ),
  webhook_secrets: T("Per-institution VBL webhook secrets", "until rotated", {
    institution_id: "technical",
    institution_code: "technical",
    secret: "credential",
    updated_at: "technical",
  }),
  cursors: T("Poller positions", "operational", { name: "technical", value: "technical" }),
  issued_tokens: T("Hashes of sessions the gateway issued, so they can be ended", "until expiry", {
    token_hash: "credential",
    unified_id: "pseudonymous",
    lab: "technical",
    exp: "technical",
  }),
  audit_log: T(
    "Hash-chained audit trail",
    "policy decision (append-only); actors and targets are pseudonymous ids",
    {
      seq: "technical",
      ts: "technical",
      actor: "pseudonymous",
      action: "technical",
      target: "pseudonymous",
      detail: "indirect",
      prev_hash: "technical",
      hash: "technical",
    },
  ),
  rate_windows: T("Shared rate-limit counters", "minutes; keys are hashed or addresses", {
    bucket: "technical",
    key: "indirect",
    window_start: "technical",
    n: "technical",
  }),
  audit_archives: T("Register of archived audit segments", "permanent register", {
    id: "technical",
    first_seq: "technical",
    last_seq: "technical",
    row_count: "technical",
    last_hash: "technical",
    file_name: "technical",
    file_sha256: "technical",
    created_at: "technical",
  }),
  oidc_pending: T("In-flight OIDC sign-ins", "10 minutes", {
    state_hash: "credential",
    nonce: "credential",
    verifier: "credential",
    exp: "technical",
    return_to: "technical",
  }),
};
// Data the platform's labs and logs hold outside the integration database (described, not introspected)
export const EXTERNAL = [
  {
    store: "VBL database (SQLite file or demo memory)",
    owner: "Virtual Business Lab",
    holds:
      "accounts, passwords (hashed), MFA, evidence content and versions, assessments, placements, notifications",
    note: "Subject requests go to VBL's own tools.",
  },
  {
    store: "VTL data directory (JSON store)",
    owner: "Virtual Technology Lab",
    holds: "workspaces, submissions, event log with actor ids, collaboration history",
    note: "Subject requests go to VTL's own tools.",
  },
  {
    store: "Gateway logs (MAU_LOG_FILE)",
    owner: "Platform operations",
    holds:
      "request ids, routes, status codes, truncated address hashes; scrubbed of e-mail addresses and tokens",
    note: "Rotated by size; retention per operations policy.",
  },
  {
    store: "Backups (tools/ops/backup.mjs)",
    owner: "Platform operations",
    holds: "copies of everything above",
    note: "Retention and encryption of backup media are an operations decision.",
  },
];
/** Compares the declared inventory with the live schema: undeclared tables/columns and declared-but-missing ones. */
export function checkCoverage(store) {
  const tables = store
      .all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .map((r) => r.name),
    problems = [];
  for (const t of tables) {
    const decl = INVENTORY[t];
    if (!decl) {
      problems.push(`table ${t} is not in the inventory`);
      continue;
    }
    const cols = store.all(`PRAGMA table_info(${t})`).map((c) => c.name);
    for (const c of cols)
      if (!decl.columns[c]) problems.push(`column ${t}.${c} is not classified`);
      else if (!CLASSES.includes(decl.columns[c]))
        problems.push(`column ${t}.${c} has an unknown class`);
    for (const c of Object.keys(decl.columns))
      if (!cols.includes(c)) problems.push(`declared column ${t}.${c} does not exist`);
  }
  for (const t of Object.keys(INVENTORY))
    if (!tables.includes(t)) problems.push(`declared table ${t} does not exist`);
  return { ok: problems.length === 0, tables: tables.length, problems };
}
