// A34 QUIZ029 — code and programming questions. BLACK: the answer text is stored and marked (rubric checks run on the source text, a person confirms the mark), but test cases only RUN when
// CODE_RUNNER_URL points at a sandboxed runner, which this environment does not have. Without a runner the suggestion says so; it never pretends tests passed.
import { prisma } from "./prisma.js";
import { codeSuggestion, validateCodeConfig, type CodeConfig } from "./a34-quiz-rules.js";
import type { QuestionConfig } from "./quiz-engine.js";
import { audit, fail, teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function createCodeQuestion(
  unitId: string,
  input: {
    prompt: string;
    marks: number;
    difficulty?: string;
    topic?: string | null;
    code: CodeConfig;
    modelAnswer?: string | null;
  },
  actor: Actor,
) {
  await teachingUnit(actor, unitId);
  if (input.prompt.trim().length < 3) fail(400, "Write the question text.");
  const bad = validateCodeConfig(input.code);
  if (bad) fail(400, bad);
  const code = {
    language: input.code.language.toLowerCase(),
    starter: input.code.starter ?? "",
    tests: input.code.tests ?? [],
    staticChecks: input.code.staticChecks ?? [],
  };
  const q = await prisma.question.create({
    data: {
      unitId,
      type: "code",
      prompt: input.prompt.trim(),
      options: [],
      correctAnswer: input.modelAnswer?.trim() || null,
      marks: input.marks,
      difficulty: input.difficulty ?? "medium",
      topic: input.topic ?? null,
      createdById: actor.id,
      config: { code } as unknown as object,
    },
  });
  await audit(actor.id, "CODE_QUESTION_CREATED", "Question", q.id, {
    language: code.language,
    tests: code.tests.length,
    checks: code.staticChecks.length,
  });
  return q;
}
/** Sync, pure: used by the marking queue so every code answer arrives with a suggestion. */
export function staticSuggestion(cfg: QuestionConfig | null, source: string, marks: number) {
  return cfg?.code ? codeSuggestion(cfg.code, source, marks, null) : null;
}
export const runnerConfigured = () => !!process.env.CODE_RUNNER_URL;
/** Sends the source and test cases to the configured sandbox. Returns null when no runner exists or it fails — never a made-up result. */
export async function runTests(
  cfg: CodeConfig,
  source: string,
): Promise<{ passed: boolean; name?: string; output?: string }[] | null> {
  const url = process.env.CODE_RUNNER_URL;
  if (!url || !cfg.tests?.length) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15_000);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.CODE_RUNNER_TOKEN
          ? { Authorization: `Bearer ${process.env.CODE_RUNNER_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({
        language: cfg.language,
        source: source.slice(0, 20_000),
        tests: cfg.tests.map((x) => ({ input: x.input, expected: x.expected })),
      }),
      signal: ctl.signal,
    });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = (await res.json()) as { results?: { passed?: boolean; output?: string }[] };
    if (!Array.isArray(j.results) || j.results.length !== cfg.tests.length) return null;
    return j.results.map((r, i) => ({
      passed: !!r.passed,
      name: cfg.tests[i].name,
      output: cfg.tests[i].hidden ? undefined : String(r.output ?? "").slice(0, 500),
    }));
  } catch {
    return null;
  }
}
/** Marker-facing: one code answer with its suggestion (rubric checks + runner results when available). */
export async function suggestForResponse(submissionId: string, questionId: string, actor: Actor) {
  const r = await prisma.questionResponse.findUnique({
    where: { submissionId_questionId: { submissionId, questionId } },
    include: {
      question: true,
      submission: { include: { assessment: { select: { courseId: true } } } },
    },
  });
  if (!r || r.question.type !== "code") return fail(404, "Code answer not found.");
  const { canTeachCourse } = await import("./course-access.js");
  if (
    !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role) &&
    !(await canTeachCourse(actor, r.submission.assessment!.courseId))
  )
    fail(403, "You don't teach this course.");
  const cfg = (r.question.config as QuestionConfig | null)?.code;
  if (!cfg) return fail(409, "This code question has no marking setup.");
  const ran = await runTests(cfg, r.answerGiven);
  return {
    ...codeSuggestion(cfg, r.answerGiven, r.question.marks, ran),
    runnerConfigured: runnerConfigured(),
    results: ran,
  };
}
