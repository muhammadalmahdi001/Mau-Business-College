// A43 CNT056 — glossaries and key-term definitions: a course glossary; lesson text is marked up so each key term shows its definition on hover/focus, and a lesson's key terms are listed.
import { prisma } from "./prisma.js";
import { linkGlossary } from "./a43-cnt-rules.js";
import {
  mustSeeLesson,
  lessonCtx,
  canTeachCourse,
  isOversight,
  fail,
  parseJsonArray,
  type Actor,
} from "./a43-kit.js";
async function mustTeach(actor: Actor, courseId: string) {
  if (
    isOversight(actor.role) ||
    (actor.role === "TRAINER" && (await canTeachCourse(actor, courseId)))
  )
    return;
  fail(403, "You don't teach this course.");
}
export async function upsertTerm(
  actor: Actor,
  courseId: string,
  t: { term: string; definition: string; aliases?: string[]; lessonIds?: string[] },
) {
  await mustTeach(actor, courseId);
  const term = t.term.trim();
  if (term.length < 2) fail(400, "Give the term.");
  if (t.definition.trim().length < 5) fail(400, "Give a definition of at least a few words.");
  return prisma.a43GlossaryTerm.upsert({
    where: { courseId_term: { courseId, term } },
    create: {
      courseId,
      term,
      definition: t.definition.trim(),
      aliases: t.aliases ?? [],
      lessonIds: t.lessonIds ?? [],
      createdById: actor.id,
    },
    update: {
      definition: t.definition.trim(),
      aliases: t.aliases ?? [],
      lessonIds: t.lessonIds ?? [],
    },
  });
}
export async function list(actor: Actor, courseId: string, q?: string) {
  const rows = await prisma.a43GlossaryTerm.findMany({
    where: { courseId, ...(q ? { term: { contains: q, mode: "insensitive" } } : {}) },
    orderBy: { term: "asc" },
    take: 1000,
  });
  void actor;
  return rows.map((r) => ({
    id: r.id,
    term: r.term,
    definition: r.definition,
    aliases: parseJsonArray(r.aliases),
  }));
}
export async function renderLesson(actor: Actor, lessonId: string) {
  const l = await mustSeeLesson(actor, lessonId);
  const terms = await prisma.a43GlossaryTerm.findMany({ where: { courseId: l.courseId } });
  const body =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  const r = linkGlossary(
    body,
    terms.map((t) => ({
      term: t.term,
      definition: t.definition,
      aliases: parseJsonArray<string>(t.aliases),
    })),
  );
  return {
    html: r.html,
    keyTerms: terms
      .filter((t) => r.terms.includes(t.term.toLowerCase()))
      .map((t) => ({ term: t.term, definition: t.definition })),
  };
}
export async function remove(actor: Actor, id: string) {
  const t = await prisma.a43GlossaryTerm.findUnique({ where: { id } });
  if (!t) return fail(404, "Term not found.");
  await mustTeach(actor, t.courseId);
  await prisma.a43GlossaryTerm.delete({ where: { id } });
  return { removed: id };
}
void lessonCtx;
