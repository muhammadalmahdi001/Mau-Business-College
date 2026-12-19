// A38 PRV / GOV — pure privacy and data-governance rules (no db, no express; `now` passed in).
export const DAY = 86_400_000,
  HOUR = 3_600_000;
/** PRV002: build a learner-facing notice from inventory entries. */
export type Inv = {
  model: string;
  field: string;
  purpose: string;
  legalBasis: string;
  required: boolean;
};
export const BASIS_TEXT: Record<string, string> = {
  consent: "you agreed to it",
  contract: "we need it to deliver your studies",
  legal_obligation: "the law or our regulator requires it",
  legitimate_interest:
    "it is in the college's legitimate interest and does not override your rights",
  public_task: "it is part of our public education task",
  vital_interest: "it protects someone's life",
};
export const humanField = (f: string) =>
  f
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .trim()
    .toLowerCase();
export function noticeLines(entries: Inv[], wanted: string[]) {
  const set = new Set(wanted);
  const rows = entries.filter((e) => set.has(`${e.model}.${e.field}`));
  const missing = wanted.filter((w) => !rows.some((e) => `${e.model}.${e.field}` === w));
  return {
    lines: rows.map((e) => ({
      item: humanField(e.field),
      why: e.purpose,
      because: BASIS_TEXT[e.legalBasis] ?? e.legalBasis,
      optional: !e.required,
    })),
    missing,
  };
}
export const noticeProblem = (title: string, fields: string[]) =>
  title.trim().length < 3
    ? "Name the form this notice belongs to."
    : !fields.length || fields.some((f) => !/^[A-Za-z]+\.[A-Za-z]+$/.test(f))
      ? "List fields as Model.field."
      : null;
/** PRV003: coverage of the inventory. */
export function inventoryCoverage(
  entries: Inv[],
  reviewedAt: (Date | null)[],
  now: Date,
  reviewEveryDays = 365,
) {
  const stale = reviewedAt.filter(
    (d) => !d || now.getTime() - d.getTime() > reviewEveryDays * DAY,
  ).length;
  const byBasis: Record<string, number> = {};
  for (const e of entries) byBasis[e.legalBasis] = (byBasis[e.legalBasis] ?? 0) + 1;
  return {
    fields: entries.length,
    models: new Set(entries.map((e) => e.model)).size,
    requiredFields: entries.filter((e) => e.required).length,
    optionalFields: entries.filter((e) => !e.required).length,
    notReviewedInYear: stale,
    byBasis,
  };
}
/** PRV007 / PRV008: what a learner may choose to share. */
export const SHARE_CATEGORIES = [
  "progress",
  "grades",
  "attendance",
  "contact",
  "certificates",
  "fees",
];
export const RECIPIENT_TYPES = ["employer", "guardian", "sponsor", "institution", "other"];
export function grantProblem(g: {
  recipientType: string;
  recipientRef: string;
  categories: string[];
  purpose: string;
  days: number;
}): string | null {
  if (!RECIPIENT_TYPES.includes(g.recipientType))
    return `Recipient is one of ${RECIPIENT_TYPES.join(", ")}.`;
  if (g.recipientRef.trim().length < 3) return "Say who it is shared with.";
  if (!g.categories.length || g.categories.some((c) => !SHARE_CATEGORIES.includes(c)))
    return `Choose from ${SHARE_CATEGORIES.join(", ")}.`;
  if (g.purpose.trim().length < 5) return "Say what it is for.";
  if (g.days < 1 || g.days > 365)
    return "Sharing lasts 1 to 365 days; renew it if you need longer.";
  return null;
}
export const grantActive = (
  g: { status: string; expiresAt: Date; revokedAt: Date | null },
  now: Date,
) => g.status === "active" && !g.revokedAt && g.expiresAt > now;
export const grantAllows = (
  g: { recipientRef: string; categories: string[] },
  ref: string,
  category: string,
) => g.recipientRef.toLowerCase() === ref.toLowerCase() && g.categories.includes(category);
/** PRV013: deletion scopes — only some may be removed automatically; the rest are kept by law and the learner is told why. */
export const DELETE_SCOPES: Record<string, { auto: boolean; why: string }> = {
  ai_chats: { auto: true, why: "Your support chat history." },
  saved_views: { auto: true, why: "Your saved list views and preferences." },
  sharing_grants: { auto: true, why: "Sharing permissions you gave." },
  ai_opt_outs: { auto: true, why: "Your AI choices." },
  support_tickets: {
    auto: false,
    why: "Support tickets are kept for two years after closing so we can show how a complaint was handled.",
  },
  academic_record: {
    auto: false,
    why: "The registrar must keep academic records for the periods set by TVETA and CDACC.",
  },
  finance_record: {
    auto: false,
    why: "Fee and payment records are kept for seven years under tax law.",
  },
  account: {
    auto: false,
    why: "Closing the account is done by the registrar once records are archived; it is not an automatic deletion.",
  },
};
export const deletionProblem = (scopes: string[], reason: string) =>
  !scopes.length || scopes.some((s) => !DELETE_SCOPES[s])
    ? `Choose from ${Object.keys(DELETE_SCOPES).join(", ")}.`
    : reason.trim().length < 5
      ? "Tell us why, in a sentence."
      : null;
export const DELETION_FLOW: Record<string, string[]> = {
  requested: ["approved", "rejected", "withdrawn"],
  approved: ["executed"],
  rejected: [],
  executed: [],
  withdrawn: [],
};
export const canMove = (from: string, to: string) => (DELETION_FLOW[from] ?? []).includes(to);
export const deletionDue = (createdAt: Date, now: Date) =>
  Math.max(0, 30 - Math.floor((now.getTime() - createdAt.getTime()) / DAY)); // Data Protection Act: reply within 30 days
/** PRV017: what withdrawing consent switches off. */
export function withdrawalEffects(category: string): string[] {
  switch (category) {
    case "marketing":
      return ["stop_marketing", "clear_marketing_setting"];
    case "sharing":
      return ["revoke_sharing_grants", "stop_guardian_sharing"];
    case "analytics":
      return ["stop_analytics"];
    case "ai":
      return ["opt_out_ai"];
    case "*":
      return [
        "stop_marketing",
        "clear_marketing_setting",
        "revoke_sharing_grants",
        "stop_guardian_sharing",
        "stop_analytics",
        "opt_out_ai",
      ];
    default:
      return [];
  }
}
export const WITHDRAW_CATEGORIES = ["marketing", "sharing", "analytics", "ai", "*"];
/** PRV019 / PRV020: privacy incident severity → who must act and by when. */
export const SEVERITIES = ["low", "medium", "high", "critical"];
export const regulatorDeadline = (discoveredAt: Date) =>
  new Date(discoveredAt.getTime() + 72 * HOUR);
export function escalationTier(
  severity: string,
  affected: number,
  special: boolean,
): "log" | "officer" | "executive" | "regulator" {
  if (severity === "critical" || special || affected >= 100) return "regulator";
  if (severity === "high" || affected >= 20) return "executive";
  if (severity === "medium" || affected >= 1) return "officer";
  return "log";
}
export const hoursLeft = (deadline: Date, now: Date) =>
  Math.round((deadline.getTime() - now.getTime()) / HOUR);
export const incidentProblem = (
  title: string,
  description: string,
  severity: string,
  discoveredAt: Date,
  now: Date,
) =>
  title.trim().length < 5
    ? "Give the incident a title."
    : description.trim().length < 20
      ? "Describe what happened (at least a sentence or two)."
      : !SEVERITIES.includes(severity)
        ? `Severity is ${SEVERITIES.join(", ")}.`
        : discoveredAt.getTime() > now.getTime() + HOUR
          ? "Discovery time cannot be in the future."
          : null;
export const INCIDENT_FLOW: Record<string, string[]> = {
  open: ["contained", "closed"],
  contained: ["closed", "open"],
  closed: [],
};
/** PRV018: Article-30 style record completeness. */
export const BASES = [
  "consent",
  "contract",
  "legal_obligation",
  "legitimate_interest",
  "public_task",
  "vital_interest",
];
export function processingProblem(p: {
  name: string;
  purpose: string;
  legalBasis: string;
  dataCategories: string[];
  dataSubjects: string[];
  recipients: string[];
  retention: string;
}): string | null {
  if (p.name.trim().length < 3) return "Name the activity.";
  if (p.purpose.trim().length < 10) return "State the purpose clearly.";
  if (!BASES.includes(p.legalBasis)) return `Lawful basis is one of ${BASES.join(", ")}.`;
  if (!p.dataCategories.length) return "List the data categories.";
  if (!p.dataSubjects.length) return "Say whose data it is (students, staff…).";
  if (p.retention.trim().length < 3) return "State the retention period.";
  return null;
}
export const reviewOverdue = (reviewedAt: Date | null, now: Date, days = 365) =>
  !reviewedAt || now.getTime() - reviewedAt.getTime() > days * DAY;
/** PRV021 */
export const REVIEW_FLOW: Record<string, string[]> = {
  requested: ["approved", "changes_required", "rejected"],
  changes_required: ["requested"],
  approved: [],
  rejected: [],
};
export const reviewNeedsAssessment = (collectsPersonalData: boolean, summary: string) =>
  collectsPersonalData && /special|health|biometric|child|minor|location|disab/i.test(summary);
/** PRV022 */
export const disclosureProblem = (d: {
  feature: string;
  provider: string;
  dataSent: string[];
  retention: string;
}) =>
  !/^[a-z][a-z0-9._-]{2,40}$/.test(d.feature)
    ? "Feature keys are lowercase, e.g. support.chatbot."
    : d.provider.trim().length < 2
      ? "Name the provider (or 'in-house')."
      : !d.dataSent.length
        ? "List what data the feature uses."
        : d.retention.trim().length < 3
          ? "State how long the data is kept."
          : null;
/** PRV023 */
export const chatCutoff = (now: Date, days: number) => new Date(now.getTime() - days * DAY);
export const chatRetentionProblem = (days: number) =>
  !Number.isInteger(days) || days < 7 || days > 730 ? "Keep chats between 7 and 730 days." : null;
/** PRV026 */
export const GUARDIAN_SCOPES = ["attendance", "grades", "fees", "timetable", "conduct"];
export const GUARDIAN_NEVER = ["counselling", "medical", "support_tickets", "disciplinary_notes"];
export function guardianProblem(g: {
  scopes: string[];
  relationship: string;
  studentIsAdult: boolean;
  learnerConsented: boolean;
  guardianRole: string;
}): string | null {
  if (g.guardianRole !== "OBSERVER") return "A guardian signs in with an observer account.";
  if (!g.scopes.length || g.scopes.some((s) => !GUARDIAN_SCOPES.includes(s)))
    return `Scopes are ${GUARDIAN_SCOPES.join(", ")} (counselling, medical and support records are never shared).`;
  if (g.relationship.trim().length < 3) return "State the relationship.";
  if (g.studentIsAdult && !g.learnerConsented)
    return "The learner is an adult: they must agree to this sharing first.";
  return null;
}
export const guardianMay = (
  l: { scopes: string[]; verifiedAt: Date | null; expiresAt: Date | null; revokedAt: Date | null },
  scope: string,
  now: Date,
) =>
  !!l.verifiedAt &&
  !l.revokedAt &&
  (!l.expiresAt || l.expiresAt > now) &&
  l.scopes.includes(scope) &&
  !GUARDIAN_NEVER.includes(scope);
/** PRV027 */
export const EXAMINER_CATEGORIES = [
  "papers",
  "scripts",
  "marks",
  "moderation_reports",
  "syllabus",
  "student_names",
];
export const examinerProblem = (cats: string[], days: number) =>
  !cats.length || cats.some((c) => !EXAMINER_CATEGORIES.includes(c))
    ? `Categories are ${EXAMINER_CATEGORIES.join(", ")}.`
    : days < 1 || days > 90
      ? "Examiner access lasts 1 to 90 days."
      : null;
export const examinerMay = (
  r: { categories: string[]; expiresAt: Date; revokedAt: Date | null },
  category: string,
  now: Date,
) => !r.revokedAt && r.expiresAt > now && r.categories.includes(category);
export const maskName = (n: string, anonymise: boolean, index: number) =>
  anonymise ? `Candidate ${String(index + 1).padStart(3, "0")}` : n;
/** PRV029 */
export type Mod = {
  code: string;
  version: number;
  requiredRoles: string[];
  dueDays: number;
  active: boolean;
};
export function trainingStatus(
  mods: Mod[],
  acks: { moduleCode: string; version: number }[],
  role: string,
  since: Date,
  now: Date,
) {
  return mods
    .filter((m) => m.active && (m.requiredRoles.includes(role) || m.requiredRoles.includes("*")))
    .map((m) => {
      const done = acks.some((a) => a.moduleCode === m.code && a.version >= m.version),
        due = new Date(since.getTime() + m.dueDays * DAY);
      return { code: m.code, version: m.version, done, dueBy: due, overdue: !done && due < now };
    });
}
export const trainingProblem = (code: string, title: string, roles: string[], dueDays: number) =>
  !/^[A-Z][A-Z0-9_-]{2,20}$/.test(code)
    ? "Module codes are capitals, e.g. DPA-BASICS."
    : title.trim().length < 5
      ? "Give the module a title."
      : !roles.length
        ? "Say which roles must complete it ('*' for everyone)."
        : dueDays < 1 || dueDays > 365
          ? "Due within 1 to 365 days."
          : null;
/** PRV030 */
export function privacyScore(m: {
  inventoryReviewedPct: number;
  deletionOnTimePct: number;
  trainingCompletePct: number;
  processorsDpaOkPct: number;
  openIncidentsOverdue: number;
  recordsReviewedPct: number;
}) {
  const penalty = Math.min(30, m.openIncidentsOverdue * 10);
  const avg =
    (m.inventoryReviewedPct +
      m.deletionOnTimePct +
      m.trainingCompletePct +
      m.processorsDpaOkPct +
      m.recordsReviewedPct) /
    5;
  return Math.max(0, Math.round(avg - penalty));
}
export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 100);
export const scoreBand = (s: number) =>
  s >= 85 ? "strong" : s >= 65 ? "adequate" : s >= 40 ? "weak" : "poor";
/** GOV */
export const CLASSES = ["public", "internal", "confidential", "restricted"];
export const DOMAINS = [
  "admissions",
  "learning",
  "assessment",
  "finance",
  "hr",
  "library",
  "support",
  "security",
  "other",
];
export const assetProblem = (name: string, domain: string, cls: string, description: string) =>
  name.trim().length < 3
    ? "Name the dataset."
    : !DOMAINS.includes(domain)
      ? `Domain is one of ${DOMAINS.join(", ")}.`
      : !CLASSES.includes(cls)
        ? `Classification is one of ${CLASSES.join(", ")}.`
        : description.trim().length < 10
          ? "Describe what the dataset holds."
          : null;
export const OWNER_KINDS = ["owner", "steward"];
export const ownerConflict = (
  existing: { userId: string; kind: string }[],
  userId: string,
  kind: string,
) =>
  existing.some((e) => e.userId === userId && e.kind !== kind)
    ? "The owner and steward of a dataset must be different people."
    : existing.some((e) => e.userId === userId && e.kind === kind)
      ? "Already assigned."
      : kind === "owner" && existing.some((e) => e.kind === "owner")
        ? "Transfer the ownership instead of adding a second owner."
        : null;
export const RULE_KINDS = ["required", "regex", "range", "unique", "max_length", "one_of"];
export function ruleProblem(r: {
  code: string;
  entity: string;
  field?: string;
  kind: string;
  params: Record<string, unknown>;
}): string | null {
  if (!/^[A-Z][A-Z0-9_-]{2,30}$/.test(r.code)) return "Rule codes are capitals, e.g. STU-EMAIL-1.";
  if (!RULE_KINDS.includes(r.kind)) return `Kind is one of ${RULE_KINDS.join(", ")}.`;
  if (r.kind !== "unique" && !r.field) return "Name the field.";
  if (r.kind === "regex") {
    try {
      new RegExp(String(r.params.pattern ?? ""));
    } catch {
      return "That pattern is not valid.";
    }
    if (!r.params.pattern) return "Give a pattern.";
  }
  if (r.kind === "range" && typeof r.params.min !== "number" && typeof r.params.max !== "number")
    return "Give a min or a max.";
  if (r.kind === "one_of" && !Array.isArray(r.params.values)) return "Give the allowed values.";
  return null;
}
export function ruleFails(kind: string, params: Record<string, unknown>, value: unknown): boolean {
  switch (kind) {
    case "required":
      return value === null || value === undefined || String(value).trim() === "";
    case "regex":
      return (
        value !== null &&
        value !== undefined &&
        !new RegExp(String(params.pattern)).test(String(value))
      );
    case "range": {
      const n = Number(value);
      return (
        Number.isNaN(n) ||
        (typeof params.min === "number" && n < params.min) ||
        (typeof params.max === "number" && n > params.max)
      );
    }
    case "max_length":
      return String(value ?? "").length > Number(params.max ?? 255);
    case "one_of":
      return !(params.values as unknown[]).map(String).includes(String(value));
    default:
      return false;
  }
}
export const duplicates = (values: unknown[]) => {
  const seen = new Map<string, number>();
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    const k = String(v).toLowerCase();
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([k, n]) => ({ value: k, count: n }));
};
/** GOV008 lineage: all assets upstream or downstream of one, safe against cycles. */
export function reach(
  edges: { from: string; to: string }[],
  start: string,
  dir: "up" | "down",
  limit = 200,
): string[] {
  const seen = new Set<string>([start]),
    out: string[] = [],
    q = [start];
  while (q.length && out.length < limit) {
    const cur = q.shift()!;
    for (const e of edges) {
      const [a, b] = dir === "down" ? [e.from, e.to] : [e.to, e.from];
      if (a === cur && !seen.has(b)) {
        seen.add(b);
        out.push(b);
        q.push(b);
      }
    }
  }
  return out;
}
export const wouldCycle = (edges: { from: string; to: string }[], from: string, to: string) =>
  from === to || reach(edges, to, "down").includes(from);
/** GOV010 / GOV012 / GOV013 / GOV014: two-person workflows. */
export const twoPerson = (requesterId: string, approverId: string) =>
  requesterId === approverId ? "A second person must approve this." : null;
export const ARCHIVE_FLOW: Record<string, string[]> = {
  requested: ["approved", "rejected"],
  approved: ["done"],
  rejected: [],
  done: [],
};
export const certificateNo = (now: Date, seq: number) =>
  `DSP-${now.getUTCFullYear()}-${String(seq).padStart(4, "0")}`;
export const exportProblem = (dataset: string, purpose: string) =>
  dataset.trim().length < 3
    ? "Name the dataset."
    : purpose.trim().length < 10
      ? "State the purpose of the export."
      : null;
export const expiryFrom = (now: Date, hours: number) => new Date(now.getTime() + hours * HOUR);
export const SHARING_BASES = [
  "consent",
  "contract",
  "legal_obligation",
  "regulator_request",
  "court_order",
];
export const sharingApprovalProblem = (
  recipient: string,
  dataset: string,
  purpose: string,
  basis: string,
  agreementRef: string | undefined,
) =>
  recipient.trim().length < 3
    ? "Name the recipient."
    : dataset.trim().length < 3
      ? "Name the dataset."
      : purpose.trim().length < 10
        ? "State the purpose."
        : !SHARING_BASES.includes(basis)
          ? `Basis is one of ${SHARING_BASES.join(", ")}.`
          : basis === "contract" && !agreementRef?.trim()
            ? "Quote the agreement reference."
            : null;
/** GOV011 */
export const holdProblem = (
  recordClass: string,
  recordId: string,
  reference: string,
  reason: string,
) =>
  !/^[a-z_]{3,40}$/.test(recordClass)
    ? "Record class is lowercase, e.g. student."
    : recordId.trim().length < 3
      ? "Give the record id."
      : reference.trim().length < 3
        ? "Quote the case or request reference."
        : reason.trim().length < 5
          ? "State the reason for the hold."
          : null;
/** GOV016 */
export function reconcile(left: string[], right: string[]) {
  const l = new Set(left),
    r = new Set(right);
  return { onlyLeft: left.filter((x) => !r.has(x)), onlyRight: right.filter((x) => !l.has(x)) };
}
/** GOV020 */
export const GOVERNANCE_ACTIONS = [
  "DATA_ASSET",
  "DATA_OWNER",
  "DATA_STEWARD",
  "DATA_QUALITY",
  "DATA_LINEAGE",
  "ARCHIVAL",
  "RECORD_HOLD",
  "DISPOSAL",
  "EXPORT_",
  "SHARING_APPROVAL",
  "OWNERSHIP_TRANSFER",
  "PRIVACY_",
  "DELETION_",
  "CONSENT_WITHDRAWN",
  "RETENTION_",
];
export const isGovernanceAction = (a: string) => GOVERNANCE_ACTIONS.some((p) => a.startsWith(p));
