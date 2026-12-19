// A39 ADM034 — accessibility compliance tracking. Barriers found by reviews, audits or learner reports are logged against a course (or the whole platform) with an area, severity, owner and due date (set from severity when not given). Items are worked to resolution with a note; summary() gives the compliance picture — open, overdue, by severity, resolved share — and flags whether anything high or critical is still open. Overdue items notify their owner via sweepOverdue().
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { a11yDueDefault, a11yProblem, a11ySummary } from "./a39-adm-rules.js";
const LOG = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "PRINCIPAL",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "TRAINER",
  ],
  VIEW = [...LOG, "AUDITOR", "REGISTRAR"],
  FIX = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"];
export async function log(
  actor: { id: string; role: string },
  i: {
    courseId?: string;
    area: string;
    issue: string;
    severity: string;
    ownerId?: string;
    dueAt?: Date;
    standard?: string;
  },
  now = new Date(),
) {
  if (!LOG.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = a11yProblem(i);
  if (bad) return fail(400, bad);
  if (
    i.courseId &&
    !(await prisma.course.findUnique({ where: { id: i.courseId }, select: { id: true } }))
  )
    return fail(404, "No such course.");
  const row = await prisma.accessibilityComplianceItem.create({
    data: {
      courseId: i.courseId ?? null,
      area: i.area,
      issue: i.issue.trim(),
      severity: i.severity,
      ownerId: i.ownerId ?? actor.id,
      dueAt: i.dueAt ?? a11yDueDefault(i.severity, now),
      createdById: actor.id,
      ...(i.standard ? { standard: i.standard } : {}),
    },
  });
  await audit(actor.id, "A11Y_ITEM_LOGGED", "AccessibilityComplianceItem", row.id, {
    severity: i.severity,
    area: i.area,
  });
  if (row.ownerId !== actor.id)
    await notify(
      row.ownerId,
      "Accessibility barrier assigned",
      `${i.severity}: ${i.issue.slice(0, 120)}`,
    );
  return row;
}
export async function resolve(
  actor: { id: string; role: string },
  id: string,
  note: string,
  now = new Date(),
) {
  const it = await prisma.accessibilityComplianceItem.findUnique({ where: { id } });
  if (!it) return fail(404, "No such item.");
  if (!FIX.includes(actor.role) && it.ownerId !== actor.id)
    return fail(403, "Only the owner or the quality office can resolve this item.");
  if (it.status === "resolved") return fail(409, "Already resolved.");
  if (note.trim().length < 10) return fail(400, "Say how it was fixed (at least 10 characters).");
  await prisma.accessibilityComplianceItem.update({
    where: { id },
    data: { status: "resolved", resolvedAt: now, resolutionNote: note.trim() },
  });
  await audit(actor.id, "A11Y_ITEM_RESOLVED", "AccessibilityComplianceItem", id);
  return { id, status: "resolved" };
}
export async function summary(actor: { role: string }, courseId?: string, now = new Date()) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const items = await prisma.accessibilityComplianceItem.findMany({
    where: courseId ? { courseId } : {},
    take: 5000,
  });
  return a11ySummary(items, now);
}
export async function open(
  actor: { role: string },
  o: { severity?: string; courseId?: string } = {},
  now = new Date(),
) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.accessibilityComplianceItem.findMany({
    where: {
      status: { not: "resolved" },
      ...(o.severity ? { severity: o.severity } : {}),
      ...(o.courseId ? { courseId: o.courseId } : {}),
    },
    orderBy: [{ dueAt: "asc" }],
    take: 200,
  });
  return rows.map((r) => ({ ...r, overdue: !!r.dueAt && r.dueAt < now }));
}
export async function sweepOverdue(now = new Date()) {
  const rows = await prisma.accessibilityComplianceItem.findMany({
    where: { status: { not: "resolved" }, dueAt: { lt: now } },
    take: 200,
  });
  for (const r of rows)
    await notify(r.ownerId, "Accessibility fix overdue", `${r.severity}: ${r.issue.slice(0, 120)}`);
  return { notified: rows.length };
}
