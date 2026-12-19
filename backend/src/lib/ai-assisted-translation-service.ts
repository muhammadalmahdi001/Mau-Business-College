// A46 AI021 — AI-assisted translation: a lesson or passage translated into a supported language, with numbers, web addresses and protected course terms checked against the original and the output language detected; queued for approval as a labelled machine translation.
import * as K from "./a46-ai-kit.js";
import { translatePrompt, checkTranslation, isSupportedLang, LANG_NAMES } from "./a46-ai-rules.js";

export async function translate(
  actor: K.Actor,
  courseId: string,
  i: { lessonId?: string; text?: string; to: string; protect?: string[] },
  ask?: K.Ask,
) {
  await K.mustGenerate(actor, courseId);
  if (!isSupportedLang(i.to))
    return K.fail(
      400,
      `Supported languages: ${Object.entries(LANG_NAMES)
        .map(([k, v]) => `${k} (${v})`)
        .join(", ")}.`,
    );
  let source = (i.text ?? "").trim(),
    title = "Passage";
  if (i.lessonId) {
    const l = await K.prisma.lesson.findFirst({
      where: { id: i.lessonId, module: { courseId } },
      select: { title: true, contentBody: true },
    });
    if (!l) return K.fail(404, "Lesson not found in this course.");
    source = l.contentBody ?? "";
    title = l.title;
  }
  if (source.length < 10) return K.fail(400, "There is no text to translate.");
  if (source.length > 12_000) return K.fail(413, "Translate up to 12,000 characters at a time.");
  const protect = (i.protect ?? []).slice(0, 30);
  const p = translatePrompt(source, i.to, protect);
  const out = await K.callModel({
    actor,
    code: "AI021",
    feature: "trainer-assist",
    courseId,
    system: p.system,
    prompt: p.prompt,
    maxTokens: 3500,
    contentType: "translation",
    ask,
  });
  const r = checkTranslation(source, out.text, i.to, protect);
  if (!r.ok) {
    await K.logGeneration({
      code: "AI021",
      userId: actor.id,
      courseId,
      outcome: "invalid",
      reason: r.problems[0],
      promptChars: source.length,
      responseChars: out.text.length,
      problems: r.problems,
    });
    return K.fail(422, `The translation failed checks: ${r.problems.join(" ")}`);
  }
  const ap = await K.submitDraft(actor, {
    kind: "plan",
    code: "AI021",
    contentType: "translation",
    courseId,
    contentRef: i.lessonId ? `lesson:${i.lessonId}` : null,
    title: `${title} → ${LANG_NAMES[i.to]}`,
    draft: {
      lang: i.to,
      source,
      text: r.value.text,
      detected: r.value.detected,
      machineTranslated: true,
    },
    disclosure: out.disclosure,
  });
  await K.logGeneration({
    code: "AI021",
    userId: actor.id,
    courseId,
    outcome: "ok",
    promptChars: source.length,
    responseChars: out.text.length,
    problems: r.warnings,
    approvalId: ap.id,
  });
  return {
    approvalId: ap.id,
    text: r.value.text,
    warnings: r.warnings,
    machineTranslated: true,
    message:
      "Saved as a draft. A reviewer who reads the language should approve it before learners see it.",
  };
}
export async function forLesson(actor: K.Actor, courseId: string, lang: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "translation", lang, status: "published" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
