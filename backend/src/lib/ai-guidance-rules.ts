// AI005 — step-by-step educational guidance. Pure helpers (no prisma) so the
// tutor prompt and the check on its output can be tested without a DB.

export const STEP_BY_STEP_INSTRUCTION =
  " Teach step by step: when the question is a how-to, a calculation or a process, give numbered steps (1., 2., 3.), one idea per step, then finish with a one-line check question the student can answer to confirm understanding. For a simple definition, answer in two or three sentences instead.";

/** True when the text contains at least two numbered steps ("1." / "2)" at line start). */
export function hasNumberedSteps(text: string): boolean {
  const matches = text.match(/^\s*\d+[.)]\s+\S/gm);
  return (matches?.length ?? 0) >= 2;
}

/**
 * Turns an approved-summary fallback (served when no model is configured)
 * into numbered steps by sentence, so the "no model" path is also stepwise.
 * Leaves text that is already numbered, or too short to split, unchanged.
 */
export function toNumberedSteps(text: string): string {
  if (hasNumberedSteps(text)) return text;
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length < 3) return text;
  return sentences.map((s, i) => `${i + 1}. ${s}`).join("\n");
}
