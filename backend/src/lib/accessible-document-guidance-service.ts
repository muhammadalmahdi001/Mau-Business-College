// A42 ACC011 — accessible document guidance. A written guide for course authors, and a checker: answer the ten questions about a Word, PDF or slide file and get a score, the issues in priority order and a verdict. Checks are saved against a lesson or uploaded file so QA can see which materials were never checked.
import { prisma } from "./prisma.js";
import { DOC_CHECKS, GUIDANCE, docScore } from "./a42-acc-rules.js";
import { audit, fail, cleanText, type Actor } from "./a42-kit.js";
import { mustEditLesson } from "./a42-acc-core.js";
export const guide = () => ({ guidance: GUIDANCE, checklist: DOC_CHECKS });
export async function check(
  actor: Actor,
  i: {
    title: string;
    lessonId?: string;
    mediaAssetId?: string;
    answers: Record<string, boolean | "na">;
  },
) {
  if (cleanText(i.title, 200).length < 3) return fail(400, "Name the document (3+ characters).");
  for (const c of DOC_CHECKS) if (!(c.key in i.answers)) return fail(400, `Answer "${c.label}".`);
  if (i.lessonId) await mustEditLesson(actor, i.lessonId);
  else if (
    ![
      "TRAINER",
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "QA_OFFICER",
      "PRINCIPAL",
      "REGISTRAR",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
    ].includes(actor.role)
  )
    return fail(403, "Not allowed.");
  const r = docScore(i.answers);
  const row = await prisma.a11yDocumentCheck.create({
    data: {
      title: cleanText(i.title, 200),
      lessonId: i.lessonId ?? null,
      mediaAssetId: i.mediaAssetId ?? null,
      answers: i.answers as object,
      score: r.score,
      issues: r.issues as object,
      checkedById: actor.id,
    },
  });
  await audit(actor.id, "a11y.document.check", "A11yDocumentCheck", row.id, { score: r.score });
  return { id: row.id, ...r };
}
export const history = (lessonId?: string) =>
  prisma.a11yDocumentCheck.findMany({
    where: lessonId ? { lessonId } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
  });
export async function unchecked(actor: Actor, courseId: string) {
  await mustEditLesson(
    actor,
    (await prisma.lesson.findFirst({ where: { module: { courseId } }, select: { id: true } }))
      ?.id ?? "x",
  ).catch(() => undefined);
  const ls = await prisma.lesson.findMany({
    where: { module: { courseId }, contentType: { in: ["reading", "interactive"] } },
    select: { id: true, title: true },
    take: 300,
  });
  const done = new Set(
    (
      await prisma.a11yDocumentCheck.findMany({
        where: { lessonId: { in: ls.map((l) => l.id) } },
        select: { lessonId: true },
      })
    ).map((d) => d.lessonId),
  );
  return ls.filter((l) => !done.has(l.id));
}
