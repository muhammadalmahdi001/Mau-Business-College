// A33 ASN034 — blind marking: markers see a candidate code instead of the student until the trainer reveals names. markersView is applied to the staff submission list.
import { prisma } from "./prisma.js";
import { markerView } from "./a33-assignment-rules.js";
import { newBlindCode } from "./a33-registry-rules.js";
import { audit, fail, teachingAssignment } from "./a33-kit.js";

export async function setBlindMarking(
  assignmentId: string,
  blind: boolean,
  actor: { id: string; role: string },
) {
  const a = await teachingAssignment(actor, assignmentId);
  if (!blind && !(await prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } })))
    return { blind: false };
  const mode = await prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } });
  if (blind && mode?.revealedAt) fail(409, "Names were already revealed for this assignment.");
  if (blind) {
    const marked = await prisma.submission.count({
      where: { assignmentId, gradedAt: { not: null } },
    });
    if (marked)
      fail(
        409,
        "Some work is already marked with names visible; blind marking must be switched on before marking starts.",
      );
  }
  const row = await prisma.assignmentMarkingMode.upsert({
    where: { assignmentId },
    create: { assignmentId, blind, setById: actor.id },
    update: { blind, setById: actor.id },
  });
  if (blind) await assignCodes(a.id);
  await audit(
    actor.id,
    blind ? "ASSIGNMENT_BLIND_ON" : "ASSIGNMENT_BLIND_OFF",
    "Assignment",
    assignmentId,
  );
  return row;
}
export async function assignCodes(assignmentId: string) {
  const subs = await prisma.submission.findMany({
    where: { assignmentId },
    select: { studentUserId: true },
    distinct: ["studentUserId"],
  });
  const have = new Map(
    (await prisma.assignmentBlindCode.findMany({ where: { assignmentId } })).map((c) => [
      c.studentUserId,
      c.code,
    ]),
  );
  const used = new Set(have.values());
  for (const s of subs) {
    if (have.has(s.studentUserId)) continue;
    let code = newBlindCode();
    while (used.has(code)) code = newBlindCode();
    used.add(code);
    await prisma.assignmentBlindCode.create({
      data: { assignmentId, studentUserId: s.studentUserId, code },
    });
  }
}
/** Hook for the staff submission list: hides identity while blind and unrevealed. New hand-ins get a code on the fly. */
export async function markersView<T extends { id: string; studentUserId: string }>(
  assignmentId: string,
  rows: T[],
): Promise<unknown[]> {
  const mode = await prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } });
  if (!mode?.blind || mode.revealedAt) return rows;
  await assignCodes(assignmentId);
  const codes = new Map(
    (await prisma.assignmentBlindCode.findMany({ where: { assignmentId } })).map((c) => [
      c.studentUserId,
      c.code,
    ]),
  );
  return markerView(rows, true, false, codes);
}
export async function revealNames(assignmentId: string, actor: { id: string; role: string }) {
  await teachingAssignment(actor, assignmentId);
  const mode = await prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } });
  if (!mode?.blind) return fail(409, "This assignment is not marked blind.");
  const open = await prisma.submission.count({
    where: { assignmentId, isDraft: false, gradedAt: null },
  });
  if (open)
    fail(409, `${open} hand-in(s) are still unmarked; finish marking before revealing names.`);
  await audit(actor.id, "ASSIGNMENT_BLIND_REVEALED", "Assignment", assignmentId);
  return prisma.assignmentMarkingMode.update({
    where: { assignmentId },
    data: { revealedAt: new Date() },
  });
}
export const blindStatus = (assignmentId: string) =>
  prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } });
