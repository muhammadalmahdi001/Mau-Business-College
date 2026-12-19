// A37 REG — pure rules for the compliance register: citations, version history, applicability, feature / course / assessment mapping, owners, review schedule and history, retention links,
// evidence snapshots (access control, security tests, accessibility tests) and sign-off. No database or express imports; "now" is passed in.
import { createHash } from "node:crypto";
const DAY = 86_400_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const REG_ROLES = ["QA_OFFICER", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"];
export const REG_READ = [
  ...REG_ROLES,
  "DEPUTY_PRINCIPAL",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "ICT_ADMIN",
];

/* ---- REG002 citations ---- */
export const CITATION_KINDS = ["clause", "section", "page", "url"] as const;
export function citationProblem(c: {
  kind: string;
  reference: string;
  document: string;
  version: string;
  quote?: string;
  url?: string;
}): string | null {
  if (!(CITATION_KINDS as readonly string[]).includes(c.kind))
    return `Kind must be one of ${CITATION_KINDS.join(", ")}.`;
  if (c.reference.trim().length < 1 || c.reference.length > 80)
    return "Give the clause, section or page reference (up to 80 characters).";
  if (c.document.trim().length < 3)
    return "Name the regulation or standard the citation comes from.";
  if (c.version.trim().length < 1) return "Say which edition or version (e.g. 2023 revision).";
  if ((c.quote ?? "").length > 300) return "Quote at most 300 characters; link to the rest.";
  if (c.kind === "url" && !/^https:\/\/[^\s]+$/i.test(c.url ?? ""))
    return "A URL citation needs an https:// address.";
  return null;
}
export const citationLabel = (c: {
  document: string;
  version: string;
  kind: string;
  reference: string;
}) => `${c.document} (${c.version}), ${c.kind} ${c.reference}`;
export const citationState = (cs: { verifiedAt: Date | null }[]) =>
  !cs.length ? "none" : cs.some((c) => c.verifiedAt) ? "verified" : "unverified";
export const citationVerifyProblem = (verifierId: string, addedById: string, role: string) =>
  !REG_ROLES.includes(role)
    ? "Only the quality office, registrar or principal can verify a citation."
    : verifierId === addedById
      ? "A second person must verify the citation."
      : null;

/* ---- REG003 versions ---- */
export type Snapshot = {
  requirement: string;
  regulator: string;
  category: string;
  mandatory: boolean;
  sourceDocument: string | null;
  sourceVersion: string | null;
  effectiveFrom: string | null;
};
export function diffSnapshots(a: Snapshot, b: Snapshot) {
  const out: { field: string; from: unknown; to: unknown }[] = [];
  for (const k of Object.keys(b) as (keyof Snapshot)[])
    if (a[k] !== b[k]) out.push({ field: k, from: a[k], to: b[k] });
  return out;
}
export const revisionProblem = (changes: number, note: string) =>
  changes === 0
    ? "Nothing changed, so there is nothing to record."
    : note.trim().length < 5
      ? "Say what changed in the regulation and why (5+ characters)."
      : null;
export const SUBSTANTIVE = ["requirement", "mandatory", "sourceVersion", "effectiveFrom"];
export const needsReReview = (changed: string[]) => changed.some((f) => SUBSTANTIVE.includes(f));
export const versionLabel = (v: number) => `v${v}`;

/* ---- REG004 applicability ---- */
export const APPLICABILITY = [
  "applicable",
  "not_applicable",
  "conditional",
  "under_review",
] as const;
export function applicabilityProblem(
  a: { status: string; reason: string; appliesTo: string[] },
  ctx: { mandatory: boolean; role: string },
): string | null {
  if (!(APPLICABILITY as readonly string[]).includes(a.status))
    return `Status must be one of ${APPLICABILITY.join(", ")}.`;
  if (["not_applicable", "conditional"].includes(a.status) && a.reason.trim().length < 15)
    return "Explain why (15+ characters) — an inspector will ask.";
  if (a.status === "conditional" && !a.appliesTo.length)
    return "Say what it applies to (programmes, study modes or facilities).";
  if (
    a.status === "not_applicable" &&
    ctx.mandatory &&
    !["PRINCIPAL", "SUPER_ADMIN"].includes(ctx.role)
  )
    return "Only the principal can declare a mandatory requirement not applicable.";
  return null;
}
export const applicabilityStale = (decidedAt: Date, reviewDays: number, now: Date) =>
  now.getTime() - decidedAt.getTime() > reviewDays * DAY;
export const effectiveApplicability = (rows: { status: string }[]) =>
  rows.length ? rows[0].status : "under_review";

/* ---- REG005 feature mapping ---- */
export const FEATURE_CODE = /^[A-Z]{2,6}\d{3}$/;
export const featureMapProblem = (
  code: string,
  catalogue: Record<string, string>,
  existing: string[],
) =>
  !FEATURE_CODE.test(code)
    ? "Feature codes look like SEC001 or LMS014."
    : !catalogue[code]
      ? `${code} is not in the feature register.`
      : existing.includes(code)
        ? "That feature is already mapped to this requirement."
        : null;
export function featureCoverage(
  reqs: { id: string; mandatory: boolean }[],
  maps: { requirementId: string }[],
) {
  const m = new Set(maps.map((x) => x.requirementId));
  const unmapped = reqs.filter((r) => !m.has(r.id));
  return {
    total: reqs.length,
    mapped: reqs.length - unmapped.length,
    unmappedMandatory: unmapped.filter((r) => r.mandatory).map((r) => r.id),
    pct: reqs.length ? Math.round(((reqs.length - unmapped.length) / reqs.length) * 100) : 0,
  };
}

/* ---- REG006 / REG007 course and assessment mapping ---- */
export const COMPLIANCE_TARGETS = [
  "programme",
  "course",
  "unit",
  "competency",
  "assessment",
] as const;
export function inheritedFor(programmeReqs: string[], unitReqs: string[], courseReqs: string[]) {
  const all = new Map<string, "programme" | "unit" | "course">();
  for (const r of programmeReqs) all.set(r, "programme");
  for (const r of unitReqs) all.set(r, "unit");
  for (const r of courseReqs) all.set(r, "course");
  return [...all].map(([requirementId, via]) => ({ requirementId, via }));
}
export const bulkMapProblem = (targets: number, requirementIds: number) =>
  targets < 1
    ? "Choose at least one course."
    : targets > 200
      ? "Map at most 200 courses at a time."
      : requirementIds < 1
        ? "Choose at least one requirement."
        : requirementIds > 20
          ? "Map at most 20 requirements at a time."
          : null;
export const assessmentCategories = (type: string) =>
  type === "EXAM" || type === "CAT" ? ["assessment"] : ["assessment", "course_material"];
export function assessmentCoverage(
  assessments: { id: string; mapped: number }[],
  required: number,
) {
  const gaps = assessments.filter((a) => a.mapped < required).map((a) => a.id);
  return { total: assessments.length, covered: assessments.length - gaps.length, gaps };
}

/* ---- REG011 responsibility ---- */
export const OWNER_KINDS = ["owner", "reviewer", "backup"] as const;
export function ownerProblem(o: {
  kind: string;
  userRole: string;
  active: boolean;
  requirementCategory: string;
  existingKinds: string[];
}): string | null {
  if (!(OWNER_KINDS as readonly string[]).includes(o.kind))
    return `Kind must be one of ${OWNER_KINDS.join(", ")}.`;
  if (!o.active) return "That person's account is not active.";
  if (["STUDENT", "OBSERVER", "ALUMNUS", "EMPLOYER"].includes(o.userRole))
    return "A requirement must be owned by a member of staff.";
  if (o.kind === "owner" && o.existingKinds.includes("owner"))
    return "This requirement already has an owner; transfer it instead.";
  return null;
}
export const ownerGaps = (
  reqs: { id: string; mandatory: boolean }[],
  owners: { requirementId: string; kind: string; active: boolean }[],
) =>
  reqs
    .filter((r) => !owners.some((o) => o.requirementId === r.id && o.kind === "owner" && o.active))
    .map((r) => ({ id: r.id, mandatory: r.mandatory }));
export const reviewerConflict = (ownerId: string, reviewerId: string) =>
  ownerId === reviewerId ? "The reviewer must be a different person from the owner." : null;

/* ---- REG012 review schedule ---- */
export const CADENCE_DAYS: Record<string, number> = {
  general: 365,
  odel: 180,
  facility: 365,
  ict: 180,
  learner_support: 365,
  assessment: 180,
  course_material: 365,
};
export const nextReviewFrom = (category: string, reviewedAt: Date, mandatory: boolean) =>
  new Date(
    reviewedAt.getTime() +
      (mandatory ? Math.min(CADENCE_DAYS[category] ?? 365, 180) : (CADENCE_DAYS[category] ?? 365)) *
        DAY,
  );
export const reviewDateProblem = (next: Date, now: Date) =>
  next.getTime() < now.getTime() - DAY
    ? "The next review date cannot be in the past."
    : next.getTime() > now.getTime() + 3 * 365 * DAY
      ? "Reviews are due at least every three years."
      : null;
export function reviewBucket(
  next: Date | null,
  now: Date,
): "never" | "overdue" | "due_7" | "due_30" | "later" {
  if (!next) return "never";
  const d = (next.getTime() - now.getTime()) / DAY;
  return d < 0 ? "overdue" : d <= 7 ? "due_7" : d <= 30 ? "due_30" : "later";
}
export const REMINDER_DAYS = [30, 7, 0];
export const reminderFor = (next: Date, now: Date, sent: number[]) => {
  const d = Math.ceil((next.getTime() - now.getTime()) / DAY);
  return REMINDER_DAYS.filter((x) => d <= x && !sent.includes(x)).sort((a, b) => a - b)[0] ?? null;
};
export const escalateOverdue = (next: Date, now: Date) =>
  (now.getTime() - next.getTime()) / DAY > 14;
export const icsEvent = (r: { id: string; title: string; due: Date }) =>
  [
    "BEGIN:VEVENT",
    `UID:${r.id}@measur-compliance`,
    `DTSTAMP:${new Date(0).toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    `DTSTART;VALUE=DATE:${r.due.toISOString().slice(0, 10).replace(/-/g, "")}`,
    `SUMMARY:${r.title.replace(/[,;\n]/g, " ").slice(0, 120)}`,
    "END:VEVENT",
  ].join("\r\n");

/* ---- REG023 review history / REG030 sign-off ---- */
export const OUTCOMES = ["confirmed", "updated", "issue_found"] as const;
export function reviewProblem(
  r: { outcome: string; notes: string; nextDue: Date; evidenceCount: number },
  now: Date,
): string | null {
  if (!(OUTCOMES as readonly string[]).includes(r.outcome))
    return `Outcome must be one of ${OUTCOMES.join(", ")}.`;
  if (r.notes.trim().length < 10) return "Record what you checked (10+ characters).";
  if (r.outcome === "confirmed" && r.evidenceCount < 1)
    return "Confirming a requirement needs at least one piece of evidence on file.";
  return reviewDateProblem(r.nextDue, now);
}
export function reviewTimeline(
  rs: { id: string; reviewedAt: Date; outcome: string; reviewerId: string; signedOff: boolean }[],
) {
  const s = [...rs].sort((a, b) => b.reviewedAt.getTime() - a.reviewedAt.getTime());
  return {
    reviews: s,
    confirmed: s.filter((r) => r.outcome === "confirmed").length,
    issues: s.filter((r) => r.outcome === "issue_found").length,
    lastConfirmedAt: s.find((r) => r.outcome === "confirmed")?.reviewedAt ?? null,
  };
}
export function signOffProblem(s: {
  reviewerId: string;
  signerId: string;
  signerRole: string;
  outcome: string;
  evidenceCount: number;
  citationState: string;
  applicability: string;
  alreadySigned: boolean;
}): string | null {
  if (s.alreadySigned) return "This review has already been signed off.";
  if (!["PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"].includes(s.signerRole))
    return "Only the principal or quality office can sign off a compliance review.";
  if (s.signerId === s.reviewerId)
    return "A second person must sign off; you carried out the review.";
  if (s.outcome === "issue_found")
    return "A review that found an issue cannot be signed off until it is resolved and re-reviewed.";
  if (s.evidenceCount < 1) return "Sign-off needs evidence on file.";
  if (s.citationState !== "verified") return "Sign-off needs a verified source citation.";
  if (s.applicability === "under_review")
    return "Decide whether the requirement applies before signing off.";
  return null;
}

/* ---- REG026 retention mapping ---- */
export const retentionLinkProblem = (l: { recordClass: string; minDays: number | null }) =>
  !/^[a-z_]{3,50}$/.test(l.recordClass)
    ? "Use a record-class name such as support_attachments."
    : l.minDays !== null && (!Number.isInteger(l.minDays) || l.minDays < 1 || l.minDays > 365 * 30)
      ? "Minimum retention must be 1 day to 30 years."
      : null;
export function retentionCompliance(
  links: {
    requirementId: string;
    recordClass: string;
    minDays: number | null;
    maxDays?: number | null;
  }[],
  rules: { recordClass: string; retainDays: number; enabled: boolean; action: string }[],
) {
  return links.map((l) => {
    const r = rules.find((x) => x.recordClass === l.recordClass);
    if (!r)
      return { ...l, ok: false, problem: "No retention rule is defined for this record class." };
    if (l.minDays !== null && r.retainDays < l.minDays)
      return {
        ...l,
        ok: false,
        problem: `Kept ${r.retainDays} days but the requirement needs at least ${l.minDays}.`,
      };
    if (l.maxDays != null && r.retainDays > l.maxDays)
      return {
        ...l,
        ok: false,
        problem: `Kept ${r.retainDays} days but the requirement allows at most ${l.maxDays}.`,
      };
    if (!r.enabled && r.action !== "review")
      return { ...l, ok: false, problem: "The rule exists but is switched off." };
    return { ...l, ok: true, problem: null as string | null };
  });
}

/* ---- REG027–029 evidence snapshots and test records ---- */
export type AccessFacts = {
  roleCounts: Record<string, number>;
  privilegedActive: number;
  privilegedWithMfa: number;
  staffMfaPolicy: boolean;
  lastAccessReviewAt: Date | null;
  lastPrivilegedReviewAt: Date | null;
  serviceAccounts: number;
  serviceAccountsOverScoped: number;
  sessionTimeoutMinutes: number;
  idleTimeoutMinutes: number;
  lockoutEnabled: boolean;
  dormantAccounts: number;
};
export function accessEvidence(f: AccessFacts, now: Date) {
  const mfaPct = f.privilegedActive
      ? Math.round((f.privilegedWithMfa / f.privilegedActive) * 100)
      : 100,
    ageDays = (d: Date | null) => (d ? Math.floor((now.getTime() - d.getTime()) / DAY) : null);
  const findings = [
    mfaPct < 100 && `${f.privilegedActive - f.privilegedWithMfa} privileged account(s) without MFA`,
    (ageDays(f.lastAccessReviewAt) ?? 9999) > 190 && "no data-access review in the last six months",
    (ageDays(f.lastPrivilegedReviewAt) ?? 9999) > 190 &&
      "no privileged-access review in the last six months",
    f.serviceAccountsOverScoped > 0 &&
      `${f.serviceAccountsOverScoped} over-scoped service account(s)`,
    f.dormantAccounts > 0 && `${f.dormantAccounts} dormant account(s)`,
    f.idleTimeoutMinutes === 0 && "no idle session timeout",
  ].filter(Boolean) as string[];
  return {
    summary: {
      ...f,
      privilegedMfaPct: mfaPct,
      accessReviewAgeDays: ageDays(f.lastAccessReviewAt),
      privilegedReviewAgeDays: ageDays(f.lastPrivilegedReviewAt),
    },
    findings,
    status: findings.length ? "attention" : "satisfactory",
  };
}
export const snapshotHash = (summary: object, at: Date) =>
  sha256(JSON.stringify({ summary, at: at.toISOString() }));
export const SECURITY_KINDS = [
    "pentest",
    "vulnerability_scan",
    "acceptance",
    "restore_test",
    "code_review",
  ] as const,
  ACCESSIBILITY_KINDS = [
    "automated",
    "manual",
    "screen_reader",
    "keyboard",
    "colour_contrast",
  ] as const;
export type Findings = { critical: number; high: number; medium: number; low: number };
export function testRecordProblem(
  t: {
    family: string;
    kind: string;
    area: string;
    performedAt: Date;
    findings: Findings;
    passed: boolean;
    reportRef: string;
    standard?: string;
  },
  now: Date,
): string | null {
  const kinds: readonly string[] =
    t.family === "security"
      ? SECURITY_KINDS
      : t.family === "accessibility"
        ? ACCESSIBILITY_KINDS
        : [];
  if (!kinds.length) return "Family must be security or accessibility.";
  if (!kinds.includes(t.kind)) return `Kind must be one of ${kinds.join(", ")}.`;
  if (t.area.trim().length < 3) return "Say what was tested (system, page or area).";
  if (t.performedAt > new Date(now.getTime() + DAY))
    return "The test date cannot be in the future.";
  if (t.reportRef.trim().length < 3)
    return "Reference the report (file name, link or document number).";
  if (Object.values(t.findings).some((n) => !Number.isInteger(n) || n < 0))
    return "Finding counts must be whole numbers, 0 or more.";
  if (t.passed && (t.findings.critical > 0 || t.findings.high > 0))
    return "A test with open critical or high findings cannot be recorded as passed.";
  if (t.family === "accessibility" && !/^WCAG \d\.\d (A|AA|AAA)$/.test(t.standard ?? ""))
    return 'Name the standard, e.g. "WCAG 2.1 AA".';
  return null;
}
export const retestDue = (t: { performedAt: Date; kind: string; passed: boolean }) =>
  new Date(
    t.performedAt.getTime() +
      (t.passed ? (t.kind === "pentest" ? 365 : t.kind === "vulnerability_scan" ? 90 : 180) : 30) *
        DAY,
  );
export function testEvidence(
  records: {
    family: string;
    kind: string;
    area: string;
    performedAt: Date;
    findings: Findings;
    passed: boolean;
  }[],
  now: Date,
  family: string,
) {
  const rs = records.filter((r) => r.family === family),
    latest = new Map<string, (typeof rs)[number]>();
  for (const r of [...rs].sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime()))
    latest.set(`${r.kind}|${r.area}`, r);
  const cur = [...latest.values()],
    stale = cur.filter((r) => now.getTime() > retestDue(r).getTime()),
    failing = cur.filter((r) => !r.passed),
    open = cur.reduce(
      (a, r) => ({
        critical: a.critical + r.findings.critical,
        high: a.high + r.findings.high,
        medium: a.medium + r.findings.medium,
        low: a.low + r.findings.low,
      }),
      { critical: 0, high: 0, medium: 0, low: 0 },
    );
  return {
    tests: rs.length,
    current: cur.length,
    failing: failing.map((r) => `${r.kind}: ${r.area}`),
    overdueRetest: stale.map((r) => `${r.kind}: ${r.area}`),
    openFindings: open,
    status: !cur.length
      ? "no_evidence"
      : failing.length || open.critical || open.high
        ? "attention"
        : stale.length
          ? "retest_due"
          : "satisfactory",
  };
}
export const requiredAccessibilityAreas = [
  "sign-in",
  "student dashboard",
  "course page",
  "assignment submission",
  "quiz",
  "support",
  "forms",
];
export const accessibilityCoverage = (records: { area: string; passed: boolean }[]) => ({
  covered: requiredAccessibilityAreas.filter((a) =>
    records.some((r) => r.area.toLowerCase().includes(a) && r.passed),
  ),
  missing: requiredAccessibilityAreas.filter(
    (a) => !records.some((r) => r.area.toLowerCase().includes(a) && r.passed),
  ),
});
