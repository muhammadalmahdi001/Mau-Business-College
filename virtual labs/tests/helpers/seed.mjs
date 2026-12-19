// A populated in-memory integration store for unit tests (no network, no subsystems).
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";
const T = "2026-11-01T08:00:00.000Z";
export function seedStore() {
  const store = new Store(":memory:"),
    audit = new Audit(store);
  const ident = (id, inst, role, extra = {}) =>
    store.run(
      "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,vtl_user_id,display_name,registration_number,cohort_id,programme_id,account_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      id,
      inst,
      role,
      `v-${id}`,
      id,
      extra.name ?? `Name ${id}`,
      extra.reg ?? null,
      extra.cohort ?? "C1",
      extra.prog ?? "P1",
      extra.status ?? "active",
      T,
      T,
    );
  ident("mp_s1", "DEMO", "student", { name: "Amina Student", reg: "REG-1" });
  ident("mp_s2", "DEMO", "student", { cohort: "C2" });
  ident("mp_a1", "DEMO", "assessor");
  ident("mp_o1", "OTHER", "student");
  ident("mp_root", "PLATFORM", "platform_admin");
  let n = 0;
  const rec = (kind, rkey, uid, source, data, inst = "DEMO") =>
    store.run(
      "INSERT INTO records(kind,rkey,institution_code,unified_id,source,payload,created_at) VALUES (?,?,?,?,?,?,?)",
      kind,
      rkey,
      inst,
      uid,
      source,
      JSON.stringify({ ...data, _source: source }),
      new Date(Date.parse(T) + ++n * 1000).toISOString(),
    );
  rec("assessment", "a1", "mp_s1", "vbl", {
    unified_id: "mp_s1",
    source_assessment_id: "A1",
    result_kind: "competency_decision",
    outcome: "competent",
    competency_ref: "COMP-1",
    assessor_unified_id: "mp_a1",
    decided_at: "2026-11-02T10:00:00.000Z",
    official: false,
  });
  rec("assessment", "a2", "mp_s1", "vbl", {
    unified_id: "mp_s1",
    source_assessment_id: "A2",
    result_kind: "competency_decision",
    outcome: "not_yet_competent",
    competency_ref: "COMP-2",
    assessor_unified_id: "mp_a1",
    decided_at: "2026-11-02T11:00:00.000Z",
    official: false,
  });
  rec("assessment", "g1", "mp_s1", "portal", {
    unified_id: "mp_s1",
    source_assessment_id: "G1",
    result_kind: "summative",
    unit_ref: "ICT101",
    score: 72,
    max_score: 100,
    outcome: "pass",
    decided_at: "2026-11-03T09:00:00.000Z",
    official: true,
  });
  rec("assessment", "a9", "mp_s2", "vbl", {
    unified_id: "mp_s2",
    source_assessment_id: "A9",
    result_kind: "practice",
    score: 3,
    max_score: 5,
    official: false,
  });
  rec("evidence", "vbl:E1:v1", "mp_s1", "vbl", {
    unified_id: "mp_s1",
    source_evidence_id: "E1",
    version: 1,
    sha256: "a".repeat(64),
    submitted_at: "2026-11-01T09:00:00.000Z",
    competency_ref: "COMP-1",
    decision: "accepted",
  });
  rec("evidence", "vbl:E2:v1", "mp_s1", "vbl", {
    unified_id: "mp_s1",
    source_evidence_id: "E2",
    version: 1,
    sha256: "b".repeat(64),
    submitted_at: "2026-10-20T09:00:00.000Z",
    competency_ref: "COMP-2",
  });
  rec("evidence", "vbl:E2:v2", "mp_s1", "vbl", {
    unified_id: "mp_s1",
    source_evidence_id: "E2",
    version: 2,
    sha256: "c".repeat(64),
    submitted_at: "2026-10-21T09:00:00.000Z",
    competency_ref: "COMP-2",
    decision: "resubmit",
  });
  rec("evidence", "vbl:E3:v1", "mp_s2", "vbl", {
    unified_id: "mp_s2",
    source_evidence_id: "E3",
    version: 1,
    sha256: "d".repeat(64),
    submitted_at: "2026-10-01T09:00:00.000Z",
    unit_ref: "ICT101",
  });
  for (const [i, st] of ["present", "present", "late", "absent"].entries())
    rec("attendance", `att${i}`, "mp_s1", "vbl", {
      unified_id: "mp_s1",
      session_ref: `S${i}`,
      status: st,
      recorded_at: `2026-10-0${i + 1}T08:00:00.000Z`,
    });
  rec("notification", "mp_s1:n1", "mp_s1", "vbl", {
    dedupe_key: "n1",
    unified_id: "mp_s1",
    title: "Assessment decided",
    body: "Your Bank reconciliation was assessed",
    severity: "info",
  });
  rec("notification", "mp_s1:n2", "mp_s1", "vtl", {
    dedupe_key: "n2",
    unified_id: "mp_s1",
    title: "Deadline tomorrow",
    severity: "warning",
  });
  rec("timetable", "t1", null, "portal", {
    timetable_id: "T1",
    title: "Networking lab, VLSM",
    starts_at: "2030-01-10T08:00:00.000Z",
    ends_at: "2030-01-10T10:00:00.000Z",
    cohort_id: "C1",
    unit_ref: "ICT101",
    location: "Lab 2, Nakuru",
    lab: "vtl",
    status: "scheduled",
  });
  rec("timetable", "t2", null, "portal", {
    timetable_id: "T2",
    title: "Other cohort class",
    starts_at: "2030-01-11T08:00:00.000Z",
    ends_at: "2030-01-11T10:00:00.000Z",
    cohort_id: "C2",
    status: "scheduled",
  });
  rec("timetable", "t3", null, "portal", {
    timetable_id: "T3",
    title: "Cancelled session",
    starts_at: "2030-01-12T08:00:00.000Z",
    ends_at: "2030-01-12T10:00:00.000Z",
    cohort_id: "C1",
    status: "cancelled",
  });
  rec("reference", "u1", null, "portal", {
    code: "ICT101",
    title: "Networking fundamentals",
    programme_code: "P1",
    labs: ["vtl", "vbl"],
    lab_features: ["EVL-004", "vbl.assessments"],
  });
  rec("reference", "p1", null, "portal", {
    code: "P1",
    title: "Diploma in ICT",
    cohort_codes: ["C1", "C2"],
  });
  rec("competency", "c1", null, "portal", {
    competency_ref: { code: "COMP-1", title: "Reconcile a bank statement" },
    source_system: "vbl",
    source_code: "BANK_REC",
  });
  const P = (id, role, inst = "DEMO") => ({
    unified_id: id,
    role,
    institution_code: inst,
    limited: false,
    identity: store.get("SELECT * FROM identities WHERE unified_id=?", id),
  });
  return {
    store,
    audit,
    rec,
    P,
    student: P("mp_s1", "student"),
    student2: P("mp_s2", "student"),
    assessor: P("mp_a1", "assessor"),
    root: P("mp_root", "platform_admin", "PLATFORM"),
    outsider: P("mp_o1", "student", "OTHER"),
  };
}
