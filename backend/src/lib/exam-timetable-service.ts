// A33 EXM006 — exam timetable display: a student's own timetable (registered, eligible exams), a course or venue timetable for staff, and a calendar (.ics) download.
import { prisma } from "./prisma.js";
import { groupByDay, timetableIcs, type TimetableEntry } from "./a33-exam-rules.js";
import { fail } from "./a33-kit.js";

async function entriesFor(where: {
  assessmentIds?: string[];
  courseId?: string;
  venue?: string;
}): Promise<TimetableEntry[]> {
  const slots = await prisma.examScheduleSlot.findMany({
    where: {
      status: "scheduled",
      endsAt: { gt: new Date(Date.now() - 86_400_000) },
      ...(where.assessmentIds ? { assessmentId: { in: where.assessmentIds } } : {}),
      ...(where.venue ? { venue: where.venue } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 500,
  });
  const as = await prisma.assessment.findMany({
    where: {
      id: { in: slots.map((s) => s.assessmentId) },
      ...(where.courseId ? { courseId: where.courseId } : {}),
      isDraft: false,
    },
    select: { id: true, title: true, course: { select: { title: true } } },
  });
  const by = new Map(as.map((a) => [a.id, a]));
  return slots
    .filter((s) => by.has(s.assessmentId))
    .map((s) => ({
      assessmentId: s.assessmentId,
      title: by.get(s.assessmentId)!.title,
      courseTitle: by.get(s.assessmentId)!.course.title,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      venue: s.venue,
      section: s.section,
    }));
}
async function mine(userId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!st) return fail(404, "No student record.");
  const regs = await prisma.examRegistration.findMany({
    where: { studentId: st.id, status: { in: ["registered", "ineligible"] } },
    select: { assessmentId: true, status: true },
  });
  const entries = await entriesFor({ assessmentIds: regs.map((r) => r.assessmentId) });
  const flag = new Map(regs.map((r) => [r.assessmentId, r.status]));
  return entries.map((e) => ({ ...e, registration: flag.get(e.assessmentId) ?? "registered" }));
}
export async function myTimetable(userId: string) {
  return groupByDay(await mine(userId));
}
export async function myTimetableIcs(userId: string) {
  return timetableIcs(await mine(userId), new Date());
}
export async function staffTimetable(f: { courseId?: string; venue?: string }) {
  return groupByDay(await entriesFor(f));
}
