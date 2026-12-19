// A42 ACC004 — image alternative text. Source audit for <img> without alt, plus lessons whose image blocks have no description, and a fixer that lets a trainer add the missing text.
import { prisma } from "./prisma.js";
import { sourceAudit, fail, audit as auditLog, type Actor, type SourceOpts } from "./a42-kit.js";
import { mustEditLesson } from "./a42-acc-core.js";
import { courseScope } from "./a42-acc-support.js";
export const audit = (actor: Actor, o: SourceOpts = {}) => {
  void courseScope;
  return sourceAudit("alt", o);
};
export async function lessonsMissing(actor: Actor, courseId?: string) {
  const ids = await courseScope(actor, courseId);
  const ls = await prisma.lesson.findMany({
    where: {
      blocks: { not: undefined as never },
      ...(ids ? { module: { courseId: { in: ids } } } : {}),
    },
    select: { id: true, title: true, blocks: true },
    take: 2000,
  });
  return ls.flatMap((l) =>
    Array.isArray(l.blocks)
      ? (l.blocks as { id?: string; type?: string; alt?: string; caption?: string }[])
          .filter((b) => b.type === "image" && !String(b.alt ?? "").trim())
          .map((b) => ({
            lessonId: l.id,
            lesson: l.title,
            blockId: b.id ?? "",
            caption: b.caption ?? null,
          }))
      : [],
  );
}
export async function setAlt(actor: Actor, lessonId: string, blockId: string, alt: string) {
  const text = alt.trim();
  if (text.length < 3 || text.length > 300)
    return fail(400, "Describe the image in 3 to 300 characters.");
  if (/^(image|picture|photo|graphic)\b/i.test(text) && text.length < 12)
    return fail(400, "Say what the image shows, not just that it is an image.");
  await mustEditLesson(actor, lessonId);
  const l = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { blocks: true } });
  const blocks = Array.isArray(l?.blocks)
    ? (l!.blocks as { id?: string; type?: string; alt?: string }[])
    : [];
  const b = blocks.find((x) => x.id === blockId && x.type === "image");
  if (!b) return fail(404, "Image block not found.");
  b.alt = text;
  await prisma.lesson.update({ where: { id: lessonId }, data: { blocks: blocks as object } });
  await auditLog(actor.id, "a11y.alt.set", "Lesson", lessonId, { blockId });
  return { lessonId, blockId, alt: text };
}
