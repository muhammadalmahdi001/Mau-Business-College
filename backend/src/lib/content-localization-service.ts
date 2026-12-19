// A43 CNT053 — content localisation: placeholders such as {currency:KES:1500}, {date:2026-11-09}, {number:1234.5} and {percent:12} are rendered the way each locale writes them, with right-to-left direction and the locale's language tag.
import { prisma } from "./prisma.js";
import { LOCALES, localise } from "./a43-cnt-rules.js";
import { mustSeeLesson, mustTeachLesson, type Actor } from "./a43-kit.js";
export const preview = (text: string, locale: string) => ({
  locale,
  dir: LOCALES[locale]?.rtl ? "rtl" : "ltr",
  text: localise(text, locale),
});
export async function render(actor: Actor, lessonId: string, locale: string) {
  await mustSeeLesson(actor, lessonId);
  const t = await prisma.a43LessonTranslation.findUnique({
    where: { lessonId_locale: { lessonId, locale } },
  });
  const base =
    t?.status === "published"
      ? t.body
      : ((
          await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } })
        )?.contentBody ?? "");
  return {
    lessonId,
    locale,
    lang: locale,
    dir: LOCALES[locale]?.rtl ? "rtl" : "ltr",
    html: localise(base, locale),
    translated: t?.status === "published",
  };
}
export async function placeholders(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const body =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  const found = [...body.matchAll(/\{(currency|number|date|percent):[^}]+\}/g)].map((m) => m[0]);
  return { count: found.length, samples: found.slice(0, 20), locales: Object.keys(LOCALES) };
}
