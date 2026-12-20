/** Names of the store collections that the standalone runtime and the stateful services agree on. */
export const C = {
  portfolio: "poe.portfolio",
  evidence: "poe.evidence",
  person: "poe.person", // learners and staff mirrored from the host directory (POE-INT-001)
  staff: "poe.staff", // assessor / verifier capacity and scope used by automatic assignment
  review: "poe.review", // assessor review assignments with due dates
  decision: "poe.decision",
  appeal: "poe.appeal",
  correctiveAction: "poe.corrective_action",
  upload: "upload.sessions",
  scan: "scan.results",
  quarantine: "scan.quarantine",
  outbox: "notify.outbox",
  sentLog: "notify.sent",
  schedules: "sched.entries",
  rules: "auto.rules",
  ruleRuns: "auto.runs",
  idempotency: "idem.ledger",
  audit: "audit.chain",
  backups: "backup.runs",
  health: "health.history",
  config: "admin.config",
  users: "identity.users",
  sessions: "identity.sessions",
  secrets: "vault.secrets",
  legalHold: "retention.holds",
  disposal: "retention.disposals",
  exportJobs: "export.jobs",
  fileMeta: "file.meta",
} as const;
export type CollectionName = (typeof C)[keyof typeof C];

/** Additional collection names used by the Batch 5 stateful services. */
export const C2 = {
  criteria: "curriculum.criteria", // { id, unitId, text, mandatory?, method? }
  units: "curriculum.units", // { id, code, title, programmeId }
  annotations: "folio.annotations",
  reflections: "folio.reflections",
  folio: "folio.index",
  tasks: "assess.tasks", // { id, title, unitId, criterionIds, method, kind:'practical'|'knowledge', dueOn?, tool? }
  taskProgress: "assess.progress", // { id, portfolioId, taskId, status, completedAt? }
  feedback: "assess.feedback",
  events: "assess.events",
  tools: "assess.tools",
  mapping: "map.links",
  identity: "identity.corrections",
  custody: "evid.custody",
  validity: "qual.validity",
} as const;

/** Batch 6 collections: acceptance and quality-assurance records. */
export const C3 = {
  qaRuns: "qa.runs", // { runId, code, profile, ok, failed, startedAt, reportSha256, by, report } - signed probe reports (POE-TST-028 re-verifies them)
  acceptance: "qa.acceptance", // per-feature acceptance sign-offs (POE-TST-030)
  gaps: "qa.gap_matrix", // existing-versus-new gap matrix rows once the host repository has been inspected (POE-DOC-003)
  sources: "qa.sources", // official sources and the edition applied (POE-DOC-012)
  regMap: "qa.regulatory_map", // regulatory requirement -> feature mappings with reviewer state (POE-DOC-011)
  hostTests: "qa.host_test_runs", // runs of the host LMS regression suite (POE-TST-026)
  complaints: "appeal.complaints", // complaints handed to the host complaint system (POE-APPEAL-014)
  vblLinks: "vbl.host_links", // VBL interface contract checks and sync state (POE-VBL-001)
  gradebookContract: "dec.gradebook_contract", // verified gradebook contract and mapping (POE-DEC-013)
} as const;
