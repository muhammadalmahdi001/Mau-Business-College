// A46 AI088 — AI fairness evaluation: compares assessment or AI-feature outcomes across groups (programme, intake, study mode, gender where recorded) with pass rates, the four-fifths ratio, a chi-square test, the gap in points and an effect size, hides groups smaller than ten people, and records a verdict (no concern, review, concern). A difference calls for a look, not a conclusion.
import * as K from "./a46-ai-kit.js";
import { fairnessEvaluation, type GroupOutcome } from "./a46-ai2-rules.js";

const VIEW = [
  "SUPER_ADMIN",
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "EXAMINATION_OFFICER",
  "ICT_ADMIN",
] as const;
const GROUPS = ["programme", "intake", "studyMode"] as const;
export async function evaluate(
  actor: K.Actor,
  i: { courseId?: string; groupBy: string; passMark?: number },
) {
  if (!(VIEW as readonly string[]).includes(actor.role))
    return K.fail(403, "Fairness reports are for QA, examinations, auditors and senior staff.");
  if (!(GROUPS as readonly string[]).includes(i.groupBy))
    return K.fail(400, `Group by one of ${GROUPS.join(", ")}.`);
  const pass = i.passMark ?? 50;
  const subs = await K.prisma.submission.findMany({
    where: {
      score: { not: null },
      ...(i.courseId ? { assessment: { courseId: i.courseId } } : { assessmentId: { not: null } }),
    },
    select: { score: true, studentUserId: true, assessment: { select: { totalMarks: true } } },
    take: 20_000,
  });
  const stu = await K.prisma.student.findMany({
    where: { userId: { in: [...new Set(subs.map((s) => s.studentUserId))] } },
    select: { userId: true, programmeId: true, intake: true, studyMode: true },
    take: 20_000,
  });
  const g = new Map(stu.map((s) => [s.userId, String((s as Record<string, unknown>)[i.groupBy])]));
  const acc = new Map<
    string,
    { n: number; passed: number; scores: number[]; people: Set<string> }
  >();
  for (const s of subs) {
    const grp = g.get(s.studentUserId);
    if (!grp || !s.assessment?.totalMarks) continue;
    const pc = (s.score! / s.assessment.totalMarks) * 100;
    const a = acc.get(grp) ?? { n: 0, passed: 0, scores: [], people: new Set() };
    a.n++;
    if (pc >= pass) a.passed++;
    a.scores.push(pc);
    a.people.add(s.studentUserId);
    acc.set(grp, a);
  }
  const rows: GroupOutcome[] = [...acc.entries()].map(([group, a]) => ({
    group,
    n: a.people.size >= 10 ? a.n : Math.min(a.n, 9),
    passed: a.passed,
    scores: a.scores,
  }));
  const result = fairnessEvaluation(rows);
  const row = await K.prisma.a46FairnessRun.create({
    data: {
      scope: i.courseId ? "course" : "institution",
      courseId: i.courseId ?? null,
      metric: `pass>=${pass}`,
      groupBy: i.groupBy,
      result: K.j(result),
      verdict: result.verdict,
      createdById: actor.id,
    },
  });
  await K.audit(actor.id, "ai.fairness.run", "A46FairnessRun", row.id, {
    groupBy: i.groupBy,
    verdict: result.verdict,
  });
  return { runId: row.id, ...result };
}
export async function history(actor: K.Actor) {
  if (!(VIEW as readonly string[]).includes(actor.role)) return K.fail(403, "Not for your role.");
  return K.prisma.a46FairnessRun.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      scope: true,
      courseId: true,
      groupBy: true,
      verdict: true,
      createdAt: true,
    },
    take: 50,
  });
}
