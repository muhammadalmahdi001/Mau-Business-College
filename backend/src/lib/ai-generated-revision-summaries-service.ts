// A46 AI009 — AI-generated revision summaries: a short bulleted summary of chosen lessons, with each point checked against the sources, sent to a trainer for approval before learners can read it.
import * as K from "./a46-ai-kit.js";
import { summaryPrompt, parseSummary, type RevisionSummary } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { lessonIds?: string[]; topic?: string; bullets?: number },
  ask?: K.Ask,
) {
  const n = K.bounded(i.bullets, 8, 3, 15);
  return K.runGenerator<RevisionSummary>({
    actor,
    code: "AI009",
    courseId,
    kind: "plan",
    contentType: "revision_summary",
    title: `Revision summary${i.topic ? `: ${i.topic}` : ""}`,
    topic: i.topic,
    lessonIds: i.lessonIds,
    ask,
    feature: "revision-assistant",
    build: (g) => summaryPrompt(g.sources, n),
    parse: (t, src) => parseSummary(t, src),
    draftOf: (s) => s,
  });
}
export async function published(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "revision_summary", status: "published" },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
