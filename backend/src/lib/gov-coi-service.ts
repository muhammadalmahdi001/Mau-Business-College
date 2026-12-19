// B2 BRD-012 — conflict-of-interest declarations by board and committee members.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import { coiProblem, coiReviewProblem } from "./gov-board-rules.js";

export async function declare(
  actor: Actor,
  i: {
    scope: string;
    meetingId?: string | null;
    hasInterest: boolean;
    entityName?: string;
    nature?: string;
    detail?: string;
  },
) {
  const year = new Date().getUTCFullYear();
  const already =
    i.scope === "annual"
      ? (await prisma.govCoiDeclaration.count({
          where: {
            userId: actor.id,
            scope: "annual",
            declaredAt: { gte: new Date(Date.UTC(year, 0, 1)) },
          },
        })) > 0
      : false;
  const bad = coiProblem({ ...i, alreadyThisYear: already });
  if (bad) fail(409, bad);
  if (
    i.meetingId &&
    !(await prisma.meeting.findUnique({ where: { id: i.meetingId }, select: { id: true } }))
  )
    fail(404, "Meeting not found.");
  const d = await prisma.govCoiDeclaration.create({
    data: {
      userId: actor.id,
      scope: i.scope,
      meetingId: i.meetingId ?? null,
      hasInterest: i.hasInterest,
      entityName: i.entityName?.trim() || null,
      nature: i.nature?.trim() || null,
      detail: i.detail?.trim() || null,
      status: i.hasInterest ? "declared" : "cleared",
      reviewedAt: i.hasInterest ? null : new Date(),
      managementPlan: i.hasInterest ? null : "No interest declared.",
    },
  });
  if (i.hasInterest) {
    const chairs = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "AUDITOR"] }, isActive: true },
      select: { id: true },
      take: 10,
    });
    await notify(
      chairs.filter((c) => c.id !== actor.id).map((c) => c.id),
      "A conflict of interest was declared",
      "Open the declarations screen to review it.",
    );
  }
  await audit(actor, "COI_DECLARE", "GovCoiDeclaration", d.id, {
    scope: i.scope,
    hasInterest: i.hasInterest,
  });
  return d;
}

export async function mine(userId: string) {
  const rows = await prisma.govCoiDeclaration.findMany({
    where: { userId },
    orderBy: { declaredAt: "desc" },
    take: 50,
  });
  const meetings = await prisma.meeting.findMany({
    where: { id: { in: rows.map((r) => r.meetingId).filter((x): x is string => !!x) } },
    select: { id: true, title: true },
  });
  const mt = new Map(meetings.map((m) => [m.id, m.title]));
  const year = new Date().getUTCFullYear();
  return {
    annualDone: rows.some((r) => r.scope === "annual" && r.declaredAt.getUTCFullYear() === year),
    declarations: rows.map((r) => ({
      id: r.id,
      scope: r.scope,
      meeting: r.meetingId ? (mt.get(r.meetingId) ?? null) : null,
      hasInterest: r.hasInterest,
      entityName: r.entityName,
      nature: r.nature,
      status: r.status,
      managementPlan: r.managementPlan,
      declaredAt: r.declaredAt,
    })),
  };
}

export async function register(actor: Actor, status?: string) {
  await assertBusinessRecordAccess(actor, "coi_declarations");
  const rows = await prisma.govCoiDeclaration.findMany({
    where: { hasInterest: true, ...(status ? { status } : {}) },
    orderBy: { declaredAt: "desc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.userId, r.reviewedById]));
  const meetings = await prisma.meeting.findMany({
    where: { id: { in: rows.map((r) => r.meetingId).filter((x): x is string => !!x) } },
    select: { id: true, title: true },
  });
  const mt = new Map(meetings.map((m) => [m.id, m.title]));
  return rows
    .filter((r) => r.userId !== actor.id)
    .map((r) => ({
      id: r.id,
      who: nameOf(who, r.userId),
      scope: r.scope,
      meeting: r.meetingId ? (mt.get(r.meetingId) ?? null) : null,
      entityName: r.entityName,
      nature: r.nature,
      detail: r.detail,
      status: r.status,
      managementPlan: r.managementPlan,
      reviewedBy: nameOf(who, r.reviewedById),
      declaredAt: r.declaredAt,
    }));
}

export async function review(actor: Actor, id: string, i: { cleared: boolean; plan: string }) {
  await assertBusinessRecordAccess(actor, "coi_declarations", { write: true });
  const d = await prisma.govCoiDeclaration.findUnique({ where: { id } });
  if (!d) fail(404, "Declaration not found.");
  const bad = coiReviewProblem({
    status: d.status,
    plan: i.plan,
    reviewerId: actor.id,
    declarerId: d.userId,
    cleared: i.cleared,
  });
  if (bad) fail(409, bad);
  await prisma.govCoiDeclaration.update({
    where: { id },
    data: {
      status: i.cleared ? "cleared" : "managed",
      managementPlan: i.plan.trim() || (i.cleared ? "Reviewed: no action needed." : null),
      reviewedById: actor.id,
      reviewedAt: new Date(),
    },
  });
  await notify(
    [d.userId],
    "Your declaration was reviewed",
    i.cleared ? "No action is needed." : i.plan.trim(),
  );
  await audit(actor, "COI_REVIEW", "GovCoiDeclaration", id, { cleared: i.cleared });
  return { ok: true };
}

/** Members who must leave the room for a meeting because their interest is being managed. */
export async function recusalsFor(meetingId: string) {
  const rows = await prisma.govCoiDeclaration.findMany({
    where: { meetingId, hasInterest: true, status: { in: ["declared", "managed"] } },
  });
  const who = await people(rows.map((r) => r.userId));
  return rows.map((r) => ({
    userId: r.userId,
    name: nameOf(who, r.userId),
    entityName: r.entityName,
    plan: r.managementPlan,
    reviewed: r.status === "managed",
  }));
}
