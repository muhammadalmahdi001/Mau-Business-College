// A43 MOB014 — offline content downloads: builds a course pack manifest within a storage budget (lessons, files, quizzes) with ETags, tells the phone what to add, update and remove since its last pack, and records what each device holds.
import { prisma } from "./prisma.js";
import { planPack, packDiff, etagOf, type PackItem } from "./a43-mob-rules.js";
import { courseLessonRows } from "./a43-mob-core.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { fail, type Actor } from "./a43-kit.js";
export async function manifest(actor: Actor, courseId: string, deviceId: string, budgetMb = 150) {
  await mustSeeCourse(actor, courseId);
  if (budgetMb < 5 || budgetMb > 2000) fail(400, "Budget must be 5 to 2000 MB.");
  const { ls } = await courseLessonRows(courseId);
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: ls.map((l) => l.mediaAssetId).filter((x): x is string => !!x) } },
    select: { id: true, sizeBytes: true, kind: true },
  });
  const items: PackItem[] = ls.map((l, i) => {
    const a = assets.find((x) => x.id === l.mediaAssetId);
    const bytes = (l.contentBody?.length ?? 0) + (a?.sizeBytes ?? 0);
    return {
      id: l.id,
      kind: "lesson",
      title: l.title,
      bytes,
      priority: i,
      updatedAt: new Date(),
      offlineOk:
        l.offlineAvailable &&
        !["live", "scorm", "iframe"].includes(l.contentType) &&
        (a?.kind !== "video" || (a?.sizeBytes ?? 0) < 120 * 1_048_576),
    };
  });
  const plan = planPack(items, budgetMb * 1_048_576);
  const entries = plan.chosen.map((c) => {
    const l = ls.find((x) => x.id === c.id)!;
    return {
      id: c.id,
      kind: c.kind,
      title: c.title,
      bytes: c.bytes,
      etag: etagOf({ t: l.title, b: l.contentBody, m: l.mediaAssetId }),
      url: `/api/registry-mob43/offline/lessons/${c.id}`,
    };
  });
  const prev = await prisma.a43OfflinePack.findUnique({
    where: { userId_deviceId_courseId: { userId: actor.id, deviceId, courseId } },
  });
  const diff = packDiff(
    (prev?.manifest as { items?: { id: string; etag: string }[] })?.items ?? [],
    entries,
  );
  return {
    courseId,
    deviceId,
    items: entries,
    bytes: plan.bytes,
    budgetBytes: plan.budgetBytes,
    skipped: plan.skipped,
    diff,
  };
}
export async function confirm(
  actor: Actor,
  courseId: string,
  deviceId: string,
  items: { id: string; etag: string; bytes: number }[],
) {
  await mustSeeCourse(actor, courseId);
  const bytes = items.reduce((s, i) => s + i.bytes, 0);
  const data = { manifest: { items } as never, bytes, etag: etagOf(items) };
  await prisma.a43OfflinePack.upsert({
    where: { userId_deviceId_courseId: { userId: actor.id, deviceId, courseId } },
    create: { userId: actor.id, deviceId, courseId, ...data },
    update: data,
  });
  return { stored: items.length, bytes };
}
export async function lessonForOffline(actor: Actor, lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      title: true,
      contentBody: true,
      contentType: true,
      moduleId: true,
      mediaAssetId: true,
      offlineAvailable: true,
    },
  });
  if (!l) return fail(404, "Lesson not found.");
  const m = await prisma.courseModule.findUnique({
    where: { id: l.moduleId },
    select: { courseId: true },
  });
  await mustSeeCourse(actor, m!.courseId);
  if (!l.offlineAvailable) fail(409, "This lesson needs an internet connection.");
  return {
    id: lessonId,
    title: l.title,
    html: l.contentBody,
    mediaUrl: l.mediaAssetId ? `/api/media/${l.mediaAssetId}/url` : null,
    etag: etagOf({ t: l.title, b: l.contentBody, m: l.mediaAssetId }),
  };
}
export async function devices(actor: Actor) {
  return prisma.a43OfflinePack.findMany({
    where: { userId: actor.id },
    select: { deviceId: true, courseId: true, bytes: true, createdAt: true },
    take: 100,
  });
}
export async function forget(actor: Actor, deviceId: string, courseId?: string) {
  const r = await prisma.a43OfflinePack.deleteMany({
    where: { userId: actor.id, deviceId, ...(courseId ? { courseId } : {}) },
  });
  return { removed: r.count };
}
