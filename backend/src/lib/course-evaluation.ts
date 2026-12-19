// A6b (CRS041) — rules for running a course evaluation: settings, who may respond and when, and how results are reported.
//
// Gaps these close:
//  * there was no configuration at all: evaluation was always open, forever, for every course;
//  * any student could rate any course (a made-up course id gave a raw foreign-key error);
//  * the trainer question and comments could not be switched off;
//  * results were shown however few students had answered, so in a class of two the "anonymous" comments and average
//    identified the respondents;
//  * the student form offered ratings again after a reload and only failed with "already submitted" on send.
// Pure functions, no database imports.

export type EvaluationSetting = {
  enabled: boolean;
  opensAt: Date | null;
  closesAt: Date | null;
  askTrainerRating: boolean;
  allowComments: boolean;
  minResponses: number;
};

export const DEFAULT_SETTING: EvaluationSetting = {
  enabled: true,
  opensAt: null,
  closesAt: null,
  askTrainerRating: true,
  allowComments: true,
  minResponses: 3,
};
export const MAX_COMMENT_LENGTH = 2000;

export type SettingInput = Partial<Omit<EvaluationSetting, "opensAt" | "closesAt">> & {
  opensAt?: Date | null;
  closesAt?: Date | null;
};

/** Problems with a settings change applied on top of the current settings; empty when fine. */
export function settingProblems(current: EvaluationSetting, input: SettingInput): string[] {
  const next = { ...current, ...input };
  const out: string[] = [];
  if (next.opensAt && next.closesAt && next.closesAt <= next.opensAt)
    out.push("The evaluation must close after it opens.");
  if (!Number.isInteger(next.minResponses) || next.minResponses < 1 || next.minResponses > 50)
    out.push("Minimum responses must be a whole number from 1 to 50.");
  return out;
}

export type EvaluationState = { open: boolean; reason: string | null };

export function evaluationState(s: EvaluationSetting, now: Date): EvaluationState {
  if (!s.enabled) return { open: false, reason: "Evaluation is switched off for this course." };
  if (s.opensAt && s.opensAt > now)
    return { open: false, reason: `Evaluation opens on ${s.opensAt.toISOString().slice(0, 10)}.` };
  if (s.closesAt && s.closesAt < now)
    return {
      open: false,
      reason: `Evaluation closed on ${s.closesAt.toISOString().slice(0, 10)}.`,
    };
  return { open: true, reason: null };
}

export type Submission = { type: "course" | "trainer"; comment?: string | null };

/** Why this submission must be refused (status + message), or null. `hasTrainer`: the course has a trainer to rate. */
export function submissionBlock(
  s: EvaluationSetting,
  now: Date,
  sub: Submission,
  ctx: { hasTrainer: boolean; alreadySubmitted: boolean },
): { status: number; message: string } | null {
  const st = evaluationState(s, now);
  if (!st.open) return { status: 403, message: st.reason ?? "Evaluation is closed." };
  if (sub.type === "trainer" && !s.askTrainerRating)
    return { status: 400, message: "This course does not collect trainer ratings." };
  if (sub.type === "trainer" && !ctx.hasTrainer)
    return { status: 400, message: "This course has no trainer to rate." };
  if (sub.comment && !s.allowComments)
    return { status: 400, message: "Comments are switched off for this course's evaluation." };
  if (sub.comment && sub.comment.length > MAX_COMMENT_LENGTH)
    return { status: 400, message: `Comments can be at most ${MAX_COMMENT_LENGTH} characters.` };
  if (ctx.alreadySubmitted)
    return { status: 409, message: "You've already submitted this feedback." };
  return null;
}

export type Summary = {
  count: number;
  /** Below the minimum number of responses nothing but the count is shown. */
  suppressed: boolean;
  minResponses: number;
  average: number | null;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  comments: string[];
};

/** Anonymised summary. Comments are returned alphabetically so their order never reveals who wrote them or when. */
export function summarise(
  rows: { rating: number; comment: string | null }[],
  minResponses: number,
): Summary {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Summary["distribution"];
  if (rows.length < minResponses)
    return {
      count: rows.length,
      suppressed: true,
      minResponses,
      average: null,
      distribution,
      comments: [],
    };
  for (const r of rows)
    if (r.rating >= 1 && r.rating <= 5) distribution[r.rating as 1 | 2 | 3 | 4 | 5]++;
  const average = rows.length
    ? Math.round((rows.reduce((t, r) => t + r.rating, 0) / rows.length) * 100) / 100
    : null;
  const comments = rows
    .map((r) => (r.comment ?? "").trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  return { count: rows.length, suppressed: false, minResponses, average, distribution, comments };
}

/**
 * A10 (STU037) — there is no unique index on (course, student, type), so two requests that arrive together (a double tap,
 * a retry on a bad connection) both pass the "already submitted" check. After inserting, the earliest row wins and any
 * later one is removed: this says whether `mineId` is the row to keep.
 */
export function isEarliestResponse(
  rows: { id: string; createdAt: Date }[],
  mineId: string,
): boolean {
  const first = [...rows].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  )[0];
  return !first || first.id === mineId;
}
