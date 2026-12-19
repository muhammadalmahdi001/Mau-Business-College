// A42 ACC022 — language alternatives for lesson media: the same caption, transcript or description in another language. Reports which languages each lesson covers and which a learner's preferred language lacks.
import { prisma } from "./prisma.js";
import { saveAlternative, listFor } from "./a42-acc-core.js";
import { languagesOf, ALT_KINDS } from "./a42-acc-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const save = (
  actor: Actor,
  lessonId: string,
  i: { kind: string; language: string; body?: string; url?: string; publish?: boolean },
) =>
  i.language.toLowerCase() === "en"
    ? fail(
        400,
        "Use the caption, transcript or description tool for English; this one adds other languages.",
      )
    : saveAlternative(actor, lessonId, i.kind, i);
export async function coverage(lessonId: string) {
  const rows = await listFor(lessonId);
  const langs = languagesOf(rows);
  return {
    languages: langs,
    byLanguage: langs.map((language) => ({
      language,
      kinds: rows
        .filter((r) => r.language === language && r.status === "published")
        .map((r) => r.kind),
    })),
    kinds: ALT_KINDS,
  };
}
export async function preferredLanguageGaps(userId: string, language = "en", courseId?: string) {
  const pref = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!pref) return fail(404, "User not found.");
  const lessons = await prisma.lesson.findMany({
    where: {
      contentType: { in: ["video", "audio"] },
      ...(courseId ? { module: { courseId } } : {}),
    },
    select: { id: true, title: true },
    take: 300,
  });
  const have = await prisma.a11yMediaAlternative.findMany({
    where: { lessonId: { in: lessons.map((x) => x.id) }, language, status: "published" },
    select: { lessonId: true },
  });
  const set = new Set(have.map((h) => h.lessonId));
  return {
    language,
    lessonsWithoutThatLanguage: lessons
      .filter((x) => !set.has(x.id))
      .map((x) => ({ lessonId: x.id, title: x.title }))
      .slice(0, 100),
    total: lessons.length,
  };
}
