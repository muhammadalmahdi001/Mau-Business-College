// A5 — database helpers for the course lifecycle (capacity counts, revisions, safe content copying, link validation).
import { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./prisma.js";
import { wouldCreateCycle } from "./course-lifecycle.js";

type Db = Pick<PrismaClient, "course" | "courseRevision">;

/** Learners holding a seat: enrolments in the course's unit that are not withdrawn and are not tied to a different course. */
export async function activeEnrolmentCount(
  courseId: string,
  unitId: string,
  db: Pick<PrismaClient, "enrollment"> = prisma,
): Promise<number> {
  return db.enrollment.count({
    where: { unitId, status: { not: "withdrawn" }, OR: [{ courseId }, { courseId: null }] },
  });
}

export async function activeEnrolmentCounts(
  courses: { id: string; unitId: string }[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>(courses.map((c) => [c.id, 0]));
  if (!courses.length) return out;
  const rows = await prisma.enrollment.groupBy({
    by: ["unitId", "courseId"],
    where: {
      unitId: { in: [...new Set(courses.map((c) => c.unitId))] },
      status: { not: "withdrawn" },
    },
    _count: { _all: true },
  });
  for (const c of courses) {
    let n = 0;
    for (const r of rows)
      if (r.unitId === c.unitId && (r.courseId === c.id || r.courseId === null)) n += r._count._all;
    out.set(c.id, n);
  }
  return out;
}

/** Appends a revision row and bumps Course.revision. Returns the new revision number. */
export async function recordRevision(
  db: Db,
  a: {
    courseId: string;
    action: string;
    userId?: string | null;
    changes: Record<string, unknown>;
    note?: string | null;
  },
): Promise<number> {
  const c = await db.course.update({
    where: { id: a.courseId },
    data: { revision: { increment: 1 } },
    select: { revision: true },
  });
  await db.courseRevision.create({
    data: {
      courseId: a.courseId,
      revision: c.revision,
      action: a.action,
      changedById: a.userId ?? null,
      changes: a.changes as Prisma.InputJsonValue,
      note: a.note ?? null,
    },
  });
  return c.revision;
}

/**
 * Copies modules (and their lessons) between courses as unpublished drafts.
 * Not copied, on purpose: uploaded media and attachments (they belong to the source course's owner), SCORM lessons (the package
 * is bound to the source lesson) and learner progress. Skipped SCORM lessons are counted so the caller can say so.
 */
export async function copyModules(
  db: Pick<PrismaClient, "courseModule" | "lesson">,
  fromCourseId: string,
  toCourseId: string,
  moduleIds?: string[],
): Promise<{ modules: number; lessons: number; skippedScorm: number }> {
  const mods = await db.courseModule.findMany({
    where: { courseId: fromCourseId, ...(moduleIds ? { id: { in: moduleIds } } : {}) },
    orderBy: { order: "asc" },
    include: { lessons: { orderBy: { order: "asc" } } },
  });
  const last = await db.courseModule.findFirst({
    where: { courseId: toCourseId },
    orderBy: { order: "desc" },
    select: { order: true },
  });
  let order = (last?.order ?? 0) + 1;
  let lessons = 0;
  let skippedScorm = 0;
  for (const m of mods) {
    const created = await db.courseModule.create({
      data: { courseId: toCourseId, title: m.title, order: order++ },
    });
    let lo = 1;
    for (const l of m.lessons) {
      if (l.contentType === "scorm") {
        skippedScorm++;
        continue;
      }
      await db.lesson.create({
        data: {
          moduleId: created.id,
          title: l.title,
          order: lo++,
          contentType: l.contentType,
          contentUrl: l.contentUrl,
          contentBody: l.contentBody,
          durationMins: l.durationMins,
          outcomesCovered: l.outcomesCovered,
          tags: l.tags,
          category: l.category,
          offlineAvailable: l.offlineAvailable,
          blocks: l.blocks === null ? Prisma.DbNull : (l.blocks as Prisma.InputJsonValue),
          isPublished: false,
        },
      });
      lessons++;
    }
  }
  return { modules: mods.length, lessons, skippedScorm };
}

/** Prerequisite / co-requisite validation (CRS011, CRS012, CRS043). Returns a message, or null when the links are acceptable. */
export async function validateCourseLinks(
  courseId: string,
  prerequisiteIds?: string[],
  corequisiteIds?: string[],
): Promise<string | null> {
  const all = [...(prerequisiteIds ?? []), ...(corequisiteIds ?? [])];
  if (all.includes(courseId)) return "A course cannot be its own prerequisite or co-requisite.";
  if (
    new Set(prerequisiteIds ?? []).size !== (prerequisiteIds ?? []).length ||
    new Set(corequisiteIds ?? []).size !== (corequisiteIds ?? []).length
  ) {
    return "Each prerequisite or co-requisite can only be listed once.";
  }
  if (
    prerequisiteIds &&
    corequisiteIds &&
    prerequisiteIds.some((id) => corequisiteIds.includes(id))
  ) {
    return "A course cannot be both a prerequisite and a co-requisite.";
  }
  if (all.length) {
    const found = await prisma.course.findMany({
      where: { id: { in: all } },
      select: { id: true, archivedAt: true, isTemplate: true },
    });
    const known = new Map(found.map((c) => [c.id, c]));
    const missing = all.filter((id) => !known.has(id));
    if (missing.length) return `Unknown course id(s): ${missing.join(", ")}.`;
    if (found.some((c) => c.isTemplate))
      return "A course template cannot be a prerequisite or co-requisite.";
  }
  if (prerequisiteIds?.length) {
    const entries = await prisma.courseCatalogueEntry.findMany({
      select: { courseId: true, prerequisites: true },
    });
    const map = new Map(entries.map((e) => [e.courseId, e.prerequisites]));
    if (wouldCreateCycle(courseId, prerequisiteIds, (id) => map.get(id) ?? [])) {
      return "Those prerequisites would create a loop (a course would end up requiring itself).";
    }
  }
  return null;
}

/** Course ids the student has completed, among `courseIds` (matched by the course itself or by completing its unit). */
export async function completedCourseIds(
  studentId: string,
  courseIds: string[],
): Promise<Set<string>> {
  if (!courseIds.length) return new Set();
  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
    select: { id: true, unitId: true },
  });
  const done = await prisma.enrollment.findMany({
    where: {
      studentId,
      status: "completed",
      OR: [{ courseId: { in: courseIds } }, { unitId: { in: courses.map((c) => c.unitId) } }],
    },
    select: { courseId: true, unitId: true },
  });
  const unitsDone = new Set(done.map((d) => d.unitId));
  const idsDone = new Set(done.map((d) => d.courseId).filter((x): x is string => !!x));
  return new Set(
    courses.filter((c) => idsDone.has(c.id) || unitsDone.has(c.unitId)).map((c) => c.id),
  );
}
