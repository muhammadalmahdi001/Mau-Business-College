// B2 HRM-011 — which department each staff member belongs to, and the history of moves.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, dayStart, fail, people, nameOf, notify, type Actor } from "./hr-common.js";
import { assignmentProblem } from "./hr-personnel-rules.js";

export async function assignmentsOf(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: userId });
  const rows = await prisma.hrDepartmentAssignment.findMany({
    where: { userId },
    orderBy: { startDate: "desc" },
  });
  const depts = await prisma.department.findMany({
    where: { id: { in: rows.map((r) => r.departmentId) } },
    select: { id: true, name: true },
  });
  const dn = new Map(depts.map((d) => [d.id, d.name]));
  const who = await people(rows.map((r) => r.assignedById));
  return rows.map((r) => ({
    id: r.id,
    department: dn.get(r.departmentId) ?? "Unknown",
    position: r.positionTitle,
    isPrimary: r.isPrimary,
    startDate: r.startDate,
    endDate: r.endDate,
    current: !r.endDate || r.endDate.getTime() > Date.now(),
    reason: r.reason,
    assignedBy: nameOf(who, r.assignedById),
  }));
}

export async function assign(
  actor: Actor,
  userId: string,
  i: {
    departmentId: string;
    positionTitle: string;
    isPrimary: boolean;
    startDate: string;
    endDate?: string | null;
    reason?: string;
  },
) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const dept = await prisma.department.findUnique({ where: { id: i.departmentId } });
  if (!dept) fail(404, "Department not found.");
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    fail(404, "Staff member not found.");
  const start = dayStart(new Date(i.startDate));
  const end = i.endDate ? dayStart(new Date(i.endDate)) : null;
  const current = await prisma.hrDepartmentAssignment.findMany({
    where: { userId, OR: [{ endDate: null }, { endDate: { gt: new Date() } }] },
  });
  const bad = assignmentProblem({
    position: i.positionTitle,
    start,
    end,
    overlappingPrimary: current.some((c) => c.isPrimary),
    isPrimary: i.isPrimary,
    sameDept: current.some((c) => c.departmentId === i.departmentId),
  });
  if (bad) fail(409, bad);
  const a = await prisma.hrDepartmentAssignment.create({
    data: {
      userId,
      departmentId: i.departmentId,
      positionTitle: i.positionTitle.trim(),
      isPrimary: i.isPrimary,
      startDate: start,
      endDate: end,
      reason: i.reason?.trim() || null,
      assignedById: actor.id,
    },
  });
  if (i.isPrimary)
    await prisma.staffProfile.updateMany({
      where: { userId },
      data: { department: dept.name, title: i.positionTitle.trim() },
    });
  await notify(
    [userId],
    "Your department assignment",
    `${i.positionTitle.trim()}, ${dept.name}, from ${start.toDateString()}.`,
  );
  await audit(actor, "DEPT_ASSIGN", "HrDepartmentAssignment", a.id, {
    userId,
    departmentId: i.departmentId,
  });
  return a;
}

export async function endAssignment(actor: Actor, id: string, endDate: string, reason: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const a = await prisma.hrDepartmentAssignment.findUnique({ where: { id } });
  if (!a) fail(404, "Assignment not found.");
  if (a.endDate && a.endDate.getTime() <= Date.now())
    fail(409, "This assignment has already ended.");
  const end = dayStart(new Date(endDate));
  if (end.getTime() <= a.startDate.getTime())
    fail(400, "The end date must be after the start date.");
  if (reason.trim().length < 5) fail(400, "Give a reason.");
  await prisma.hrDepartmentAssignment.update({
    where: { id },
    data: { endDate: end, reason: reason.trim() },
  });
  await audit(actor, "DEPT_ASSIGN_END", "HrDepartmentAssignment", id, { reason });
  return { ok: true };
}

export async function departmentRoster(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const depts = await prisma.department.findMany({ orderBy: { name: "asc" } });
  const rows = await prisma.hrDepartmentAssignment.findMany({
    where: { OR: [{ endDate: null }, { endDate: { gt: new Date() } }] },
  });
  const who = await people(rows.map((r) => r.userId));
  return depts.map((d) => ({
    id: d.id,
    name: d.name,
    members: rows
      .filter((r) => r.departmentId === d.id)
      .map((r) => ({
        assignmentId: r.id,
        userId: r.userId,
        name: nameOf(who, r.userId),
        position: r.positionTitle,
        isPrimary: r.isPrimary,
      })),
  }));
}
