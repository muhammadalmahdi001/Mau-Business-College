// A43 CNT019 — mathematical notation: validates LaTeX ($..$ and $$..$$), converts it to MathML for the lesson body and reports formulas that fail.
import { prisma } from "./prisma.js";
import { latexToMathML, renderMathInText } from "./a43-cnt-rules.js";
import { mustTeachLesson, mustSeeLesson, type Actor } from "./a43-kit.js";
export const check = (latex: string, display = false) => {
  const r = latexToMathML(latex, display);
  return { ok: r.errors.length === 0, ...r };
};
export async function renderLesson(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true },
  });
  const r = renderMathInText(l?.contentBody ?? "");
  return { html: r.html, formulas: r.formulas, errors: r.errors };
}
export async function auditLesson(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true },
  });
  const bad: { formula: string; errors: string[] }[] = [];
  for (const m of (l?.contentBody ?? "").matchAll(/\$\$([^$]+)\$\$|\$([^$\n]+)\$/g)) {
    const f = String(m[1] ?? m[2]);
    const r = latexToMathML(f);
    if (r.errors.length) bad.push({ formula: f, errors: r.errors });
  }
  return { formulas: renderMathInText(l?.contentBody ?? "").formulas, broken: bad };
}
