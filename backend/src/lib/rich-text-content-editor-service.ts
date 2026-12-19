// A43 CNT009 — rich-text editor back end: sanitises pasted/typed HTML or markdown, previews it, and saves it as a lesson edit (snapshot first, approval flow respected).
import { prisma } from "./prisma.js";
import {
  sanitizeHtml,
  markdownToHtml,
  stripTags,
  words,
  renderMathInText,
} from "./a43-cnt-rules.js";
import { mustTeachLesson, audit, fail, type Actor } from "./a43-kit.js";
export function preview(input: { format: "html" | "markdown"; content: string }) {
  if (input.content.length > 400_000)
    fail(413, "The lesson text is too large (limit 400,000 characters).");
  const m = renderMathInText(
    input.format === "markdown" ? markdownToHtml(input.content) : input.content,
  );
  const s = sanitizeHtml(m.html);
  return {
    html: s.html,
    removed: s.removed,
    words: words(stripTags(s.html)),
    formulas: m.formulas,
    mathErrors: m.errors,
    safe: s.removed.length === 0,
  };
}
export async function save(
  actor: Actor,
  lessonId: string,
  input: { format: "html" | "markdown"; content: string; note?: string },
) {
  const l = await mustTeachLesson(actor, lessonId);
  const p = preview(input);
  if (!stripTags(p.html)) fail(400, "The lesson is empty.");
  const current = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      contentBody: true,
      blocks: true,
      contentUrl: true,
      mediaAssetId: true,
      approvalStatus: true,
    },
  });
  await prisma.$transaction([
    prisma.lessonVersion.create({
      data: {
        lessonId,
        contentBody: current?.contentBody ?? null,
        contentUrl: current?.contentUrl ?? null,
        blocks: (current?.blocks ?? undefined) as never,
        mediaAssetId: current?.mediaAssetId ?? null,
        wasApproved: current?.approvalStatus === "approved",
        editedById: actor.id,
      },
    }),
    prisma.lesson.update({
      where: { id: lessonId },
      data: {
        contentBody: p.html,
        approvalStatus: actor.role === "TRAINER" ? "pending_review" : "approved",
      },
    }),
  ]);
  await audit(actor.id, "lesson.rich_text_save", "Lesson", lessonId, {
    removed: p.removed,
    note: input.note,
  });
  return {
    lessonId,
    title: l.title,
    words: p.words,
    removed: p.removed,
    approvalStatus: actor.role === "TRAINER" ? "pending_review" : "approved",
  };
}
