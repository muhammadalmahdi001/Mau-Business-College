// A45 INT — pure rules for the academic-integrity services: policy acknowledgement, permitted resources and AI use, learner declarations, citation checks, evidence chain, explanations, human review, confidentiality, repeat incidents, remediation, authenticity measures, question exposure, false positives and reporting. No database here.
import { createHash } from "node:crypto";

const DAY = 86_400_000;
const lc = (s: string) => s.trim().toLowerCase();
const uniq = <T>(a: T[]) => [...new Set(a)];

/* INT002 acknowledgement */
export const ACK_PHRASE = "I have read and understood the academic integrity policy.";
export const ackProblem = (statement: string): string | null =>
  lc(statement).replace(/\s+/g, " ") === lc(ACK_PHRASE)
    ? null
    : `Type the acknowledgement exactly: "${ACK_PHRASE}"`;
export const pendingAcks = (
  policies: { id: string; title: string; version: number }[],
  acks: { policyId: string; version: number }[],
) => policies.filter((p) => !acks.some((a) => a.policyId === p.id && a.version >= p.version));

/* INT003 permitted resources */
export const RESOURCES = [
  "notes",
  "textbook",
  "course_materials",
  "calculator",
  "dictionary",
  "internet",
  "code_editor",
  "past_papers",
  "ai_tools",
] as const;
export const CLOSED_BOOK_OK = ["calculator", "dictionary"] as const;
export const COLLAB = ["none", "discussion_only", "group_allowed"] as const;
export type ResourceDecl = { openBook: boolean; resources: string[]; collaboration: string };
export function resourceProblem(d: ResourceDecl): string | null {
  const bad = d.resources.filter((r) => !(RESOURCES as readonly string[]).includes(r));
  if (bad.length) return `Unknown resource: ${bad.join(", ")}.`;
  if (!(COLLAB as readonly string[]).includes(d.collaboration))
    return `Collaboration must be one of ${COLLAB.join(", ")}.`;
  if (!d.openBook) {
    const extra = d.resources.filter((r) => !(CLOSED_BOOK_OK as readonly string[]).includes(r));
    if (extra.length)
      return `A closed-book assessment can only allow ${CLOSED_BOOK_OK.join(" and ")}; remove ${extra.join(", ")} or mark it open book.`;
  }
  return null;
}
export const resourceSummary = (d: ResourceDecl) =>
  `${d.openBook ? "Open book" : "Closed book"}. Allowed: ${d.resources.length ? d.resources.map((r) => r.replace(/_/g, " ")).join(", ") : "nothing beyond the paper"}. Working with others: ${({ none: "not allowed", discussion_only: "discussion only, write your own answer", group_allowed: "allowed" } as Record<string, string>)[d.collaboration] ?? d.collaboration}.`;

/* INT004 AI-use */
export const AI_LEVELS = ["none", "planning", "editing", "full"] as const;
export const AI_USES = [
  "brainstorm",
  "outline",
  "explain_concepts",
  "grammar_check",
  "code_help",
  "draft_text",
] as const;
const LEVEL_USES: Record<string, readonly string[]> = {
  none: [],
  planning: ["brainstorm", "outline", "explain_concepts"],
  editing: ["brainstorm", "outline", "explain_concepts", "grammar_check"],
  full: AI_USES,
};
export type AiDecl = { level: string; allowedUses: string[]; disclosureRequired: boolean };
export function aiProblem(d: AiDecl): string | null {
  if (!(AI_LEVELS as readonly string[]).includes(d.level))
    return `AI level must be one of ${AI_LEVELS.join(", ")}.`;
  const bad = d.allowedUses.filter((u) => !(AI_USES as readonly string[]).includes(u));
  if (bad.length) return `Unknown AI use: ${bad.join(", ")}.`;
  if (d.level === "none" && d.allowedUses.length)
    return "AI is not allowed at this level, so no uses can be listed.";
  if (d.level !== "none" && !d.allowedUses.length)
    return "List what AI may be used for at this level.";
  const over = d.allowedUses.filter((u) => !LEVEL_USES[d.level].includes(u));
  if (over.length) return `At the "${d.level}" level AI cannot be used for ${over.join(", ")}.`;
  return null;
}
export const aiResourceConflict = (res: ResourceDecl | null, ai: AiDecl | null): string | null =>
  !res || !ai
    ? null
    : res.resources.includes("ai_tools") && ai.level === "none"
      ? "Resources allow AI tools but the AI declaration says no AI."
      : ai.level !== "none" && !res.resources.includes("ai_tools") && !res.openBook
        ? "The AI declaration allows AI but the assessment is closed book without AI tools."
        : null;
export const usesOutOfPolicy = (level: string, used: string[]) =>
  used.filter((u) => !(LEVEL_USES[level] ?? []).includes(u));

/* INT005 learner declarations */
export const DECL_KINDS = ["originality", "resources", "ai"] as const;
export type DeclContext = { resources: ResourceDecl | null; ai: AiDecl | null };
export function declarationProblem(
  kind: string,
  payload: Record<string, unknown>,
  ctx: DeclContext,
): string | null {
  if (!(DECL_KINDS as readonly string[]).includes(kind))
    return `Declaration must be one of ${DECL_KINDS.join(", ")}.`;
  if (kind === "originality") {
    if (typeof payload.original !== "boolean") return "Say whether this work is your own.";
    if (!payload.original && String(payload.explanation ?? "").trim().length < 10)
      return "If part of this work is not your own, explain what and whose.";
    return null;
  }
  if (kind === "resources") {
    const used = Array.isArray(payload.used) ? (payload.used as string[]) : null;
    if (!used) return "List the resources you used (an empty list if none).";
    if (!ctx.resources) return null;
    const bad = used.filter((u) => !ctx.resources!.resources.includes(u));
    return bad.length ? `These resources were not permitted: ${bad.join(", ")}.` : null;
  }
  if (typeof payload.used !== "boolean") return "Say whether you used AI.";
  if (!payload.used) return null;
  const uses = Array.isArray(payload.uses) ? (payload.uses as string[]) : [];
  if (!uses.length) return "List what you used AI for.";
  if (!ctx.ai || ctx.ai.level === "none")
    return "AI was not permitted for this assessment. Speak to your trainer before submitting.";
  const bad = usesOutOfPolicy(ctx.ai.level, uses);
  if (bad.length) return `AI was not permitted for: ${bad.join(", ")}.`;
  if (ctx.ai.disclosureRequired && String(payload.description ?? "").trim().length < 10)
    return "Describe how you used AI (at least 10 characters).";
  return null;
}
/** Kinds a learner must still declare before submitting. */
export const declarationGate = (ctx: DeclContext, done: string[]) =>
  [
    "originality",
    ...(ctx.resources ? ["resources"] : []),
    ...(ctx.ai && (ctx.ai.disclosureRequired || ctx.ai.level !== "none") ? ["ai"] : []),
  ].filter((k) => !done.includes(k));

/* INT008 citation completeness */
export type CitationCheck = {
  inText: number;
  references: number;
  hasReferenceList: boolean;
  missingReferences: string[];
  unusedReferences: string[];
  uncitedQuotes: number;
  score: number;
};
const NAME = "[A-Z][A-Za-z'’\\-]+";
const REF_HEAD = /^\s*(references|reference list|bibliography|works cited)\s*:?\s*$/im;
const surname = (s: string) =>
  lc(s.replace(/[^A-Za-z'’\- ]/g, ""))
    .split(/\s+/)
    .filter(Boolean)[0] ?? "";
export function checkCitations(text: string): CitationCheck {
  const m = REF_HEAD.exec(text);
  const body = m ? text.slice(0, m.index) : text;
  const refText = m ? text.slice(m.index + m[0].length) : "";
  const cited = new Set<string>(),
    numeric = new Set<string>();
  let inText = 0;
  for (const c of body.matchAll(
    new RegExp(
      `\\(?(${NAME})(?:\\s+(?:&|and)\\s+${NAME}|\\s+et al\\.?)?,?\\s*\\(?((?:19|20)\\d{2})[a-z]?(?:,\\s*pp?\\.\\s*[\\d\\-–]+)?\\)?`,
      "g",
    ),
  )) {
    cited.add(`${surname(c[1])} ${c[2]}`);
    inText++;
  }
  for (const c of body.matchAll(/\[(\d{1,3}(?:\s*[,\-–]\s*\d{1,3})*)\]/g))
    for (const n of c[1].split(/[,]/)) {
      const r = n.split(/[\-–]/).map((x) => Number(x.trim()));
      for (let i = r[0]; i <= (r[1] ?? r[0]); i++) numeric.add(String(i));
      inText++;
    }
  const listed = new Set<string>(),
    listedNum = new Set<string>();
  let references = 0;
  for (const line of refText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    references++;
    const n = /^\[?(\d{1,3})[\].)]\s/.exec(line);
    if (n) listedNum.add(n[1]);
    const y = /((?:19|20)\d{2})[a-z]?/.exec(line);
    const a = new RegExp(`^(?:\\[?\\d{1,3}[\\].)]\\s*)?(${NAME})`).exec(line);
    if (a && y) listed.add(`${surname(a[1])} ${y[1]}`);
  }
  const missing = [
    ...[...cited].filter((c) => !listed.has(c)),
    ...[...numeric].filter((n) => !listedNum.has(n)).map((n) => `[${n}]`),
  ];
  const unused = [
    ...[...listed].filter((l) => !cited.has(l)),
    ...[...listedNum].filter((n) => !numeric.has(n)).map((n) => `[${n}]`),
  ].filter(
    (u) =>
      !(
        listedNum.size &&
        listed.size &&
        /^\[/.test(u) === false &&
        listedNum.size > 0 &&
        cited.size === 0 &&
        numeric.size > 0
      ),
  );
  let uncited = 0;
  for (const q of body.matchAll(/[“"]([^”"]{40,}?)[”"]/g))
    if ((q[1].match(/\s+/g)?.length ?? 0) >= 7) {
      const after = body.slice((q.index ?? 0) + q[0].length, (q.index ?? 0) + q[0].length + 120);
      if (!/\(?[A-Z][A-Za-z'’\-]+.{0,40}(?:19|20)\d{2}|\[\d+\]/.test(after)) uncited++;
    }
  const hasList = !!m && references > 0;
  let score =
    100 -
    Math.min(60, missing.length * 15) -
    Math.min(15, unused.length * 5) -
    Math.min(30, uncited * 10) -
    (inText > 0 && !hasList ? 20 : 0);
  return {
    inText,
    references,
    hasReferenceList: hasList,
    missingReferences: missing,
    unusedReferences: unused,
    uncitedQuotes: uncited,
    score: Math.max(0, score),
  };
}
export const citationVerdict = (c: CitationCheck) =>
  c.score >= 85 ? "complete" : c.score >= 60 ? "needs_attention" : "incomplete";

/* INT011 evidence chain */
export const EVIDENCE_KINDS = [
  "submission",
  "similarity_report",
  "exam_log",
  "message",
  "witness_statement",
  "file",
  "other",
] as const;
export type EvidenceInput = {
  caseId: string;
  kind: string;
  title: string;
  description: string;
  sourceRef?: string | null;
  authorisationRef: string;
  collectedById: string;
};
export function evidenceProblem(i: Omit<EvidenceInput, "caseId" | "collectedById">): string | null {
  if (!(EVIDENCE_KINDS as readonly string[]).includes(i.kind))
    return `Evidence kind must be one of ${EVIDENCE_KINDS.join(", ")}.`;
  if (i.title.trim().length < 3) return "Give the evidence a title.";
  if (i.description.trim().length < 10)
    return "Describe what this evidence shows (at least 10 characters).";
  if (i.authorisationRef.trim().length < 3)
    return "Say who authorised collecting this (for example the case number or officer's authorisation).";
  return null;
}
export const evidenceHash = (prev: string | null, e: EvidenceInput & { createdAt: Date }) =>
  createHash("sha256")
    .update(prev ?? "GENESIS")
    .update(
      "\n" +
        JSON.stringify([
          e.caseId,
          e.kind,
          e.title,
          e.description,
          e.sourceRef ?? "",
          e.authorisationRef,
          e.collectedById,
          e.createdAt.toISOString(),
        ]),
    )
    .digest("hex");
export function verifyEvidenceChain(
  rows: (EvidenceInput & { createdAt: Date; contentHash: string; prevHash: string | null })[],
): { ok: boolean; brokenAt: number | null; problem: string | null } {
  let prev: string | null = null;
  for (const [i, r] of rows.entries()) {
    if ((r.prevHash ?? null) !== prev)
      return { ok: false, brokenAt: i, problem: "An earlier item was removed or replaced." };
    if (evidenceHash(prev, r) !== r.contentHash)
      return { ok: false, brokenAt: i, problem: "This item was changed after it was recorded." };
    prev = r.contentHash;
  }
  return { ok: true, brokenAt: null, problem: null };
}

/* INT014 responses and explanations */
export const MIN_RESPONSE_DAYS = 3;
export function requestProblem(i: { body: string; dueAt: Date }, now = new Date()): string | null {
  if (i.body.trim().length < 20)
    return "Tell the learner what you need explained (at least 20 characters).";
  return i.dueAt.getTime() < now.getTime() + MIN_RESPONSE_DAYS * DAY - 60_000
    ? `Allow at least ${MIN_RESPONSE_DAYS} days to respond.`
    : null;
}
export const explanationProblem = (body: string) =>
  body.trim().length < 20 ? "Write your explanation in at least 20 characters." : null;
export const responseStatus = (
  req: { dueAt: Date | null },
  answeredAt: Date | null,
  now = new Date(),
): "answered" | "answered_late" | "open" | "overdue" =>
  answeredAt
    ? req.dueAt && answeredAt > req.dueAt
      ? "answered_late"
      : "answered"
    : req.dueAt && req.dueAt < now
      ? "overdue"
      : "open";

/* INT015 human review */
export const FINDINGS = ["no_concern", "concern_unproven", "concern_supported"] as const;
export const RECOMMENDATIONS = ["dismiss", "educational", "sanction"] as const;
export const REVIEW_ROLES = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"] as const;
export function reviewProblem(
  i: {
    finding: string;
    recommendation: string;
    note: string;
    evidenceReviewed: boolean;
    responseReviewed: boolean;
  },
  ctx: { hasEvidence: boolean; responseRequested: boolean },
): string | null {
  if (!(FINDINGS as readonly string[]).includes(i.finding))
    return `Finding must be one of ${FINDINGS.join(", ")}.`;
  if (!(RECOMMENDATIONS as readonly string[]).includes(i.recommendation))
    return `Recommendation must be one of ${RECOMMENDATIONS.join(", ")}.`;
  if (i.note.trim().length < 20) return "Explain your reasoning in at least 20 characters.";
  if (ctx.hasEvidence && !i.evidenceReviewed)
    return "Review the evidence on the case before recording a finding.";
  if (ctx.responseRequested && !i.responseReviewed)
    return "Read the learner's response (or note that none came) before recording a finding.";
  if (i.finding === "concern_supported" && i.recommendation === "dismiss")
    return "A supported concern cannot recommend dismissal.";
  if (i.finding === "no_concern" && i.recommendation !== "dismiss")
    return "No concern means the case should be dismissed.";
  return null;
}
export type ReviewRow = {
  reviewerId: string;
  finding: string;
  recommendation: string;
  evidenceReviewed: boolean;
  responseReviewed: boolean;
};
/** Blocks a consequential decision until a person has reviewed the case. Dismissing never needs it. */
export function decisionGate(i: {
  to: string;
  raisedBy: string;
  evidenceCount: number;
  reviews: ReviewRow[];
}): string | null {
  if (i.to !== "upheld") return null;
  if (i.raisedBy === "AI_FLAG" && i.evidenceCount === 0)
    return "An automated flag is not evidence. Add evidence collected by a person before upholding.";
  const last = i.reviews[i.reviews.length - 1];
  if (!last) return "A named reviewer must record a human review before this case can be upheld.";
  if (last.finding !== "concern_supported")
    return `The latest human review found "${last.finding.replace(/_/g, " ")}", which does not support upholding.`;
  if (last.recommendation === "dismiss") return "The latest human review recommends dismissal.";
  return null;
}

/* INT017 confidentiality */
export const CASE_GRANTEE_ROLES = [
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "TRAINER",
  "REGULATORY_INSPECTOR",
  "AUDITOR",
] as const;
export type AccessLevel = "full" | "summary" | "own" | "none";
export type CaseAccessInput = {
  role: string;
  userId: string;
  studentUserId: string | null;
  assignedToId: string | null;
  grantedUserIds: string[];
  openedById: string | null;
};
export function accessLevel(i: CaseAccessInput): AccessLevel {
  if (
    i.role === "SUPER_ADMIN" ||
    i.assignedToId === i.userId ||
    i.grantedUserIds.includes(i.userId)
  )
    return "full";
  if (i.studentUserId && i.studentUserId === i.userId) return "own";
  if (i.openedById === i.userId) return "summary";
  if (!i.assignedToId && ["REGISTRAR", "EXAMINATION_OFFICER"].includes(i.role)) return "summary";
  if (["QA_OFFICER", "REGULATORY_INSPECTOR", "AUDITOR"].includes(i.role)) return "summary";
  return "none";
}
export function grantProblem(i: {
  granteeRole: string | null;
  granteeUserId: string;
  studentUserId: string | null;
  reason: string;
}): string | null {
  if (!i.granteeRole) return "That user was not found.";
  if (!(CASE_GRANTEE_ROLES as readonly string[]).includes(i.granteeRole))
    return "That role cannot be given access to a confidential case.";
  if (i.studentUserId === i.granteeUserId)
    return "The learner already sees their own case; no grant is needed.";
  return i.reason.trim().length < 10
    ? "Say why this person needs to know (at least 10 characters)."
    : null;
}
type CaseRow = {
  id: string;
  status: string;
  raisedBy: string;
  createdAt: Date;
  description: string;
  sanction: string | null;
  decisionNote: string | null;
  studentId: string;
  assignedToId: string | null;
  submissionId: string | null;
};
export function redactCase<T extends CaseRow>(
  c: T,
  level: AccessLevel,
): (Partial<T> & { accessLevel: AccessLevel }) | null {
  if (level === "none") return null;
  if (level === "full") return { ...c, accessLevel: level };
  if (level === "own")
    return {
      id: c.id,
      status: c.status,
      createdAt: c.createdAt,
      sanction: c.sanction,
      decisionNote: c.decisionNote,
      description: c.description,
      accessLevel: level,
    } as never;
  return {
    id: c.id,
    status: c.status,
    raisedBy: c.raisedBy,
    createdAt: c.createdAt,
    assignedToId: c.assignedToId,
    accessLevel: level,
  } as never;
}

/* INT019 repeat incidents */
export const REPEAT_TIERS = [
  { count: 2, tier: "second_offence" },
  { count: 3, tier: "committee_referral" },
  { count: 4, tier: "disciplinary_panel" },
] as const;
export const REPEAT_WINDOW_DAYS = 730;
export function repeatTier(
  upheldAt: Date[],
  now = new Date(),
  windowDays = REPEAT_WINDOW_DAYS,
): { count: number; tier: string | null } {
  const n = upheldAt.filter((d) => d.getTime() >= now.getTime() - windowDays * DAY).length;
  return { count: n, tier: [...REPEAT_TIERS].reverse().find((t) => n >= t.count)?.tier ?? null };
}
export const tierRecipientRoles = (tier: string): string[] =>
  tier === "second_offence"
    ? ["REGISTRAR"]
    : tier === "committee_referral"
      ? ["REGISTRAR", "DEPUTY_PRINCIPAL"]
      : ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL"];

/* INT020 remediation */
export const REM_KINDS = [
  "integrity_module",
  "reflection_essay",
  "workshop",
  "resubmission",
  "citation_practice",
  "meeting",
] as const;
const REM_NEXT: Record<string, string[]> = {
  assigned: ["submitted", "waived"],
  submitted: ["verified", "assigned"],
  verified: [],
  waived: [],
};
export function remediationProblem(
  i: { kind: string; title: string; dueAt: Date },
  now = new Date(),
): string | null {
  if (!(REM_KINDS as readonly string[]).includes(i.kind))
    return `Activity must be one of ${REM_KINDS.join(", ")}.`;
  if (i.title.trim().length < 3) return "Give the activity a title.";
  const d = (i.dueAt.getTime() - now.getTime()) / DAY;
  return d < 1
    ? "Give at least one day."
    : d > 120
      ? "The due date is more than 120 days away."
      : null;
}
export const remTransition = (from: string, to: string): string | null =>
  (REM_NEXT[from] ?? []).includes(to) ? null : `An activity that is ${from} cannot move to ${to}.`;
export const remStatus = (r: { status: string; dueAt: Date }, now = new Date()) =>
  r.status === "assigned" && r.dueAt < now ? "overdue" : r.status;

/* INT021 authenticity measures */
export const MEASURES = [
  "oral_followup",
  "question_variants",
  "version_history",
  "timed_window",
  "in_person_invigilation",
  "personalised_data",
  "reflection_note",
  "draft_checkpoints",
] as const;
export const measuresProblem = (m: string[]) => {
  const bad = m.filter((x) => !(MEASURES as readonly string[]).includes(x));
  return bad.length
    ? `Unknown measure: ${bad.join(", ")}.`
    : m.length > 8
      ? "Too many measures."
      : null;
};
export function recommendMeasures(i: {
  type: string;
  takeHome: boolean;
  aiLevel: string;
}): string[] {
  const r: string[] = [];
  if (i.takeHome) r.push("version_history", "reflection_note", "oral_followup");
  if (i.type === "CAT" || i.type === "EXAM" || i.type === "FINAL_EXAM")
    r.push("in_person_invigilation", "question_variants", "timed_window");
  if (i.type === "ASSIGNMENT") r.push("draft_checkpoints", "personalised_data");
  if (i.aiLevel === "full" || i.aiLevel === "editing") r.push("oral_followup");
  return uniq(r);
}
export const coverageLevel = (m: string[]): "none" | "basic" | "good" =>
  m.length === 0 ? "none" : m.length < 3 ? "basic" : "good";

/* INT023 question exposure */
export const exposureProblem = (i: { maxExposures: number; windowDays: number }) =>
  !Number.isInteger(i.maxExposures) || i.maxExposures < 1 || i.maxExposures > 100_000
    ? "Maximum showings must be 1 to 100,000."
    : !Number.isInteger(i.windowDays) || i.windowDays < 7 || i.windowDays > 1825
      ? "The window must be 7 to 1,825 days."
      : null;
export const countInWindow = (dates: Date[], now: Date, windowDays: number) =>
  dates.filter((d) => d.getTime() >= now.getTime() - windowDays * DAY).length;
export const exposureStatus = (
  count: number,
  max: number,
  retired = false,
): "ok" | "near_limit" | "retire" | "retired" =>
  retired
    ? "retired"
    : count >= max
      ? "retire"
      : count >= Math.floor(max * 0.9)
        ? "near_limit"
        : "ok";

/* INT029 false positives */
export const FP_STATUS = ["pending", "confirmed_false_positive", "flag_stands"] as const;
export const fpProblem = (i: {
  caseId?: string | null;
  similarityCheckId?: string | null;
  reason: string;
}) =>
  !i.caseId && !i.similarityCheckId
    ? "Say which case or similarity check you think was wrong."
    : i.reason.trim().length < 15
      ? "Explain why (at least 15 characters)."
      : null;
export function fpResolveProblem(i: {
  reviewerId: string;
  reporterId: string;
  deciderId: string | null;
  to: string;
  resolution: string;
  status: string;
}): string | null {
  if (i.status !== "pending") return "This review is already finished.";
  if (!["confirmed_false_positive", "flag_stands"].includes(i.to))
    return "Choose confirmed_false_positive or flag_stands.";
  if (i.reviewerId === i.reporterId) return "A second person must review a false-positive report.";
  if (i.deciderId && i.reviewerId === i.deciderId)
    return "The person who decided the case cannot review the report on it.";
  return i.resolution.trim().length < 10 ? "Record the reason for the outcome." : null;
}
export const falsePositiveRate = (confirmed: number, totalFlags: number) =>
  totalFlags ? Number(((confirmed / totalFlags) * 100).toFixed(1)) : 0;

/* INT030 reporting */
export type CaseFact = {
  status: string;
  raisedBy: string;
  sanction: string | null;
  createdAt: Date;
  decidedAt: Date | null;
};
export function caseMetrics(cases: CaseFact[]) {
  const by = <K extends keyof CaseFact>(k: K) =>
    cases.reduce<Record<string, number>>((m, c) => {
      const v = String(c[k] ?? "none");
      m[v] = (m[v] ?? 0) + 1;
      return m;
    }, {});
  const days = cases
    .filter((c) => c.decidedAt)
    .map((c) => (c.decidedAt!.getTime() - c.createdAt.getTime()) / DAY)
    .sort((a, b) => a - b);
  const median = days.length ? Number(days[Math.floor(days.length / 2)].toFixed(1)) : null;
  return {
    total: cases.length,
    byStatus: by("status"),
    byRaisedBy: by("raisedBy"),
    bySanction: by("sanction"),
    open: cases.filter((c) => c.status === "under_review" || c.status === "appealed").length,
    medianDaysToDecision: median,
  };
}
export function compareMetrics(a: Record<string, number | null>, b: Record<string, number | null>) {
  const out: Record<
    string,
    { before: number | null; after: number | null; change: number | null }
  > = {};
  for (const k of uniq([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] ?? null,
      y = b[k] ?? null;
    out[k] = {
      before: x,
      after: y,
      change: x == null || y == null ? null : Number((y - x).toFixed(2)),
    };
  }
  return out;
}
