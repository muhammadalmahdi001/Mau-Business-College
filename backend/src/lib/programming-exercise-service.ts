// A42 SKL012 — programming exercises. Trainers write test cases (some hidden) and limits; the learner's code is screened for disallowed calls and size, then graded from results reported by the configured sandbox runner. This server never executes learner code.
import { prisma } from "./prisma.js";
import { author, submit, forLearner, list, loadActivity } from "./a42-skl-core.js";
import { gradeProgramming, runnerPayload, scaled, staticChecks } from "./a42-skl-rules.js";
import { fail, audit, mustBeStudent, type Actor } from "./a42-kit.js";
import { dispatch } from "./coding-assessment-integration-service.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "programming", i);
export const open = forLearner;
export const browse = (actor: Actor) => list(actor, { kind: "programming" });
export const screen = async (id: string, code: string) => {
  const a = await loadActivity(id, "programming");
  return staticChecks(code, a.config as Record<string, unknown>);
};
export async function answer(actor: Actor, id: string, code: string, startedAt?: Date) {
  const a = await loadActivity(id, "programming");
  const s = staticChecks(code, a.config as Record<string, unknown>);
  if (!s.ok) return fail(400, s.issues.join(" "));
  const r = await submit(actor, id, { code }, startedAt, "programming");
  if ("attemptId" in r) {
    const sent = await dispatch(
      r.attemptId,
      runnerPayload(code, a.config as Record<string, unknown>),
    );
    return { ...r, runner: sent };
  }
  return r;
}
export async function reportResults(
  attemptId: string,
  results: { testId: string; passed: boolean; timeMs?: number; error?: string }[],
) {
  const at0 = await prisma.practiceAttempt.findUnique({ where: { id: attemptId } });
  if (!at0) return fail(404, "Attempt not found.");
  const at = { ...at0, activity: await loadActivity(at0.activityId) };
  if (at.status !== "awaiting_runner")
    return fail(409, "That attempt is not waiting for runner results.");
  const code = String((at.answers as { code?: string }).code ?? "");
  const g = gradeProgramming(at.activity.config as Record<string, unknown>, {
    code,
    runnerResults: results,
  });
  const final = scaled(g, at.activity.maxScore);
  await prisma.practiceAttempt.update({
    where: { id: attemptId },
    data: {
      autoScore: final,
      finalScore: final,
      feedback: g.feedback as unknown as object,
      status: "graded",
      answers: { code, runnerResults: results } as unknown as object,
    },
  });
  await audit(null, "practice.runner.result", "PracticeAttempt", attemptId, {
    passed: results.filter((r) => r.passed).length,
    total: results.length,
  });
  return { graded: true, score: final, max: at.activity.maxScore };
}
export async function mineStatus(actor: Actor, attemptId: string) {
  const st = await mustBeStudent(actor);
  const at = await prisma.practiceAttempt.findUnique({ where: { id: attemptId } });
  if (!at || at.studentId !== st.id) return fail(404, "Attempt not found.");
  return {
    status: at.status,
    score: at.finalScore,
    max: at.maxScore,
    feedback: at.status === "graded" ? at.feedback : null,
  };
}
