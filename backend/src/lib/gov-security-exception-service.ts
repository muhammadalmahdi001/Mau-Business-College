// B2 ROOT-017 — security exceptions: request, approve with expiry, revoke, review.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { assertCapability } from "./capability-matrix-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import {
  approveProblem,
  caseNumber,
  rejectProblem,
  requestProblem,
  state,
  MAX_DAYS,
} from "./gov-security-exception-rules.js";

export async function request(
  actor: Actor,
  i: {
    title: string;
    controlAffected: string;
    riskLevel: string;
    justification: string;
    compensatingControls: string;
  },
) {
  await assertBusinessRecordAccess(actor, "security_exceptions", { write: true });
  const bad = requestProblem({
    title: i.title,
    control: i.controlAffected,
    risk: i.riskLevel,
    justification: i.justification,
    compensating: i.compensatingControls,
  });
  if (bad) fail(400, bad);
  const year = new Date().getUTCFullYear();
  const seq =
    (await prisma.govSecurityException.count({
      where: { caseNumber: { startsWith: `SEX-${year}-` } },
    })) + 1;
  const e = await prisma.govSecurityException.create({
    data: {
      caseNumber: caseNumber(year, seq),
      title: i.title.trim(),
      controlAffected: i.controlAffected.trim(),
      riskLevel: i.riskLevel,
      justification: i.justification.trim(),
      compensatingControls: i.compensatingControls.trim(),
      requestedById: actor.id,
    },
  });
  const approvers = await prisma.user.findMany({
    where: { role: "PRINCIPAL", isActive: true },
    select: { id: true },
    take: 5,
  });
  await notify(
    approvers.map((a) => a.id),
    `Security exception ${e.caseNumber} needs a decision`,
    e.title,
  );
  await audit(actor, "SEX_REQUEST", "GovSecurityException", e.id, { risk: i.riskLevel });
  return e;
}

export async function list(actor: Actor, status?: string, now = new Date()) {
  await assertBusinessRecordAccess(actor, "security_exceptions");
  const rows = await prisma.govSecurityException.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.requestedById, r.decidedById]));
  return rows.map((e) => ({
    id: e.id,
    caseNumber: e.caseNumber,
    title: e.title,
    controlAffected: e.controlAffected,
    riskLevel: e.riskLevel,
    maxDays: MAX_DAYS[e.riskLevel],
    justification: e.justification,
    compensatingControls: e.compensatingControls,
    status: e.status,
    requestedBy: nameOf(who, e.requestedById),
    decidedBy: nameOf(who, e.decidedById),
    decisionNote: e.decisionNote,
    expiresAt: e.expiresAt,
    ...state(e, now),
  }));
}

export async function approve(actor: Actor, id: string, i: { expiresAt: string; note: string }) {
  await assertBusinessRecordAccess(actor, "security_exceptions", { write: true });
  await assertCapability(actor, "security.exception.approve");
  const e = await prisma.govSecurityException.findUnique({ where: { id } });
  if (!e) fail(404, "Exception not found.");
  const expires = new Date(i.expiresAt);
  const bad = approveProblem({
    status: e.status,
    approverId: actor.id,
    requesterId: e.requestedById,
    risk: e.riskLevel,
    expiresAt: expires,
    now: new Date(),
    note: i.note,
  });
  if (bad) fail(409, bad);
  await prisma.govSecurityException.update({
    where: { id },
    data: {
      status: "approved",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: i.note.trim(),
      expiresAt: expires,
    },
  });
  await notify(
    [e.requestedById],
    `Exception ${e.caseNumber} approved`,
    `It expires on ${expires.toDateString()}. Plan to close the gap before then.`,
  );
  await audit(actor, "SEX_APPROVE", "GovSecurityException", id, {
    expiresAt: expires.toISOString(),
  });
  return { ok: true };
}

export async function reject(actor: Actor, id: string, note: string) {
  await assertBusinessRecordAccess(actor, "security_exceptions", { write: true });
  await assertCapability(actor, "security.exception.approve");
  const e = await prisma.govSecurityException.findUnique({ where: { id } });
  if (!e) fail(404, "Exception not found.");
  const bad = rejectProblem(e.status, note);
  if (bad) fail(409, bad);
  if (e.requestedById === actor.id) fail(409, "You cannot decide your own exception.");
  await prisma.govSecurityException.update({
    where: { id },
    data: {
      status: "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note.trim(),
    },
  });
  await notify([e.requestedById], `Exception ${e.caseNumber} rejected`, note.trim());
  await audit(actor, "SEX_REJECT", "GovSecurityException", id, {});
  return { ok: true };
}

export async function revoke(actor: Actor, id: string, reason: string) {
  await assertBusinessRecordAccess(actor, "security_exceptions", { write: true });
  const e = await prisma.govSecurityException.findUnique({ where: { id } });
  if (!e || e.status !== "approved") fail(409, "Only an approved exception can be revoked.");
  if (reason.trim().length < 10) fail(400, "Give a reason (at least 10 characters).");
  await prisma.govSecurityException.update({
    where: { id },
    data: {
      status: "revoked",
      decisionNote: `${e.decisionNote ?? ""}\nRevoked: ${reason.trim()}`.trim(),
    },
  });
  await audit(actor, "SEX_REVOKE", "GovSecurityException", id, { reason });
  return { ok: true };
}

export async function close(actor: Actor, id: string) {
  await assertBusinessRecordAccess(actor, "security_exceptions", { write: true });
  const e = await prisma.govSecurityException.findUnique({ where: { id } });
  if (!e || !["approved", "expired"].includes(e.status))
    fail(409, "Only an approved or expired exception can be closed.");
  await prisma.govSecurityException.update({
    where: { id },
    data: { status: "closed", reviewedAt: new Date() },
  });
  await audit(actor, "SEX_CLOSE", "GovSecurityException", id, {});
  return { ok: true };
}

/** Job: mark approved exceptions past expiry as expired and tell the requester. */
export async function expireDue(now = new Date()) {
  const due = await prisma.govSecurityException.findMany({
    where: { status: "approved", expiresAt: { lt: now } },
  });
  for (const e of due) {
    await prisma.govSecurityException.update({ where: { id: e.id }, data: { status: "expired" } });
    await notify(
      [e.requestedById],
      `Exception ${e.caseNumber} has expired`,
      "The control must be back in force. Close the exception or request a new one.",
    );
  }
  return due.length;
}
