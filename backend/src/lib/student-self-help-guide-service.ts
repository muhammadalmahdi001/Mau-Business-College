// A41 WEL015 — student self-help guides: numbered step-by-step guides (3 to 20 steps) for things learners can do alone (recovering from a bad result, managing exam stress, getting a study routine). Learners tick steps off; progress is theirs alone and shown as "n of m done".
import { prisma } from "./prisma.js";
import { guideBody, guideProblem, guideSteps } from "./a41-wel-rules.js";
import * as kit from "./wellbeing-resource-kit.js";
import { fail, mustBeStudent, type Actor } from "./a41-kit.js";
export async function publish(
  actor: Actor,
  o: { title: string; summary: string; steps: string[]; tags?: string[] },
) {
  const bad = guideProblem(o);
  if (bad) return fail(400, bad);
  return kit.create(actor, "self_help_guide", {
    title: o.title,
    summary: o.summary,
    body: guideBody(o.steps),
    tags: o.tags,
  });
}
export async function list(actor: Actor) {
  const rows = await kit.listKind("self_help_guide", kit.audiencesFor(actor.role));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    summary: r.summary,
    tags: r.tags,
    steps: guideSteps(r.body).length,
  }));
}
export async function open(actor: Actor, id: string) {
  const g = await prisma.wellbeingResource.findFirst({
    where: { id, kind: "self_help_guide", published: true },
  });
  if (!g) return fail(404, "Guide not found.");
  const steps = guideSteps(g.body);
  let done: number[] = [];
  if (actor.role === "STUDENT") {
    const st = await mustBeStudent(actor);
    done = (
      await prisma.selfHelpGuideProgress.findMany({
        where: { studentId: st.id, guideId: id },
        select: { stepNumber: true },
        take: 50,
      })
    )
      .map((r) => r.stepNumber)
      .sort((a, b) => a - b);
    await kit.view(actor.id, id);
  }
  return {
    id,
    title: g.title,
    summary: g.summary,
    steps: steps.map((text, i) => ({ n: i + 1, text, done: done.includes(i + 1) })),
    doneCount: done.length,
    total: steps.length,
  };
}
export async function tick(actor: Actor, id: string, n: number, done: boolean) {
  const st = await mustBeStudent(actor);
  const g = await prisma.wellbeingResource.findFirst({
    where: { id, kind: "self_help_guide", published: true },
  });
  if (!g) return fail(404, "Guide not found.");
  const total = guideSteps(g.body).length;
  if (!Number.isInteger(n) || n < 1 || n > total) return fail(400, `Steps are 1 to ${total}.`);
  if (done)
    await prisma.selfHelpGuideProgress.upsert({
      where: { studentId_guideId_stepNumber: { studentId: st.id, guideId: id, stepNumber: n } },
      create: { studentId: st.id, guideId: id, stepNumber: n },
      update: {},
    });
  else
    await prisma.selfHelpGuideProgress.deleteMany({
      where: { studentId: st.id, guideId: id, stepNumber: n },
    });
  return open(actor, id);
}
