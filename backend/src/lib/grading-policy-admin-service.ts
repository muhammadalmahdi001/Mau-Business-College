// A39 ADM011 — grading-policy administration. One screen's worth of data: every grading-related learning policy (pass mark, late penalty, attempts, appeal window, reassessment) with its default and current value, plus the competency scales; changes go through learning-policy-service so history, revert and audit still work. preview() shows what a pass mark does to a list of scores before it is saved.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { POLICY_SPEC } from "./a38-lms-rules.js";
import * as policies from "./learning-policy-service.js";
const GRADING_KEYS = [
  "pass.markPercent",
  "late.penaltyPercent",
  "quiz.maxAttempts",
  "assessment.reassessMaxAttempts",
  "grade.appealDays",
];
const READ = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "AUDITOR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
];
export async function overview(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const all = (await policies.list(actor)) as { key: string }[];
  const scales = await prisma.competencyScale.findMany({ orderBy: { code: "asc" }, take: 20 });
  const recent = await prisma.settingChange.findMany({
    where: { key: { in: GRADING_KEYS.map((k) => `policy.${k}`) } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return {
    policies: all.filter((p) => GRADING_KEYS.includes(p.key)),
    scales: scales.map((s) => ({
      code: s.code,
      name: s.name,
      isDefault: s.isDefault,
      active: s.active,
    })),
    recentChanges: recent,
  };
}
export async function change(
  actor: { id: string; role: string },
  key: string,
  value: unknown,
  note?: string,
) {
  if (!GRADING_KEYS.includes(key))
    return fail(400, `Grading policies: ${GRADING_KEYS.join(", ")}.`);
  return policies.set(actor, key, value, note);
}
export async function revert(actor: { id: string; role: string }, key: string) {
  if (!GRADING_KEYS.includes(key))
    return fail(400, `Grading policies: ${GRADING_KEYS.join(", ")}.`);
  return policies.reset(actor, key);
}
export function preview(scores: number[], passMark: number, latePenaltyPct = 0, lateCount = 0) {
  if (!scores.length || scores.length > 1000) return fail(400, "Give 1 to 1000 scores.");
  if (scores.some((s) => !Number.isFinite(s) || s < 0 || s > 100))
    return fail(400, "Scores are 0 to 100.");
  if (passMark < 0 || passMark > 100) return fail(400, "Pass mark is 0 to 100.");
  const adj = scores.map((s, i) =>
      i < lateCount ? Math.max(0, s * (1 - latePenaltyPct / 100)) : s,
    ),
    pass = adj.filter((s) => s >= passMark).length;
  return {
    learners: scores.length,
    pass,
    fail: scores.length - pass,
    passRatePct: Math.round((pass / scores.length) * 100),
    mean: Math.round((adj.reduce((a, b) => a + b, 0) / adj.length) * 10) / 10,
    limits: Object.fromEntries(GRADING_KEYS.map((k) => [k, POLICY_SPEC[k]])),
  };
}
