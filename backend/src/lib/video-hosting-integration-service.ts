// A45 INTG024 — video-hosting integration: a trainer attaches a YouTube, Vimeo or Microsoft Stream video to a lesson by link; the link is parsed to a safe, privacy-friendly embed address (never an arbitrary URL), shown to learners of that course, and re-checked on request so removed or private videos are flagged before a class finds out.
import { prisma } from "./prisma.js";
import { parseVideoUrl, videoProblems } from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  mustTeachCourse,
  mustOpenCourse,
  mustViewIntg,
  realHttp,
  type Actor,
  type Http,
} from "./a45-intg-kit.js";

async function courseOf(lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true } } },
  });
  return l?.module.courseId ?? fail(404, "Lesson not found.");
}
export const preview = (url: string, title = "Preview") => {
  const ref = parseVideoUrl(url);
  const p = videoProblems(title, ref);
  if (p.length || !ref) return fail(400, p[0]);
  return ref;
};
export async function attach(actor: Actor, lessonId: string, i: { url: string; title: string }) {
  const courseId = await courseOf(lessonId);
  await mustTeachCourse(actor, courseId);
  const ref = parseVideoUrl(i.url);
  const p = videoProblems(i.title, ref);
  if (p.length || !ref) return fail(400, p[0]);
  const n = await prisma.a45IntgVideoAsset.count({ where: { lessonId, status: "active" } });
  if (n >= 10) fail(409, "A lesson can hold at most 10 videos.");
  const dup = await prisma.a45IntgVideoAsset.findFirst({
    where: { lessonId, provider: ref.provider, videoId: ref.videoId, status: "active" },
  });
  if (dup) return dup;
  const row = await prisma.a45IntgVideoAsset.create({
    data: {
      lessonId,
      courseId,
      provider: ref.provider,
      videoId: ref.videoId,
      url: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      title: i.title.trim().slice(0, 150),
      privacy: ref.privacy,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "intg.video.attach", "A45IntgVideoAsset", row.id, {
    provider: ref.provider,
  });
  return row;
}
export async function forLesson(actor: Actor, lessonId: string) {
  await mustOpenCourse(actor, await courseOf(lessonId));
  return prisma.a45IntgVideoAsset.findMany({
    where: { lessonId, status: "active" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      title: true,
      provider: true,
      embedUrl: true,
      privacy: true,
      lastCheckOk: true,
    },
  });
}
export async function remove(actor: Actor, id: string) {
  const v = await prisma.a45IntgVideoAsset.findUnique({ where: { id } });
  if (!v) return fail(404, "Video not found.");
  await mustTeachCourse(actor, v.courseId);
  await audit(actor.id, "intg.video.remove", "A45IntgVideoAsset", id, {});
  return prisma.a45IntgVideoAsset.update({ where: { id }, data: { status: "removed" } });
}
/** Asks the host whether the video still exists (oEmbed for YouTube/Vimeo). Stream links cannot be checked without a sign-in, so they are reported as unchecked. */
export async function check(actor: Actor, id: string, http: Http = realHttp, now = new Date()) {
  const v = await prisma.a45IntgVideoAsset.findUnique({ where: { id } });
  if (!v) return fail(404, "Video not found.");
  await mustTeachCourse(actor, v.courseId);
  if (v.provider === "stream")
    return {
      id,
      ok: null,
      note: "Microsoft Stream videos need a sign-in, so they cannot be checked from here.",
    };
  const api =
    v.provider === "youtube"
      ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(v.url)}`
      : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(v.url)}`;
  let ok = false;
  let note = "";
  try {
    const r = await http(api, { method: "GET" });
    ok = r.status === 200;
    note = ok
      ? "Video is available."
      : r.status === 401 || r.status === 403
        ? "The video is private or embedding is disabled."
        : r.status === 404
          ? "The video was removed."
          : `The host answered ${r.status}.`;
  } catch {
    note = "The host could not be reached.";
  }
  await prisma.a45IntgVideoAsset.update({
    where: { id },
    data: { lastCheckAt: now, lastCheckOk: ok },
  });
  await reportOutcome(
    `video:${v.provider}`,
    ok || note.includes("removed") || note.includes("private"),
  );
  return { id, ok, note };
}
export async function broken(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgVideoAsset.findMany({
    where: { status: "active", lastCheckOk: false },
    orderBy: { lastCheckAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
