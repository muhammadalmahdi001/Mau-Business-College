// A38 QBN023 — question translation workflow. A translator writes a question's text (and every option, same count and order) in another active language; it goes draft → review → approved with a different
// person approving; editing an approved translation sends it back to draft. Only approved translations are ever shown to learners (question-localization-service).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { TRANSLATION_FLOW, translationProblem } from "./a38-lib-rules.js";
const WRITE = [
    "TRAINER",
    "PROGRAMME_COORDINATOR",
    "QA_OFFICER",
    "EXAMINATION_OFFICER",
    "SUPER_ADMIN",
  ],
  REVIEW = ["QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN", "TRAINER"];
export async function save(
  actor: { id: string; role: string },
  questionId: string,
  locale: string,
  prompt: string,
  options: string[],
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const [q, l] = await Promise.all([
    prisma.question.findUnique({
      where: { id: questionId },
      select: { options: true, createdById: true },
    }),
    prisma.localeConfig.findUnique({ where: { code: locale } }),
  ]);
  if (!q) return fail(404, "Question not found.");
  if (!l || !l.active) return fail(400, "That language is not switched on.");
  const bad = translationProblem(prompt, options, q.options.length);
  if (bad) return fail(400, bad);
  const row = await prisma.questionTranslation.upsert({
    where: { questionId_locale: { questionId, locale } },
    create: {
      questionId,
      locale,
      prompt: prompt.trim(),
      options: options as never,
      translatedById: actor.id,
    },
    update: {
      prompt: prompt.trim(),
      options: options as never,
      status: "draft",
      translatedById: actor.id,
      reviewedById: null,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "QUESTION_TRANSLATION_SAVED", "QuestionTranslation", row.id, { locale });
  return row;
}
export async function move(actor: { id: string; role: string }, id: string, to: string) {
  if (!REVIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const t = await prisma.questionTranslation.findUnique({ where: { id } });
  if (!t) return fail(404, "No such translation.");
  if (!(TRANSLATION_FLOW[t.status] ?? []).includes(to))
    return fail(409, `A ${t.status} translation cannot become ${to}.`);
  if (to === "approved" && t.translatedById === actor.id)
    return fail(403, "Someone other than the translator must approve it.");
  await prisma.questionTranslation.update({
    where: { id },
    data: { status: to, reviewedById: to === "approved" ? actor.id : null },
  });
  await audit(actor.id, "QUESTION_TRANSLATION_" + to.toUpperCase(), "QuestionTranslation", id);
  return { id, status: to };
}
export const forQuestion = (questionId: string) =>
  prisma.questionTranslation.findMany({
    where: { questionId },
    orderBy: { locale: "asc" },
    take: 20,
  });
export const queue = async (actor: { role: string }, status = "review") =>
  REVIEW.includes(actor.role)
    ? prisma.questionTranslation.findMany({
        where: { status },
        orderBy: { updatedAt: "asc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
export async function coverage(actor: { role: string }, unitId: string, locale: string) {
  if (!REVIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const qs = await prisma.question.findMany({
    where: { unitId },
    select: { id: true },
    take: 2000,
  });
  const ts = await prisma.questionTranslation.findMany({
    where: { locale, questionId: { in: qs.map((q) => q.id) } },
    select: { status: true },
    take: 2000,
  });
  return {
    questions: qs.length,
    approved: ts.filter((t) => t.status === "approved").length,
    inReview: ts.filter((t) => t.status === "review").length,
    drafts: ts.filter((t) => t.status === "draft").length,
  };
}
