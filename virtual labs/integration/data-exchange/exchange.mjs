// Controlled data exchange between VBL, VTL and (later) the main portal. Records are REFERENCES and results exchanged
// by contract: this layer never copies evidence content, never creates a second evidence store, never flattens
// version histories, and never turns a practice result into an official grade.
import { HttpError } from "../sso/sso.mjs";

// Which source may emit which event type (source authority matrix; the portal is the authority for official data).
export const SOURCE_MATRIX = {
  portal: [
    "identity.provisioned",
    "student.provisioned",
    "trainer.provisioned",
    "programme.reference",
    "unit.reference",
    "cohort.reference",
    "competency.reference",
    "assessment.result",
    "attendance.record",
    "notification.created",
    "timetable.event",
    "service.health",
  ],
  vbl: [
    "evidence.reference",
    "assessment.result",
    "attendance.record",
    "notification.created",
    "competency.reference",
    "service.health",
  ],
  vtl: [
    "evidence.reference",
    "assessment.result",
    "attendance.record",
    "notification.created",
    "competency.reference",
    "service.health",
  ],
  gateway: [
    "identity.provisioned",
    "student.provisioned",
    "trainer.provisioned",
    "notification.created",
    "service.health",
  ],
};
const KIND = {
  "assessment.result": "assessment",
  "evidence.reference": "evidence",
  "attendance.record": "attendance",
  "notification.created": "notification",
  "timetable.event": "timetable",
  "competency.reference": "competency",
  "programme.reference": "reference",
  "unit.reference": "reference",
  "cohort.reference": "reference",
};
export const KINDS = [...new Set(Object.values(KIND))];
const ASSESSOR_ROLES = new Set([
  "assessor",
  "trainer",
  "institution_admin",
  "platform_admin",
  "academic_administrator",
  "root_administrator",
]);

export function checkRules(store, env, opts = {}) {
  const { type, source, data, institution_code: inst } = env;
  if (!SOURCE_MATRIX[source]?.includes(type))
    throw new HttpError(403, `source "${source}" is not an authority for ${type}`);
  if (data.unified_id) {
    const id = store.get(
      "SELECT institution_code, account_status, role FROM identities WHERE unified_id=?",
      data.unified_id,
    );
    if (!id)
      throw new HttpError(
        422,
        `unknown identity ${data.unified_id}: provision it before exchanging its records`,
      );
    if (id.institution_code !== inst)
      throw new HttpError(
        403,
        "cross-institution exchange refused: identity belongs to another institution",
      );
    if (id.account_status === "closed") throw new HttpError(422, "identity is closed");
  }
  if (type === "assessment.result") {
    if (data.official && source !== "portal")
      throw new HttpError(
        403,
        "only the main portal may issue official results; practice, formative and summative results from labs must carry official=false",
      );
    if (!data.official && source === "portal")
      throw new HttpError(422, "portal results must carry official=true");
    if (
      ["practice", "formative"].includes(data.result_kind) &&
      ["competent", "not_yet_competent"].includes(data.outcome)
    )
      throw new HttpError(
        422,
        `a ${data.result_kind} result cannot carry a competency outcome; only a "competency_decision" made by an assessor can`,
      );
    if (data.result_kind === "competency_decision") {
      if (!data.assessor_unified_id || !data.decided_at || !data.outcome)
        throw new HttpError(
          422,
          "a competency_decision needs assessor_unified_id, decided_at and outcome",
        );
      const a = store.get(
        "SELECT role, institution_code, account_status FROM identities WHERE unified_id=?",
        data.assessor_unified_id,
      );
      if (!a || a.institution_code !== inst)
        throw new HttpError(422, "assessor identity unknown in this institution");
      if (!ASSESSOR_ROLES.has(a.role) || a.account_status !== "active")
        throw new HttpError(403, "decision-maker is not an active assessor");
      if (data.assessor_unified_id === data.unified_id)
        throw new HttpError(403, "a student cannot assess themselves");
    }
    if (data.score !== undefined && data.max_score !== undefined && data.score > data.max_score)
      throw new HttpError(422, "score exceeds max_score");
  }
  if (type === "assessment.result" && opts.requireUnitRef && source === "portal") {
    // PRD-PRT-05: once the official unit list is loaded, portal results must name a unit that is in it
    if (!data.unit_ref)
      throw new HttpError(422, "unit_ref is required for portal results (MAU_REQUIRE_UNIT_REF=1)");
    if (
      !store.get(
        "SELECT 1 AS x FROM events WHERE type='unit.reference' AND institution_code=? AND json_extract(payload,'$.data.code')=?",
        inst,
        data.unit_ref,
      )
    )
      throw new HttpError(
        422,
        `unit_ref "${data.unit_ref}" is not in the loaded official unit list`,
      );
  }
  if (type === "timetable.event" && Date.parse(data.ends_at) <= Date.parse(data.starts_at))
    throw new HttpError(422, "ends_at must be after starts_at");
}

// Called inside the publish transaction. Returns { kind, stored } (stored=false when a notification dedupe_key repeats).
export function project(store, env, seq) {
  const { type, data, source } = env;
  const kind = KIND[type];
  if (!kind) return { kind: null, stored: false };
  const t = new Date().toISOString();
  let rkey = env.event_id;
  if (type === "notification.created") rkey = `${data.unified_id}:${data.dedupe_key}`;
  if (type === "evidence.reference") {
    rkey = `${source}:${data.source_evidence_id}:v${data.version}`;
    const prior = store.get("SELECT payload FROM records WHERE kind=? AND rkey=?", kind, rkey);
    if (prior) {
      if (JSON.parse(prior.payload).sha256 !== data.sha256)
        throw new HttpError(
          409,
          "integrity conflict: this evidence version was already registered with a different SHA-256; versions are immutable",
        );
      return { kind, stored: false };
    }
    const pre = `${source}:${data.source_evidence_id}:v`,
      latest = store.get(
        `SELECT MAX(CAST(json_extract(payload,'$.version') AS INTEGER)) AS v FROM records WHERE kind='evidence' AND rkey>=? AND rkey<?`,
        pre,
        pre + "\uffff",
      ); // INT-169: index range, and '_' / '%' in ids are no longer wildcards
    if (latest?.v && data.version > latest.v + 1)
      throw new HttpError(422, `version gap: latest registered is v${latest.v}`);
  }
  const exists = store.get("SELECT id FROM records WHERE kind=? AND rkey=?", kind, rkey);
  if (exists) return { kind, stored: false };
  store.run(
    "INSERT INTO records(kind,rkey,institution_code,unified_id,source,event_seq,payload,created_at) VALUES (?,?,?,?,?,?,?,?)",
    kind,
    rkey,
    env.institution_code,
    data.unified_id ?? null,
    source,
    seq,
    JSON.stringify({
      ...data,
      _source: source,
      _event_id: env.event_id,
      _occurred_at: env.occurred_at,
    }),
    t,
  );
  return { kind, stored: true };
}

/** @param {any} store @param {any} p @param {string} kind @param {{unified_id?: string, after?: number, limit?: number}} [opts] */
export function list(store, p, kind, { unified_id, after = 0, limit = 100 } = {}) {
  if (!KINDS.includes(kind)) throw new HttpError(404, `unknown record kind "${kind}"`);
  if (p.limited) throw new HttpError(403, "complete MFA enrolment first");
  const args = [kind],
    where = ["kind=?", "id>?"];
  args.push(+after || 0);
  const owned = ["assessment", "evidence", "attendance", "notification"].includes(kind);
  if (p.role !== "platform_admin") {
    where.push("institution_code=?");
    args.push(p.institution_code);
  }
  if (owned) {
    const staff = ["trainer", "assessor", "institution_admin", "platform_admin", "qa"].includes(
      p.role,
    );
    if (!staff) {
      where.push("unified_id=?");
      args.push(p.unified_id);
      if (unified_id && unified_id !== p.unified_id)
        throw new HttpError(403, "you may only read your own records");
    } else if (unified_id) {
      where.push("unified_id=?");
      args.push(unified_id);
    }
  }
  let rows = store
    .all(
      `SELECT id, rkey, source, unified_id, institution_code, payload, created_at FROM records WHERE ${where.join(" AND ")} ORDER BY id LIMIT ?`,
      ...args,
      Math.min(500, +limit || 100),
    )
    .map((r) => ({
      id: r.id,
      key: r.rkey,
      source: r.source,
      institution_code: r.institution_code,
      unified_id: r.unified_id,
      created_at: r.created_at,
      data: JSON.parse(r.payload),
    }));
  if (kind === "timetable" && p.role === "student")
    rows = rows.filter((r) => !r.data.cohort_id || r.data.cohort_id === p.identity.cohort_id);
  return rows;
}
