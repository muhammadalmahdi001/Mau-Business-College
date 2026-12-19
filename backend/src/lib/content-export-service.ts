// A43 CNT050 — content export: one lesson or a whole course as HTML, Markdown, plain text or JSON (with objectives, glossary, references, licence); a course export is a manifest of lessons.
import { prisma } from "./prisma.js";
import { exportLesson, formatCitation, type ExportLesson } from "./a43-cnt-rules.js";
import {
  mustSeeLesson,
  mustTeachLesson,
  settingOf,
  parseJsonArray,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function gather(lessonId: string): Promise<ExportLesson> {
  const l = await prisma.lesson.findUnique({ where: { id: lessonId } });
  if (!l) return fail(404, "Lesson not found.");
  const s = await settingOf(lessonId);
  const cites = await prisma.a43Citation.findMany({ where: { lessonId } });
  const mod = await prisma.courseModule.findUnique({
    where: { id: l.moduleId },
    select: { courseId: true },
  });
  const terms = mod
    ? await prisma.a43GlossaryTerm.findMany({ where: { courseId: mod.courseId } })
    : [];
  const text = (l.contentBody ?? "").toLowerCase();
  return {
    id: l.id,
    title: l.title,
    body: l.contentBody ?? "",
    html: l.contentBody ?? "",
    objectives: parseJsonArray<string>(s?.objectives),
    summary: s?.summary ?? null,
    glossary: terms
      .filter((t) => text.includes(t.term.toLowerCase()))
      .map((t) => ({ term: t.term, definition: t.definition })),
    citations: cites.map((c, i) =>
      formatCitation(
        {
          kind: c.kind,
          authors: parseJsonArray<string>(c.authors),
          title: c.title,
          year: c.year,
          publisher: c.publisher,
          url: c.url,
          accessedAt: c.accessedAt,
        },
        "apa",
        i + 1,
      ),
    ),
    further: parseJsonArray<{ title: string; url?: string }>(s?.furtherReading),
    licence: s?.licence ?? null,
    attribution: s?.attributionText ?? null,
    minutes: s?.estimatedMinutes ?? l.durationMins ?? null,
  };
}
export async function lesson(
  actor: Actor,
  lessonId: string,
  format: "html" | "markdown" | "json" | "text",
) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (s?.licence === "ALL-RIGHTS-RESERVED" && actor.role === "STUDENT")
    fail(403, "This lesson's licence does not allow export.");
  const out = exportLesson(await gather(lessonId), format);
  const l = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { title: true } });
  return {
    ...out,
    fileName: `${(l?.title ?? "lesson").replace(/\W+/g, "-").toLowerCase()}.${out.ext}`,
  };
}
export async function course(actor: Actor, courseId: string) {
  const mods = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true },
  });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    orderBy: { order: "asc" },
    select: { id: true, title: true, moduleId: true },
  });
  if (!ls[0]) return fail(404, "No lessons.");
  await mustTeachLesson(actor, ls[0].id);
  const out: ExportLesson[] = [];
  for (const l of ls) out.push(await gather(l.id));
  return {
    type: "application/json",
    ext: "json",
    fileName: `course-${courseId}.json`,
    body: JSON.stringify(
      {
        schema: "measur.course.v1",
        courseId,
        modules: mods.map((m) => ({
          title: m.title,
          lessons: out.filter((o) => ls.find((l) => l.id === o.id)?.moduleId === m.id),
        })),
        exportedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  };
}
