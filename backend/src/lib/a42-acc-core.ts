// A42 ACC — shared access to lessons and their alternatives (captions, transcripts, audio description, language versions). One place for the lesson lookup, the course-teaching check and the write path.
import { prisma } from "./prisma.js";
import { audit, fail, type Actor } from "./a42-kit.js";
import { canTeachCourse } from "./course-access.js";
import { ALT_KINDS, altProblem, captionQuality } from "./a42-acc-rules.js";
export async function lessonOf(lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      contentType: true,
      durationMins: true,
      mediaAssetId: true,
      isPublished: true,
      module: { select: { courseId: true, course: { select: { title: true } } } },
    },
  });
  return l ?? fail(404, "Lesson not found.");
}
export async function mustEditLesson(actor: Actor, lessonId: string) {
  const l = await lessonOf(lessonId);
  const ok =
    ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"].includes(actor.role) ||
    (await canTeachCourse(actor, l.module.courseId));
  if (!ok) fail(403, "You don't teach this course.");
  return l;
}
export async function saveAlternative(
  actor: Actor,
  lessonId: string,
  kind: string,
  a: {
    language?: string;
    body?: string | null;
    url?: string | null;
    mediaAssetId?: string | null;
    publish?: boolean;
  },
) {
  if (!(ALT_KINDS as readonly string[]).includes(kind))
    return fail(400, "Unknown alternative kind.");
  const l = await mustEditLesson(actor, lessonId);
  const language = (a.language ?? "en").toLowerCase();
  const bad = altProblem({
    kind,
    language,
    body: a.body,
    url: a.url,
    mediaAssetId: a.mediaAssetId,
  });
  if (bad) return fail(400, bad);
  if (
    a.mediaAssetId &&
    !(await prisma.mediaAsset.findUnique({ where: { id: a.mediaAssetId }, select: { id: true } }))
  )
    return fail(404, "That uploaded file doesn't exist.");
  if (a.url && !/^https?:\/\//.test(a.url))
    return fail(400, "Links must start with http:// or https://.");
  const quality = kind === "caption" && a.body ? captionQuality(a.body, l.durationMins) : null;
  if (quality && quality.issues.some((i) => i.includes("overlaps") || i.includes("ends before")))
    return fail(400, `Fix the caption timing first: ${quality.issues[0]}.`);
  const data = {
    body: a.body?.slice(0, 200_000) ?? null,
    url: a.url ?? null,
    mediaAssetId: a.mediaAssetId ?? null,
    status: a.publish ? "published" : "draft",
    reviewedById: a.publish ? actor.id : null,
    updatedAt: new Date(),
  };
  const row = await prisma.a11yMediaAlternative.upsert({
    where: { lessonId_kind_language: { lessonId, kind, language } },
    create: { lessonId, kind, language, createdById: actor.id, ...data },
    update: data,
  });
  await audit(actor.id, "a11y.alternative.save", "Lesson", lessonId, {
    kind,
    language,
    status: row.status,
  });
  return { ...row, quality };
}
export async function setStatus(actor: Actor, id: string, status: "draft" | "published") {
  const row = await prisma.a11yMediaAlternative.findUnique({ where: { id } });
  if (!row) return fail(404, "Alternative not found.");
  await mustEditLesson(actor, row.lessonId);
  const u = await prisma.a11yMediaAlternative.update({
    where: { id },
    data: { status, reviewedById: status === "published" ? actor.id : null, updatedAt: new Date() },
  });
  await audit(actor.id, `a11y.alternative.${status}`, "Lesson", row.lessonId, {
    kind: row.kind,
    language: row.language,
  });
  return u;
}
export async function removeAlternative(actor: Actor, id: string) {
  const row = await prisma.a11yMediaAlternative.findUnique({ where: { id } });
  if (!row) return fail(404, "Alternative not found.");
  await mustEditLesson(actor, row.lessonId);
  await prisma.a11yMediaAlternative.delete({ where: { id } });
  await audit(actor.id, "a11y.alternative.delete", "Lesson", row.lessonId, {
    kind: row.kind,
    language: row.language,
  });
  return { deleted: true };
}
export const listFor = (lessonId: string, kinds?: string[]) =>
  prisma.a11yMediaAlternative.findMany({
    where: { lessonId, ...(kinds ? { kind: { in: kinds } } : {}) },
    orderBy: [{ kind: "asc" }, { language: "asc" }],
    take: 100,
  });
