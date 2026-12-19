// A41 WEL016 — support escalation. A case (difficulty report, barrier report, counselling request, intervention) moves up a ladder: programme coordinator, then department head, then principal. The reason is required, the receiving role is notified, a case can only be at one open level at a time, and `autoEscalate` lifts high-severity reports left open more than 2 days and any report open over 7 days.
import { prisma } from "./prisma.js";
import {
  LADDER,
  autoEscalationDue,
  escalationProblem,
  nextEscalationRole,
} from "./a41-wel-rules.js";
import {
  activeUsersWithRole,
  audit,
  fail,
  mustBeRole,
  notify,
  SUPPORT_ROLES,
  type Actor,
} from "./a41-kit.js";
const KINDS = ["difficulty", "barrier", "counselling", "intervention"];
const FROM = [...SUPPORT_ROLES, "TRAINER", "DEPARTMENT_HEAD"];
async function raise(actorId: string, kind: string, id: string, level: number, reason: string) {
  const row = await prisma.supportEscalation.create({
    data: {
      subjectKind: kind,
      subjectId: id,
      level,
      toRole: nextEscalationRole(level),
      reason: reason.trim(),
      raisedById: actorId,
    },
  });
  for (const u of await activeUsersWithRole(row.toRole, 5))
    await notify(
      u,
      "A support case was escalated to you",
      `Level ${level} escalation: ${reason.trim().slice(0, 200)}`,
    );
  await audit(actorId === "system" ? null : actorId, "SUPPORT_ESCALATED", kind, id, {
    level,
    to: row.toRole,
  });
  return row;
}
export async function escalate(actor: Actor, kind: string, id: string, reason: string) {
  mustBeRole(actor, FROM);
  if (!KINDS.includes(kind)) return fail(400, `Kind must be one of: ${KINDS.join(", ")}.`);
  const current = await prisma.supportEscalation.findFirst({
    where: { subjectKind: kind, subjectId: id, status: "open" },
    orderBy: { level: "desc" },
  });
  const level = current ? current.level + 1 : 1;
  if (level > LADDER.length) return fail(409, "This case is already at the highest level.");
  const bad = escalationProblem({ level, reason, openAtLevel: false });
  if (bad) return fail(400, bad);
  if (current)
    await prisma.supportEscalation.update({
      where: { id: current.id },
      data: {
        status: "passed_up",
        resolvedAt: new Date(),
        resolvedById: actor.id,
        resolution: "Escalated further",
      },
    });
  return raise(actor.id, kind, id, level, reason);
}
export async function resolve(actor: Actor, escalationId: string, resolution: string) {
  const e = await prisma.supportEscalation.findUnique({ where: { id: escalationId } });
  if (!e) return fail(404, "Escalation not found.");
  if (e.toRole !== actor.role && !["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    return fail(403, "This is with another role.");
  if (e.status !== "open") return fail(409, "Already closed.");
  if (resolution.trim().length < 10)
    return fail(400, "Say what was decided (at least 10 characters).");
  const u = await prisma.supportEscalation.update({
    where: { id: e.id },
    data: {
      status: "resolved",
      resolution: resolution.trim(),
      resolvedById: actor.id,
      resolvedAt: new Date(),
    },
  });
  await audit(actor.id, "SUPPORT_ESCALATION_RESOLVED", e.subjectKind, e.subjectId, {});
  return u;
}
export async function mine(actor: Actor) {
  return prisma.supportEscalation.findMany({
    where: {
      status: "open",
      ...(["SUPER_ADMIN"].includes(actor.role) ? {} : { toRole: actor.role }),
    },
    orderBy: [{ level: "desc" }, { createdAt: "asc" }],
    take: 100,
  });
}
export async function autoEscalate(now = new Date()) {
  const open = await prisma.academicDifficultyReport.findMany({
    where: { status: "open" },
    take: 500,
  });
  let n = 0;
  for (const r of open) {
    if (!autoEscalationDue(r, now)) continue;
    const has = await prisma.supportEscalation.findFirst({
      where: { subjectKind: "difficulty", subjectId: r.id, status: "open" },
    });
    if (has) continue;
    await raise(
      "system",
      "difficulty",
      r.id,
      1,
      `Automatic: ${r.severity} severity report open since ${r.createdAt.toISOString().slice(0, 10)} with no response.`,
    );
    n++;
  }
  return { escalated: n };
}
export async function ladder() {
  return LADDER.map((role, i) => ({ level: i + 1, role }));
}
