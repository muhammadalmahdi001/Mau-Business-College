// B3 HRM-025 — staff request corrections to their own staff record; HR approves and the profile is updated.
import { prisma } from "./prisma.js";
import { audit, fail, isHr, nameOf, notify, people, type Actor } from "./hr-common.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  CONTRACT_CHOICES,
  CORRECTABLE,
  decisionProblem,
  display,
  fieldInfo,
  sameValue,
  validateProposal,
  type Decision,
} from "./hr-correction-rules.js";

export function options() {
  return { fields: CORRECTABLE, contractTypes: CONTRACT_CHOICES };
}

export async function myRecord(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: actor.id });
  const p = await prisma.staffProfile.findUnique({ where: { userId: actor.id } });
  if (!p) fail(404, "You do not have a staff record yet. Ask HR to create it.");
  return {
    fullName: p.fullName,
    title: p.title,
    department: p.department,
    hireDate: display("hireDate", p.hireDate),
    contractType: p.contractType,
    photoUrl: p.photoUrl,
  };
}

async function shape(
  rows: {
    id: string;
    userId: string;
    field: string;
    oldValue: string | null;
    newValue: string;
    evidenceNote: string;
    evidenceUrl: string | null;
    status: string;
    decidedById: string | null;
    decidedAt: Date | null;
    decisionNote: string | null;
    createdAt: Date;
  }[],
) {
  const who = await people(rows.flatMap((r) => [r.userId, r.decidedById]));
  return rows.map((r) => ({
    id: r.id,
    person: nameOf(who, r.userId, "Staff member"),
    field: fieldInfo(r.field)?.label ?? r.field,
    oldValue: r.oldValue,
    newValue: r.newValue,
    evidenceNote: r.evidenceNote,
    evidenceUrl: r.evidenceUrl,
    status: r.status,
    decidedBy: nameOf(who, r.decidedById),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
    at: r.createdAt.toISOString(),
  }));
}

export async function mine(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: actor.id });
  return shape(
    await prisma.hrCorrectionRequest.findMany({
      where: { userId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  );
}

export async function request(
  actor: Actor,
  input: { field: string; newValue: string; evidenceNote: string; evidenceUrl?: string | null },
) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: actor.id });
  const problem = validateProposal(
    input.field,
    input.newValue,
    input.evidenceNote,
    input.evidenceUrl,
  );
  if (problem) fail(400, problem);
  const profile = await prisma.staffProfile.findUnique({ where: { userId: actor.id } });
  if (!profile) fail(404, "You do not have a staff record yet. Ask HR to create it.");
  const current = display(
    input.field,
    (profile as Record<string, unknown>)[input.field] as string | Date | null,
  );
  if (sameValue(current, input.newValue)) fail(409, "That is already what your record says.");
  const open = await prisma.hrCorrectionRequest.findFirst({
    where: { userId: actor.id, field: input.field, status: "pending" },
  });
  if (open)
    fail(
      409,
      "You already have a pending request for this detail. Withdraw it first if you want to change it.",
    );
  const row = await prisma.hrCorrectionRequest.create({
    data: {
      userId: actor.id,
      field: input.field,
      oldValue: current || null,
      newValue: input.newValue.trim(),
      evidenceNote: input.evidenceNote.trim(),
      evidenceUrl: input.evidenceUrl?.trim() || null,
    },
  });
  await audit(actor, "CORRECTION_REQUESTED", "HrCorrectionRequest", row.id, { field: input.field });
  const hr = await prisma.user.findMany({
    where: { role: "HR_OFFICER", isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    hr.map((u) => u.id),
    "Record correction to review",
    `${fieldInfo(input.field)?.label} correction waiting for HR.`,
  );
  return { id: row.id };
}

export async function withdraw(actor: Actor, id: string) {
  const row = await prisma.hrCorrectionRequest.findUnique({ where: { id } });
  if (!row || row.userId !== actor.id) fail(404, "Request not found.");
  if (row.status !== "pending") fail(409, "Only a pending request can be withdrawn.");
  await prisma.hrCorrectionRequest.update({ where: { id }, data: { status: "withdrawn" } });
  await audit(actor, "CORRECTION_WITHDRAWN", "HrCorrectionRequest", id);
  return { ok: true };
}

export async function queue(actor: Actor, status = "pending") {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  if (!isHr(actor.role)) fail(403, "Only HR can review corrections.");
  return shape(
    await prisma.hrCorrectionRequest.findMany({
      where: status === "all" ? {} : { status },
      orderBy: { createdAt: status === "pending" ? "asc" : "desc" },
      take: 200,
    }),
  );
}

export async function decide(actor: Actor, id: string, decision: Decision, note: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  if (!isHr(actor.role)) fail(403, "Only HR can review corrections.");
  const row = await prisma.hrCorrectionRequest.findUnique({ where: { id } });
  if (!row) fail(404, "Request not found.");
  const problem = decisionProblem(row.status, decision, note, row.userId === actor.id);
  if (problem) fail(row.status !== "pending" ? 409 : 400, problem);
  await prisma.$transaction(async (tx) => {
    if (decision === "approve") {
      const data: Record<string, unknown> = {
        [row.field]: row.field === "hireDate" ? new Date(row.newValue) : row.newValue,
      };
      await tx.staffProfile.update({ where: { userId: row.userId }, data });
    }
    await tx.hrCorrectionRequest.update({
      where: { id },
      data: {
        status: decision === "approve" ? "approved" : "rejected",
        decidedById: actor.id,
        decidedAt: new Date(),
        decisionNote: note.trim() || null,
        appliedAt: decision === "approve" ? new Date() : null,
      },
    });
  });
  await audit(
    actor,
    decision === "approve" ? "CORRECTION_APPROVED" : "CORRECTION_REJECTED",
    "HrCorrectionRequest",
    id,
    { field: row.field, subject: row.userId },
  );
  await notify(
    [row.userId],
    decision === "approve" ? "Your record was corrected" : "Your correction was not accepted",
    note.trim() ||
      `${fieldInfo(row.field)?.label} correction ${decision === "approve" ? "applied" : "rejected"}.`,
  );
  return { ok: true };
}
