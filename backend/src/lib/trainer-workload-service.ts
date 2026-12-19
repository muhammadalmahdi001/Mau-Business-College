// A34 TRN036 — trainer workload overview: courses taught, learners, work waiting to be marked, live hours and consultation time turned into an estimated weekly load against the trainer's capacity (setting trainer.capacityHoursPerWeek, default 20); heads of department compare trainers.
import { prisma } from "./prisma.js";
import { workloadComparison, workloadOverview } from "./a34-trn-rules.js";
import { listAssignedClasses } from "./assigned-class-listing-service.js";
import { fail } from "./a34-kit.js";

type Actor = { id: string; role: string };
const OVERSEE = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "HR_OFFICER",
  "QA_OFFICER",
];
async function capacity() {
  const row = await prisma.systemSetting
    .findUnique({ where: { key: "trainer.capacityHoursPerWeek" } })
    .catch(() => null);
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 && n <= 80 ? n : 20;
}
export async function overviewFor(userId: string, now = new Date()) {
  const classes = await listAssignedClasses(userId, now);
  const live = [...classes.running, ...classes.upcoming].filter((c) => c.role !== "GUEST");
  const ids = live.map((c) => c.courseId);
  const horizon = new Date(now.getTime() + 28 * 86_400_000);
  const [sessions, slots, referrals] = await Promise.all([
    prisma.liveClassSession.findMany({
      where: { courseId: { in: ids }, scheduledAt: { gte: now, lte: horizon } },
      select: { courseId: true, durationMinutes: true },
      take: 500,
    }),
    prisma.consultationSlot.findMany({
      where: { trainerUserId: userId, startsAt: { gte: now, lte: horizon }, status: "booked" },
      select: { startsAt: true, endsAt: true },
      take: 200,
    }),
    prisma.supportReferral.count({ where: { trainerUserId: userId, status: { not: "closed" } } }),
  ]);
  const liveH = new Map<string, number>();
  for (const s of sessions)
    liveH.set(s.courseId, (liveH.get(s.courseId) ?? 0) + s.durationMinutes / 60);
  const consult = slots.reduce(
    (s, x) => s + (x.endsAt.getTime() - x.startsAt.getTime()) / 3_600_000,
    0,
  );
  const w = workloadOverview({
    courses: live.map((c) => ({
      courseId: c.courseId,
      title: c.title,
      students: c.students,
      ungraded: c.ungraded,
      weeks:
        c.endDate && c.startDate
          ? Math.max(
              1,
              Math.round(
                (c.endDate.getTime() - Math.max(now.getTime(), c.startDate.getTime())) /
                  (7 * 86_400_000),
              ),
            )
          : 4,
      liveHours: liveH.get(c.courseId) ?? 0,
    })),
    consultationHoursBooked: consult,
    referralsOpen: referrals,
    capacityHoursPerWeek: await capacity(),
  });
  return { userId, ...w, covering: classes.covering };
}
export async function departmentComparison(actor: Actor) {
  if (!OVERSEE.includes(actor.role)) fail(403, "You can't compare trainers' workloads.");
  const trainers = await prisma.trainer.findMany({
    where: { user: { isActive: true } },
    select: { userId: true, user: { select: { email: true } } },
    take: 150,
  });
  const rows = [];
  for (const t of trainers) {
    const o = await overviewFor(t.userId);
    rows.push({
      userId: t.userId,
      email: t.user.email,
      courses: o.totals.courses,
      students: o.totals.students,
      ungraded: o.totals.ungraded,
      hoursPerWeek: o.totals.hoursPerWeek,
      loadPercent: o.loadPercent,
      band: o.band,
    });
  }
  return {
    ...workloadComparison(rows),
    trainers: rows.sort((a, b) => b.loadPercent - a.loadPercent),
  };
}
