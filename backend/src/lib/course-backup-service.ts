// A34 TRN042 — course backup and export: a checksummed JSON bundle of a course's structure and content (modules, lessons, assignments, quizzes and the questions they use) without any learner data; stored so it can be listed, downloaded and verified later.
import { prisma } from "./prisma.js";
import { bundleSummary, checksumOf, MAX_BACKUP_BYTES, verifyBundle } from "./a34-trn-rules.js";
import { audit, fail, teachingCourse } from "./a34-kit.js";

type Actor = { id: string; role: string };
const DROP = new Set([
  "id",
  "unitId",
  "trainerId",
  "managerUserId",
  "createdAt",
  "updatedAt",
  "courseId",
  "moduleId",
  "mediaAssetId",
  "approvedById",
  "revision",
  "archivedAt",
  "createdById",
  "trainer",
  "unit",
]);
const clean = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(
    Object.entries(o)
      .filter(
        ([k, v]) =>
          !DROP.has(k) &&
          typeof v !== "function" &&
          !(
            v &&
            typeof v === "object" &&
            !(v instanceof Date) &&
            !Array.isArray(v) &&
            Object.keys(v as object).some((x) => x === "id") &&
            false
          ),
      )
      .map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
  );
export async function buildBundle(courseId: string) {
  const c = (await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      modules: { orderBy: { order: "asc" }, include: { lessons: { orderBy: { order: "asc" } } } },
    } as never,
  })) as unknown as
    | (Record<string, unknown> & {
        modules: (Record<string, unknown> & { lessons: Record<string, unknown>[] })[];
        title: string;
      })
    | null;
  if (!c) return fail(404, "Course not found.");
  const assignments = await prisma.assignment.findMany({
    where: { courseId, archivedAt: null },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const assessmentRows = await prisma.assessment.findMany({
    where: { courseId },
    orderBy: { id: "asc" },
    take: 300,
  });
  const links = await prisma.assessmentQuestion.findMany({
    where: { assessmentId: { in: assessmentRows.map((a) => a.id) } },
    orderBy: { order: "asc" },
    include: { question: true },
  });
  const assessments = assessmentRows.map((a) => ({
    ...(a as unknown as Record<string, unknown>),
    questions: links
      .filter((l) => l.assessmentId === a.id)
      .map((l) => ({
        order: l.order,
        marks: l.marks as number | null,
        question: l.question as unknown as Record<string, unknown>,
      })),
  }));
  const { modules, ...course } = c;
  return {
    format: "measur-course-backup/1",
    course: clean(course as Record<string, unknown>),
    modules: modules.map((m) => {
      const { lessons, ...mod } = m;
      return { ...clean(mod), lessons: lessons.map((l) => clean(l)) };
    }),
    assignments: assignments.map((a) => clean(a as unknown as Record<string, unknown>)),
    assessments: assessments.map((a) => {
      const { questions, ...rest } = a;
      return {
        ...clean(rest),
        questions: questions.map((q) => ({
          order: q.order,
          marks: q.marks,
          question: clean(q.question),
        })),
      };
    }),
  };
}
export async function createBackup(courseId: string, actor: Actor) {
  const course = await teachingCourse(actor, courseId);
  const bundle = await buildBundle(courseId);
  const json = JSON.stringify(bundle);
  const size = Buffer.byteLength(json);
  if (size > MAX_BACKUP_BYTES)
    fail(
      413,
      `This course is too large to back up in one file (${Math.round(size / 1e6)} MB; the limit is ${MAX_BACKUP_BYTES / 1e6} MB). Export it in parts.`,
    );
  const row = await prisma.courseBackup.create({
    data: {
      courseId,
      checksum: checksumOf(bundle),
      sizeBytes: size,
      bundle: bundle as unknown as object,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "COURSE_BACKUP_CREATED", "Course", courseId, {
    backupId: row.id,
    size,
    ...bundleSummary(bundle as never),
  });
  return {
    id: row.id,
    course: course.title,
    checksum: row.checksum,
    sizeBytes: size,
    createdAt: row.createdAt,
    ...bundleSummary(bundle as never),
  };
}
export async function listBackups(courseId: string, actor: Actor) {
  await teachingCourse(actor, courseId);
  return prisma.courseBackup.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, checksum: true, sizeBytes: true, createdAt: true, createdById: true },
  });
}
export async function downloadBackup(backupId: string, actor: Actor) {
  const b = await prisma.courseBackup.findUnique({ where: { id: backupId } });
  if (!b) return fail(404, "Backup not found.");
  await teachingCourse(actor, b.courseId);
  const v = verifyBundle(b.bundle, b.checksum);
  if (!v.ok) fail(409, v.problem!);
  await audit(actor.id, "COURSE_BACKUP_DOWNLOADED", "Course", b.courseId, { backupId });
  return {
    filename: `course-backup-${b.courseId}-${b.createdAt.toISOString().slice(0, 10)}.json`,
    checksum: b.checksum,
    bundle: b.bundle,
  };
}
export async function verifyBackup(backupId: string, actor: Actor) {
  const b = await prisma.courseBackup.findUnique({ where: { id: backupId } });
  if (!b) return fail(404, "Backup not found.");
  await teachingCourse(actor, b.courseId);
  const v = verifyBundle(b.bundle, b.checksum);
  return {
    backupId,
    ok: v.ok,
    problem: v.problem,
    checksum: b.checksum,
    ...(v.ok ? bundleSummary(b.bundle as never) : {}),
  };
}
export async function deleteBackup(backupId: string, actor: Actor) {
  const b = await prisma.courseBackup.findUnique({ where: { id: backupId } });
  if (!b) return fail(404, "Backup not found.");
  await teachingCourse(actor, b.courseId);
  await prisma.courseBackup.delete({ where: { id: backupId } });
  await audit(actor.id, "COURSE_BACKUP_DELETED", "Course", b.courseId, { backupId });
  return { deleted: true };
}
