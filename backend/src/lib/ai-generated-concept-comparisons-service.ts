// A46 AI012 — AI-generated concept comparisons: a side-by-side table of two concepts from the course material (at least three dimensions, both sides filled in), queued for approval.
import * as K from "./a46-ai-kit.js";
import { comparisonPrompt, parseComparison, type Comparison } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { a: string; b: string; lessonIds?: string[] },
  ask?: K.Ask,
) {
  const a = i.a.trim(),
    b = i.b.trim();
  if (!a || !b) return K.fail(400, "Name both concepts.");
  if (a.toLowerCase() === b.toLowerCase()) return K.fail(400, "Choose two different concepts.");
  return K.runGenerator<Comparison>({
    actor,
    code: "AI012",
    courseId,
    kind: "plan",
    contentType: "comparison",
    title: `${a} vs ${b}`,
    topic: `${a} ${b}`,
    lessonIds: i.lessonIds,
    ask,
    build: (g) => comparisonPrompt(a, b, g.sources),
    parse: (t) => parseComparison(t, a, b),
    draftOf: (c) => c,
  });
}
export async function published(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "comparison", status: "published" },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
