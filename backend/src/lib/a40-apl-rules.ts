// A40 APL — pure rules for appeals: request kinds, deadlines, eligibility, evidence, reviewer conflicts and selection, outcome wording, confidentiality, reporting, retention and the configurable workflow.
import type { ReportTable } from "./a40-rpt-rules.js";
const day = 86_400_000;
export const KINDS = {
  clarification: "Grade clarification",
  marking_review: "Marking review",
} as const;
export const OUTCOME_TEXT: Record<string, { title: string; next: string }> = {
  upheld: {
    title: "Your appeal was upheld",
    next: "The mark will be corrected through the results amendment process; you will be told when it changes.",
  },
  partially_upheld: {
    title: "Your appeal was partly upheld",
    next: "A corrected mark will be processed through the results amendment process.",
  },
  dismissed: {
    title: "Your appeal was not upheld",
    next: "If you believe the process was not followed, you may write to the Principal within 7 days, giving your appeal reference.",
  },
  answered: {
    title: "Your question has been answered",
    next: "If the answer does not settle it, you can turn this into a formal marking review within the appeal window.",
  },
};
export const outcomeMessage = (
  outcome: string | null,
  decision: string | null,
  ref: string,
  corrected?: number | null,
) => {
  const t = OUTCOME_TEXT[outcome ?? "answered"] ?? {
    title: "Your appeal has been decided",
    next: "",
  };
  return {
    title: t.title,
    body: `Reference ${ref.slice(-8)}. ${decision ? decision.slice(0, 350) + " " : ""}${corrected != null ? `Corrected mark: ${corrected}. ` : ""}${t.next}`.trim(),
  };
};
/** APL007 */
export const deadlineAt = (publishedAt: Date, days: number, extraDays = 0) =>
  new Date(publishedAt.getTime() + (days + extraDays) * day);
export function deadlineState(deadline: Date, now: Date) {
  const ms = deadline.getTime() - now.getTime();
  return {
    open: ms >= 0,
    daysLeft: ms >= 0 ? Math.ceil(ms / day) : 0,
    daysLate: ms < 0 ? Math.ceil(-ms / day) : 0,
    closesAt: deadline,
  };
}
/** APL008 */
export type EligibilityFacts = {
  kind: string;
  ownsRecord: boolean;
  enrolmentActive: boolean;
  resultPublished: boolean;
  graded: boolean;
  publishedAt: Date | null;
  now: Date;
  windowDays: number;
  openAppeals: number;
  priorDecided: number;
  draft?: boolean;
};
export function eligibilityProblems(f: EligibilityFacts): string[] {
  const out: string[] = [];
  if (!f.ownsRecord) out.push("You can only appeal your own result.");
  if (!f.enrolmentActive) out.push("Your enrolment is not active.");
  if (f.draft) out.push("Hand your work in first.");
  if (!f.graded) out.push("This work has not been marked yet.");
  if (!f.resultPublished) out.push("The result has not been released yet.");
  if (f.openAppeals > 0) out.push("You already have an open appeal for this result.");
  if (f.priorDecided >= 2) out.push("This result has already been through two appeals.");
  if (f.publishedAt && !deadlineState(deadlineAt(f.publishedAt, f.windowDays), f.now).open)
    out.push(`The ${f.windowDays}-day appeal window for this result has closed.`);
  return out;
}
/** APL006 */
export const EVIDENCE_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024,
  EVIDENCE_MAX_FILES = 5;
export const evidenceProblem = (
  e: { fileName: string; url: string; mimeType?: string | null; size?: number | null },
  existing: number,
): string | null =>
  existing >= EVIDENCE_MAX_FILES
    ? `At most ${EVIDENCE_MAX_FILES} files per appeal.`
    : e.fileName.trim().length < 3 || /[\\/<>:"|?*\u0000]/.test(e.fileName)
      ? "Give the file a plain name."
      : !/^(https:\/\/|\/uploads\/)/.test(e.url)
        ? "The file must be uploaded first (https or /uploads path)."
        : e.mimeType && !EVIDENCE_TYPES.includes(e.mimeType)
          ? "Allowed: PDF, PNG, JPG, TXT or DOCX."
          : e.size != null && (e.size <= 0 || e.size > EVIDENCE_MAX_BYTES)
            ? "A file can be at most 10 MB."
            : null;
/** APL011 / APL010 */
export type ConflictFacts = {
  reviewerId: string;
  studentUserId: string;
  markerUserId: string | null;
  courseTrainerUserIds: string[];
  guardianOfStudent: boolean;
  earlierDeciderIds: string[];
  decidedOwnPriorAppeal?: boolean;
};
export function conflictReasons(f: ConflictFacts): string[] {
  const r: string[] = [];
  if (f.reviewerId === f.studentUserId) r.push("The reviewer is the appellant.");
  if (f.markerUserId && f.reviewerId === f.markerUserId) r.push("The reviewer marked this work.");
  if (f.courseTrainerUserIds.includes(f.reviewerId)) r.push("The reviewer teaches this course.");
  if (f.guardianOfStudent) r.push("The reviewer is a linked guardian or sponsor of the appellant.");
  if (f.earlierDeciderIds.includes(f.reviewerId))
    r.push("The reviewer decided an earlier appeal on this result.");
  return r;
}
export const REVIEWER_ROLES = [
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
];
export const pickReviewer = (
  c: { id: string; role: string; openCases: number; conflicts: string[] }[],
) =>
  c
    .filter((x) => !x.conflicts.length)
    .sort(
      (a, b) =>
        a.openCases - b.openCases ||
        REVIEWER_ROLES.indexOf(a.role) - REVIEWER_ROLES.indexOf(b.role) ||
        a.id.localeCompare(b.id),
    )[0] ?? null;
/** APL015 */
export const CONFIDENTIAL_VIEW_ROLES = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "PRINCIPAL",
];
export function canViewConfidential(
  user: { id: string; role: string },
  a: { studentUserId: string; reviewerIds: string[] },
) {
  return (
    user.id === a.studentUserId ||
    a.reviewerIds.includes(user.id) ||
    CONFIDENTIAL_VIEW_ROLES.includes(user.role)
  );
}
export const redact = <
  T extends {
    reason?: string;
    decision?: string | null;
    evidenceUrl?: string | null;
    student?: unknown;
  },
>(
  a: T,
): T => ({
  ...a,
  reason: "[Confidential]",
  decision: a.decision ? "[Confidential]" : a.decision,
  evidenceUrl: null,
  student: a.student ? { fullName: "Confidential" } : a.student,
});
export const confidentialityProblem = (reason: string) =>
  reason.trim().length < 10 ? "Say why the appeal is confidential (at least 10 characters)." : null;
/** APL018 */
export type AppealRow = {
  type: string;
  status: string;
  outcome: string | null;
  createdAt: Date;
  decidedAt: Date | null;
};
export function appealsTable(rows: AppealRow[], reviewDays: number, now: Date): ReportTable {
  const by = new Map<string, AppealRow[]>();
  for (const r of rows) by.set(r.type, [...(by.get(r.type) ?? []), r]);
  const out = [...by.entries()]
    .map(([type, l]) => {
      const decided = l.filter((a) => a.status === "decided"),
        up = decided.filter(
          (a) => a.outcome === "upheld" || a.outcome === "partially_upheld",
        ).length,
        days = decided
          .filter((a) => a.decidedAt)
          .map((a) => ((a.decidedAt as Date).getTime() - a.createdAt.getTime()) / day);
      return {
        type,
        filed: l.length,
        decided: decided.length,
        open: l.length - decided.length,
        upheldPct: decided.length ? Math.round((up / decided.length) * 1000) / 10 : 0,
        avgDaysToDecide: days.length
          ? Math.round((days.reduce((x, y) => x + y, 0) / days.length) * 10) / 10
          : null,
        overdue: l.filter(
          (a) => a.status !== "decided" && now.getTime() - a.createdAt.getTime() > reviewDays * day,
        ).length,
      };
    })
    .sort((a, b) => b.filed - a.filed);
  return {
    key: "appeals",
    title: "Appeals",
    generatedAt: now,
    columns: [
      ["type", "Type"],
      ["filed", "Filed"],
      ["decided", "Decided"],
      ["open", "Open"],
      ["upheldPct", "Upheld %"],
      ["avgDaysToDecide", "Avg days to decide"],
      ["overdue", `Open > ${reviewDays} days`],
    ].map(([key, label]) => ({ key, label })),
    rows: out,
    note: `${rows.length} appeals in the period.`,
  };
}
/** APL019 */
export const retentionCutoff = (years: number, now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
export const REMOVED = "[removed under the appeal retention policy]";
export const retentionEligible = (
  a: { status: string; decidedAt: Date | null; reason: string },
  cutoff: Date,
) => a.status === "decided" && !!a.decidedAt && a.decidedAt < cutoff && a.reason !== REMOVED;
/** APL020 */
export type Stage = { key: string; label: string; slaDays: number };
export const DEFAULT_STAGES: Stage[] = [
  { key: "filed", label: "Filed", slaDays: 1 },
  { key: "assigned", label: "Reviewer assigned", slaDays: 3 },
  { key: "review", label: "Under review", slaDays: 10 },
  { key: "decided", label: "Decided", slaDays: 3 },
];
export function stagesProblem(s: Stage[]): string | null {
  if (s.length < 3 || s.length > 10) return "3 to 10 stages.";
  if (s[0].key !== "filed") return 'The first stage must be "filed".';
  if (s[s.length - 1].key !== "decided") return 'The last stage must be "decided".';
  const keys = new Set<string>();
  for (const x of s) {
    if (!/^[a-z_]{3,20}$/.test(x.key))
      return `Stage key "${x.key}": lowercase letters and _, 3–20.`;
    if (keys.has(x.key)) return `Stage "${x.key}" appears twice.`;
    keys.add(x.key);
    if (!x.label.trim()) return `Stage "${x.key}" needs a label.`;
    if (!Number.isInteger(x.slaDays) || x.slaDays < 1 || x.slaDays > 60)
      return `Stage "${x.key}": 1 to 60 days.`;
  }
  return null;
}
export const totalSlaDays = (s: Stage[]) => s.reduce((n, x) => n + x.slaDays, 0);
export const reviewDeadline = (filedAt: Date, s: Stage[]) =>
  new Date(filedAt.getTime() + totalSlaDays(s) * day);
export const stageDue = (filedAt: Date, s: Stage[], key: string) => {
  const i = s.findIndex((x) => x.key === key);
  return i < 0
    ? null
    : new Date(filedAt.getTime() + s.slice(0, i + 1).reduce((n, x) => n + x.slaDays, 0) * day);
};
