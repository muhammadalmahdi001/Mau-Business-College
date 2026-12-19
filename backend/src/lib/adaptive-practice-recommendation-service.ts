// A42 PATH013 — adaptive practice. Looks at the learner's recent practice scores in a skill and steps the difficulty up, down or holds it, then recommends published practice activities at that difficulty that they have not used up.
import { prisma } from "./prisma.js";
import { nextDifficulty } from "./a42-path-rules.js";
import { mustBeStudent, type Actor } from "./a42-kit.js";
import { replaceOpen } from "./a42-path-reco.js";
export async function next(actor: Actor, skill: string) {
  const st = await mustBeStudent(actor);
  const acts = await prisma.practiceActivity.findMany({
    where: { skill },
    select: { id: true, difficulty: true },
    take: 500,
  });
  const rows = (
    await prisma.practiceAttempt.findMany({
      where: { studentId: st.id, activityId: { in: acts.map((a) => a.id) } },
      orderBy: { submittedAt: "desc" },
      take: 6,
      select: { finalScore: true, maxScore: true, activityId: true },
    })
  ).reverse();
  const recent = rows.map((r) => (r.maxScore ? (r.finalScore / r.maxScore) * 100 : 0));
  const cur = acts.find((a) => a.id === rows[rows.length - 1]?.activityId)?.difficulty ?? "easy";
  const d = nextDifficulty(recent, cur);
  const used = await prisma.practiceAttempt.groupBy({
    by: ["activityId"],
    where: { studentId: st.id },
    _count: { _all: true },
  });
  const pool = await prisma.practiceActivity.findMany({
    where: { published: true, skill, difficulty: d.difficulty },
    select: { id: true, title: true, maxAttempts: true, kind: true },
    take: 50,
  });
  const open = pool
    .filter((a) => (used.find((u) => u.activityId === a.id)?._count._all ?? 0) < a.maxAttempts)
    .slice(0, 5);
  await replaceOpen(
    st.id,
    "practice",
    open.map((a, i) => ({ title: a.title, reason: d.reason, resourceRef: a.id, rank: i + 1 })),
  );
  return { skill, ...d, recentPct: recent.map((x) => Math.round(x)), activities: open };
}
