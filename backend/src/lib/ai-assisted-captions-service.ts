// A46 AI023 — AI-assisted captions: builds WebVTT or SRT captions from an approved transcript (two lines of 42 characters, at most 7 seconds a cue), measures reading speed and overlaps, blocks publication while there are blocking problems, and hands the finished track to the lesson's caption service so players pick it up.
import * as K from "./a46-ai-kit.js";
import * as lessonCaptions from "./video-captions-service.js";
import {
  toCues,
  cuesToVtt,
  cuesToSrt,
  captionReport,
  wordsPerMinute,
  type Segment,
} from "./a46-ai-rules.js";

export async function build(
  actor: K.Actor,
  transcriptId: string,
  i: { format?: "vtt" | "srt"; allowDraft?: boolean } = {},
) {
  const t = await K.prisma.a46Transcript.findUnique({ where: { id: transcriptId } });
  if (!t) return K.fail(404, "Transcript not found.");
  await K.mustTeachCourse(actor, t.courseId);
  if (t.status !== "approved" && !i.allowDraft)
    return K.fail(409, "Approve the transcript first, so captions are built from corrected text.");
  const format = i.format === "srt" ? "srt" : "vtt";
  const segs = t.segments as unknown as Segment[];
  const cues = toCues(segs);
  const rep = captionReport(cues);
  const body = format === "srt" ? cuesToSrt(cues) : cuesToVtt(cues);
  const row = await K.prisma.a46Caption.create({
    data: {
      transcriptId,
      format,
      lang: t.lang,
      body,
      wordsPerMinute: wordsPerMinute(segs),
      problems: K.j(rep.problems),
      status: "draft",
    },
  });
  return {
    captionId: row.id,
    format,
    cues: rep.cues,
    maxCharsPerSecond: rep.maxCps,
    problems: rep.problems,
    body,
  };
}
export async function publish(actor: K.Actor, captionId: string, lessonId: string) {
  const cap = await K.prisma.a46Caption.findUnique({ where: { id: captionId } });
  if (!cap) return K.fail(404, "Caption not found.");
  const t = await K.prisma.a46Transcript.findUnique({
    where: { id: cap.transcriptId },
    select: { courseId: true },
  });
  if (!t) return K.fail(404, "Transcript not found.");
  await K.mustTeachCourse(actor, t.courseId);
  const lesson = await K.prisma.lesson.findFirst({
    where: { id: lessonId, module: { courseId: t.courseId } },
    select: { id: true },
  });
  if (!lesson) return K.fail(404, "Lesson not found in this course.");
  const blocking = (cap.problems as unknown as string[]).filter((p) => /overlap/.test(p));
  if (blocking.length) return K.fail(409, `Fix these first: ${blocking.join(" ")}`);
  const saved = await lessonCaptions.save(actor, lessonId, {
    language: cap.lang,
    body: cap.body,
    publish: true,
  });
  await K.prisma.a46Caption.update({ where: { id: captionId }, data: { status: "published" } });
  await K.audit(actor.id, "ai.caption.publish", "A46Caption", captionId, { lessonId });
  return { published: true, lessonId, saved };
}
export async function forTranscript(actor: K.Actor, transcriptId: string) {
  const t = await K.prisma.a46Transcript.findUnique({
    where: { id: transcriptId },
    select: { courseId: true },
  });
  if (!t) return K.fail(404, "Transcript not found.");
  await K.mustTeachCourse(actor, t.courseId);
  return K.prisma.a46Caption.findMany({
    where: { transcriptId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      format: true,
      lang: true,
      status: true,
      wordsPerMinute: true,
      problems: true,
      createdAt: true,
    },
    take: 30,
  });
}
