// A11 TRN014 — rubric rules, kept pure so they can be tested.
// Faults fixed: criteria were compared to the assessment total with `!==` (0.1 + 0.2 never equals 0.3), names were not
// trimmed or checked for duplicates (marking matches a criterion by name, so a duplicate silently shared one score),
// there was no cap on criteria, and nothing stopped a rubric being rewritten after marks were given against it.

export type Criterion = { name: string; description?: string; maxMarks: number };

export const MAX_CRITERIA = 20;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type CriteriaCheck =
  | { ok: true; criteria: Required<Criterion>[]; total: number }
  | { ok: false; message: string };

export function checkCriteria(input: Criterion[], assessmentTotal: number): CriteriaCheck {
  if (input.length === 0) return { ok: false, message: "Add at least one criterion." };
  if (input.length > MAX_CRITERIA)
    return { ok: false, message: `A rubric can have at most ${MAX_CRITERIA} criteria.` };
  const seen = new Set<string>();
  const criteria: Required<Criterion>[] = [];
  for (const c of input) {
    const name = c.name.replace(/\s+/g, " ").trim();
    if (!name) return { ok: false, message: "Every criterion needs a name." };
    if (name.length > 120)
      return { ok: false, message: `"${name.slice(0, 30)}…" is longer than 120 characters.` };
    const key = name.toLowerCase();
    if (seen.has(key))
      return { ok: false, message: `Two criteria are called "${name}". Names must be different.` };
    seen.add(key);
    if (!Number.isFinite(c.maxMarks) || c.maxMarks <= 0)
      return { ok: false, message: `"${name}" needs marks above zero.` };
    const maxMarks = round2(c.maxMarks);
    if (maxMarks !== c.maxMarks)
      return { ok: false, message: `"${name}": marks can have at most two decimal places.` };
    criteria.push({ name, description: (c.description ?? "").trim().slice(0, 1000), maxMarks });
  }
  const total = round2(criteria.reduce((s, c) => s + c.maxMarks, 0));
  if (Math.abs(total - assessmentTotal) > 0.001) {
    return {
      ok: false,
      message: `Criteria add up to ${total} marks but the assessment is out of ${assessmentTotal}.`,
    };
  }
  return { ok: true, criteria, total };
}

/** A rubric is frozen once any submission has been marked against it; a new rubric is needed for a re-run. */
export function rubricLockMessage(markedAgainstRubric: number): string | null {
  return markedAgainstRubric > 0
    ? `${markedAgainstRubric} submission${markedAgainstRubric === 1 ? " has" : "s have"} already been marked against this rubric, so it can't be changed. Re-mark them first, or create a new assessment.`
    : null;
}
