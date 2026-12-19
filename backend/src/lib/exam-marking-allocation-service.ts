// A33 EXM026 — marking allocation: unmarked scripts are shared evenly between markers, with a share second-marked by a different marker. Markers then see only their own scripts.
import { prisma } from "./prisma.js";
import { allocateMarkers, allocationProblem } from "./a33-exam-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

export async function allocateScripts(
  assessmentId: string,
  markers: string[],
  secondMarkPercent: number,
  actorId: string,
) {
  const subs = await prisma.submission.findMany({
    where: { assessmentId, gradedAt: null },
    select: { id: true },
    orderBy: { submittedAt: "asc" },
    take: 5000,
  });
  const done = new Set(
    (
      await prisma.examMarkingAllocation.findMany({
        where: { assessmentId, role: "first" },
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
  const staff = await prisma.user.findMany({
    where: {
      id: { in: markers },
      role: {
        in: [
          "TRAINER",
          "PROGRAMME_COORDINATOR",
          "DEPARTMENT_HEAD",
          "EXAMINATION_OFFICER",
          "EXTERNAL_EXAMINER",
          "REGISTRAR",
          "PRINCIPAL",
          "SUPER_ADMIN",
        ],
      },
    },
    select: { id: true },
  });
  if (staff.length !== markers.length) fail(400, "Every marker must be a member of staff.");
  const { allocations } = allocateMarkers(
    subs.map((s) => s.id),
    markers,
    { secondMarkPercent, alreadyAllocated: done },
  );
  await prisma.examMarkingAllocation.createMany({
    data: allocations.map((a) => ({ assessmentId, ...a })),
    skipDuplicates: true,
  });
  for (const m of markers) {
    const n = allocations.filter((a) => a.markerId === m).length;
    if (n)
      await notify(m, "Scripts allocated to you", `${n} script(s) are waiting for you to mark.`);
  }
  await audit(actorId, "EXAM_MARKING_ALLOCATED", "Assessment", assessmentId, {
    scripts: allocations.length,
  });
  return {
    allocated: allocations.length,
    perMarker: markers.map((m) => ({
      markerId: m,
      count: allocations.filter((a) => a.markerId === m).length,
    })),
  };
}
export async function reallocateScript(
  submissionId: string,
  role: "first" | "second",
  toMarkerId: string,
  actorId: string,
) {
  const a = await prisma.examMarkingAllocation.findUnique({
    where: { submissionId_role: { submissionId, role } },
  });
  if (!a) return fail(404, "That script is not allocated yet.");
  if (a.status !== "allocated") fail(409, "That script has already been marked.");
  const other = await prisma.examMarkingAllocation.findFirst({
    where: { submissionId, role: role === "first" ? "second" : "first" },
    select: { markerId: true },
  });
  if (other?.markerId === toMarkerId)
    fail(409, "The first and second marker must be different people.");
  await audit(actorId, "EXAM_MARKING_REALLOCATED", "ExamMarkingAllocation", a.id, {
    to: toMarkerId,
  });
  return prisma.examMarkingAllocation.update({
    where: { id: a.id },
    data: { markerId: toMarkerId },
  });
}
export const myAllocations = (markerId: string, assessmentId?: string) =>
  prisma.examMarkingAllocation.findMany({
    where: { markerId, ...(assessmentId ? { assessmentId } : {}) },
    orderBy: { createdAt: "asc" },
    take: 1000,
  });
export async function allocationSummary(assessmentId: string) {
  const rows = await prisma.examMarkingAllocation.findMany({ where: { assessmentId } });
  const by = new Map<string, { markerId: string; allocated: number; marked: number }>();
  for (const r of rows) {
    const e = by.get(r.markerId) ?? { markerId: r.markerId, allocated: 0, marked: 0 };
    e.allocated++;
    if (r.status === "marked") e.marked++;
    by.set(r.markerId, e);
  }
  return { total: rows.length, markers: [...by.values()] };
}
/** Route hook: a marker who is not office staff only sees the scripts allocated to them, once allocation exists. */
export async function filterToAllocated<T extends { id: string }>(
  assessmentId: string,
  user: { id: string; role: string },
  rows: T[],
): Promise<T[]> {
  if (
    [
      "SUPER_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "EXAMINATION_OFFICER",
      "QA_OFFICER",
      "AUDITOR",
    ].includes(user.role)
  )
    return rows;
  if (!(await prisma.examMarkingAllocation.count({ where: { assessmentId } }))) return rows;
  const mine = new Set(
    (
      await prisma.examMarkingAllocation.findMany({
        where: { assessmentId, markerId: user.id },
        select: { submissionId: true },
      })
    ).map((a) => a.submissionId),
  );
  return rows.filter((r) => mine.has(r.id));
}
/** Called when a marker records a mark so the allocation closes. */
export async function markAllocationDone(submissionId: string, markerId: string) {
  await prisma.examMarkingAllocation
    .updateMany({
      where: { submissionId, markerId, status: "allocated" },
      data: { status: "marked" },
    })
    .catch(() => undefined);
}
