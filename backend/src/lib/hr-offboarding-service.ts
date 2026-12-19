// B2 HRM-020 (offboarding) and HRM-022 (asset return).
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, dayStart, fail, notify, people, nameOf, type Actor } from "./hr-common.js";
import {
  assetAssignProblem,
  assetReturnProblem,
  canComplete,
  completionBlockers,
  offboardingStartProblem,
} from "./hr-exit-rules.js";

export async function assignAsset(
  actor: Actor,
  userId: string,
  i: { assetName: string; assetTag: string; note?: string },
) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const inUse =
    (await prisma.hrAssetAssignment.count({
      where: { assetTag: i.assetTag.trim(), returnedAt: null },
    })) > 0;
  const bad = assetAssignProblem({ name: i.assetName, tag: i.assetTag, tagInUse: inUse });
  if (bad) fail(409, bad);
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    fail(404, "Staff member not found.");
  const a = await prisma.hrAssetAssignment.create({
    data: {
      userId,
      assetName: i.assetName.trim(),
      assetTag: i.assetTag.trim(),
      note: i.note?.trim() || null,
      assignedById: actor.id,
    },
  });
  await audit(actor, "ASSET_ASSIGN", "HrAssetAssignment", a.id, { userId, tag: a.assetTag });
  return a;
}

export async function assetsOf(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: userId });
  const rows = await prisma.hrAssetAssignment.findMany({
    where: { userId },
    orderBy: { assignedAt: "desc" },
  });
  return rows.map((a) => ({
    id: a.id,
    name: a.assetName,
    tag: a.assetTag,
    assignedAt: a.assignedAt,
    returnedAt: a.returnedAt,
    condition: a.returnCondition,
    note: a.note,
  }));
}

export async function returnAsset(
  actor: Actor,
  id: string,
  i: { condition: string; note?: string },
) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const a = await prisma.hrAssetAssignment.findUnique({ where: { id } });
  if (!a) fail(404, "Asset assignment not found.");
  const bad = assetReturnProblem({
    condition: i.condition,
    note: i.note,
    alreadyReturned: !!a.returnedAt,
  });
  if (bad) fail(409, bad);
  await prisma.hrAssetAssignment.update({
    where: { id },
    data: {
      returnedAt: new Date(),
      returnCondition: i.condition,
      receivedById: actor.id,
      note: i.note?.trim() || a.note,
    },
  });
  await audit(actor, "ASSET_RETURN", "HrAssetAssignment", id, { condition: i.condition });
  return { ok: true };
}

export async function outstandingAssets(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrAssetAssignment.findMany({
    where: { returnedAt: null },
    orderBy: { assignedAt: "asc" },
    take: 300,
  });
  const off = await prisma.hrOffboarding.findMany({
    where: { userId: { in: rows.map((r) => r.userId) }, status: "open" },
  });
  const leaving = new Map(off.map((o) => [o.userId, o.lastDay]));
  const who = await people(rows.map((r) => r.userId));
  return rows
    .map((a) => ({
      id: a.id,
      who: nameOf(who, a.userId),
      name: a.assetName,
      tag: a.assetTag,
      assignedAt: a.assignedAt,
      leavingOn: leaving.get(a.userId) ?? null,
    }))
    .sort((a, b) => (b.leavingOn ? 1 : 0) - (a.leavingOn ? 1 : 0));
}

async function blockersFor(userId: string, reason: string, exitDone: boolean) {
  const [assets, contract] = await Promise.all([
    prisma.hrAssetAssignment.findMany({ where: { userId, returnedAt: null } }),
    prisma.hrContract.count({ where: { userId, status: "active" } }),
  ]);
  return {
    assets,
    blockers: completionBlockers({
      unreturnedAssets: assets.length,
      lostAssets: 0,
      activeContract: contract > 0,
      exitInterviewDone: exitDone,
      reason,
    }),
  };
}

export async function start(actor: Actor, userId: string, i: { lastDay: string; reason: string }) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const bad = offboardingStartProblem({
    reason: i.reason,
    lastDay: new Date(i.lastDay),
    now: new Date(),
    alreadyOpen: !!(await prisma.hrOffboarding.findUnique({ where: { userId } })),
    actorId: actor.id,
    subjectId: userId,
  });
  if (bad) fail(409, bad);
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    fail(404, "Staff member not found.");
  const o = await prisma.hrOffboarding.create({
    data: {
      userId,
      lastDay: dayStart(new Date(i.lastDay)),
      reason: i.reason,
      startedById: actor.id,
    },
  });
  await notify(
    [userId],
    "Your exit process has started",
    `Your last working day is ${o.lastDay.toDateString()}. Please return any college assets before then.`,
  );
  await audit(actor, "OFFBOARD_START", "HrOffboarding", o.id, { userId, reason: i.reason });
  return o;
}

export async function board(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: userId });
  const o = await prisma.hrOffboarding.findUnique({ where: { userId } });
  if (!o) return null;
  const { assets, blockers } = await blockersFor(userId, o.reason, !!o.exitInterviewAt);
  return {
    id: o.id,
    status: o.status,
    lastDay: o.lastDay,
    reason: o.reason,
    exitInterview: o.exitInterview,
    exitInterviewAt: o.exitInterviewAt,
    blockers,
    canComplete: canComplete(blockers),
    openAssets: assets.map((a) => ({ id: a.id, name: a.assetName, tag: a.assetTag })),
  };
}

export async function recordExitInterview(actor: Actor, userId: string, notes: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const o = await prisma.hrOffboarding.findUnique({ where: { userId } });
  if (!o || o.status !== "open") fail(409, "There is no open offboarding for this person.");
  if (notes.trim().length < 20)
    fail(400, "Record the main points of the exit interview (at least 20 characters).");
  await prisma.hrOffboarding.update({
    where: { userId },
    data: { exitInterview: notes.trim(), exitInterviewAt: new Date() },
  });
  return { ok: true };
}

export async function complete(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const o = await prisma.hrOffboarding.findUnique({ where: { userId } });
  if (!o || o.status !== "open") fail(409, "There is no open offboarding for this person.");
  const { blockers } = await blockersFor(userId, o.reason, !!o.exitInterviewAt);
  if (!canComplete(blockers)) fail(409, blockers.map((b) => b.text).join(" "));
  await prisma.hrOffboarding.update({
    where: { userId },
    data: { status: "completed", completedAt: new Date(), completedById: actor.id },
  });
  await prisma.hrDepartmentAssignment.updateMany({
    where: { userId, endDate: null },
    data: { endDate: o.lastDay, reason: "Left the college" },
  });
  await audit(actor, "OFFBOARD_COMPLETE", "HrOffboarding", o.id, { userId });
  return { ok: true, note: "Account access is closed from the existing IAM offboarding screen." };
}

export async function openOffboardings(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrOffboarding.findMany({
    where: { status: "open" },
    orderBy: { lastDay: "asc" },
  });
  const who = await people(rows.map((r) => r.userId));
  const out = [];
  for (const o of rows) {
    const { blockers } = await blockersFor(o.userId, o.reason, !!o.exitInterviewAt);
    out.push({
      userId: o.userId,
      who: nameOf(who, o.userId),
      lastDay: o.lastDay,
      reason: o.reason,
      blockers: blockers.map((b) => b.text),
      canComplete: canComplete(blockers),
    });
  }
  return out;
}
