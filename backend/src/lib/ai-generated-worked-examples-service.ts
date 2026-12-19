// A46 AI013 — AI-generated worked examples: a problem solved step by step from the course's rules, where every "a op b = c" in the text is recomputed so a wrong calculation is rejected before a trainer sees it.
import * as K from "./a46-ai-kit.js";
import { workedExamplePrompt, parseWorkedExample, type WorkedExample } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { topic: string; level?: string; lessonIds?: string[] },
  ask?: K.Ask,
) {
  const topic = i.topic.trim();
  if (topic.length < 3) return K.fail(400, "Say what the example is about.");
  return K.runGenerator<WorkedExample>({
    actor,
    code: "AI013",
    courseId,
    kind: "plan",
    contentType: "worked_example",
    title: `Worked example: ${topic}`,
    topic,
    lessonIds: i.lessonIds,
    ask,
    maxTokens: 2200,
    build: (g) => workedExamplePrompt(topic, i.level ?? "certificate", g.sources),
    parse: (t) => parseWorkedExample(t),
    draftOf: (w) => w,
  });
}
export async function published(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "worked_example", status: "published" },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
