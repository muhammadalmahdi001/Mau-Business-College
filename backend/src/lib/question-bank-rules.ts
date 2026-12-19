// A12 (QBN001-013, QBN029, QBN031-034) — pure rules for the central question bank and exam blueprints. No database imports; see
// question-bank-service.ts for how they are applied.
import { normaliseQuestion, QUESTION_TYPES, type QuestionConfig } from "./quiz-engine.js";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const BLOOM = ["remember", "understand", "apply", "analyze", "evaluate"] as const;

/** Roles that may read a unit's bank including answer keys when they do not teach the unit. */
export const BANK_OVERSIGHT_ROLES = [
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "SUPER_ADMIN",
] as const;
/** Roles that may approve a question for live assessments. */
export const BANK_APPROVER_ROLES = ["EXAMINATION_OFFICER", "SUPER_ADMIN"] as const;

export type BankQuestionDraft = {
  type: string;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
  marks?: number;
  difficulty?: string;
  topic?: string | null;
  tags?: string[];
  config?: QuestionConfig;
};

/** Labels are stored trimmed, lower-case, de-duplicated and capped (a bank is searched by them). */
export function normaliseTags(tags: readonly string[] | undefined): string[] {
  return [
    ...new Set(
      (tags ?? [])
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, " "))
        .filter((t) => t.length > 0 && t.length <= 40),
    ),
  ].slice(0, 12);
}

export function normaliseTopic(topic: string | null | undefined): string | null {
  const t = (topic ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, 100) : null;
}

/**
 * QBN001: the same validation a quiz-builder question gets, applied to the central bank. Before this, POST /exams/questions saved
 * whatever it was sent — a multiple-choice item whose key matched no option, fractional or negative marks, 5 000-word prompts —
 * and such a question could then be approved and drawn into a live exam. Returns the stored shape, or a message.
 */
export function checkBankQuestion(
  d: BankQuestionDraft,
):
  | {
      ok: true;
      type: string;
      options: string[];
      correctAnswer: string | null;
      config: QuestionConfig | null;
      marks: number;
      difficulty: Difficulty;
      topic: string | null;
      tags: string[];
      prompt: string;
    }
  | { ok: false; message: string } {
  const prompt = (d.prompt ?? "").trim();
  if (prompt.length < 3)
    return { ok: false, message: "Write the question (at least 3 characters)." };
  if (prompt.length > 4000)
    return { ok: false, message: "The question text is too long (4000 characters at most)." };
  if (!(QUESTION_TYPES as readonly string[]).includes(d.type))
    return { ok: false, message: "Unknown question type." };
  const marks = d.marks ?? 1;
  if (!Number.isInteger(marks) || marks < 1 || marks > 100)
    return { ok: false, message: "Marks must be a whole number from 1 to 100." };
  const difficulty = (d.difficulty ?? "medium") as Difficulty;
  if (!DIFFICULTIES.includes(difficulty))
    return { ok: false, message: "Difficulty must be easy, medium or hard." };
  const norm = normaliseQuestion({
    type: d.type,
    prompt,
    options: d.options,
    correctAnswer: d.correctAnswer,
    config: d.config,
  });
  if (typeof norm === "string") return { ok: false, message: norm };
  return {
    ok: true,
    type: norm.type,
    options: norm.options,
    correctAnswer: norm.correctAnswer,
    config: norm.config,
    marks,
    difficulty,
    topic: normaliseTopic(d.topic),
    tags: normaliseTags(d.tags),
    prompt,
  };
}

export type ApprovalSubject = {
  id: string;
  createdById: string | null;
  approvedById: string | null;
  archivedAt: Date | null;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string | null;
  config?: unknown;
};

/**
 * QBN011: who may approve a question, and when. The author cannot approve their own question (SUPER_ADMIN excepted, so an
 * institution with a single administrator is never locked out); an archived question cannot be approved; and the stored
 * question is re-validated, so a hand-edited or imported row with a broken key cannot reach a live assessment.
 */
export function approvalProblem(
  q: ApprovalSubject,
  approver: { id: string; role: string },
): { status: number; message: string; code: string } | null {
  if (!(BANK_APPROVER_ROLES as readonly string[]).includes(approver.role))
    return {
      status: 403,
      message: "Only the examination office can approve questions.",
      code: "FORBIDDEN",
    };
  if (q.archivedAt)
    return {
      status: 409,
      message: "This question is retired. Restore it before approving it.",
      code: "RETIRED",
    };
  if (q.approvedById)
    return { status: 409, message: "This question is already approved.", code: "ALREADY_APPROVED" };
  if (q.createdById && q.createdById === approver.id && approver.role !== "SUPER_ADMIN")
    return {
      status: 403,
      message: "A question needs a second person's approval — you wrote this one.",
      code: "SELF_APPROVAL",
    };
  const check = normaliseQuestion({
    type:
      q.type === "mcq" &&
      q.options.length === 2 &&
      q.options[0] === "True" &&
      q.options[1] === "False"
        ? "true_false"
        : q.type,
    prompt: q.prompt,
    options: q.options,
    correctAnswer: q.correctAnswer ?? undefined,
    config: (q.config as QuestionConfig | null) ?? undefined,
  });
  if (typeof check === "string")
    return {
      status: 409,
      message: `Fix the question before approving it: ${check}`,
      code: "INVALID_QUESTION",
    };
  return null;
}

/** A question may be drawn into a live exam only when it is approved and not retired. */
export const isLiveUsable = (q: {
  approvedById: string | null;
  archivedAt: Date | null;
}): boolean => !!q.approvedById && !q.archivedAt;

export type RetireSubject = { archivedAt: Date | null };
export function retirementProblem(
  q: RetireSubject,
  reason: string | undefined,
  liveQuizTitles: string[],
): string | null {
  if (q.archivedAt) return "This question is already retired.";
  if (!reason || reason.trim().length < 3)
    return "Say why the question is being retired (at least 3 characters).";
  if (liveQuizTitles.length > 0)
    return `This question is in a published assessment (${liveQuizTitles.slice(0, 3).join(", ")}). Unpublish it first.`;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------- blueprints

export type WeightEntry = { key: string; count: number };

export type BlueprintInput = {
  totalMarks?: number;
  durationMinutes?: number;
  passMarks?: number;
  rememberCount?: number;
  understandCount?: number;
  applyCount?: number;
  analyzeCount?: number;
  evaluateCount?: number;
  topicWeights?: { topic: string; count: number }[] | null;
  outcomeWeights?: { learningOutcomeId: string; count: number }[] | null;
  difficultyMix?: { easy: number; medium: number; hard: number } | null;
};

const isCount = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 500;

/**
 * QBN031-034: structural checks on a blueprint. Counts of zero are legitimate (the create route used to turn a 0 into the
 * default 5 via `||`), pass marks cannot exceed total marks, and every distribution that is set must add up to the same number
 * of questions as the Bloom-level counts — otherwise one control could demand 40 questions while another demands 30.
 */
export function blueprintProblem(
  b: BlueprintInput,
  merged: { totalMarks: number; passMarks: number; durationMinutes: number },
): string | null {
  for (const k of [
    "rememberCount",
    "understandCount",
    "applyCount",
    "analyzeCount",
    "evaluateCount",
  ] as const) {
    if (b[k] !== undefined && !isCount(b[k]))
      return "Question counts must be whole numbers from 0 to 500.";
  }
  if (!Number.isInteger(merged.totalMarks) || merged.totalMarks < 1 || merged.totalMarks > 1000)
    return "Total marks must be a whole number from 1 to 1000.";
  if (
    !Number.isInteger(merged.durationMinutes) ||
    merged.durationMinutes < 5 ||
    merged.durationMinutes > 600
  )
    return "Duration must be between 5 and 600 minutes.";
  if (
    !Number.isInteger(merged.passMarks) ||
    merged.passMarks < 0 ||
    merged.passMarks > merged.totalMarks
  )
    return "Pass marks must be between 0 and the total marks.";
  if (b.topicWeights) {
    if (
      b.topicWeights.length > 30 ||
      b.topicWeights.some((t) => !t.topic?.trim() || !isCount(t.count) || t.count < 1)
    )
      return "Each topic needs a name and a question count of at least 1.";
    const names = b.topicWeights.map((t) => t.topic.trim().toLowerCase());
    if (new Set(names).size !== names.length)
      return "A topic can only appear once in the topic weights.";
  }
  if (b.outcomeWeights) {
    if (
      b.outcomeWeights.length > 30 ||
      b.outcomeWeights.some((o) => !o.learningOutcomeId || !isCount(o.count) || o.count < 1)
    )
      return "Each learning outcome needs a question count of at least 1.";
    const ids = b.outcomeWeights.map((o) => o.learningOutcomeId);
    if (new Set(ids).size !== ids.length)
      return "A learning outcome can only appear once in the outcome weights.";
  }
  if (
    b.difficultyMix &&
    !(
      isCount(b.difficultyMix.easy) &&
      isCount(b.difficultyMix.medium) &&
      isCount(b.difficultyMix.hard)
    )
  )
    return "Difficulty counts must be whole numbers from 0 to 500.";
  return null;
}

export function bloomTotal(b: {
  rememberCount: number;
  understandCount: number;
  applyCount: number;
  analyzeCount: number;
  evaluateCount: number;
}): number {
  return b.rememberCount + b.understandCount + b.applyCount + b.analyzeCount + b.evaluateCount;
}

/** The distributions that are set must agree with the Bloom total; returns a message for the first that does not. */
export function distributionTotalsProblem(b: {
  rememberCount: number;
  understandCount: number;
  applyCount: number;
  analyzeCount: number;
  evaluateCount: number;
  topicWeights?: { count: number }[] | null;
  outcomeWeights?: { count: number }[] | null;
  difficultyMix?: { easy: number; medium: number; hard: number } | null;
}): string | null {
  const total = bloomTotal(b);
  const sum = (xs: { count: number }[]) => xs.reduce((s, x) => s + x.count, 0);
  if (b.topicWeights && b.topicWeights.length && sum(b.topicWeights) !== total)
    return `Topic weights add up to ${sum(b.topicWeights)} questions but the Bloom-level counts add up to ${total}.`;
  if (b.outcomeWeights && b.outcomeWeights.length && sum(b.outcomeWeights) !== total)
    return `Outcome weights add up to ${sum(b.outcomeWeights)} questions but the Bloom-level counts add up to ${total}.`;
  if (b.difficultyMix) {
    const d = b.difficultyMix.easy + b.difficultyMix.medium + b.difficultyMix.hard;
    if (d !== total)
      return `The difficulty mix adds up to ${d} questions but the Bloom-level counts add up to ${total}.`;
  }
  return null;
}

export type PoolQuestion = {
  id: string;
  difficulty: string;
  topic: string | null;
  learningOutcomeId: string | null;
  bloom: string | null;
  marks: number;
};

export type CoverageLine = {
  dimension: "bloom" | "topic" | "outcome" | "difficulty";
  key: string;
  required: number;
  available: number;
  met: boolean;
};

/**
 * Checks one pool of approved, live questions against every distribution the blueprint sets. Each dimension is checked on its
 * own (a question counts once per dimension) — QBN031-034 are separate controls, not one combined cell grid.
 */
export function blueprintCoverage(
  b: {
    rememberCount: number;
    understandCount: number;
    applyCount: number;
    analyzeCount: number;
    evaluateCount: number;
    topicWeights?: { topic: string; count: number }[] | null;
    outcomeWeights?: { learningOutcomeId: string; count: number }[] | null;
    difficultyMix?: { easy: number; medium: number; hard: number } | null;
  },
  pool: readonly PoolQuestion[],
): { lines: CoverageLine[]; ready: boolean } {
  const lines: CoverageLine[] = [];
  const bloomCounts: Record<(typeof BLOOM)[number], number> = {
    remember: b.rememberCount,
    understand: b.understandCount,
    apply: b.applyCount,
    analyze: b.analyzeCount,
    evaluate: b.evaluateCount,
  };
  for (const level of BLOOM) {
    const available = pool.filter((q) => q.bloom === level).length;
    lines.push({
      dimension: "bloom",
      key: level,
      required: bloomCounts[level],
      available,
      met: available >= bloomCounts[level],
    });
  }
  for (const t of b.topicWeights ?? []) {
    const key = t.topic.trim().toLowerCase();
    const available = pool.filter((q) => (q.topic ?? "").trim().toLowerCase() === key).length;
    lines.push({
      dimension: "topic",
      key: t.topic,
      required: t.count,
      available,
      met: available >= t.count,
    });
  }
  for (const o of b.outcomeWeights ?? []) {
    const available = pool.filter((q) => q.learningOutcomeId === o.learningOutcomeId).length;
    lines.push({
      dimension: "outcome",
      key: o.learningOutcomeId,
      required: o.count,
      available,
      met: available >= o.count,
    });
  }
  if (b.difficultyMix) {
    for (const d of DIFFICULTIES) {
      const available = pool.filter((q) => q.difficulty === d).length;
      lines.push({
        dimension: "difficulty",
        key: d,
        required: b.difficultyMix[d],
        available,
        met: available >= b.difficultyMix[d],
      });
    }
  }
  return { lines, ready: lines.every((l) => l.met) };
}

/**
 * QBN032-034: a one-line summary of the share each topic / outcome / difficulty takes of an assessment's questions, for the
 * question-paper blueprint view. Percentages are of the question count and always add to 100 (largest remainder).
 */
export function distributionShares(
  items: readonly { key: string }[],
): { key: string; count: number; percent: number }[] {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.key, (counts.get(i.key) ?? 0) + 1);
  const total = items.length;
  if (!total) return [];
  const rows = [...counts.entries()].map(([key, count]) => ({
    key,
    count,
    exact: (count / total) * 100,
  }));
  const floors = rows.map((r) => ({ ...r, percent: Math.floor(r.exact * 10) / 10 }));
  let left = Math.round((100 - floors.reduce((s, r) => s + r.percent, 0)) * 10);
  const byRemainder = [...floors].sort(
    (a, b) => b.exact * 10 - Math.floor(b.exact * 10) - (a.exact * 10 - Math.floor(a.exact * 10)),
  );
  for (const r of byRemainder) {
    if (left <= 0) break;
    r.percent = Math.round((r.percent + 0.1) * 10) / 10;
    left--;
  }
  return floors
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .map((r) => ({ key: r.key, count: r.count, percent: r.percent }));
}

/**
 * QBN012: has the wording or key of a question changed? Label-only edits (difficulty, topic, tags) never bump the version or
 * require re-approval; anything a student could notice or that changes marking does.
 */
export function contentChanged(
  before: {
    type: string;
    prompt: string;
    options: string[];
    correctAnswer: string | null;
    marks: number;
    config?: unknown;
  },
  after: {
    type: string;
    prompt: string;
    options: string[];
    correctAnswer: string | null;
    marks: number;
    config?: unknown;
  },
): boolean {
  return (
    before.type !== after.type ||
    before.prompt !== after.prompt ||
    before.marks !== after.marks ||
    (before.correctAnswer ?? null) !== (after.correctAnswer ?? null) ||
    JSON.stringify(before.options) !== JSON.stringify(after.options) ||
    JSON.stringify(before.config ?? null) !== JSON.stringify(after.config ?? null)
  );
}

/** QBN017/018: a question with fewer responses than this is reported as "not enough data" rather than given a difficulty. */
export const MIN_RESPONSES_FOR_ANALYSIS = 5;

export function observedDifficulty(
  correct: number,
  total: number,
): { rate: number | null; label: Difficulty | null } {
  if (total < MIN_RESPONSES_FOR_ANALYSIS)
    return { rate: total > 0 ? correct / total : null, label: null };
  const rate = correct / total;
  return { rate, label: rate >= 0.75 ? "easy" : rate >= 0.4 ? "medium" : "hard" };
}

// ------------------------------------------------------------------------------------------------- drawing a paper (QBN031)

type DrawBlueprint = Parameters<typeof blueprintCoverage>[0];

function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * QBN031: draws the question paper a blueprint describes. Before this, "generate from blueprint" only checked that the unit's
 * bank could in principle satisfy the Bloom counts and then created an assessment with no questions of its own — every student
 * was then given EVERY approved question in the unit, however many the blueprint asked for.
 *
 * Every distribution the blueprint sets is treated as an exact count (they are validated to sum to the same total). A seeded
 * greedy pass takes the rarest questions first; if it dead-ends it retries with other orderings. Returns the unmet dimensions
 * when no paper satisfies all controls at once.
 */
export function drawBlueprintPaper(
  b: DrawBlueprint,
  pool: readonly PoolQuestion[],
  seed: string,
): { ok: true; picked: PoolQuestion[] } | { ok: false; unmet: CoverageLine[] } {
  const total = bloomTotal(b);
  const need = () => {
    const n = {
      bloom: new Map<string, number>([
        ["remember", b.rememberCount],
        ["understand", b.understandCount],
        ["apply", b.applyCount],
        ["analyze", b.analyzeCount],
        ["evaluate", b.evaluateCount],
      ]),
      topic: new Map<string, number>(
        (b.topicWeights ?? []).map((t) => [t.topic.trim().toLowerCase(), t.count]),
      ),
      outcome: new Map<string, number>(
        (b.outcomeWeights ?? []).map((o) => [o.learningOutcomeId, o.count]),
      ),
      difficulty: new Map<string, number>(
        b.difficultyMix
          ? DIFFICULTIES.map((d) => [d, b.difficultyMix![d]] as [string, number])
          : [],
      ),
    };
    return n;
  };
  const keys = (q: PoolQuestion) => ({
    bloom: q.bloom ?? "",
    topic: (q.topic ?? "").trim().toLowerCase(),
    outcome: q.learningOutcomeId ?? "",
    difficulty: q.difficulty,
  });
  const fits = (n: ReturnType<typeof need>, q: PoolQuestion) => {
    const k = keys(q);
    if ((n.bloom.get(k.bloom) ?? 0) <= 0) return false;
    if (n.topic.size && (n.topic.get(k.topic) ?? 0) <= 0) return false;
    if (n.outcome.size && (n.outcome.get(k.outcome) ?? 0) <= 0) return false;
    if (n.difficulty.size && (n.difficulty.get(k.difficulty) ?? 0) <= 0) return false;
    return true;
  };
  const take = (n: ReturnType<typeof need>, q: PoolQuestion) => {
    const k = keys(q);
    n.bloom.set(k.bloom, (n.bloom.get(k.bloom) ?? 0) - 1);
    if (n.topic.size) n.topic.set(k.topic, (n.topic.get(k.topic) ?? 0) - 1);
    if (n.outcome.size) n.outcome.set(k.outcome, (n.outcome.get(k.outcome) ?? 0) - 1);
    if (n.difficulty.size)
      n.difficulty.set(k.difficulty, (n.difficulty.get(k.difficulty) ?? 0) - 1);
  };

  // rarity: how few questions share each of a question's keys (rarest first so they are not crowded out)
  const count = (f: (q: PoolQuestion) => string) => {
    const m = new Map<string, number>();
    for (const q of pool) m.set(f(q), (m.get(f(q)) ?? 0) + 1);
    return m;
  };
  const cb = count((q) => keys(q).bloom),
    ct = count((q) => keys(q).topic),
    co = count((q) => keys(q).outcome),
    cd = count((q) => keys(q).difficulty);
  const rarity = (q: PoolQuestion) => {
    const k = keys(q);
    return (
      1 / cb.get(k.bloom)! +
      (b.topicWeights?.length ? 1 / ct.get(k.topic)! : 0) +
      (b.outcomeWeights?.length ? 1 / co.get(k.outcome)! : 0) +
      (b.difficultyMix ? 1 / cd.get(k.difficulty)! : 0)
    );
  };

  for (let attempt = 0; attempt < 200; attempt++) {
    const rnd = seededRandom(`${seed}:${attempt}`);
    const order = pool
      .map((q) => ({ q, r: attempt === 0 ? rarity(q) : rarity(q) * (0.5 + rnd()) }))
      .sort((a, c) => c.r - a.r || a.q.id.localeCompare(c.q.id))
      .map((x) => x.q);
    const n = need();
    const picked: PoolQuestion[] = [];
    for (const q of order) {
      if (picked.length >= total) break;
      if (fits(n, q)) {
        take(n, q);
        picked.push(q);
      }
    }
    if (picked.length === total) return { ok: true, picked };
  }
  return { ok: false, unmet: blueprintCoverage(b, pool).lines.filter((l) => !l.met) };
}
