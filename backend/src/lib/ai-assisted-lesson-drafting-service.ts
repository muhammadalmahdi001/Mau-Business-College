// A46 AI026 — AI-assisted lesson drafting: a lesson plan (objectives starting with measurable verbs, timed sections with activities, assessment ideas) drafted from the course material for the trainer to edit; time and objective checks run before it is queued.
import * as K from "./a46-ai-kit.js";
import { lessonPrompt, parseLessonDraft, type LessonDraft } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { topic: string; minutes?: number; lessonIds?: string[] },
  ask?: K.Ask,
) {
  const topic = i.topic.trim();
  if (topic.length < 3) return K.fail(400, "Say what the lesson is about.");
  const minutes = K.bounded(i.minutes, 60, 15, 240);
  return K.runGenerator<LessonDraft>({
    actor,
    code: "AI026",
    courseId,
    kind: "plan",
    contentType: "lesson_draft",
    title: `Lesson draft: ${topic}`,
    topic,
    lessonIds: i.lessonIds,
    ask,
    maxTokens: 2600,
    build: (g) => lessonPrompt(topic, minutes, g.sources),
    parse: (t) => parseLessonDraft(t, minutes),
    draftOf: (d) => d,
  });
}
/** Turns an approved lesson draft into a real, unpublished lesson in a module the trainer chooses. */
export async function createLesson(actor: K.Actor, approvalId: string, moduleId: string) {
  const ap = await K.prisma.a46AiApproval.findUnique({ where: { id: approvalId } });
  if (!ap || ap.contentType !== "lesson_draft") return K.fail(404, "Lesson draft not found.");
  if (ap.status !== "approved")
    return K.fail(409, "Approve the draft before turning it into a lesson.");
  const mod = await K.prisma.courseModule.findUnique({
    where: { id: moduleId },
    select: { courseId: true },
  });
  if (!mod || mod.courseId !== ap.courseId)
    return K.fail(400, "Choose a module in the same course.");
  await K.mustTeachCourse(actor, mod.courseId);
  const d = ap.draft as unknown as LessonDraft;
  const body = [
    `## Objectives`,
    ...d.objectives.map((o) => `- ${o}`),
    ...d.sections.flatMap((s) => [
      `\n## ${s.heading} (${s.minutes} min)`,
      s.content,
      s.activity ? `**Activity:** ${s.activity}` : "",
    ]),
  ].join("\n");
  const order =
    ((await K.prisma.lesson.aggregate({ where: { moduleId }, _max: { order: true } }))._max.order ??
      0) + 1;
  const lesson = await K.prisma.lesson.create({
    data: {
      moduleId,
      title: d.title,
      order,
      contentType: "reading",
      contentBody: body,
      durationMins: d.totalMinutes || null,
      isPublished: false,
      approvalStatus: "pending_review",
    },
  });
  await K.prisma.a46AiApproval.update({
    where: { id: approvalId },
    data: { appliedRef: `lesson:${lesson.id}` },
  });
  await K.audit(actor.id, "ai.lesson.create", "Lesson", lesson.id, { approvalId });
  return {
    lessonId: lesson.id,
    published: false,
    note: "Created as an unpublished lesson awaiting the usual lesson review.",
  };
}
