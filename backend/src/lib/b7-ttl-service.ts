// B7 TVC-034 timetable load: shows whether a version is workable before it is published.
import { prisma } from "./prisma.js";
import { fail, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import { READ } from "./b7-tta-service.js";
import * as R from "./b7-ttl-rules.js";

export async function analysis(actor: Actor, versionId: string) {
  may(READ, actor, "The timetable is visible to staff.");
  const v = await prisma.b7TimetableVersion.findUnique({ where: { id: versionId } });
  if (!v) fail(404, "That timetable version does not exist.");
  const slots: R.Slot[] = await prisma.b7TimetableSlot.findMany({
    where: { versionId },
    select: {
      courseId: true,
      trainerId: true,
      room: true,
      day: true,
      startMin: true,
      endMin: true,
      cohort: true,
    },
  });
  const trainers = await prisma.trainer.findMany({
    where: { id: { in: slots.map((s) => s.trainerId).filter((x): x is string => !!x) } },
    select: { id: true, fullName: true },
  });
  const nameFor = (id: string) => trainers.find((t) => t.id === id)?.fullName ?? "";
  const loads = R.trainerLoads(slots).sort((a, b) => b.hours - a.hours);
  const courses = await prisma.course.findMany({
    where: { id: { in: [...new Set(slots.map((s) => s.courseId))] } },
    select: { id: true, title: true },
  });
  const title = (id: string) => courses.find((c) => c.id === id)?.title ?? "";
  return {
    version: { id: v.id, term: v.term, versionNo: v.versionNo, status: v.status },
    limits: {
      maxWeekHours: R.MAX_WEEK_HOURS,
      maxRunMin: R.MAX_RUN_MIN,
      open: R.DAY_OPEN,
      close: R.DAY_CLOSE,
    },
    summary: {
      slots: slots.length,
      trainersOverLoad: loads.filter((l) => l.over).length,
      longRuns: loads.filter((l) => l.longestRunMin > R.MAX_RUN_MIN).length,
      outsideHours: R.outsideHours(slots).length,
      unstaffed: R.unstaffed(slots).length,
      cohortGaps: R.cohortGaps(slots).length,
    },
    trainers: loads.map((l) => ({
      ...l,
      name: nameFor(l.trainerId),
      longRun: l.longestRunMin > R.MAX_RUN_MIN,
    })),
    rooms: R.roomUse(slots),
    outsideHours: R.outsideHours(slots).map((s) => ({
      course: title(s.courseId),
      room: s.room,
      day: s.day,
      startMin: s.startMin,
      endMin: s.endMin,
    })),
    unstaffed: R.unstaffed(slots).map((s) => ({
      course: title(s.courseId),
      cohort: s.cohort,
      day: s.day,
      startMin: s.startMin,
    })),
    cohortGaps: R.cohortGaps(slots),
  };
}
