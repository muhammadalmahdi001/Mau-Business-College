// A7 (GRD019/GRD020) — one rule for "may this student see the score for this assessment in the gradebook?".
// The gradebook used to check only `resultsPublished`, so a quiz whose own settings said HIDDEN, "after it closes" or
// "when released" still showed its score in the student's gradebook once a trainer published the results.
import { canSeeScore } from "./quiz-engine.js";

export type AssessmentVisibilityRow = {
  resultsPublished: boolean;
  resultVisibility: string | null;
  markingMode: string | null;
  answerKeyReleaseAt: Date | null;
  closesAt: Date | null;
  scheduledAt: Date | null;
  durationMinutes: number | null;
};

/** The moment the assessment closes: its own close time, else scheduled start + duration, else never known. */
export function assessmentClosesAt(
  a: Pick<AssessmentVisibilityRow, "closesAt" | "scheduledAt" | "durationMinutes">,
): Date | null {
  return (
    a.closesAt ??
    (a.scheduledAt && a.durationMinutes
      ? new Date(a.scheduledAt.getTime() + a.durationMinutes * 60_000)
      : null)
  );
}

export function assessmentVisibleToStudent(
  a: AssessmentVisibilityRow,
  now: Date = new Date(),
): boolean {
  if (!a.resultsPublished) return false;
  return canSeeScore(
    {
      resultVisibility: a.resultVisibility ?? "IMMEDIATE",
      markingMode: a.markingMode ?? "IMMEDIATE",
      resultsPublished: a.resultsPublished,
      answerKeyReleaseAt: a.answerKeyReleaseAt,
      closesAt: assessmentClosesAt(a),
    },
    now,
  );
}
