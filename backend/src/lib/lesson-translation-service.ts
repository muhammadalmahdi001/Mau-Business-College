// A43 CNT052 — lesson translation: a translator saves a lesson in another language; the structure and numbers are compared with the source, and a translation goes "outdated" when the source changes.
import { prisma } from "./prisma.js";
import {
  LOCALES,
  fnv,
  sanitizeHtml,
  translationProblems,
  translationStatus,
  stripTags,
} from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  isStaffRole,
  notify,
  fail,
  type Actor,
} from "./a43-kit.js";
export const locales = () => Object.entries(LOCALES).map(([code, l]) => ({ code, ...l }));
export async function save(
  actor: Actor,
  lessonId: string,
  input: { locale: string; title: string; body: string; publish?: boolean },
) {
  const l = await mustTeachLesson(actor, lessonId);
  if (!LOCALES[input.locale] || input.locale === "en")
    fail(400, "Choose a language other than the lesson's own.");
  const src =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  const body = sanitizeHtml(input.body).html;
  const problems = translationProblems(src, body);
  if (input.publish && problems.length)
    fail(409, `Fix these before publishing: ${problems.join(" ")}`);
  const data = {
    title: input.title.slice(0, 200),
    body,
    kind: "translation",
    status: input.publish ? "published" : "draft",
    translatedById: actor.id,
    sourceHash: fnv(src),
    updatedAt: new Date(),
  };
  const row = await prisma.a43LessonTranslation.upsert({
    where: { lessonId_locale: { lessonId, locale: input.locale } },
    create: { lessonId, locale: input.locale, ...data },
    update: data,
  });
  return { id: row.id, locale: input.locale, status: row.status, problems, lesson: l.title };
}
export async function get(actor: Actor, lessonId: string, locale: string) {
  await mustSeeLesson(actor, lessonId);
  const t = await prisma.a43LessonTranslation.findUnique({
    where: { lessonId_locale: { lessonId, locale } },
  });
  if (!t) return fail(404, "No translation in that language.");
  const src =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  const st = translationStatus(fnv(src), t);
  if (!isStaffRole(actor.role) && t.status !== "published")
    return fail(404, "No translation in that language.");
  return {
    locale,
    title: t.title,
    html: t.body,
    status: st,
    rtl: LOCALES[locale]?.rtl ?? false,
    outdatedNotice:
      st === "outdated" ? "The English lesson changed after this was translated." : null,
  };
}
export async function available(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43LessonTranslation.findMany({
    where: { lessonId },
    select: { locale: true, status: true, sourceHash: true },
  });
  const src =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  return rows
    .filter((r) => isStaffRole(actor.role) || r.status === "published")
    .map((r) => ({
      locale: r.locale,
      name: LOCALES[r.locale]?.name ?? r.locale,
      status: translationStatus(fnv(src), r),
    }));
}
export async function outdated(actor: Actor, courseId: string) {
  if (!isStaffRole(actor.role)) fail(403, "For staff.");
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true, contentBody: true },
    take: 1000,
  });
  const rows = await prisma.a43LessonTranslation.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) } },
  });
  const out = rows.filter(
    (r) => r.sourceHash !== fnv(ls.find((l) => l.id === r.lessonId)?.contentBody ?? ""),
  );
  for (const r of out)
    await notify(
      r.translatedById,
      "Translation out of date",
      `${ls.find((l) => l.id === r.lessonId)?.title} (${r.locale}) needs updating.`,
    );
  return out.map((r) => ({
    lessonId: r.lessonId,
    title: ls.find((l) => l.id === r.lessonId)?.title,
    locale: r.locale,
    wordsInSource: stripTags(ls.find((l) => l.id === r.lessonId)?.contentBody ?? "").split(" ")
      .length,
  }));
}
