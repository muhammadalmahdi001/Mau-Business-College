// A43 CNT048 — content quality-review checklist: a reviewer works through a weighted checklist (accuracy and alignment are must-pass); the score and verdict are kept per review.
import { prisma } from "./prisma.js";
import { QUALITY_ITEMS, scoreChecklist } from "./a43-cnt-rules.js";
import {
  lessonCtx,
  mustSeeLesson,
  mustBeRole,
  QA_ROLES,
  notify,
  fail,
  type Actor,
} from "./a43-kit.js";
import { settingOf } from "./a43-kit.js";
export const items = () => QUALITY_ITEMS;
export async function review(
  actor: Actor,
  lessonId: string,
  input: { items: Record<string, boolean>; comment?: string },
) {
  mustBeRole(actor, QA_ROLES, "Quality reviews are done by QA, coordinators and department heads.");
  const l = await lessonCtx(lessonId);
  const unknown = Object.keys(input.items).filter((k) => !QUALITY_ITEMS.some((i) => i.key === k));
  if (unknown.length) fail(400, `Unknown checklist items: ${unknown.join(", ")}.`);
  const r = scoreChecklist(input.items);
  if (r.verdict === "changes_requested" || r.verdict === "fail")
    if (!input.comment?.trim()) fail(400, "Say what has to change.");
  const row = await prisma.a43ReviewChecklist.create({
    data: {
      lessonId,
      reviewerId: actor.id,
      items: input.items,
      score: r.score,
      verdict: r.verdict,
      comment: input.comment ?? null,
    },
  });
  const owner = (await settingOf(lessonId))?.ownerUserId;
  if (owner && r.verdict !== "pass" && r.verdict !== "incomplete")
    await notify(
      owner,
      `Review: ${r.verdict.replace("_", " ")}`,
      `${l.title}: ${input.comment ?? ""}`.slice(0, 400),
    );
  return { id: row.id, ...r };
}
export async function history(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  mustBeRole(actor, [...QA_ROLES, "TRAINER", "AUDITOR"]);
  return prisma.a43ReviewChecklist.findMany({
    where: { lessonId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function courseStatus(actor: Actor, courseId: string) {
  mustBeRole(actor, [...QA_ROLES, "AUDITOR"]);
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 1000,
  });
  const rs = await prisma.a43ReviewChecklist.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) } },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  return ls.map((l) => {
    const r = rs.find((x) => x.lessonId === l.id);
    return {
      lessonId: l.id,
      title: l.title,
      verdict: r?.verdict ?? "not reviewed",
      score: r?.score ?? null,
      reviewedAt: r?.createdAt ?? null,
    };
  });
}
