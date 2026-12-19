// A33 ASN044 — assignment marking allocation: handed-in work is shared evenly between markers, with a second-marking share; markers then see only their own hand-ins.
import { prisma } from "./prisma.js";
import { allocateMarkers, allocationProblem } from "./a33-exam-rules.js";
import { audit, fail, notify, teachingAssignment } from "./a33-kit.js";

export async function allocateAssignment(
  assignmentId: string,
  markers: string[],
  secondMarkPercent: number,
  actor: { id: string; role: string },
) {
  await teachingAssignment(actor, assignmentId);
  const subs = await prisma.submission.findMany({
    where: { assignmentId, isDraft: false, gradedAt: null },
    select: { id: true },
    orderBy: { submittedAt: "asc" },
    take: 5000,
  });
  const done = new Set(
    (
      await prisma.assignmentMarkingAllocation.findMany({
        where: { assignmentId, role: "first" },
        select: { submissionId: true },
      })
    ).map((a) => a.submissionId),
  );
  const bad = allocationProblem({
    markers,
    secondMarkPercent,
    unmarkedScripts: subs.filter((s) => !done.has(s.id)).length,
  });
  if (bad) fail(400, bad);
  const staff = await prisma.user.count({
    where: {
      id: { in: markers },
      role: {
        in: [
          "TRAINER",
          "PROGRAMME_COORDINATOR",
          "DEPARTMENT_HEAD",
          "REGISTRAR",
          "PRINCIPAL",
          "SUPER_ADMIN",
        ],
      },
    },
  });
  if (staff !== markers.length) fail(400, "Every marker must be a member of staff.");
  const { allocations } = allocateMarkers(
    subs.map((s) => s.id),
    markers,
    { secondMarkPercent, alreadyAllocated: done },
  );
  await prisma.assignmentMarkingAllocation.createMany({
    data: allocations.map((a) => ({ assignmentId, ...a })),
    skipDuplicates: true,
  });
  for (const m of markers) {
    const n = allocations.filter((a) => a.markerId === m).length;
    if (n) await notify(m, "Work allocated to you", `${n} hand-in(s) are waiting for you to mark.`);
  }
  await audit(actor.id, "ASSIGNMENT_MARKING_ALLOCATED", "Assignment", assignmentId, {
    count: allocations.length,
  });
  return {
    allocated: allocations.length,
    perMarker: markers.map((m) => ({
      markerId: m,
      count: allocations.filter((a) => a.markerId === m).length,
    })),
  };
}
export async function reallocateWork(
  submissionId: string,
  role: "first" | "second",
  toMarkerId: string,
  actor: { id: string; role: string },
) {
  const a = await prisma.assignmentMarkingAllocation.findUnique({
    where: { submissionId_role: { submissionId, role } },
  });
  if (!a) return fail(404, "That work is not allocated yet.");
  await teachingAssignment(actor, a.assignmentId);
  if (a.status !== "allocated") fail(409, "That work is already marked.");
  const other = await prisma.assignmentMarkingAllocation.findFirst({
    where: { submissionId, role: role === "first" ? "second" : "first" },
    select: { markerId: true },
  });
  if (other?.markerId === toMarkerId)
    fail(409, "The first and second marker must be different people.");
  return prisma.assignmentMarkingAllocation.update({
    where: { id: a.id },
    data: { markerId: toMarkerId },
  });
}
export const myAssignmentAllocations = (markerId: string, assignmentId?: string) =>
  prisma.assignmentMarkingAllocation.findMany({
    where: { markerId, ...(assignmentId ? { assignmentId } : {}) },
    orderBy: { createdAt: "asc" },
    take: 1000,
  });
export async function filterWork<T extends { id: string }>(
  assignmentId: string,
  user: { id: string; role: string },
  rows: T[],
): Promise<T[]> {
  if (
    ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"].includes(
      user.role,
    )
  )
    return rows;
  if (!(await prisma.assignmentMarkingAllocation.count({ where: { assignmentId } }))) return rows;
  const mine = new Set(
    (
      await prisma.assignmentMarkingAllocation.findMany({
        where: { assignmentId, markerId: user.id },
        select: { submissionId: true },
      })
    ).map((a) => a.submissionId),
  );
  return rows.filter((r) => mine.has(r.id));
}
export async function closeAllocation(submissionId: string, markerId: string) {
  await prisma.assignmentMarkingAllocation
    .updateMany({
      where: { submissionId, markerId, status: "allocated" },
      data: { status: "marked" },
    })
    .catch(() => undefined);
}
