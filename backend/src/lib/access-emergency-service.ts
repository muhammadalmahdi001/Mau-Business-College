// A32 ACL030 — emergency (break-glass) access: authorised by someone else, time-boxed to 4 hours, loudly audited, reviewed afterwards by a third person.
import { prisma } from "./prisma.js";
import {
  emergencyActive,
  emergencyGrant,
  emergencyNeedsReview,
  emergencyProblem,
  emergencyReviewProblem,
} from "./access-ops-rules.js";
import { type Grant } from "./access-scope-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function grantEmergency(
  input: {
    userId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    justification: string;
    expiresAt: Date;
  },
  authorizerId: string,
) {
  const bad = emergencyProblem({ ...input, authorizedById: authorizerId });
  if (bad) fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })))
    fail(404, "That person does not exist.");
  const row = await prisma.accessEmergency.create({
    data: { ...input, justification: input.justification.trim(), authorizedById: authorizerId },
  });
  await prisma.auditLog.create({
    data: {
      userId: authorizerId,
      action: "ACCESS_EMERGENCY_GRANTED",
      entityType: "AccessEmergency",
      entityId: row.id,
      metadata: {
        userId: input.userId,
        scopeType: input.scopeType,
        scopeId: input.scopeId,
        permission: input.permission,
        expiresAt: input.expiresAt,
      },
    },
  });
  const watchers = await prisma.user.findMany({
    where: {
      role: { in: ["SUPER_ADMIN", "PRINCIPAL"] },
      id: { notIn: [authorizerId, input.userId] },
    },
    select: { id: true },
    take: 10,
  });
  for (const w of watchers)
    await prisma.notification.create({
      data: {
        userId: w.id,
        channel: "in_app",
        title: "Emergency access granted",
        body: `${input.permission} on a ${input.scopeType} until ${input.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC. It will need review.`,
        sentAt: new Date(),
      },
    });
  return row;
}
export async function closeEmergency(id: string, actorId: string) {
  const e = await prisma.accessEmergency.findUnique({ where: { id } });
  if (!e || e.status !== "active") return fail(404, "Active emergency access not found.");
  const row = await prisma.accessEmergency.update({
    where: { id },
    data: { status: "closed", closedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_EMERGENCY_CLOSED",
      entityType: "AccessEmergency",
      entityId: id,
    },
  });
  return row;
}
export async function reviewEmergency(id: string, note: string, reviewerId: string) {
  const e = await prisma.accessEmergency.findUnique({ where: { id } });
  if (!e) return fail(404, "Emergency access not found.");
  const bad = emergencyReviewProblem(e, reviewerId, e.userId, e.authorizedById, note, new Date());
  if (bad) fail(409, bad);
  const row = await prisma.accessEmergency.update({
    where: { id },
    data: {
      status: "closed",
      closedAt: e.closedAt ?? new Date(),
      reviewedById: reviewerId,
      reviewNote: note.trim(),
      reviewedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: reviewerId,
      action: "ACCESS_EMERGENCY_REVIEWED",
      entityType: "AccessEmergency",
      entityId: id,
    },
  });
  return row;
}
export async function emergencyGrantsFor(userId: string): Promise<Grant[]> {
  const now = new Date();
  const rows = await prisma.accessEmergency.findMany({
    where: { userId, status: "active", expiresAt: { gt: now } },
    take: 20,
  });
  return rows.filter((e) => emergencyActive(e, now)).map(emergencyGrant);
}
export async function listEmergencies(filter: { needsReview?: boolean }) {
  const rows = await prisma.accessEmergency.findMany({ orderBy: { startsAt: "desc" }, take: 200 });
  const now = new Date();
  return rows
    .map((e) => ({
      ...e,
      needsReview: emergencyNeedsReview(e, now),
      live: emergencyActive(e, now),
    }))
    .filter((e) => !filter.needsReview || e.needsReview);
}
