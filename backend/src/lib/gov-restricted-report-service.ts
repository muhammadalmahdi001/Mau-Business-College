// B3 BRD-019 — restricted executive reports with named readers, expiring grants and a log of every view and refusal.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  CLASSES,
  grantActive,
  grantProblem,
  mayRead,
  OWNER_ROLES,
  reportProblem,
} from "./gov-restricted-report-rules.js";

const isOwnerRole = (role: string) => (OWNER_ROLES as readonly string[]).includes(role);
export const classes = () => CLASSES;

export async function publish(
  actor: Actor,
  i: { title: string; classification: string; summary: string; fileUrl: string },
) {
  if (!isOwnerRole(actor.role))
    fail(
      403,
      "Only the Principal, Deputy Principal or system administrator can file a restricted report.",
    );
  const bad = reportProblem(i);
  if (bad) fail(400, bad);
  const row = await prisma.govRestrictedReport.create({
    data: {
      title: i.title.trim(),
      classification: i.classification,
      summary: i.summary.trim(),
      fileUrl: i.fileUrl.trim(),
      ownerId: actor.id,
    },
  });
  await audit(actor, "RESTRICTED_FILED", "GovRestrictedReport", row.id, {
    classification: i.classification,
  });
  return { id: row.id };
}

export async function withdraw(actor: Actor, id: string) {
  const r = await prisma.govRestrictedReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (r.ownerId !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the owner can withdraw this report.");
  await prisma.govRestrictedReport.update({ where: { id }, data: { status: "withdrawn" } });
  await prisma.govRestrictedGrant.updateMany({
    where: { reportId: id, revokedAt: null },
    data: { revokedAt: new Date(), revokedById: actor.id },
  });
  await audit(actor, "RESTRICTED_WITHDRAWN", "GovRestrictedReport", id);
  return { ok: true };
}

export async function grant(
  actor: Actor,
  id: string,
  i: { userId: string; reason: string; days: number },
) {
  const r = await prisma.govRestrictedReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (r.ownerId !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the owner can give access to this report.");
  const now = new Date();
  const existing = await prisma.govRestrictedGrant.findMany({
    where: { reportId: id, userId: i.userId, revokedAt: null },
  });
  const bad = grantProblem({
    reportStatus: r.status,
    classification: r.classification,
    granteeId: i.userId,
    ownerId: r.ownerId,
    reason: i.reason,
    days: i.days,
    alreadyActive: existing.some((g) => grantActive(g, now)),
  });
  if (bad) fail(409, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.userId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "That person was not found.");
  const row = await prisma.govRestrictedGrant.create({
    data: {
      reportId: id,
      userId: i.userId,
      reason: i.reason.trim(),
      expiresAt: new Date(now.getTime() + i.days * 86_400_000),
      grantedById: actor.id,
    },
  });
  await notify(
    [i.userId],
    "You have been given access to a restricted report",
    `${r.title}, for ${i.days} day${i.days === 1 ? "" : "s"}.`,
  );
  await audit(actor, "RESTRICTED_GRANTED", "GovRestrictedGrant", row.id, {
    reportId: id,
    userId: i.userId,
    days: i.days,
  });
  return { id: row.id };
}

export async function revoke(actor: Actor, grantId: string) {
  const g = await prisma.govRestrictedGrant.findUnique({ where: { id: grantId } });
  if (!g) fail(404, "Grant not found.");
  const r = await prisma.govRestrictedReport.findUnique({ where: { id: g.reportId } });
  if (!r || (r.ownerId !== actor.id && actor.role !== "SUPER_ADMIN"))
    fail(403, "Only the owner can withdraw access.");
  if (g.revokedAt) fail(409, "This access was already withdrawn.");
  await prisma.govRestrictedGrant.update({
    where: { id: grantId },
    data: { revokedAt: new Date(), revokedById: actor.id },
  });
  await audit(actor, "RESTRICTED_REVOKED", "GovRestrictedGrant", grantId);
  return { ok: true };
}

/** Reports the person owns, may read by grant, or may read as a board member. Summaries only; the file opens through `open`. */
export async function library(actor: Actor) {
  const now = new Date();
  const rows = await prisma.govRestrictedReport.findMany({
    where: { status: "active" },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const grants = await prisma.govRestrictedGrant.findMany({
    where: { reportId: { in: rows.map((r) => r.id) }, userId: actor.id, revokedAt: null },
  });
  const who = await people(rows.map((r) => r.ownerId));
  return rows
    .filter(
      (r) =>
        mayRead({
          classification: r.classification,
          status: r.status,
          role: actor.role,
          userId: actor.id,
          ownerId: r.ownerId,
          grants: grants.filter((g) => g.reportId === r.id),
          now,
        }).ok,
    )
    .map((r) => ({
      id: r.id,
      title: r.title,
      classification: r.classification,
      classLabel: CLASSES.find((c) => c.id === r.classification)?.label ?? r.classification,
      summary: r.summary,
      owner: nameOf(who, r.ownerId),
      mine: r.ownerId === actor.id,
      createdAt: r.createdAt.toISOString(),
    }));
}

export async function open(actor: Actor, id: string) {
  const r = await prisma.govRestrictedReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  const grants = await prisma.govRestrictedGrant.findMany({
    where: { reportId: id, userId: actor.id, revokedAt: null },
  });
  const verdict = mayRead({
    classification: r.classification,
    status: r.status,
    role: actor.role,
    userId: actor.id,
    ownerId: r.ownerId,
    grants,
    now: new Date(),
  });
  await prisma.govRestrictedView.create({
    data: {
      reportId: id,
      userId: actor.id,
      userRole: actor.role,
      action: verdict.ok ? "view" : "denied",
    },
  });
  if (!verdict.ok) fail(403, verdict.why);
  return { title: r.title, fileUrl: r.fileUrl };
}

export async function readers(actor: Actor, id: string) {
  const r = await prisma.govRestrictedReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (r.ownerId !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the owner can see who has access.");
  const now = new Date();
  const grants = await prisma.govRestrictedGrant.findMany({
    where: { reportId: id },
    orderBy: { createdAt: "desc" },
  });
  const views = await prisma.govRestrictedView.findMany({
    where: { reportId: id },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const who = await people([...grants.map((g) => g.userId), ...views.map((v) => v.userId)]);
  return {
    grants: grants.map((g) => ({
      id: g.id,
      reader: nameOf(who, g.userId),
      reason: g.reason,
      expiresAt: g.expiresAt.toISOString(),
      active: grantActive(g, now),
      revokedAt: g.revokedAt?.toISOString() ?? null,
    })),
    views: views.map((v) => ({
      id: v.id,
      reader: nameOf(who, v.userId),
      role: v.userRole,
      action: v.action,
      at: v.createdAt.toISOString(),
    })),
  };
}
