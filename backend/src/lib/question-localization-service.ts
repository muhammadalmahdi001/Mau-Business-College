// A38 QBN024 — question localization. When a learner opens a question and has chosen a language, an approved translation replaces the prompt and the options (only when the option count matches, so answer
// keys stay valid) and numbers in the text follow that language's separators. With no approved translation the English question is shown unchanged. Called by the quiz practice endpoint.
import { prisma } from "./prisma.js";
import { localiseNumbers, sameShape } from "./a38-lib-rules.js";
import { resolve as resolveLocale, active } from "./locale-service.js";
type View = { prompt: string; options?: string[] | null } & Record<string, unknown>;
export async function overlay<T extends View>(
  view: T,
  questionId: string,
  userId: string | null,
): Promise<T> {
  const loc = await resolveLocale(userId);
  if (loc === "en") return view;
  const t = await prisma.questionTranslation.findUnique({
    where: { questionId_locale: { questionId, locale: loc } },
  });
  if (!t || t.status !== "approved") return view;
  const f = (await active()).find((l) => l.code === loc),
    fmt = (s: string) => (f ? localiseNumbers(s, f) : s),
    opts = t.options as string[];
  return {
    ...view,
    prompt: fmt(t.prompt),
    options: view.options && sameShape(view.options, opts) ? opts.map(fmt) : view.options,
    translatedFrom: "en",
    locale: loc,
  };
}
export async function available(questionId: string) {
  const ts = await prisma.questionTranslation.findMany({
    where: { questionId, status: "approved" },
    select: { locale: true },
    take: 20,
  });
  return ["en", ...ts.map((t) => t.locale)];
}
export async function preview(questionId: string, locale: string) {
  const [q, t] = await Promise.all([
    prisma.question.findUnique({
      where: { id: questionId },
      select: { prompt: true, options: true },
    }),
    prisma.questionTranslation.findUnique({ where: { questionId_locale: { questionId, locale } } }),
  ]);
  return q
    ? {
        english: q,
        translation: t ? { prompt: t.prompt, options: t.options, status: t.status } : null,
      }
    : null;
}
