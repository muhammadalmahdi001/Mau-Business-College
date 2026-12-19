// B2 APP-011 — an applicant asks to fix a detail; admissions approves and the change is applied with an audit trail.
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  logEvent,
  messageApplicant,
  fail,
  audit,
  isClosed,
  staffNames,
  type Actor,
} from "./adm-common.js";
import { CORRECTABLE, normaliseValue, requestProblem } from "./applicant-correction-rules.js";

export async function requestCorrection(
  userId: string,
  applicationId: string,
  input: { field: string; newValue: string; reason: string },
) {
  const app = await ownedApplication(userId, applicationId);
  const old = (app as unknown as Record<string, unknown>)[input.field];
  const pending = await prisma.admCorrectionRequest.count({
    where: { applicationId, field: input.field, status: "pending" },
  });
  const bad = requestProblem({
    applicationStatus: app.status,
    closed: !!(await isClosed(applicationId)),
    field: input.field,
    newValue: input.newValue,
    reason: input.reason,
    oldValue: old == null ? null : String(old),
    pendingForField: pending > 0,
  });
  if (bad) fail(400, bad);
  const row = await prisma.admCorrectionRequest.create({
    data: {
      applicationId,
      field: input.field,
      oldValue: old == null ? null : String(old),
      newValue: normaliseValue(input.field, input.newValue),
      reason: input.reason.trim(),
      requestedById: userId,
    },
  });
  await logEvent(applicationId, "correction_requested", "You asked for a correction", {
    detail: CORRECTABLE[input.field]?.label,
  });
  return row;
}

export async function myCorrections(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const rows = await prisma.admCorrectionRequest.findMany({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
  });
  return {
    fields: Object.entries(CORRECTABLE).map(([id, f]) => ({
      id,
      label: f.label,
      current: String((app as unknown as Record<string, unknown>)[id] ?? ""),
    })),
    requests: rows.map((r) => ({
      id: r.id,
      field: r.field,
      label: CORRECTABLE[r.field]?.label ?? r.field,
      oldValue: r.oldValue,
      newValue: r.newValue,
      reason: r.reason,
      status: r.status,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
    })),
  };
}

export async function withdrawCorrection(userId: string, id: string) {
  const r = await prisma.admCorrectionRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  await ownedApplication(userId, r.applicationId);
  if (r.status !== "pending") fail(409, "Only a pending request can be withdrawn.");
  await prisma.admCorrectionRequest.update({
    where: { id },
    data: { status: "withdrawn", decidedAt: new Date() },
  });
  return { ok: true };
}

export async function correctionQueue() {
  const rows = await prisma.admCorrectionRequest.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const apps = await prisma.application.findMany({
    where: { id: { in: rows.map((r) => r.applicationId) } },
    select: { id: true, refNumber: true, fullName: true },
  });
  const by = new Map(apps.map((a) => [a.id, a]));
  return rows.map((r) => ({
    id: r.id,
    applicationId: r.applicationId,
    refNumber: by.get(r.applicationId)?.refNumber ?? "",
    applicant: by.get(r.applicationId)?.fullName ?? "",
    field: r.field,
    label: CORRECTABLE[r.field]?.label ?? r.field,
    oldValue: r.oldValue,
    newValue: r.newValue,
    reason: r.reason,
    createdAt: r.createdAt,
  }));
}

export async function decideCorrection(actor: Actor, id: string, approve: boolean, note?: string) {
  const r = await prisma.admCorrectionRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  if (r.status !== "pending") fail(409, "This request has already been decided.");
  if (!approve && (note ?? "").trim().length < 5)
    fail(400, "Tell the applicant why it was not approved.");
  const app = await staffApplication(r.applicationId);
  if (approve) {
    if (!CORRECTABLE[r.field]) fail(400, "That field cannot be changed here.");
    await prisma.application.update({ where: { id: app.id }, data: { [r.field]: r.newValue } });
  }
  await prisma.admCorrectionRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note?.trim() ?? null,
    },
  });
  await logEvent(
    app.id,
    approve ? "correction_approved" : "correction_rejected",
    approve ? "Your correction was applied" : "Your correction was not approved",
    { detail: CORRECTABLE[r.field]?.label, actor },
  );
  await messageApplicant(
    app,
    "status_updates",
    approve ? "Correction applied" : "Correction not approved",
    approve
      ? `Your ${CORRECTABLE[r.field]?.label.toLowerCase()} is now ${r.newValue}.`
      : note!.trim(),
    { templateKey: "correction", sentById: actor.id },
  );
  await audit(actor, approve ? "CORRECTION_APPROVE" : "CORRECTION_REJECT", app.id, {
    field: r.field,
    from: r.oldValue,
    to: r.newValue,
  });
  return { ok: true };
}
