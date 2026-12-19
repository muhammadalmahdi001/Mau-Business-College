// A34 TRN003 — assigned-class listing: every class a trainer teaches (lead, co-trainer, assistant, guest, or covering for a colleague), grouped by running / upcoming / draft / finished, with learner counts, ungraded work and the next session.
import { prisma } from "./prisma.js";
import { groupClasses, type ClassRow } from "./a34-trn-rules.js";
import { trainerOf } from "./a34-kit.js";

export async function listAssignedClasses(userId: string, now = new Date()) {
  const trainerId = await trainerOf(userId);
  const rows: ClassRow[] = [];
  const base = {
    select: {
      id: true,
      title: true,
      startDate: true,
      endDate: true,
      archivedAt: true,
      publishedAt: true,
      trainerId: true,
      unit: { select: { id: true, title: true } },
    },
  } as const;
  const lead = trainerId
    ? await prisma.course.findMany({ where: { trainerId }, ...base, take: 300 })
    : [];
  const co = trainerId
    ? await prisma.courseTrainer.findMany({
        where: { trainerId },
        select: { role: true, course: base },
        take: 300,
      })
    : [];
  const cover = await prisma.trainerHandover
    .findMany({
      where: { toUserId: userId, status: "scheduled", endsAt: { gt: now } },
      select: { endsAt: true, courseId: true },
      take: 100,
    })
    .catch(() => []);
  const coverCourses = cover.length
    ? await prisma.course.findMany({ where: { id: { in: cover.map((c) => c.courseId) } }, ...base })
    : [];
  const entries = [
    ...lead.map((c) => ({ c, role: "LEAD" as const, until: null as Date | null })),
    ...co
      .filter((x) => !lead.some((l) => l.id === x.course.id))
      .map((x) => ({ c: x.course, role: x.role as ClassRow["role"], until: null })),
    ...coverCourses
      .filter((c) => !lead.some((l) => l.id === c.id))
      .map((c) => ({
        c,
        role: "COVER" as const,
        until: cover.find((x) => x.courseId === c.id)?.endsAt ?? null,
      })),
  ];
  const ids = entries.map((e) => e.c.id);
  const unitIds = [...new Set(entries.map((e) => e.c.unit.id))];
  const [enrol, ungraded, live] = await Promise.all([
    prisma.enrollment
      .groupBy({
        by: ["unitId"],
        where: { unitId: { in: unitIds }, status: "in_progress" },
        _count: { _all: true },
      })
      .catch(() => []),
    prisma.submission
      .groupBy({
        by: ["assignmentId"],
        where: { score: null, isDraft: false, assignment: { courseId: { in: ids } } },
        _count: { _all: true },
      })
      .catch(() => []),
    prisma.liveClassSession.findMany({
      where: { courseId: { in: ids }, scheduledAt: { gte: now } },
      orderBy: { scheduledAt: "asc" },
      select: { courseId: true, scheduledAt: true },
      take: 500,
    }),
  ]);
  const asg = await prisma.assignment.findMany({
    where: { courseId: { in: ids } },
    select: { id: true, courseId: true },
    take: 3000,
  });
  const ung = new Map<string, number>();
  for (const g of ungraded) {
    const c = asg.find((a) => a.id === g.assignmentId)?.courseId;
    if (c) ung.set(c, (ung.get(c) ?? 0) + g._count._all);
  }
  const stu = new Map(enrol.map((e) => [e.unitId, e._count._all]));
  const next = new Map<string, Date>();
  for (const l of live) if (!next.has(l.courseId)) next.set(l.courseId, l.scheduledAt);
  for (const e of entries)
    rows.push({
      courseId: e.c.id,
      title: e.c.title,
      role: e.role,
      unitTitle: e.c.unit.title,
      students: stu.get(e.c.unit.id) ?? 0,
      startDate: e.c.startDate,
      endDate: e.c.endDate,
      archived: !!e.c.archivedAt,
      published: !!e.c.publishedAt,
      ungraded: ung.get(e.c.id) ?? 0,
      nextSessionAt: next.get(e.c.id) ?? null,
      coverUntil: e.until,
    });
  return groupClasses(rows, now);
}
