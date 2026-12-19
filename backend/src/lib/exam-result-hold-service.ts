// A32 EXM032 — withhold a student's result (fees, integrity case, documents) with a reason the student can be shown; lifting needs a note.
import { prisma } from "./prisma.js";
import { isWithheld, withheldMessage, withholdProblem } from "./exam-ops-rules.js";
import { heldByCase } from "./grade-integrity-link-service.js"; // A32 GRD036

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function withholdResult(
  input: { assessmentId: string; studentUserId: string; reasonCode: string; note?: string | null },
  actorId: string,
) {
  const bad = withholdProblem(input);
  if (bad) fail(400, bad);
  if (
    await prisma.examResultHold.findFirst({
      where: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
        status: "active",
      },
      select: { id: true },
    })
  )
    fail(409, "This result is already withheld.");
  const row = await prisma.examResultHold.create({
    data: { ...input, note: input.note?.trim() || null, placedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_RESULT_WITHHELD",
      entityType: "ExamResultHold",
      entityId: row.id,
      metadata: { reasonCode: input.reasonCode },
    },
  });
  return row;
}
export async function releaseResult(holdId: string, note: string, actorId: string) {
  const h = await prisma.examResultHold.findUnique({ where: { id: holdId } });
  if (!h || h.status !== "active") return fail(404, "Active hold not found.");
  if (!(note ?? "").trim()) return fail(400, "Say why the result is being released.");
  const row = await prisma.examResultHold.update({
    where: { id: holdId },
    data: { status: "lifted", liftedById: actorId, liftNote: note.trim(), liftedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_RESULT_RELEASED",
      entityType: "ExamResultHold",
      entityId: holdId,
    },
  });
  return row;
}
/** For the student-facing results slip. */
export async function withheldFor(
  assessmentId: string,
  studentUserId: string,
): Promise<{ withheld: boolean; message: string | null }> {
  const holds = await prisma.examResultHold.findMany({
    where: { assessmentId, studentUserId, status: "active" },
    select: { status: true, reasonCode: true },
    take: 5,
  });
  const r = isWithheld(holds);
  if (!r.withheld && (await heldByCase(assessmentId, studentUserId)))
    return { withheld: true, message: withheldMessage("integrity_case") }; // A32 GRD036
  return { withheld: r.withheld, message: r.reasonCode ? withheldMessage(r.reasonCode) : null };
}
export async function listHolds(status?: string) {
  return prisma.examResultHold.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
