// @ts-check
// INT-174 / INT-175 (PRD-DAT-03, PRD-DAT-02): data-subject export and erasure by pseudonymisation.
// The integration layer keeps identifiers and references, not lab content, so an export is the identity row, the exchanged records, the
// events that name the person, the audit lines about them, and POINTERS to what each lab holds (the labs answer for their own data).
// Erasure never rewrites the append-only event log or the hash-chained audit log: it removes the direct identifiers from the mutable
// tables, closes the account, ends every session and records the erasure in the audit chain, so the chain still verifies afterwards.
import { sha256 } from "../../shared/utilities/sig.mjs";
import { HttpError } from "../sso/sso.mjs";

const parse = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
export function subjectExport(store, uid, { now = new Date() } = {}) {
  const ident = store.get("SELECT * FROM identities WHERE unified_id=?", uid);
  if (!ident) throw new HttpError(404, "unknown identity");
  const records = store
    .all(
      "SELECT kind, rkey, source, payload, created_at FROM records WHERE unified_id=? ORDER BY id",
      uid,
    )
    .map((r) => ({
      kind: r.kind,
      key: r.rkey,
      source: r.source,
      created_at: r.created_at,
      data: parse(r.payload),
    }));
  const seen = new Set(),
    events = [];
  for (const sql of [
    "SELECT seq, event_id, type, source, occurred_at, payload FROM events WHERE json_extract(payload,'$.data.unified_id')=? ORDER BY seq",
    "SELECT seq, event_id, type, source, occurred_at, payload FROM events WHERE json_extract(payload,'$.data.assessor_unified_id')=? ORDER BY seq",
  ])
    for (const e of store.all(sql, uid))
      if (!seen.has(e.seq)) {
        seen.add(e.seq);
        events.push({
          seq: e.seq,
          event_id: e.event_id,
          type: e.type,
          source: e.source,
          occurred_at: e.occurred_at,
          role_in_event: parse(e.payload)?.data?.unified_id === uid ? "subject" : "assessor",
          data: parse(e.payload)?.data,
        });
      }
  events.sort((a, b) => a.seq - b.seq);
  const audit = store
    .all(
      "SELECT seq, ts, actor, action, target, detail FROM audit_log WHERE actor=? OR target=? ORDER BY seq LIMIT 5000",
      uid,
      uid,
    )
    .map((a) => ({ ...a, detail: parse(a.detail) }));
  const body = {
    format: "mau-subject-export/1",
    generated_at: now.toISOString(),
    unified_id: uid,
    identity: ident,
    records,
    events,
    audit,
    active_sessions: store.get("SELECT COUNT(*) n FROM issued_tokens WHERE unified_id=?", uid).n,
    held_by_the_labs: {
      vbl: {
        user_id: ident.vbl_user_id,
        institution_code: ident.institution_code,
        note: "Ask the Virtual Business Lab (its own data export / retention tools) for accounts, evidence content, submissions.",
      },
      vtl: {
        user_id: ident.vtl_user_id || ident.unified_id,
        note: "Ask the Virtual Technology Lab for workspaces, submissions and collaboration history.",
      },
    },
    not_stored_here: [
      "evidence content (only pointer, version and SHA-256 are exchanged)",
      "passwords and MFA secrets (owned by the Business Lab)",
      "lab session content",
    ],
  };
  return { ...body, integrity_sha256: sha256(JSON.stringify(body)) };
}

export function eraseSubject(
  store,
  audit,
  sso,
  { unified_id: uid, actor, reason = "data-subject request" },
) {
  const before = store.get("SELECT account_status FROM identities WHERE unified_id=?", uid);
  if (!before) throw new HttpError(404, "unknown identity");
  return store.tx(() => {
    const revoked = sso.revokeAllFor(uid),
      t = new Date().toISOString();
    store.run(
      "UPDATE identities SET display_name=NULL, registration_number=NULL, portal_user_id=NULL, vtl_role_override=NULL, account_status='closed', updated_at=? WHERE unified_id=?",
      t,
      uid,
    );
    let redacted = 0;
    for (const r of store.all("SELECT id, kind, payload FROM records WHERE unified_id=?", uid)) {
      const d = parse(r.payload);
      if (!d) continue;
      if (r.kind === "notification") {
        d.title = "[erased]";
        delete d.body;
        delete d.link;
      } else if (r.kind === "vtl_event") {
        store.run(
          "UPDATE records SET payload=? WHERE id=?",
          JSON.stringify({ id: d.id, type: d.type, erased: true }),
          r.id,
        );
        redacted++;
        continue;
      } else continue;
      store.run("UPDATE records SET payload=? WHERE id=?", JSON.stringify(d), r.id);
      redacted++;
    }
    audit.record(actor, "subject.erased", uid, {
      mode: "pseudonymise",
      reason: String(reason).slice(0, 200),
      previous_status: before.account_status,
      sessions_revoked: revoked,
      records_redacted: redacted,
    });
    return {
      erased: uid,
      mode: "pseudonymise",
      sessions_revoked: revoked,
      records_redacted: redacted,
      retained: [
        "event log (append-only; carries the pseudonymous unified_id only)",
        "audit chain (append-only; records that the erasure happened)",
        "assessment and evidence references (retention is a policy decision)",
      ],
    };
  });
}
