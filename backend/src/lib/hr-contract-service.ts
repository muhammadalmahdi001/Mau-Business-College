// B2 HRM-005 (contracts) and HRM-019 (renewals).
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { assertCapability } from "./capability-matrix-service.js";
import { audit, dayStart, fail, notify, people, nameOf, type Actor } from "./hr-common.js";
import {
  contractProblem,
  contractState,
  renewalDecisionProblem,
  renewalProblem,
} from "./hr-personnel-rules.js";

export async function contractsOf(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_contract", { subjectUserId: userId });
  const rows = await prisma.hrContract.findMany({
    where: { userId },
    orderBy: { startDate: "desc" },
  });
  const now = new Date();
  return rows.map((c) => ({
    id: c.id,
    type: c.contractType,
    startDate: c.startDate,
    endDate: c.endDate,
    noticeDays: c.noticeDays,
    terms: c.terms,
    status: c.status,
    endedReason: c.endedReason,
    ...contractState(c, now),
  }));
}

export async function createContract(
  actor: Actor,
  userId: string,
  i: {
    contractType: string;
    startDate: string;
    endDate?: string | null;
    noticeDays: number;
    terms?: string;
  },
) {
  await assertBusinessRecordAccess(actor, "hr_contract", { write: true });
  const start = dayStart(new Date(i.startDate));
  const end = i.endDate ? dayStart(new Date(i.endDate)) : null;
  const hasActive = (await prisma.hrContract.count({ where: { userId, status: "active" } })) > 0;
  const bad = contractProblem({
    type: i.contractType,
    start,
    end,
    noticeDays: i.noticeDays,
    hasActive,
  });
  if (bad) fail(409, bad);
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    fail(404, "Staff member not found.");
  const c = await prisma.hrContract.create({
    data: {
      userId,
      contractType: i.contractType,
      startDate: start,
      endDate: end,
      noticeDays: i.noticeDays,
      terms: i.terms?.trim() || null,
      createdById: actor.id,
    },
  });
  await prisma.staffProfile.updateMany({
    where: { userId },
    data: { contractType: i.contractType },
  });
  await audit(actor, "CONTRACT_CREATE", "HrContract", c.id, { userId, type: i.contractType });
  return c;
}

export async function endContract(actor: Actor, id: string, reason: string) {
  await assertBusinessRecordAccess(actor, "hr_contract", { write: true });
  const c = await prisma.hrContract.findUnique({ where: { id } });
  if (!c) fail(404, "Contract not found.");
  if (c.status !== "active") fail(409, `This contract is already ${c.status}.`);
  if (reason.trim().length < 5) fail(400, "Give a reason for ending the contract.");
  await prisma.hrContract.update({
    where: { id },
    data: { status: "terminated", endedReason: reason.trim() },
  });
  await audit(actor, "CONTRACT_END", "HrContract", id, { reason });
  return { ok: true };
}

export async function expiryBoard(actor: Actor, now = new Date()) {
  await assertBusinessRecordAccess(actor, "hr_contract");
  const rows = await prisma.hrContract.findMany({
    where: { status: "active", endDate: { not: null } },
    orderBy: { endDate: "asc" },
    take: 300,
  });
  const renewals = await prisma.hrRenewal.findMany({
    where: { contractId: { in: rows.map((r) => r.id) }, status: "proposed" },
    select: { contractId: true },
  });
  const open = new Set(renewals.map((r) => r.contractId));
  const who = await people(rows.map((r) => r.userId));
  return rows
    .map((c) => ({
      id: c.id,
      userId: c.userId,
      who: nameOf(who, c.userId),
      type: c.contractType,
      endDate: c.endDate,
      renewalOpen: open.has(c.id),
      ...contractState(c, now),
    }))
    .filter((c) => c.state !== "active");
}

export async function proposeRenewal(
  actor: Actor,
  contractId: string,
  i: { proposedEndDate: string; proposedType?: string; recommendation: string },
) {
  await assertBusinessRecordAccess(actor, "hr_contract", { write: true });
  const c = await prisma.hrContract.findUnique({ where: { id: contractId } });
  if (!c) fail(404, "Contract not found.");
  const bad = renewalProblem({
    contractStatus: c.status,
    endDate: c.endDate,
    proposedEnd: new Date(i.proposedEndDate),
    recommendation: i.recommendation,
    openRenewal: (await prisma.hrRenewal.count({ where: { contractId, status: "proposed" } })) > 0,
    now: new Date(),
    contractType: c.contractType,
  });
  if (bad) fail(409, bad);
  const r = await prisma.hrRenewal.create({
    data: {
      contractId,
      proposedEndDate: new Date(i.proposedEndDate),
      proposedType: i.proposedType ?? null,
      recommendation: i.recommendation.trim(),
      proposedById: actor.id,
    },
  });
  const approvers = await prisma.user.findMany({
    where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] }, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    approvers.map((a) => a.id),
    "A contract renewal needs your decision",
    "Open the renewals desk to approve or decline it.",
  );
  await audit(actor, "RENEWAL_PROPOSE", "HrRenewal", r.id, { contractId });
  return r;
}

export async function renewals(actor: Actor, status = "proposed") {
  await assertBusinessRecordAccess(actor, "hr_contract");
  const rows = await prisma.hrRenewal.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const contracts = await prisma.hrContract.findMany({
    where: { id: { in: rows.map((r) => r.contractId) } },
  });
  const cm = new Map(contracts.map((c) => [c.id, c]));
  const who = await people([
    ...contracts.map((c) => c.userId),
    ...rows.flatMap((r) => [r.proposedById, r.decidedById]),
  ]);
  return rows.map((r) => {
    const c = cm.get(r.contractId);
    return {
      id: r.id,
      who: c ? nameOf(who, c.userId) : "",
      currentType: c?.contractType,
      currentEnd: c?.endDate ?? null,
      proposedEndDate: r.proposedEndDate,
      proposedType: r.proposedType,
      recommendation: r.recommendation,
      proposedBy: nameOf(who, r.proposedById),
      status: r.status,
      decidedBy: nameOf(who, r.decidedById),
      decisionNote: r.decisionNote,
    };
  });
}

export async function decideRenewal(actor: Actor, id: string, approve: boolean, note?: string) {
  await assertCapability(actor, "hr.renewal.approve");
  await assertBusinessRecordAccess(actor, "hr_contract", { write: true });
  const r = await prisma.hrRenewal.findUnique({ where: { id } });
  if (!r) fail(404, "Renewal not found.");
  const bad = renewalDecisionProblem({
    status: r.status,
    approve,
    note,
    deciderId: actor.id,
    proposerId: r.proposedById,
  });
  if (bad) fail(409, bad);
  const c = await prisma.hrContract.findUnique({ where: { id: r.contractId } });
  if (!c || c.status !== "active") fail(409, "The contract is no longer active.");
  let newId: string | null = null;
  if (approve) {
    await prisma.hrContract.update({ where: { id: c.id }, data: { status: "renewed" } });
    const n = await prisma.hrContract.create({
      data: {
        userId: c.userId,
        contractType: r.proposedType ?? c.contractType,
        startDate: c.endDate ? new Date(c.endDate.getTime() + 86_400_000) : dayStart(new Date()),
        endDate: r.proposedType === "permanent" ? null : r.proposedEndDate,
        noticeDays: c.noticeDays,
        terms: c.terms,
        supersedesId: c.id,
        createdById: actor.id,
      },
    });
    newId = n.id;
  }
  await prisma.hrRenewal.update({
    where: { id },
    data: {
      status: approve ? "completed" : "declined",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note?.trim() || null,
      newContractId: newId,
    },
  });
  await notify(
    [c.userId, r.proposedById],
    approve ? "Contract renewed" : "Contract renewal declined",
    approve ? `New end date ${r.proposedEndDate.toDateString()}.` : note!.trim(),
  );
  await audit(actor, approve ? "RENEWAL_APPROVE" : "RENEWAL_DECLINE", "HrRenewal", id, {
    contractId: c.id,
  });
  return { ok: true, newContractId: newId };
}

/** Job: mark active fixed-term contracts past their end date as expired. */
export async function expireContracts(now = new Date()) {
  const res = await prisma.hrContract.updateMany({
    where: { status: "active", endDate: { lt: now } },
    data: { status: "expired" },
  });
  return res.count;
}
