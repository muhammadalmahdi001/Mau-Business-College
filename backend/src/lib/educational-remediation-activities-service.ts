// A45 INT020 — educational remediation activities: after a case, the reviewer sets an activity (integrity module, reflection, workshop, citation practice, resubmission) with a due date; the learner submits evidence of completion, a reviewer verifies or sends it back, and overdue activities are listed.
import { prisma } from "./prisma.js";
import { remediationProblem, remTransition, remStatus, REM_KINDS } from "./a45-int-rules.js";
import {
  fail,
  audit,
  notify,
  openCase,
  mustCaseStaff,
  mustViewInt,
  type Actor,
} from "./a45-int-kit.js";

export async function assign(
  actor: Actor,
  caseId: string,
  i: { kind: string; title: string; dueAt: Date },
) {
  const { c } = await openCase(actor, caseId, "full", "remediation.assign");
  mustCaseStaff(actor);
  const bad = remediationProblem(i);
  if (bad) fail(400, bad);
  if (!c.studentUserId) return fail(409, "This learner has no login.");
  const row = await prisma.a45IntRemediation.create({
    data: {
      caseId,
      studentId: c.studentId,
      kind: i.kind,
      title: i.title.trim(),
      dueAt: i.dueAt,
      assignedById: actor.id,
    },
  });
  await prisma.integrityCaseEvent.create({
    data: { caseId, actorId: actor.id, action: "remediation_assigned", note: i.kind },
  });
  await notify(
    c.studentUserId,
    "Learning activity assigned",
    `${i.title.trim()} — due ${i.dueAt.toISOString().slice(0, 10)}.`,
  ).catch(() => undefined);
  await audit(actor.id, "int.remediation.assign", "A45IntRemediation", row.id, { caseId });
  return row;
}
async function mineOrStaff(actor: Actor, id: string) {
  const r = await prisma.a45IntRemediation.findUnique({ where: { id } });
  if (!r) return fail(404, "Activity not found.");
  const s = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  return { r, own: s?.userId === actor.id };
}
export async function submit(actor: Actor, id: string, evidence: string) {
  const { r, own } = await mineOrStaff(actor, id);
  if (!own) return fail(404, "Activity not found.");
  const bad = remTransition(r.status, "submitted");
  if (bad) fail(409, bad);
  if (evidence.trim().length < 20) fail(400, "Describe what you did (at least 20 characters).");
  return prisma.a45IntRemediation.update({
    where: { id },
    data: { status: "submitted", evidence: evidence.trim() },
  });
}
export async function decide(
  actor: Actor,
  id: string,
  to: "verified" | "assigned" | "waived",
  note?: string,
) {
  mustCaseStaff(actor);
  const { r } = await mineOrStaff(actor, id);
  const bad = remTransition(r.status, to);
  if (bad) fail(409, bad);
  if (to === "waived" && (note ?? "").trim().length < 10) fail(400, "Say why it is waived.");
  const u = await prisma.a45IntRemediation.update({
    where: { id },
    data: {
      status: to,
      verifiedById: actor.id,
      completedAt: to === "verified" ? new Date() : null,
      evidence: to === "waived" ? note!.trim() : r.evidence,
    },
  });
  await audit(actor.id, `int.remediation.${to}`, "A45IntRemediation", id, {});
  return u;
}
export async function mine(actor: Actor, now = new Date()) {
  const s = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!s) return [];
  return (
    await prisma.a45IntRemediation.findMany({
      where: { studentId: s.id },
      orderBy: { dueAt: "asc" },
      take: 100,
    })
  ).map((r) => ({ ...r, status: remStatus(r, now) }));
}
export async function forCase(actor: Actor, caseId: string, now = new Date()) {
  await openCase(actor, caseId, "full", "remediation.list");
  return (
    await prisma.a45IntRemediation.findMany({
      where: { caseId },
      orderBy: { dueAt: "asc" },
      take: 100,
    })
  ).map((r) => ({ ...r, status: remStatus(r, now) }));
}
export async function overdue(actor: Actor, now = new Date()) {
  mustViewInt(actor);
  return prisma.a45IntRemediation.findMany({
    where: { status: "assigned", dueAt: { lt: now } },
    orderBy: { dueAt: "asc" },
    take: 200,
  });
}
export const kinds = () => REM_KINDS;
