// A43 CNT032 — content version comparison: line-by-line difference between two saved versions (or a version and the live lesson), with change size.
import { prisma } from "./prisma.js";
import { lineDiff, diffStats } from "./a43-cnt-rules.js";
import { mustTeachLesson, fail, type Actor } from "./a43-kit.js";
export async function versions(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const v = await prisma.lessonVersion.findMany({
    where: { lessonId },
    orderBy: { editedAt: "desc" },
    take: 100,
    select: { id: true, editedAt: true, editedById: true, wasApproved: true },
  });
  return [{ id: "current", editedAt: new Date(), editedById: null, wasApproved: true }, ...v];
}
async function bodyOf(lessonId: string, ref: string) {
  if (ref === "current")
    return (
      (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
        ?.contentBody ?? ""
    );
  const v = await prisma.lessonVersion.findUnique({ where: { id: ref } });
  if (!v || v.lessonId !== lessonId) return fail(404, "Version not found.");
  return v.contentBody ?? "";
}
export async function compare(
  actor: Actor,
  lessonId: string,
  from: string,
  to: string,
  plain = true,
) {
  await mustTeachLesson(actor, lessonId);
  const a = await bodyOf(lessonId, from),
    b = await bodyOf(lessonId, to);
  const flat = (x: string) =>
    plain ? x.replace(/<\/(p|li|h\d|tr|div)>/gi, "$&\n").replace(/<[^>]+>/g, "") : x;
  const d = lineDiff(flat(a), flat(b));
  return {
    lessonId,
    from,
    to,
    stats: diffStats(d),
    changes: d.filter((x) => x.op !== "same" || d.length < 60).slice(0, 2000),
  };
}
