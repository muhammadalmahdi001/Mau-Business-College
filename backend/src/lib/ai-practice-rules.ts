// A27 — AI006/AI007/AI014/AI015/AI017: student practice generator rules (pure).
export const PRACTICE_KINDS = [
  "practice-questions",
  "revision-quiz",
  "case-study",
  "scenario",
] as const;
export type PracticeKind = (typeof PRACTICE_KINDS)[number];
export type PracticeTopic = { title: string; summary: string; sourceRef: string };
export const PRACTICE_NOTICE =
  "Practice only: not graded, no marks are recorded, and answers are drawn from approved course material.";

export const practiceCount = (kind: PracticeKind, n?: number) =>
  Math.min(Math.max(n ?? (kind === "revision-quiz" ? 5 : 3), 1), 10);

/** Student may only practise units they are enrolled in (staff roles are not restricted here). */
export function practiceUnitProblem(
  role: string,
  enrolledUnitTitles: string[],
  unit: string,
): string | null {
  if (role !== "STUDENT") return null;
  return enrolledUnitTitles.some((t) => t.toLowerCase() === unit.toLowerCase())
    ? null
    : "You can only generate practice for a unit you are enrolled in.";
}

export function practicePrompt(
  kind: PracticeKind,
  topics: PracticeTopic[],
  count: number,
  weakTopics: string[] = [],
): string {
  const focus = weakTopics.length
    ? ` Give extra weight to these weak areas: ${weakTopics.join(", ")}.`
    : "";
  const what: Record<PracticeKind, string> = {
    "practice-questions": `Write ${count} short practice questions with a model answer each.`,
    "revision-quiz": `Write a ${count}-question revision quiz (mixed multiple-choice and short answer) with an answer key at the end.`,
    "case-study":
      "Write one realistic workplace case study ending in 2-3 analysis questions, then a short guide answer.",
    scenario:
      "Write one workplace scenario exercise with a decision point and a step-by-step worked solution.",
  };
  return `${what[kind]} Use ONLY the approved material provided. Do not invent facts, figures or citations.${focus}`;
}

/** Deterministic version used when no model is configured or the provider is down. */
export function buildFallbackPractice(
  kind: PracticeKind,
  topics: PracticeTopic[],
  count: number,
): string {
  const t = topics.slice(0, kind === "case-study" || kind === "scenario" ? 1 : count);
  if (t.length === 0) return "";
  if (kind === "case-study" || kind === "scenario") {
    return `${kind === "case-study" ? "Case study" : "Scenario"}: a workplace team must apply "${t[0].title}".\n\nBackground (approved material): ${t[0].summary}\n\n1. What is the first step the team should take, and why?\n2. Which part of the approved material supports your answer?\n3. What could go wrong if the step is skipped?`;
  }
  return t
    .map(
      (x, i) =>
        `Q${i + 1}. Explain "${x.title}" in your own words and give one workplace example.\n   Check your answer against: ${x.summary}`,
    )
    .join("\n\n");
}
