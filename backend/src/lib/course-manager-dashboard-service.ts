// A40 DASH005 — course manager dashboard: published vs draft vs archived courses, courses with no enrolment, courses with no assessment, timetable gaps, approvals waiting.
import { prisma } from "./prisma.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  gate("course-manager", actor);
  const [published, draft, archived, empty, noAssess, noTimetable, pending] = await Promise.all([
    safe(
      prisma.course.count({
        where: { publishedAt: { not: null }, archivedAt: null, isTemplate: false },
      }),
      0,
    ),
    safe(
      prisma.course.count({ where: { publishedAt: null, archivedAt: null, isTemplate: false } }),
      0,
    ),
    safe(prisma.course.count({ where: { archivedAt: { not: null } } }), 0),
    safe(
      prisma.course.findMany({
        where: { publishedAt: { not: null }, archivedAt: null, enrollments: { none: {} } },
        select: { id: true, title: true, publishedAt: true },
        take: 20,
      }),
      [],
    ),
    safe(
      prisma.course.findMany({
        where: { publishedAt: { not: null }, archivedAt: null, assessments: { none: {} } },
        select: { id: true, title: true, publishedAt: true },
        take: 20,
      }),
      [],
    ),
    safe(
      prisma.course.findMany({
        where: { publishedAt: { not: null }, archivedAt: null, timetableEntries: { none: {} } },
        select: { id: true, title: true, publishedAt: true },
        take: 20,
      }),
      [],
    ),
    safe(prisma.courseApproval.count({ where: { status: "pending" } }), 0),
  ]);
  const q = (r: { id: string; title: string; publishedAt: Date | null }[]) =>
    r.map((c) => ({ id: c.id, title: c.title, at: c.publishedAt ?? now }));
  return {
    role: "course-manager",
    generatedAt: now,
    blocks: [
      block("Published courses", published),
      block("Draft courses", draft),
      block("Archived courses", archived),
      block("Published, nobody enrolled", empty.length, q(empty), now),
      block("Published, no assessment", noAssess.length, q(noAssess), now),
      block("Published, no timetable slot", noTimetable.length, q(noTimetable), now),
      block("Approvals waiting", pending),
    ],
  };
}
