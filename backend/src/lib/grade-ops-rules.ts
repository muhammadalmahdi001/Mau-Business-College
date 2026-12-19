// A32 GRD014,024,025,033-037,039,040 — pure grading operations rules (no prisma import).
const DAY = 86_400_000;

// GRD014 — overrides
export const OVERRIDE_ROLES = [
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
/** Largest change (as % of total marks) a role may make without a second person's approval. */
export const overrideLimitPercent = (role: string): number =>
  role === "SUPER_ADMIN" || role === "PRINCIPAL"
    ? 100
    : role === "REGISTRAR"
      ? 10
      : role === "EXAMINATION_OFFICER"
        ? 10
        : 0;
export function overrideProblem(i: {
  role: string;
  oldScore: number | null;
  newScore: number;
  totalMarks: number;
  reason: string;
  resultsApproved: boolean;
}): string | null {
  if (!(OVERRIDE_ROLES as readonly string[]).includes(i.role))
    return "Your role cannot override grades.";
  if (!Number.isFinite(i.newScore) || i.newScore < 0) return "The new mark cannot be negative.";
  if (i.newScore > i.totalMarks) return `The new mark cannot be more than ${i.totalMarks}.`;
  if ((i.reason ?? "").trim().length < 15) return "Explain the override (at least a sentence).";
  if (i.oldScore !== null && i.oldScore === i.newScore)
    return "The new mark is the same as the current mark.";
  if (i.resultsApproved) return "Results are approved. Reopen the grades first.";
  return null;
}
export const overrideNeedsApproval = (
  role: string,
  oldScore: number | null,
  newScore: number,
  totalMarks: number,
) =>
  totalMarks > 0 &&
  (Math.abs(newScore - (oldScore ?? 0)) / totalMarks) * 100 > overrideLimitPercent(role);
export function overrideDecisionProblem(
  r: { status: string; requestedById: string },
  approverId: string,
  approverRole: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This override has already been decided.";
  if (r.requestedById === approverId)
    return "A different person must decide an override you requested.";
  if (!["PRINCIPAL", "SUPER_ADMIN", "EXAMINATION_OFFICER"].includes(approverRole))
    return "Your role cannot decide overrides.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}

// GRD024 — import
export type ImportRow = {
  line: number;
  studentNumber: string;
  score: number | null;
  feedback: string | null;
  raw: string;
};
export function parseGradeCsv(text: string): { rows: ImportRow[]; problem: string | null } {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  if (lines.length === 0) return { rows: [], problem: "The file is empty." };
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "",
      q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const iNum = head.findIndex((h) =>
    ["studentnumber", "student number", "student_number", "student"].includes(h),
  );
  const iScore = head.findIndex((h) => ["score", "mark", "marks"].includes(h));
  const iFb = head.findIndex((h) => ["feedback", "comment", "comments"].includes(h));
  if (iNum < 0 || iScore < 0)
    return { rows: [], problem: "The first row must have 'student number' and 'score' columns." };
  if (lines.length - 1 > 2000)
    return { rows: [], problem: "At most 2000 rows can be imported at once." };
  const rows = lines.slice(1).map((l, n) => {
    const c = split(l);
    const s = (c[iScore] ?? "").trim();
    return {
      line: n + 2,
      studentNumber: (c[iNum] ?? "").trim(),
      score: s === "" || Number.isNaN(Number(s)) ? null : Number(s),
      feedback: iFb >= 0 ? c[iFb] || null : null,
      raw: s,
    };
  });
  return { rows, problem: null };
}
export type ImportContext = {
  totalMarks: number;
  enrolled: Set<string>;
  alreadyGraded: Set<string>;
  resultsApproved: boolean;
};
export function validateImportRows(
  rows: ImportRow[],
  ctx: ImportContext,
): { ok: ImportRow[]; errors: { line: number; studentNumber: string; message: string }[] } {
  const ok: ImportRow[] = [],
    errors: { line: number; studentNumber: string; message: string }[] = [],
    seen = new Set<string>();
  const err = (r: ImportRow, message: string) =>
    errors.push({ line: r.line, studentNumber: r.studentNumber, message });
  if (ctx.resultsApproved) {
    for (const r of rows) err(r, "Results are approved; grades cannot be imported.");
    return { ok, errors };
  }
  for (const r of rows) {
    if (!r.studentNumber) {
      err(r, "Student number is missing.");
      continue;
    }
    if (seen.has(r.studentNumber)) {
      err(r, "This student appears more than once.");
      continue;
    }
    seen.add(r.studentNumber);
    if (!ctx.enrolled.has(r.studentNumber)) {
      err(r, "This student is not enrolled in the course.");
      continue;
    }
    if (r.score === null) {
      err(r, `The score "${r.raw}" is not a number.`);
      continue;
    }
    if (r.score < 0 || r.score > ctx.totalMarks) {
      err(r, `The score ${r.score} is outside 0 to ${ctx.totalMarks}.`);
      continue;
    }
    ok.push(r);
  }
  return { ok, errors };
}
export const importCommitProblem = (
  b: { status: string; errorCount: number; okCount: number },
  allowPartial: boolean,
): string | null =>
  b.status !== "preview"
    ? "This import has already been applied."
    : b.okCount === 0
      ? "No valid rows to import."
      : b.errorCount > 0 && !allowPartial
        ? "Some rows have errors. Fix the file, or choose to import only the valid rows."
        : null;

// GRD025 — reconciliation
export type ReconSub = {
  id: string;
  studentUserId: string;
  score: number | null;
  gradedAt: Date | null;
  gradedById: string | null;
};
export function reconcileGrades(
  subs: ReconSub[],
  a: {
    totalMarks: number;
    resultsPublished: boolean;
    resultsApprovedAt: Date | null;
    maxAttempts: number;
  },
): { id: string | null; issue: string }[] {
  const out: { id: string | null; issue: string }[] = [];
  if (a.resultsPublished && !a.resultsApprovedAt)
    out.push({ id: null, issue: "Results are published but were never approved." });
  const per = new Map<string, number>();
  for (const s of subs) {
    if (s.score !== null && (s.score < 0 || s.score > a.totalMarks))
      out.push({ id: s.id, issue: `Mark ${s.score} is outside 0 to ${a.totalMarks}.` });
    if (s.score !== null && !s.gradedById)
      out.push({ id: s.id, issue: "A mark exists but nobody is recorded as having graded it." });
    if (s.score !== null && !s.gradedAt)
      out.push({ id: s.id, issue: "A mark exists without a grading time." });
    if (
      a.resultsApprovedAt &&
      s.gradedAt &&
      s.gradedAt.getTime() > a.resultsApprovedAt.getTime() + 1000
    )
      out.push({ id: s.id, issue: "This mark changed after results were approved." });
    if (a.resultsPublished && s.score === null)
      out.push({ id: s.id, issue: "Results are published but this submission has no mark." });
    per.set(s.studentUserId, (per.get(s.studentUserId) ?? 0) + 1);
  }
  for (const [u, n] of per)
    if (n > Math.max(1, a.maxAttempts))
      out.push({
        id: null,
        issue: `Student ${u} has ${n} submissions but only ${a.maxAttempts} attempt(s) are allowed.`,
      });
  return out;
}

// GRD033 — borderline
export const BORDERLINE_MARGIN_PERCENT = 2;
export const passMarks = (total: number, passPct: number) => (total * passPct) / 100;
export function isBorderline(
  score: number | null,
  total: number,
  passPct: number,
  margin = BORDERLINE_MARGIN_PERCENT,
): boolean {
  if (score === null || total <= 0) return false;
  const pm = passMarks(total, passPct),
    m = (total * margin) / 100;
  return score < pm && pm - score <= m;
}
export function borderlineDecisionProblem(
  i: { decision: string; newScore?: number | null; note: string },
  score: number,
  total: number,
  passPct: number,
  resultsApproved: boolean,
): string | null {
  if (!["keep", "raise"].includes(i.decision)) return "Choose keep or raise.";
  if ((i.note ?? "").trim().length < 10) return "Record the reason for the decision.";
  if (i.decision === "raise") {
    if (resultsApproved) return "Results are approved. Reopen the grades first.";
    if (i.newScore === null || i.newScore === undefined) return "Give the raised mark.";
    if (i.newScore <= score) return "A raised mark must be higher than the current mark.";
    if (i.newScore > passMarks(total, passPct))
      return `A borderline review can raise a mark only up to the pass mark (${passMarks(total, passPct)}).`;
  }
  return null;
}

// GRD034/035 — missing work and special consideration
export const TREATMENTS = ["zero", "excused", "deferred", "incomplete"] as const;
export function missingProblem(treatment: string, reason: string): string | null {
  if (!(TREATMENTS as readonly string[]).includes(treatment))
    return "Choose how the missing assessment is treated.";
  if ((reason ?? "").trim().length < 5) return "Give the reason.";
  return null;
}
export const missingStudents = (enrolledUserIds: string[], submittedUserIds: string[]) => {
  const s = new Set(submittedUserIds);
  return enrolledUserIds.filter((u) => !s.has(u));
};
export const SC_KINDS = [
  "illness",
  "bereavement",
  "technical_failure",
  "accommodation",
  "other",
] as const;
export const SC_OUTCOMES = ["resit", "exclude", "extension"] as const;
export function considerationProblem(
  i: { kind: string; evidenceNote: string },
  assessmentDate: Date | null,
  now: Date,
  windowDays = 14,
): string | null {
  if (!(SC_KINDS as readonly string[]).includes(i.kind)) return "Pick the circumstance.";
  if ((i.evidenceNote ?? "").trim().length < 10)
    return "Describe the circumstances and what evidence there is.";
  if (assessmentDate && now.getTime() - assessmentDate.getTime() > windowDays * DAY)
    return `Special consideration must be asked for within ${windowDays} days of the assessment.`;
  return null;
}
export function considerationDecisionProblem(
  r: { status: string; studentUserId: string },
  approverId: string,
  approve: boolean,
  outcome: string | null | undefined,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (r.studentUserId === approverId) return "You cannot decide your own request.";
  if (approve && !(SC_OUTCOMES as readonly string[]).includes(outcome ?? ""))
    return "Choose the outcome: resit, exclude or extension.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}
export const outcomeTreatment = (outcome: string): "deferred" | "excused" | "incomplete" =>
  outcome === "resit" ? "deferred" : outcome === "exclude" ? "excused" : "incomplete";

// GRD036 — misconduct linkage
export const LINK_EFFECTS = ["hold", "zero", "cap", "none"] as const;
export function linkProblem(effect: string, capPercent?: number | null): string | null {
  if (!(LINK_EFFECTS as readonly string[]).includes(effect))
    return "Choose the effect on the mark.";
  if (
    effect === "cap" &&
    (capPercent === null || capPercent === undefined || capPercent < 0 || capPercent > 100)
  )
    return "Give the cap as a percentage (0 to 100).";
  return null;
}
export const linkHoldsResult = (l: { status: string; effect: string }) =>
  l.status === "active" && l.effect === "hold";
export function linkedScore(
  score: number | null,
  total: number,
  l: { status: string; effect: string; capPercent: number | null } | null,
): number | null {
  if (score === null || !l || l.status !== "active") return score;
  if (l.effect === "zero") return 0;
  if (l.effect === "cap" && l.capPercent !== null)
    return Math.min(score, (total * l.capPercent) / 100);
  return score;
}

// GRD037 — reassessment
export function reassessmentScore(i: {
  originalScore: number | null;
  attemptScore: number;
  total: number;
  passPct: number;
  capAtPass: boolean;
}): { finalScore: number; capped: boolean } {
  const pm = passMarks(i.total, i.passPct);
  const capped = i.capAtPass && i.attemptScore > pm;
  const attempt = capped ? pm : i.attemptScore;
  return { finalScore: Math.max(i.originalScore ?? 0, attempt), capped };
}
export function reassessmentProblem(
  i: { attemptScore: number; total: number; originalScore: number | null; passPct: number },
  resultsApproved: boolean,
): string | null {
  if (!Number.isFinite(i.attemptScore) || i.attemptScore < 0 || i.attemptScore > i.total)
    return `The mark must be between 0 and ${i.total}.`;
  if (i.originalScore !== null && i.originalScore >= passMarks(i.total, i.passPct))
    return "The student already passed this assessment, so a reassessment does not apply.";
  if (resultsApproved) return "Results are approved. Reopen the grades first.";
  return null;
}

// Gradebook adjustments (034/035/036/037 together)
export type Adjustment = {
  treatment?: string | null;
  reassessmentFinal?: number | null;
  link?: { status: string; effect: string; capPercent: number | null } | null;
};
export function adjustCell(
  base: { score: number | null; submitted: boolean; total: number },
  adj: Adjustment | undefined,
): { skip: boolean; score: number | null; submitted: boolean } {
  if (!adj) return { skip: false, score: base.score, submitted: base.submitted };
  if (!base.submitted && adj.treatment) {
    if (adj.treatment === "zero") return { skip: false, score: 0, submitted: true };
    return { skip: true, score: null, submitted: false };
  }
  let score = base.score;
  if (adj.reassessmentFinal !== null && adj.reassessmentFinal !== undefined)
    score = adj.reassessmentFinal;
  score = linkedScore(score, base.total, adj.link ?? null);
  return { skip: false, score, submitted: base.submitted };
}

// GRD039 — locking
export function lockViolations(
  subs: { id: string; gradedAt: Date | null }[],
  lockedAt: Date | null,
): string[] {
  if (!lockedAt) return [];
  return subs
    .filter((s) => s.gradedAt && s.gradedAt.getTime() > lockedAt.getTime() + 1000)
    .map((s) => s.id);
}
export const lockProblem = (reason: string, alreadyLocked: boolean): string | null =>
  alreadyLocked
    ? "Grades are already locked for this assessment."
    : (reason ?? "").trim().length < 5
      ? "Say why the grades are being locked."
      : null;
export const lockMessage = (reason: string) =>
  `Grades are locked: ${reason}. Ask the examinations office to unlock them.`;

// GRD040 — reopening
export function reopenRequestProblem(i: {
  reason: string;
  resultsApprovedAt: Date | null;
  pending: boolean;
}): string | null {
  if (!i.resultsApprovedAt) return "Grades are not approved, so there is nothing to reopen.";
  if (i.pending) return "A reopening request is already waiting for a decision.";
  if ((i.reason ?? "").trim().length < 15) return "Explain why the grades must be reopened.";
  return null;
}
export function reopenDecisionProblem(
  r: { status: string; requestedById: string },
  approverId: string,
  approverRole: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (r.requestedById === approverId) return "A different person must decide a request you raised.";
  if (!["PRINCIPAL", "SUPER_ADMIN", "EXAMINATION_OFFICER"].includes(approverRole))
    return "Your role cannot decide reopenings.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}
export const reopenOverdue = (
  r: { status: string; reopenedAt: Date | null },
  now: Date,
  days = 7,
) =>
  r.status === "approved" && !!r.reopenedAt && now.getTime() - r.reopenedAt.getTime() > days * DAY;
