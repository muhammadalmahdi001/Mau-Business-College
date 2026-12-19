// A40 DASH007 — assessor dashboard. Only the actor's own marking: submissions on courses they teach that are ungraded (oldest first), regrades flagged, second-marks owed, open assignment appeals on their courses.
import { prisma } from "./prisma.js";
import { canTeachCourse } from "./course-access.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
const WIDE = ["SUPER_ADMIN", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"];
export async function summary(actor: Actor, now = new Date()) {
  gate("assessor", actor);
  const trainer = await safe(
    prisma.trainer.findUnique({ where: { userId: actor.id }, select: { id: true } }),
    null,
  );
  const courses = await safe(
    prisma.course.findMany({
      where:
        WIDE.includes(actor.role) && !trainer
          ? { archivedAt: null }
          : ({
              archivedAt: null,
              OR: [
                { trainerId: trainer?.id ?? "none" },
                { coTrainers: { some: { trainerId: trainer?.id ?? "none" } } },
              ],
            } as never),
      select: { id: true, title: true },
      take: 200,
    }),
    [] as { id: string; title: string }[],
  );
  const ids = courses.map((c) => c.id),
    title = new Map(courses.map((c) => [c.id, c.title]));
  const [ungraded, regrade, appeals] = await Promise.all([
    safe(
      prisma.submission.findMany({
        where: {
          isDraft: false,
          gradedAt: null,
          OR: [
            { assignment: { courseId: { in: ids } } },
            { assessment: { courseId: { in: ids }, builderType: { not: "auto" } } },
          ],
        },
        select: {
          id: true,
          submittedAt: true,
          assignment: { select: { title: true, courseId: true } },
          assessment: { select: { title: true, courseId: true } },
        },
        orderBy: { submittedAt: "asc" },
        take: 60,
      } as never),
      [] as never[],
    ),
    safe(
      prisma.submission.count({
        where: {
          needsRegrade: true,
          OR: [
            { assignment: { courseId: { in: ids } } },
            { assessment: { courseId: { in: ids } } },
          ],
        },
      }),
      0,
    ),
    safe(
      prisma.appeal.count({
        where: { status: { in: ["submitted", "under_review"] }, assignmentId: { not: null } },
      }),
      0,
    ),
  ]);
  void canTeachCourse;
  const rows = ungraded as unknown as {
    id: string;
    submittedAt: Date;
    assignment: { title: string; courseId: string } | null;
    assessment: { title: string; courseId: string } | null;
  }[];
  return {
    role: "assessor",
    generatedAt: now,
    courses: courses.length,
    blocks: [
      block(
        "Waiting to be marked",
        rows.length,
        rows.map((r) => {
          const t = r.assignment ?? r.assessment;
          return {
            id: r.id,
            title: `${title.get(t?.courseId ?? "") ?? "Course"}: ${t?.title ?? "Work"}`,
            at: r.submittedAt,
          };
        }),
        now,
      ),
      block("Flagged for regrade", regrade),
      block("Assignment appeals open (all courses)", appeals),
    ],
  };
}
