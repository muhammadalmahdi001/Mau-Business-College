// A35 EXT018 — confidentiality acknowledgement: the terms are versioned. Acceptance records the version and time; when the college changes the terms (CONFIDENTIALITY_VERSION), every examiner must accept again before the gate lets them in. The office can see who has accepted which version and who is behind.
import { prisma } from "./prisma.js";
import { ackCurrent, CONFIDENTIALITY_VERSION } from "./a35-ext-rules.js";
import { CONFIDENTIALITY_TERMS, mayReadModeration } from "./examiner-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const currentTerms = () => ({
  version: CONFIDENTIALITY_VERSION,
  terms: [...CONFIDENTIALITY_TERMS],
});
export async function acknowledge(
  actor: Actor,
  assignmentId: string,
  version: string,
  accepted: boolean,
) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only the examiner accepts the terms.");
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.examinerUserId !== actor.id) return fail(404, "Appointment not found.");
  if (!["active", "invited"].includes(a.status)) fail(409, `This appointment is ${a.status}.`);
  if (accepted !== true) fail(400, "You need to accept the terms to open papers.");
  if (version !== CONFIDENTIALITY_VERSION)
    fail(409, "The terms have changed. Reload and read the current version.");
  const now = new Date();
  await prisma.examinerAssignment.update({
    where: { id: a.id },
    data: { confidentialityAcceptedAt: now },
  });
  await prisma.examinerAppointmentMeta.upsert({
    where: { assignmentId },
    create: { assignmentId, lastAckVersion: version },
    update: { lastAckVersion: version },
  });
  await audit(actor.id, "EXAMINER_CONFIDENTIALITY_ACCEPTED", "ExaminerAssignment", assignmentId, {
    version,
  });
  return { assignmentId, version, acceptedAt: now };
}
export async function myAckStatus(actor: Actor) {
  const rows = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: actor.id, status: { in: ["active", "invited"] } },
    select: { id: true, confidentialityAcceptedAt: true },
  });
  const metas = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: rows.map((r) => r.id) } },
  });
  const m = new Map(metas.map((x) => [x.assignmentId, x]));
  return {
    current: CONFIDENTIALITY_VERSION,
    appointments: rows.map((r) => {
      const v =
        m.get(r.id)?.lastAckVersion ??
        (r.confidentialityAcceptedAt ? CONFIDENTIALITY_VERSION : null);
      return {
        assignmentId: r.id,
        acceptedVersion: v,
        upToDate: ackCurrent(r.confidentialityAcceptedAt, v),
      };
    }),
  };
}
export async function whoIsBehind(actor: Actor) {
  if (!mayReadModeration(actor.role)) fail(403, "You can't see this.");
  const rows = await prisma.examinerAssignment.findMany({
    where: { status: "active" },
    select: { id: true, examinerUserId: true, confidentialityAcceptedAt: true },
    take: 500,
  });
  const metas = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: rows.map((r) => r.id) } },
  });
  const m = new Map(metas.map((x) => [x.assignmentId, x]));
  return rows
    .map((r) => ({
      ...r,
      acceptedVersion:
        m.get(r.id)?.lastAckVersion ??
        (r.confidentialityAcceptedAt ? CONFIDENTIALITY_VERSION : null),
    }))
    .filter((r) => !ackCurrent(r.confidentialityAcceptedAt, r.acceptedVersion));
}
