// A38 CMP — pure competency and curriculum rules (no db, no express; `now` passed in).
import { reach, wouldCycle } from "./a38-prv-rules.js";
export const LEVELS = ["developing", "competent", "advanced"];
export const levelRank = (l: string | null | undefined) => (l ? LEVELS.indexOf(l) : -1);
export const meetsLevel = (have: string | null | undefined, need: string) =>
  levelRank(have) >= levelRank(need) && levelRank(have) >= 0;
/** CMP002 / CMP004 / CMP011: outcome mapping. */
export const OUTCOME_LEVELS = ["remember", "understand", "apply", "analyze", "evaluate", "create"];
export const outcomeProblem = (code: string, statement: string, level: string) =>
  !/^[A-Z]{1,4}-?\d{1,3}$/.test(code)
    ? "Outcome codes look like PLO-1 or PO3."
    : statement.trim().length < 15
      ? "State the outcome as something the graduate can do (at least a sentence)."
      : !OUTCOME_LEVELS.includes(level)
        ? `Level is one of ${OUTCOME_LEVELS.join(", ")}.`
        : null;
export function outcomeCoverage(
  outcomes: { id: string; code: string }[],
  maps: { outcomeId: string; unitId: string; weight: number }[],
) {
  return outcomes.map((o) => {
    const m = maps.filter((x) => x.outcomeId === o.id);
    return {
      id: o.id,
      code: o.code,
      units: m.length,
      weight: m.reduce((a, b) => a + b.weight, 0),
      covered: m.length > 0,
    };
  });
}
export const COVERAGE = ["introduces", "reinforces", "assesses"];
export const coverageProblem = (c: string) =>
  COVERAGE.includes(c) ? null : `Coverage is one of ${COVERAGE.join(", ")}.`;
export function lessonGaps(
  outcomeIds: string[],
  maps: { learningOutcomeId: string; coverage: string }[],
) {
  const by = new Map<string, Set<string>>();
  for (const m of maps)
    by.set(m.learningOutcomeId, (by.get(m.learningOutcomeId) ?? new Set()).add(m.coverage));
  return outcomeIds.map((id) => {
    const s = by.get(id);
    return {
      outcomeId: id,
      introduced: !!s?.has("introduces"),
      reinforced: !!s?.has("reinforces"),
      assessed: !!s?.has("assesses"),
      gap: !s
        ? "not taught"
        : !s.has("assesses")
          ? "taught but never assessed"
          : !s.has("introduces") && !s.has("reinforces")
            ? "assessed but never taught"
            : null,
    };
  });
}
export const ACTIVITY_TYPES = ["lesson", "assessment"];
export const activityProblem = (t: string) =>
  ACTIVITY_TYPES.includes(t) ? null : `Activity type is one of ${ACTIVITY_TYPES.join(", ")}.`;
/** CMP013: prerequisite chains. */
export const prereqCycle = wouldCycle;
export const chainOf = (edges: { from: string; to: string }[], competencyId: string) =>
  reach(
    edges.map((e) => ({ from: e.to, to: e.from })),
    competencyId,
    "down",
  ).length
    ? reach(
        edges.map((e) => ({ from: e.to, to: e.from })),
        competencyId,
        "down",
      )
    : [];
export function unmetPrerequisites(
  prereqs: { requiresId: string; minLevel: string }[],
  levels: Record<string, string>,
) {
  return prereqs.filter((p) => !meetsLevel(levels[p.requiresId], p.minLevel));
}
/** CMP018: reassessment. */
export const REASSESS_FLOW: Record<string, string[]> = {
  requested: ["approved", "declined", "withdrawn"],
  approved: ["done", "withdrawn"],
  declined: [],
  done: [],
  withdrawn: [],
};
export const COOL_OFF_DAYS = 7;
export function reassessProblem(o: {
  currentLevel: string | null;
  attempts: number;
  maxAttempts: number;
  lastDoneAt: Date | null;
  reason: string;
  now: Date;
  openRequest: boolean;
}): string | null {
  if (o.openRequest) return "A reassessment for this competency is already open.";
  if (o.currentLevel && o.currentLevel !== "developing")
    return "You have already reached this competency; no reassessment is needed.";
  if (o.attempts >= o.maxAttempts)
    return `The ${o.maxAttempts} reassessment attempts are used up; the programme coordinator must decide.`;
  if (o.lastDoneAt && o.now.getTime() - o.lastDoneAt.getTime() < COOL_OFF_DAYS * 86_400_000)
    return `Wait ${COOL_OFF_DAYS} days after the last attempt so you can prepare.`;
  if (o.reason.trim().length < 10) return "Say what you will do to prepare.";
  return null;
}
/** CMP027 */
export const DOC_SCOPES = ["programme", "unit", "competency"];
export const DOC_KINDS = [
  "syllabus",
  "scheme_of_work",
  "assessment_guide",
  "occupational_standard",
  "unit_outline",
  "other",
];
export const DOC_MIME = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
];
export const MAX_DOC_BYTES = 25 * 1024 * 1024;
export const docProblem = (
  scope: string,
  kind: string,
  title: string,
  mime: string,
  size: number,
) =>
  !DOC_SCOPES.includes(scope)
    ? `Attach to a ${DOC_SCOPES.join(", ")}.`
    : !DOC_KINDS.includes(kind)
      ? `Kind is one of ${DOC_KINDS.join(", ")}.`
      : title.trim().length < 3
        ? "Give the document a title."
        : !DOC_MIME.includes(mime)
          ? "Attach a PDF, Word, PowerPoint, Excel or plain-text file."
          : size <= 0 || size > MAX_DOC_BYTES
            ? "Files can be up to 25 MB."
            : null;
/** CMP029: moderation. */
export function moderationProblem(o: {
  assessorId: string;
  moderatorId: string;
  proposed: string;
  final: string;
  note: string;
}): string | null {
  if (o.assessorId === o.moderatorId)
    return "The moderator must be someone other than the assessor.";
  if (!LEVELS.includes(o.final)) return `Level is one of ${LEVELS.join(", ")}.`;
  if (o.final !== o.proposed && o.note.trim().length < 15)
    return "You changed the level: explain why (at least a sentence).";
  if (Math.abs(levelRank(o.final) - levelRank(o.proposed)) > 1 && o.note.trim().length < 30)
    return "A change of more than one level needs a fuller explanation.";
  return null;
}
export const sampleSize = (n: number, pct = 20, min = 3) =>
  Math.min(n, Math.max(min, Math.ceil((n * pct) / 100)));
/** CMP031: grading scale. */
export type ScaleLevel = { key: string; label: string; minScore: number };
export function scaleProblem(levels: ScaleLevel[]): string | null {
  if (levels.length < 2 || levels.length > 3) return "A scale has two or three levels.";
  const keys = levels.map((l) => l.key);
  if (new Set(keys).size !== keys.length || keys.some((k) => !LEVELS.includes(k)))
    return `Level keys must be distinct and from ${LEVELS.join(", ")}.`;
  if (!keys.includes("developing")) return "The lowest level (developing) must be included.";
  const sorted = [...levels].sort((a, b) => a.minScore - b.minScore);
  if (sorted[0].key !== "developing" || sorted[0].minScore !== 0)
    return "Developing must start at 0.";
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].minScore <= sorted[i - 1].minScore) return "Thresholds must increase.";
    if (levelRank(sorted[i].key) < levelRank(sorted[i - 1].key))
      return "Higher scores must map to higher levels.";
  }
  if (sorted.some((l) => l.minScore < 0 || l.minScore > 100 || l.label.trim().length < 2))
    return "Thresholds are 0-100 and every level needs a label.";
  return null;
}
export const DEFAULT_SCALE: ScaleLevel[] = [
  { key: "developing", label: "Not yet competent", minScore: 0 },
  { key: "competent", label: "Competent", minScore: 50 },
  { key: "advanced", label: "Advanced", minScore: 80 },
];
export const scoreToLevel = (levels: ScaleLevel[], score: number) =>
  [...levels].sort((a, b) => b.minScore - a.minScore).find((l) => score >= l.minScore)?.key ??
  "developing";
