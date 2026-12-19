// A32 CER020 — the evidence behind a badge award (assessment result, attendance record, observation, external proof), kept with who recorded it.
import { prisma } from "./prisma.js";
import { evidenceProblem } from "./certificate-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function recordEvidence(
  input: {
    studentId: string;
    badgeId: string;
    evidenceType: string;
    reference: string;
    note?: string | null;
  },
  actorId: string,
) {
  const bad = evidenceProblem(input);
  if (bad) fail(400, bad);
  const held = await prisma.studentBadge.findUnique({
    where: { studentId_badgeId: { studentId: input.studentId, badgeId: input.badgeId } },
    select: { id: true },
  });
  if (!held)
    fail(
      409,
      "The student has not been awarded this badge, so there is nothing to attach evidence to.",
    );
  const row = await prisma.badgeEvidence.create({
    data: {
      ...input,
      reference: input.reference.trim(),
      note: input.note?.trim() || null,
      recordedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "BADGE_EVIDENCE_RECORDED",
      entityType: "Badge",
      entityId: input.badgeId,
      metadata: { studentId: input.studentId, evidenceType: input.evidenceType },
    },
  });
  return row;
}
export async function evidenceFor(studentId: string, badgeId?: string) {
  return prisma.badgeEvidence.findMany({
    where: { studentId, ...(badgeId ? { badgeId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function myEvidence(userId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  return st ? evidenceFor(st.id) : [];
}
