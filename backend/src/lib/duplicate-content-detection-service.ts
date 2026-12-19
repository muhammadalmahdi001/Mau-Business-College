// A46 AI039 — AI-assisted duplicate-content detection: compares a course's lessons and its question bank for exact copies, near copies (shared three-word runs) and text contained in another item, records each pair once, and lets a trainer confirm or dismiss it. Needs no AI; the comparison is repeatable.
import * as K from "./a46-ai-kit.js";
import { findDuplicates, pairKey, type DupItem } from "./a46-ai2-rules.js";

export async function scan(
  actor: K.Actor,
  courseId: string,
  opts: { near?: number; includeQuestions?: boolean } = {},
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const [lessons, questions] = await Promise.all([
    K.prisma.lesson.findMany({
      where: { module: { courseId } },
      select: { id: true, title: true, contentBody: true },
      take: 800,
    }),
    opts.includeQuestions === false
      ? Promise.resolve([])
      : K.prisma.question.findMany({
          where: { unitId, archivedAt: null },
          select: { id: true, prompt: true },
          take: 3000,
        }),
  ]);
  const items: DupItem[] = [
    ...lessons.map((l) => ({ type: "lesson", id: l.id, text: l.contentBody ?? "" })),
    ...questions.map((q) => ({ type: "question", id: q.id, text: q.prompt })),
  ];
  const pairs = findDuplicates(items, { near: opts.near }).slice(0, 300);
  let created = 0;
  for (const p of pairs) {
    const k = pairKey(p.a, p.b);
    const ex = await K.prisma.a46DuplicateFinding.findUnique({
      where: { aType_aRef_bType_bRef: k },
    });
    if (ex) {
      if (ex.status === "open")
        await K.prisma.a46DuplicateFinding.update({
          where: { id: ex.id },
          data: { similarity: p.similarity },
        });
      continue;
    }
    await K.prisma.a46DuplicateFinding.create({
      data: { courseId, ...k, similarity: p.similarity },
    });
    created++;
  }
  return {
    compared: items.length,
    pairsFound: pairs.length,
    newFindings: created,
    top: pairs
      .slice(0, 10)
      .map((p) => ({
        a: `${p.a.type}:${p.a.id}`,
        b: `${p.b.type}:${p.b.id}`,
        similarity: p.similarity,
        kind: p.kind,
      })),
  };
}
export async function open(actor: K.Actor, courseId: string, status = "open") {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46DuplicateFinding.findMany({
    where: { courseId, status },
    orderBy: { similarity: "desc" },
    take: 200,
  });
}
export async function decide(
  actor: K.Actor,
  id: string,
  decision: "confirmed" | "dismissed",
  note?: string,
) {
  const f = await K.prisma.a46DuplicateFinding.findUnique({ where: { id } });
  if (!f) return K.fail(404, "Finding not found.");
  if (f.courseId) await K.mustTeachCourse(actor, f.courseId);
  if (f.status !== "open") return K.fail(409, "Already decided.");
  return K.prisma.a46DuplicateFinding.update({
    where: { id },
    data: { status: decision, decidedById: actor.id, note: note?.slice(0, 300) ?? null },
  });
}
