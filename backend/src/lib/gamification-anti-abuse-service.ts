// A41 GAM019 — anti-abuse protections. Before points are granted the guard looks at the learner's last hour (points per hour, bursts, forum flooding, repeated or tiny posts); a tripped rule blocks the award, records a flag for review and tells nobody but staff. Staff review flags and can clear them (restoring nothing) or reverse the points of the flagged hour.
import { prisma } from "./prisma.js";
import { abuseSignals } from "./a41-gam-rules.js";
import { activeUsersWithRole, audit, fail, mustBeRole, notify, type Actor } from "./a41-kit.js";
const REVIEW = [
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
];
export async function check(studentId: string, now = new Date()) {
  const since = new Date(now.getTime() - 3_600_000),
    events = await prisma.pointEvent.findMany({
      where: { studentId, createdAt: { gte: since } },
      select: { source: true, sourceRef: true, points: true, createdAt: true },
      take: 500,
    });
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });
  const posts = st
    ? await prisma.forumPost.findMany({
        where: { authorId: st.userId, createdAt: { gte: since } },
        select: { body: true },
        take: 50,
      })
    : [];
  const signals = abuseSignals(events, now, { forumBodies: posts.map((p) => p.body) });
  if (!signals.length) return { blocked: false as const, signals };
  const open = await prisma.gamificationAbuseFlag.findMany({
    where: { studentId, reviewedAt: null, createdAt: { gte: since } },
    select: { rule: true },
  });
  const known = new Set(open.map((o) => o.rule)),
    fresh = signals.filter((s) => !known.has(s.rule));
  for (const s of fresh)
    await prisma.gamificationAbuseFlag.create({
      data: { studentId, rule: s.rule, detail: s.detail as object },
    });
  if (fresh.length)
    for (const u of await activeUsersWithRole("PROGRAMME_COORDINATOR", 3))
      await notify(
        u,
        "Gamification: unusual point activity",
        `${fresh.length} rule(s) tripped (${fresh.map((f) => f.rule).join(", ")}). Open the review list.`,
      );
  return { blocked: true as const, signals };
}
export async function flags(actor: Actor, open = true) {
  mustBeRole(actor, REVIEW);
  const rows = await prisma.gamificationAbuseFlag.findMany({
    where: open ? { reviewedAt: null } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: rows.map((r) => r.studentId) } },
        select: { id: true, fullName: true, studentNumber: true },
      })
    ).map((s) => [s.id, s]),
  );
  return rows.map((r) => ({
    id: r.id,
    rule: r.rule,
    detail: r.detail,
    at: r.createdAt,
    reviewedAt: r.reviewedAt,
    student: names.get(r.studentId)?.fullName ?? "Learner",
    studentNumber: names.get(r.studentId)?.studentNumber ?? null,
  }));
}
export async function review(actor: Actor, id: string, action: "clear" | "reverse") {
  mustBeRole(actor, REVIEW);
  const f = await prisma.gamificationAbuseFlag.findUnique({ where: { id } });
  if (!f) return fail(404, "Flag not found.");
  if (f.reviewedAt) return fail(409, "Already reviewed.");
  let reversed = 0;
  if (action === "reverse") {
    const from = new Date(f.createdAt.getTime() - 3_600_000),
      evs = await prisma.pointEvent.findMany({
        where: {
          studentId: f.studentId,
          createdAt: { gte: from, lte: f.createdAt },
          points: { gt: 0 },
        },
        take: 500,
      });
    for (const e of evs) {
      await prisma.pointEvent.update({
        where: { id: e.id },
        data: { points: 0, reason: `${e.reason} [reversed after review]` },
      });
      reversed += e.points;
    }
  }
  await prisma.gamificationAbuseFlag.update({
    where: { id },
    data: { reviewedById: actor.id, reviewedAt: new Date() },
  });
  await audit(actor.id, "GAMIFICATION_ABUSE_" + action.toUpperCase(), "GamificationAbuseFlag", id, {
    reversed,
  });
  return { id, action, pointsReversed: reversed };
}
