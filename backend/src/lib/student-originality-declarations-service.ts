// A45 INT005 — student originality declarations: before submitting, a learner declares that the work is their own, what resources they used and whether they used AI, each checked against what the trainer permitted; submission is blocked until the required declarations exist, and trainers see them beside the work.
import { prisma } from "./prisma.js";
import { declarationProblem, declarationGate, DECL_KINDS } from "./a45-int-rules.js";
import { declared as resDecl } from "./assessment-permitted-resources-service.js";
import { declared as aiDecl } from "./assessment-ai-use-declarations-service.js";
import {
  fail,
  audit,
  assessmentCtx,
  mustTeachCourse,
  mustOpenCourse,
  type Actor,
} from "./a45-int-kit.js";

const ctxFor = async (assessmentId: string) => ({
  resources: await resDecl(assessmentId),
  ai: await aiDecl(assessmentId),
});
export async function declare(
  actor: Actor,
  assessmentId: string,
  i: { kind: string; payload: Record<string, unknown>; statement?: string },
) {
  const a = await assessmentCtx(assessmentId);
  await mustOpenCourse(actor, a.courseId);
  const ctx = await ctxFor(assessmentId);
  const bad = declarationProblem(i.kind, i.payload, ctx);
  if (bad) fail(400, bad);
  const data = {
    payload: i.payload as never,
    statement: (i.statement ?? "").slice(0, 500) || defaultStatement(i.kind, i.payload),
  };
  const hit = await prisma.a45IntStudentDeclaration.findFirst({
    where: { assessmentId, userId: actor.id, kind: i.kind },
  });
  const row = hit
    ? await prisma.a45IntStudentDeclaration.update({
        where: { id: hit.id },
        data: { ...data, createdAt: new Date() },
      })
    : await prisma.a45IntStudentDeclaration.create({
        data: { assessmentId, userId: actor.id, kind: i.kind, ...data },
      });
  await audit(actor.id, "int.declaration", "A45IntStudentDeclaration", row.id, {
    assessmentId,
    kind: i.kind,
  });
  return row;
}
const defaultStatement = (kind: string, p: Record<string, unknown>) =>
  kind === "originality"
    ? p.original
      ? "This work is my own."
      : `Part of this work is not my own: ${String(p.explanation ?? "")}`
    : kind === "resources"
      ? `I used: ${((p.used as string[]) ?? []).join(", ") || "no extra resources"}.`
      : p.used
        ? `I used AI for ${((p.uses as string[]) ?? []).join(", ")}.`
        : "I did not use AI.";
/** Which declarations are still missing for this learner. Used by the submission path. */
export async function missingFor(userId: string, assessmentId: string) {
  const ctx = await ctxFor(assessmentId);
  const done = (
    await prisma.a45IntStudentDeclaration.findMany({
      where: { assessmentId, userId },
      select: { kind: true },
    })
  ).map((d) => d.kind);
  return declarationGate(ctx, done);
}
export async function status(actor: Actor, assessmentId: string) {
  const a = await assessmentCtx(assessmentId);
  await mustOpenCourse(actor, a.courseId);
  const missing = await missingFor(actor.id, assessmentId);
  return {
    kinds: DECL_KINDS,
    missing,
    ready: missing.length === 0,
    rules: { resources: await resDecl(assessmentId), ai: await aiDecl(assessmentId) },
  };
}
export async function forAssessment(actor: Actor, assessmentId: string) {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  return prisma.a45IntStudentDeclaration.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
}
export async function mine(actor: Actor, assessmentId: string) {
  return prisma.a45IntStudentDeclaration.findMany({ where: { assessmentId, userId: actor.id } });
}
export async function throwIfMissing(userId: string, assessmentId: string) {
  const m = await missingFor(userId, assessmentId);
  if (m.length)
    fail(
      409,
      `Before submitting, complete your declaration${m.length > 1 ? "s" : ""}: ${m.join(", ")}.`,
    );
}
