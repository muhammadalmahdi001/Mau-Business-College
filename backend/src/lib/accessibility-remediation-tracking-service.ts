// A42 ACC021 — remediation tracking. Each reported issue gets one or more fix tasks with an owner and a due date (from severity); the owner marks the task done, and a different person verifies it before the issue can be closed as fixed.
import { prisma } from "./prisma.js";
import { TASK_FLOW, remediationDue, remediationSummary } from "./a42-acc-rules.js";
import {
  fail,
  audit,
  notify,
  mustManageA11y,
  mustViewA11y,
  cleanText,
  type Actor,
} from "./a42-kit.js";
export async function add(
  actor: Actor,
  issueId: string,
  i: { action: string; ownerId: string; dueAt?: Date },
  now = new Date(),
) {
  mustManageA11y(actor);
  const issue = await prisma.a11yIssueReport.findUnique({ where: { id: issueId } });
  if (!issue) return fail(404, "Issue not found.");
  if (cleanText(i.action, 500).length < 5) return fail(400, "Describe the fix (5+ characters).");
  if (!(await prisma.user.findUnique({ where: { id: i.ownerId }, select: { id: true } })))
    return fail(404, "Owner not found.");
  const dueAt = i.dueAt ?? remediationDue(issue.severity, now);
  if (dueAt <= now) return fail(400, "The due date must be in the future.");
  const t = await prisma.a11yRemediationTask.create({
    data: {
      issueId,
      action: cleanText(i.action, 500),
      ownerId: i.ownerId,
      dueAt,
      createdById: actor.id,
    },
  });
  if (issue.status === "open" || issue.status === "triaged")
    await prisma.a11yIssueReport.update({
      where: { id: issueId },
      data: { status: "in_progress", updatedAt: now },
    });
  await notify(i.ownerId, "Accessibility fix assigned", t.action);
  await audit(actor.id, "a11y.task.add", "A11yIssueReport", issueId, { taskId: t.id });
  return t;
}
export async function advance(
  actor: Actor,
  id: string,
  to: string,
  note?: string,
  now = new Date(),
) {
  const t = await prisma.a11yRemediationTask.findUnique({ where: { id } });
  if (!t) return fail(404, "Task not found.");
  if (!(TASK_FLOW[t.status] ?? []).includes(to))
    return fail(409, `A task that is ${t.status} cannot go to ${to}.`);
  if (to === "verified") {
    mustManageA11y(actor);
    if (actor.id === t.ownerId) return fail(403, "The person who did the fix cannot verify it.");
  } else if (actor.id !== t.ownerId) mustManageA11y(actor);
  const u = await prisma.a11yRemediationTask.update({
    where: { id },
    data: {
      status: to,
      note: note ? cleanText(note, 500) : t.note,
      doneAt: to === "done" ? now : to === "open" ? null : t.doneAt,
      verifiedById: to === "verified" ? actor.id : null,
      verifiedAt: to === "verified" ? now : null,
    },
  });
  if (to === "verified") {
    const rest = await prisma.a11yRemediationTask.count({
      where: { issueId: t.issueId, status: { not: "verified" } },
    });
    if (!rest) {
      const issue = await prisma.a11yIssueReport.update({
        where: { id: t.issueId },
        data: { status: "fixed", resolutionNote: "All fixes verified.", updatedAt: now },
      });
      await notify(
        issue.reporterId,
        "Your accessibility report",
        `The problem you reported on ${issue.page} has been fixed.`,
      );
    }
  }
  await audit(actor.id, `a11y.task.${to}`, "A11yRemediationTask", id);
  return u;
}
export async function list(
  actor: Actor,
  o: { issueId?: string; status?: string; mine?: boolean } = {},
) {
  mustViewA11y(actor);
  return prisma.a11yRemediationTask.findMany({
    where: {
      ...(o.issueId ? { issueId: o.issueId } : {}),
      ...(o.status ? { status: o.status } : {}),
      ...(o.mine ? { ownerId: actor.id } : {}),
    },
    orderBy: [{ dueAt: "asc" }],
    take: 200,
  });
}
export async function summary(actor: Actor, now = new Date()) {
  mustViewA11y(actor);
  return remediationSummary(
    await prisma.a11yRemediationTask.findMany({
      select: { status: true, dueAt: true, createdAt: true, verifiedAt: true },
      take: 20_000,
    }),
    now,
  );
}
export async function sweepOverdue(now = new Date()) {
  const rows = await prisma.a11yRemediationTask.findMany({
    where: { status: { in: ["open", "in_progress"] }, dueAt: { lt: now } },
    take: 200,
  });
  for (const r of rows) await notify(r.ownerId, "Accessibility fix overdue", r.action);
  return rows.length;
}
