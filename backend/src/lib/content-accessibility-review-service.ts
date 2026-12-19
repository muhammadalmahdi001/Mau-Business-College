// A46 AI040 — AI-assisted content accessibility review: checks a lesson against accessibility rules (image alt text, heading order, link wording, colour-only instructions, all-caps, long paragraphs, table headers, reading grade, and transcript and captions for audio and video) and records each problem as a finding until it is fixed. Rule-based and repeatable.
import * as K from "./a46-ai-kit.js";
import { accessibilityReview } from "./a46-ai2-rules.js";

export async function review(actor: K.Actor, courseId: string, lessonId: string) {
  await K.mustTeachCourse(actor, courseId);
  const l = await K.prisma.lesson.findFirst({
    where: { id: lessonId, module: { courseId } },
    select: { id: true, title: true, contentBody: true, contentType: true, contentUrl: true },
  });
  if (!l) return K.fail(404, "Lesson not found.");
  const trs = await K.prisma.a46Transcript
    .findMany({ where: { courseId, mediaRef: lessonId }, select: { id: true }, take: 50 })
    .catch(() => [] as { id: string }[]);
  const alts = trs.length
    ? await K.prisma.a46Caption
        .count({ where: { status: "published", transcriptId: { in: trs.map((t) => t.id) } } })
        .catch(() => 0)
    : 0;
  const kind =
    l.contentType === "video"
      ? "video"
      : /\.(mp3|wav|m4a)$/i.test(l.contentUrl ?? "")
        ? "audio"
        : "text";
  const found = accessibilityReview(l.contentBody ?? "", {
    kind,
    hasTranscript: alts > 0,
    hasCaptions: alts > 0,
  });
  await K.prisma.a46ContentFinding.updateMany({
    where: { source: "accessibility", targetType: "lesson", targetRef: lessonId, status: "open" },
    data: { status: "resolved", resolvedById: actor.id },
  });
  if (found.length)
    await K.prisma.a46ContentFinding.createMany({
      data: found.map((f) => ({
        source: "accessibility",
        courseId,
        targetType: "lesson",
        targetRef: lessonId,
        rule: f.rule,
        severity: f.severity,
        detail: f.detail,
      })),
    });
  return {
    lesson: l.title,
    findings: found,
    errors: found.filter((f) => f.severity === "error").length,
    passes: !found.some((f) => f.severity === "error"),
  };
}
export async function open(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46ContentFinding.findMany({
    where: { source: "accessibility", courseId, status: "open" },
    orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
    take: 300,
  });
}
export async function resolve(actor: K.Actor, id: string) {
  const f = await K.prisma.a46ContentFinding.findUnique({ where: { id } });
  if (!f || f.source !== "accessibility") return K.fail(404, "Finding not found.");
  if (f.courseId) await K.mustTeachCourse(actor, f.courseId);
  return K.prisma.a46ContentFinding.update({
    where: { id },
    data: { status: "resolved", resolvedById: actor.id },
  });
}
