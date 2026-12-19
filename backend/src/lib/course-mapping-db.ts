// A6b (CRS008) — database side of course → unit → programme mapping. Rules live in course-mapping.ts.
import { prisma } from "./prisma.js";
import { activeEnrolmentCount } from "./course-ops.js";
import { mappingProblem, type CourseDependents } from "./course-mapping.js";

/** Looks up the unit (with its programme) and trainer a course is being mapped to; returns a message when the mapping is not allowed. */
export async function checkCourseMapping(
  unitId: string,
  trainerId: string | null | undefined,
): Promise<string | null> {
  const unit = await prisma.unit.findUnique({
    where: { id: unitId },
    select: {
      id: true,
      code: true,
      programme: { select: { id: true, name: true, approvalStatus: true } },
    },
  });
  const trainerFound = trainerId
    ? !!(await prisma.trainer.findUnique({ where: { id: trainerId }, select: { id: true } }))
    : null;
  return mappingProblem(unit, trainerFound);
}

/** Everything that would be orphaned if the course's unit changed. */
export async function courseDependents(
  courseId: string,
  unitId: string,
): Promise<CourseDependents> {
  const [
    activeEnrolments,
    assessments,
    assignments,
    attendanceRecords,
    timetableEntries,
    liveClasses,
    modules,
  ] = await Promise.all([
    activeEnrolmentCount(courseId, unitId),
    prisma.assessment.count({ where: { courseId } }),
    prisma.assignment.count({ where: { courseId } }),
    prisma.attendanceRecord.count({ where: { courseId } }),
    prisma.timetableEntry.count({ where: { courseId } }),
    prisma.liveClassSession.count({ where: { courseId } }),
    prisma.courseModule.count({ where: { courseId } }),
  ]);
  return {
    activeEnrolments,
    assessments,
    assignments,
    attendanceRecords,
    timetableEntries,
    liveClasses,
    modules,
  };
}
