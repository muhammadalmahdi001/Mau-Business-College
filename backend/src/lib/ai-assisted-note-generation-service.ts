// A46 AI024 — AI-assisted note generation: Cornell-style study notes (cues, notes, summary) from chosen lessons; cue and note counts must match; queued for approval.
import * as K from "./a46-ai-kit.js";
import { notesPrompt, parseNotes, type StudyNotes } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { lessonIds: string[] },
  ask?: K.Ask,
) {
  if (!i.lessonIds?.length) return K.fail(400, "Choose at least one lesson.");
  return K.runGenerator<StudyNotes>({
    actor,
    code: "AI024",
    courseId,
    kind: "plan",
    contentType: "notes",
    title: "Study notes",
    lessonIds: i.lessonIds.slice(0, 6),
    ask,
    feature: "revision-assistant",
    build: (g) => notesPrompt(g.sources),
    parse: (t) => parseNotes(t),
    draftOf: (n) => n,
  });
}
export async function published(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "notes", status: "published" },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
