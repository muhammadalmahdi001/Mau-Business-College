// A33 ATT009 — evidence attachments (written note or link) on a correction request, an excuse or a dispute.
import { prisma } from "./prisma.js";
import { evidenceProblem } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { sessionDay } from "./attendance-rules.js";

export async function addEvidence(
  input: {
    studentId: string;
    courseId: string;
    sessionDate: Date;
    refType: string;
    ref: string;
    description?: string | null;
    correctionRequestId?: string | null;
    excuseRequestId?: string | null;
    disputeId?: string | null;
  },
  actorId: string,
) {
  const targets = [input.correctionRequestId, input.excuseRequestId, input.disputeId].filter(
    Boolean,
  );
  if (targets.length !== 1)
    fail(400, "Attach evidence to exactly one correction, excuse or dispute.");
  const existing = await prisma.attendanceEvidence.count({
    where: {
      OR: [
        { correctionRequestId: input.correctionRequestId ?? "-" },
        { excuseRequestId: input.excuseRequestId ?? "-" },
        { disputeId: input.disputeId ?? "-" },
      ],
    },
  });
  const bad = evidenceProblem(input, existing);
  if (bad) fail(400, bad);
  if (input.correctionRequestId) {
    const r = await prisma.attendanceCorrectionRequest.findUnique({
      where: { id: input.correctionRequestId },
      select: { status: true, studentId: true },
    });
    if (!r) fail(404, "Correction request not found.");
    else if (r.status !== "pending") fail(409, "That request is already decided.");
  }
  if (input.disputeId) {
    const d = await prisma.attendanceDispute.findUnique({
      where: { id: input.disputeId },
      select: { status: true },
    });
    if (!d) fail(404, "Dispute not found.");
    else if (!["open", "under_review"].includes(d!.status))
      fail(409, "That dispute is already decided.");
  }
  const row = await prisma.attendanceEvidence.create({
    data: {
      studentId: input.studentId,
      courseId: input.courseId,
      sessionDate: sessionDay(input.sessionDate),
      refType: input.refType,
      ref: input.ref.trim(),
      description: input.description?.trim() || null,
      correctionRequestId: input.correctionRequestId ?? null,
      excuseRequestId: input.excuseRequestId ?? null,
      disputeId: input.disputeId ?? null,
      addedById: actorId,
    },
  });
  await audit(actorId, "ATTENDANCE_EVIDENCE_ADDED", "AttendanceEvidence", row.id);
  return row;
}
export const listEvidence = (f: {
  correctionRequestId?: string;
  excuseRequestId?: string;
  disputeId?: string;
  studentId?: string;
  courseId?: string;
}) =>
  prisma.attendanceEvidence.findMany({
    where: {
      ...(f.correctionRequestId ? { correctionRequestId: f.correctionRequestId } : {}),
      ...(f.excuseRequestId ? { excuseRequestId: f.excuseRequestId } : {}),
      ...(f.disputeId ? { disputeId: f.disputeId } : {}),
      ...(f.studentId ? { studentId: f.studentId } : {}),
      ...(f.courseId ? { courseId: f.courseId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
