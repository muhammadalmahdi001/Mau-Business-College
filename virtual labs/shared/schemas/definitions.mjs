// Versioned integration contracts (v1). These are the JSON-Schema definitions the event bus and the
// data-exchange API validate against. `node shared/schemas/export.mjs` writes them as *.schema.json.
export const CONTRACT_VERSION = "v1";
export const SOURCES = ["vbl", "vtl", "portal", "gateway"];
export const RESULT_KINDS = ["practice", "formative", "summative", "competency_decision"];
export const EVENT_TYPES = [
  "identity.provisioned",
  "student.provisioned",
  "trainer.provisioned",
  "programme.reference",
  "unit.reference",
  "cohort.reference",
  "competency.reference",
  "assessment.result",
  "evidence.reference",
  "attendance.record",
  "notification.created",
  "timetable.event",
  "service.health",
];
const id = { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9_.:@/-]+$" };
const code = { type: "string", minLength: 1, maxLength: 64, pattern: "^[A-Za-z0-9_.:-]+$" };
const ts = { type: "string", format: "date-time" };
const sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const role = {
  enum: [
    "student",
    "trainer",
    "assessor",
    "administrator",
    "academic_administrator",
    "ict_administrator",
    "root_administrator",
  ],
};
const ref = (extra = {}) => ({
  type: "object",
  required: ["code"],
  additionalProperties: false,
  properties: { code, title: { type: "string", maxLength: 300 }, ...extra },
});

export const envelope = {
  $id: "mau.event.envelope.v1",
  type: "object",
  additionalProperties: false,
  required: ["event_id", "type", "version", "source", "occurred_at", "institution_code", "data"],
  properties: {
    event_id: { type: "string", minLength: 8, maxLength: 128, pattern: "^[A-Za-z0-9_.:-]+$" },
    type: { enum: EVENT_TYPES },
    version: { const: CONTRACT_VERSION },
    source: { enum: SOURCES },
    occurred_at: ts,
    institution_code: code,
    correlation_id: id,
    data: { type: "object" },
  },
};

export const data = {
  "identity.provisioned": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "role", "account_status"],
    properties: {
      unified_id: id,
      role,
      vbl_user_id: id,
      vtl_user_id: id,
      portal_user_id: id,
      account_status: { enum: ["active", "suspended", "closed"] },
    },
  },
  "student.provisioned": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "account_status"],
    properties: {
      unified_id: id,
      portal_student_id: id,
      vbl_user_id: id,
      vtl_user_id: id,
      registration_number: { type: "string", maxLength: 64 },
      cohort_id: code,
      programme_id: code,
      account_status: { enum: ["active", "suspended", "closed"] },
    },
  },
  "trainer.provisioned": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "role", "account_status"],
    properties: {
      unified_id: id,
      portal_staff_id: id,
      vbl_user_id: id,
      vtl_user_id: id,
      role: { enum: ["trainer", "assessor"] },
      account_status: { enum: ["active", "suspended", "closed"] },
    },
  },
  "programme.reference": ref({ cohort_codes: { type: "array", items: code } }),
  "unit.reference": ref({
    programme_code: code,
    labs: { type: "array", items: { enum: ["vbl", "vtl"] } },
    lab_features: { type: "array", items: code },
  }),
  "cohort.reference": ref({
    programme_code: code,
    starts_on: { type: "string", pattern: "^\\d{4}-\\d\\d-\\d\\d$" },
  }),
  "competency.reference": {
    type: "object",
    additionalProperties: false,
    required: ["competency_ref", "source_system", "source_code"],
    properties: {
      competency_ref: ref({ unit_code: code, programme_code: code }),
      source_system: { enum: ["vbl", "vtl", "portal"] },
      source_code: code,
    },
  },
  "assessment.result": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "source_assessment_id", "result_kind", "official"],
    properties: {
      unified_id: id,
      source_assessment_id: id,
      result_kind: { enum: RESULT_KINDS },
      unit_ref: code,
      competency_ref: code,
      score: { type: "number" },
      max_score: { type: "number", minimum: 0 },
      outcome: { enum: ["competent", "not_yet_competent", "pass", "fail", "pending"] },
      assessor_unified_id: id,
      decided_at: ts,
      official: { type: "boolean" },
      evidence_refs: { type: "array", maxItems: 100, items: id },
    },
  },
  "evidence.reference": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "source_evidence_id", "version", "sha256", "submitted_at"],
    properties: {
      unified_id: id,
      source_evidence_id: id,
      version: { type: "integer", minimum: 1 },
      sha256: sha,
      submitted_at: ts,
      unit_ref: code,
      competency_ref: code,
      decision: { enum: ["pending", "accepted", "rejected", "resubmit"] },
      assessor_unified_id: id,
      locator: { type: "string", maxLength: 500 },
    },
  },
  "attendance.record": {
    type: "object",
    additionalProperties: false,
    required: ["unified_id", "session_ref", "status", "recorded_at"],
    properties: {
      unified_id: id,
      session_ref: id,
      status: { enum: ["present", "absent", "late", "excused"] },
      recorded_at: ts,
      unit_ref: code,
    },
  },
  "notification.created": {
    type: "object",
    additionalProperties: false,
    required: ["dedupe_key", "unified_id", "title"],
    properties: {
      dedupe_key: id,
      unified_id: id,
      title: { type: "string", minLength: 1, maxLength: 200 },
      body: { type: "string", maxLength: 4000 },
      severity: { enum: ["info", "warning", "critical"] },
      link: { type: "string", maxLength: 500 },
    },
  },
  "timetable.event": {
    type: "object",
    additionalProperties: false,
    required: ["timetable_id", "title", "starts_at", "ends_at", "status"],
    properties: {
      timetable_id: id,
      title: { type: "string", minLength: 1, maxLength: 200 },
      starts_at: ts,
      ends_at: ts,
      cohort_id: code,
      unit_ref: code,
      location: { type: "string", maxLength: 200 },
      lab: { enum: ["vbl", "vtl"] },
      status: { enum: ["scheduled", "cancelled", "moved"] },
    },
  },
  "service.health": {
    type: "object",
    additionalProperties: false,
    required: ["service", "status"],
    properties: {
      service: { enum: ["vbl", "vtl", "gateway"] },
      status: { enum: ["up", "degraded", "down"] },
      detail: { type: "string", maxLength: 500 },
    },
  },
};

export const login = {
  $id: "mau.auth.login.v1",
  type: "object",
  additionalProperties: false,
  required: ["email", "password"],
  properties: {
    email: { type: "string", minLength: 3, maxLength: 254 },
    password: { type: "string", minLength: 1, maxLength: 512 },
    code: { type: "string", pattern: "^\\d{6}$" },
  },
};
export const identityUpsert = {
  $id: "mau.identity.upsert.v1",
  type: "object",
  additionalProperties: false,
  required: ["vbl_user_id"],
  properties: {
    vbl_user_id: id,
    portal_user_id: id,
    registration_number: { type: "string", maxLength: 64 },
    cohort_id: code,
    programme_id: code,
    account_status: { enum: ["active", "suspended", "closed"] },
    vtl_role_override: { enum: ["student", "trainer", "admin"] },
    display_name: { type: "string", maxLength: 200 },
  },
};
export const subscription = {
  $id: "mau.event.subscription.v1",
  type: "object",
  additionalProperties: false,
  required: ["name", "url", "secret", "types"],
  properties: {
    name: code,
    url: { type: "string", format: "uri", maxLength: 500 },
    secret: { type: "string", minLength: 16, maxLength: 256 },
    types: { type: "array", minItems: 1, items: { enum: EVENT_TYPES } },
  },
};
export const ssoClaims = {
  $id: "mau.sso.claims.v1",
  type: "object",
  required: ["iss", "aud", "sub", "exp", "role"],
  properties: {
    iss: { type: "string" },
    aud: { type: ["string", "array"] },
    sub: id,
    exp: { type: "integer" },
    iat: { type: "integer" },
    nbf: { type: "integer" },
    role: { type: "string" },
    name: { type: "string" },
    institution_code: code,
    sid: id,
  },
};
export const healthReport = {
  $id: "mau.health.report.v1",
  type: "object",
  required: ["status", "services", "checked_at"],
  properties: {
    status: { enum: ["up", "degraded", "down"] },
    checked_at: ts,
    services: { type: "object" },
  },
};

export function eventSchemaFor(type) {
  return data[type];
}
export const ALL = {
  "event-envelope": envelope,
  "auth-login": login,
  "identity-upsert": identityUpsert,
  "event-subscription": subscription,
  "sso-claims": ssoClaims,
  "health-report": healthReport,
  ...Object.fromEntries(
    Object.entries(data).map(([k, v]) => [`data-${k}`, { $id: `mau.data.${k}.v1`, ...v }]),
  ),
};
