// Batch 76 — shared quiz types/labels (mirrors backend lib/quiz-engine.ts).

export type QuestionConfig = {
  correct?: string[];
  blanks?: string[][];
  acceptedAnswers?: string[];
  caseSensitive?: boolean;
  numeric?: {
    answer: number;
    tolerance?: number;
    toleranceType?: "abs" | "percent";
    unit?: string;
  };
  pairs?: { left: string; right: string }[];
  order?: string[];
  partialCredit?: boolean;
  negativeFraction?: number;
  stem?: string;
  answerFeedback?: Record<string, string>;
  incorrectExplanation?: string;
  rubricHint?: string;
  dragdrop?: {
    items: string[];
    targets: string[];
    pairs: { item: string; target: string }[];
    partialCredit?: boolean;
  };
  formula?: {
    expr: string;
    vars: Record<string, { min: number; max: number; step: number }>;
    tolerance?: number;
    toleranceType?: "abs" | "percent";
    unit?: string;
  };
  code?: {
    language: string;
    starter?: string;
    tests?: { name?: string; input: string; expected: string; hidden?: boolean }[];
    staticChecks?: {
      pattern: string;
      description: string;
      weight?: number;
      mustNotMatch?: boolean;
    }[];
  };
  misconceptions?: Record<string, string>;
};

export const TYPE_LABEL: Record<string, string> = {
  mcq: "Multiple choice (one answer)",
  mcq_multi: "Multiple choice (several answers)",
  true_false: "True / False",
  fill_blank: "Fill in the blank(s)",
  short_answer: "Short answer",
  numerical: "Numerical",
  matching: "Matching",
  ordering: "Ordering / sequencing",
  essay: "Essay",
  case_study: "Case study",
  scenario: "Scenario",
  practical: "Practical competency",
  dragdrop: "Drag and drop",
  formula: "Formula (random numbers per learner)",
  code: "Code / programming",
};
export const MANUAL_TYPES = ["essay", "case_study", "scenario", "practical", "code"];
export const JSON_TYPES = ["dragdrop", "formula", "code"];
export const JSON_TEMPLATE: Record<string, string> = {
  dragdrop: JSON.stringify(
    {
      items: ["Cat", "Oak"],
      targets: ["Animal", "Plant"],
      pairs: [
        { item: "Cat", target: "Animal" },
        { item: "Oak", target: "Plant" },
      ],
    },
    null,
    2,
  ),
  formula:
    JSON.stringify(
      {
        expr: "a * b",
        vars: { a: { min: 2, max: 9, step: 1 }, b: { min: 2, max: 9, step: 1 } },
        tolerance: 0,
      },
      null,
      2,
    ) + "\n// write {a} and {b} in the question text",
  code: JSON.stringify(
    {
      language: "python",
      starter: "def square(x):\n    ",
      tests: [{ input: "3", expected: "9" }],
      staticChecks: [{ pattern: "def\\s+square", description: "defines square()" }],
    },
    null,
    2,
  ),
};
export const TYPE_ORDER = Object.keys(TYPE_LABEL);

/** Label for a stored question (a True/False is stored as a 2-option mcq). */
export function typeLabelOf(type: string, options: string[]): string {
  if (type === "mcq" && options.length === 2 && options[0] === "True" && options[1] === "False")
    return TYPE_LABEL.true_false;
  return TYPE_LABEL[type] ?? type;
}
export const isTrueFalse = (type: string, options: string[]) =>
  type === "mcq" && options.length === 2 && options[0] === "True" && options[1] === "False";

export type QuestionPayload = {
  type: string;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
  marks: number;
  difficulty: string;
  topic?: string;
  explanation?: string;
  config?: QuestionConfig;
  mediaUrl?: string | null;
  mediaKind?: "image" | "audio" | "video" | null;
  tags?: string[];
};

export type QuizQuestion = {
  questionId: string;
  order: number;
  marks: number;
  marksOverride: number | null;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string | null;
  explanation: string | null;
  difficulty: string;
  topic: string | null;
  approved: boolean;
  config: QuestionConfig | null;
  mediaUrl: string | null;
  mediaKind: string | null;
  tags: string[];
  version: number;
  autoMarked: boolean;
};

export type Quiz = {
  id: string;
  courseId: string;
  unitId: string;
  title: string;
  type: string;
  isDraft: boolean;
  instructions: string | null;
  durationMinutes: number | null;
  maxAttempts: number;
  scheduledAt: string | null;
  shuffleQuestions: boolean;
  passMarkPercent: number | null;
  showFeedbackAfterSubmit: boolean;
  totalMarks: number;
  attempts: number;
  locked: boolean;
  usesUnitPool: boolean;
  questions: QuizQuestion[];
  opensAt: string | null;
  closesAt: string | null;
  gradingMethod: string;
  questionsPerPage: number | null;
  navigationMode: string;
  markingMode: string;
  resultVisibility: string;
  answerKeyReleaseAt: string | null;
  allowedIntakes: string[];
  shuffleOptions: boolean | null;
  retakeCooldownMins: number;
  randomRules: { count: number; topic?: string; difficulty?: string }[];
  resultsPublished: boolean;
};

/** What the student is served for one question (no answer key). */
export type StudentQuestion = {
  id: string;
  type: string;
  prompt: string;
  marks: number;
  options: string[];
  mediaUrl?: string | null;
  mediaKind?: string | null;
  stem?: string | null;
  lefts?: string[];
  blanks?: number;
  unit?: string | null;
  targets?: string[];
  language?: string;
  starter?: string;
  sampleTests?: { input: string; expected: string }[];
};

/** Pages of `perPage` questions; 0/null = all on one page. */
export function paginate<T>(items: T[], perPage: number | null | undefined): T[][] {
  const n = !perPage || perPage < 1 ? items.length || 1 : Math.floor(perPage);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out.length ? out : [[]];
}
