// A32 ENR025 — enrolment exceptions (waivers, overrides, duplicate fixes): raised with a reason, resolved by a different person.
import { prisma } from "./prisma.js";
import { exceptionProblem, resolutionProblem } from "./enrolment-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function raiseException(
  input: { studentId: string; unitId: string; kind: string; reason: string },
  actorId: string,
) {
  const bad = exceptionProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.student.findUnique({ where: { id: input.studentId }, select: { id: true } })))
    fail(404, "Student not found.");
  if (!(await prisma.unit.findUnique({ where: { id: input.unitId }, select: { id: true } })))
    fail(404, "Unit not found.");
  const row = await prisma.enrolmentException.create({
    data: {
      studentId: input.studentId,
      unitId: input.unitId,
      kind: input.kind,
      reason: input.reason.trim(),
      raisedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_EXCEPTION_RAISED",
      entityType: "EnrolmentException",
      entityId: row.id,
      metadata: { kind: input.kind },
    },
  });
  return row;
}
export async function resolveException(id: string, note: string, actorId: string) {
  const e = await prisma.enrolmentException.findUnique({ where: { id } });
  if (!e) return fail(404, "Exception not found.");
  const bad = resolutionProblem(e.status, e.raisedById, actorId, note);
  if (bad) fail(409, bad);
  const row = await prisma.enrolmentException.update({
    where: { id },
    data: {
      status: "resolved",
      resolvedById: actorId,
      resolutionNote: note.trim(),
      resolvedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_EXCEPTION_RESOLVED",
      entityType: "EnrolmentException",
      entityId: id,
    },
  });
  return row;
}
export async function listExceptions(status?: string) {
  const rows = await prisma.enrolmentException.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const st = await prisma.student.findMany({
    where: { id: { in: rows.map((r) => r.studentId) } },
    select: { id: true, studentNumber: true },
  });
  const m = new Map(st.map((x) => [x.id, x.studentNumber]));
  return rows.map((r) => ({ ...r, studentNumber: m.get(r.studentId) ?? "" }));
}
