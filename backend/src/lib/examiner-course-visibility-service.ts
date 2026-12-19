// A35 EXT004 — assigned-course visibility: the examiner sees only the courses their live appointments cover (a course appointment = that course; a programme appointment = its courses), with counts of papers and review progress — never students, rosters or results. Courses they have declared a conflict on are listed as withdrawn, not hidden, so the examiner can see why.
import { prisma } from "./prisma.js";
import { gateFor, logAccess } from "./examiner-access-gate.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function myCourses(actor: Actor) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only external examiners use this.");
  const grants = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: actor.id, status: "active" },
    take: 50,
  });
  const conflicts = await prisma.examinerCourseConflict.findMany({
    where: { examinerUserId: actor.id },
    select: { courseId: true },
  });
  const withdrawn = new Set(conflicts.map((c) => c.courseId));
  const out = new Map<
    string,
    {
      courseId: string;
      title: string;
      code: string | null;
      programme: string | null;
      assignmentId: string;
      validTo: Date;
      access: boolean;
      why: string | null;
      papers: number;
      reviewed: number;
      withdrawn: boolean;
    }
  >();
  for (const g of grants) {
    const gate = await gateFor(g, actor.id, g.courseId);
    const courses = await prisma.course.findMany({
      where: g.courseId ? { id: g.courseId } : { unit: { programmeId: g.programmeId ?? "none" } },
      select: {
        id: true,
        title: true,
        unit: { select: { code: true, programme: { select: { name: true } } } },
      },
      take: 200,
    });
    const papers = await prisma.assessment.findMany({
      where: { isDraft: false, courseId: { in: courses.map((c) => c.id) } },
      select: {
        id: true,
        courseId: true,
        externalModerationReviews: {
          where: { examinerId: actor.id },
          select: { id: true },
          take: 1,
        },
      },
      take: 3000,
    });
    for (const c of courses) {
      const gc = withdrawn.has(c.id)
        ? { allowed: false, reason: "You declared a conflict for this course." }
        : gate;
      if (!out.has(c.id))
        out.set(c.id, {
          courseId: c.id,
          title: c.title,
          code: c.unit?.code ?? null,
          programme: c.unit?.programme?.name ?? null,
          assignmentId: g.id,
          validTo: g.validTo,
          access: gc.allowed,
          why: gc.reason,
          papers: papers.filter((p) => p.courseId === c.id).length,
          reviewed: papers.filter((p) => p.courseId === c.id && p.externalModerationReviews.length)
            .length,
          withdrawn: withdrawn.has(c.id),
        });
    }
  }
  await logAccess(actor.id, null, null, "courses", "list", true, { count: out.size });
  return [...out.values()].sort((a, b) => a.title.localeCompare(b.title));
}
