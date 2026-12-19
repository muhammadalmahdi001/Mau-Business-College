// B3 DIR-017 — department-level appraisal aggregates for the Principal (small cells hidden) and the staff training plan.
import { prisma } from "./prisma.js";
import { assertExec, audit, fail, nameOf, notify, people, type Actor } from "./exec-common.js";
import {
  departmentLines,
  moveProblem,
  planProblem,
  ratingSpread,
  SOURCES,
  THEMES,
  themeLoad,
} from "./exec-staff-performance-rules.js";

export const options = () => ({ themes: THEMES, sources: SOURCES });

export async function aggregates(actor: Actor, cycleId?: string) {
  assertExec(actor);
  const cycles = await prisma.hrAppraisalCycle.findMany({
    orderBy: { startDate: "desc" },
    take: 8,
    select: { id: true, name: true, status: true },
  });
  const cycle = cycles.find((c) => c.id === cycleId) ?? cycles[0];
  if (!cycle)
    return {
      cycles: [],
      cycle: null,
      departments: [],
      spread: null,
      coverage: { eligible: 0, finalised: 0 },
    };
  const appraisals = await prisma.hrAppraisal.findMany({
    where: { cycleId: cycle.id },
    select: { staffUserId: true, status: true, rating: true, overallScore: true },
  });
  const done = appraisals.filter((a) => a.status === "finalised" || a.status === "acknowledged");
  const profiles = await prisma.staffProfile.findMany({
    where: { userId: { in: done.map((d) => d.staffUserId) } },
    select: { userId: true, department: true },
  });
  const dept = new Map(profiles.map((p) => [p.userId, p.department ?? "No department"]));
  const facts = done.map((a) => ({
    department: dept.get(a.staffUserId) ?? "No department",
    rating: a.rating,
    score: a.overallScore,
  }));
  await audit(actor, "STAFF_PERFORMANCE_VIEWED", "HrAppraisalCycle", cycle.id);
  return {
    cycles,
    cycle,
    departments: departmentLines(facts),
    spread: ratingSpread(facts),
    coverage: { eligible: appraisals.length, finalised: done.length },
  };
}

export async function addPlanItem(
  actor: Actor,
  i: {
    staffUserId: string;
    title: string;
    theme: string;
    source: string;
    ownerId: string;
    dueDate: string;
    note?: string;
  },
) {
  assertExec(actor);
  const due = new Date(i.dueDate);
  const bad = planProblem({
    title: i.title,
    theme: i.theme,
    source: i.source,
    due,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  const staff = await prisma.staffProfile.findUnique({
    where: { userId: i.staffUserId },
    select: { department: true },
  });
  if (!staff) fail(404, "That staff member was not found.");
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The owner was not found.");
  const row = await prisma.govTrainingPlanItem.create({
    data: {
      staffUserId: i.staffUserId,
      department: staff.department,
      title: i.title.trim(),
      theme: i.theme,
      source: i.source,
      ownerId: i.ownerId,
      dueDate: due,
      note: i.note?.trim() || null,
      createdById: actor.id,
    },
  });
  await notify(
    [i.staffUserId, i.ownerId],
    "A training item was planned",
    `${row.title}, due ${due.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "TRAINING_PLANNED", "GovTrainingPlanItem", row.id, { theme: i.theme });
  return { id: row.id };
}

export async function plan(actor: Actor, status = "open") {
  assertExec(actor);
  const rows = await prisma.govTrainingPlanItem.findMany({
    where:
      status === "open"
        ? { status: { in: ["planned", "in_progress"] } }
        : status === "all"
          ? {}
          : { status },
    orderBy: { dueDate: "asc" },
    take: 300,
  });
  const who = await people(rows.flatMap((r) => [r.staffUserId, r.ownerId]));
  const all = await prisma.govTrainingPlanItem.findMany({
    select: { theme: true, status: true },
    take: 5000,
  });
  const now = new Date();
  return {
    themes: themeLoad(all),
    rows: rows.map((r) => ({
      id: r.id,
      staff: nameOf(who, r.staffUserId),
      department: r.department,
      title: r.title,
      theme: r.theme,
      source: r.source,
      owner: nameOf(who, r.ownerId),
      status: r.status,
      dueDate: r.dueDate.toISOString(),
      overdue: (r.status === "planned" || r.status === "in_progress") && r.dueDate < now,
      note: r.note,
    })),
  };
}

export async function myTraining(actor: Actor) {
  const rows = await prisma.govTrainingPlanItem.findMany({
    where: { staffUserId: actor.id },
    orderBy: { dueDate: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    theme: r.theme,
    status: r.status,
    dueDate: r.dueDate.toISOString(),
    note: r.note,
  }));
}

export async function move(actor: Actor, id: string, to: string) {
  const r = await prisma.govTrainingPlanItem.findUnique({ where: { id } });
  if (!r) fail(404, "Plan item not found.");
  if (
    r.ownerId !== actor.id &&
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(actor.role)
  )
    fail(403, "Only the owner or the Principal can update this.");
  const bad = moveProblem(r.status, to);
  if (bad) fail(409, bad);
  await prisma.govTrainingPlanItem.update({
    where: { id },
    data: { status: to, completedAt: to === "done" ? new Date() : null },
  });
  await audit(actor, "TRAINING_MOVED", "GovTrainingPlanItem", id, { to });
  return { ok: true };
}
