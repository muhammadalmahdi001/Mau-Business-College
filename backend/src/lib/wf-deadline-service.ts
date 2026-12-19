// B2 WFL-008 — stage deadlines: due dates, overdue sweep, alerts.
import { prisma } from "./prisma.js";
import { describeDue, dueAtFor, hoursOverdue, isDueSoon, isOverdue } from "./wf-deadline-rules.js";
import {
  approverUserIds,
  fail,
  instanceInclude,
  isWfAdmin,
  nameMap,
  notifyUsers,
  ruleStages,
  type Actor,
} from "./wf-common.js";
import { escalateOverdue } from "./wf-escalation-service.js";

/** Stamp the due date when an instance enters a stage. */
export function stageEntryFields(dueInHours: number | null | undefined, now = new Date()) {
  return {
    stageEnteredAt: now,
    dueAt: dueAtFor(now, dueInHours),
    overdueAt: null,
    escalatedAt: null,
    escalationLevel: 0,
  };
}

export async function overdueList(actor: Actor) {
  if (!isWfAdmin(actor.role) && !["AUDITOR", "QA_OFFICER", "REGISTRAR"].includes(actor.role))
    fail(403, "Only administrators, the Registrar, QA and auditors can see overdue approvals.");
  const now = new Date();
  const open = await prisma.workflowInstance.findMany({
    where: { status: "in_progress", dueAt: { not: null } },
    include: instanceInclude,
    orderBy: { dueAt: "asc" },
    take: 500,
  });
  const names = await nameMap(open.map((i) => i.startedById));
  const rows = open.map((i) => {
    const stage = i.definition.stages.find((s) => s.order === i.currentStageOrder);
    return {
      instanceId: i.id,
      title: i.title,
      workflow: i.definition.name,
      stageName: stage?.name ?? "Unknown stage",
      approverRole: (stage?.approverRole as string) ?? "",
      startedByName: names.get(i.startedById) ?? "Unknown user",
      dueAt: i.dueAt?.toISOString() ?? null,
      dueText: describeDue(i.dueAt, now),
      hoursOverdue: hoursOverdue(i.dueAt, now),
      overdue: isOverdue(i.dueAt, now),
      dueSoon: isDueSoon(i.dueAt, now),
      escalationLevel: i.escalationLevel,
    };
  });
  return {
    overdue: rows.filter((r) => r.overdue),
    dueSoon: rows.filter((r) => r.dueSoon),
    onTrack: rows.filter((r) => !r.overdue && !r.dueSoon).length,
  };
}

/** Marks overdue instances, alerts their approvers once per stage entry, then escalates. Safe to run repeatedly. */
export async function runWorkflowSweep(ranById: string | null) {
  const now = new Date();
  const open = await prisma.workflowInstance.findMany({
    where: { status: "in_progress", dueAt: { not: null } },
    include: instanceInclude,
    take: 1000,
  });
  let overdueMarked = 0;
  for (const inst of open) {
    if (!isOverdue(inst.dueAt, now) || inst.overdueAt) continue;
    const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
    if (!stage) continue;
    await prisma.workflowInstance.update({ where: { id: inst.id }, data: { overdueAt: now } });
    const people = await approverUserIds(stage);
    await notifyUsers(
      people,
      "Approval overdue",
      `"${inst.title}" has waited too long at "${stage.name}". Please decide it.`,
    );
    await notifyUsers(
      [inst.startedById],
      "Your request is overdue",
      `"${inst.title}" is past its deadline at "${stage.name}".`,
    );
    overdueMarked += 1;
  }
  const escalated = await escalateOverdue(now);
  const run = await prisma.wfSweepRun.create({
    data: { ranById, checked: open.length, overdueMarked, escalated },
  });
  return {
    id: run.id,
    checked: open.length,
    overdueMarked,
    escalated,
    ranAt: run.createdAt.toISOString(),
  };
}

export async function sweepHistory(actor: Actor) {
  if (!isWfAdmin(actor.role) && !["AUDITOR", "QA_OFFICER"].includes(actor.role))
    fail(403, "Only administrators and auditors can see sweep history.");
  const rows = await prisma.wfSweepRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
  return rows.map((r) => ({
    id: r.id,
    ranAt: r.createdAt.toISOString(),
    checked: r.checked,
    overdueMarked: r.overdueMarked,
    escalated: r.escalated,
    manual: !!r.ranById,
  }));
}

export { ruleStages };
