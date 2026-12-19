// B4 QMS-018 — root-cause analysis for corrective actions. Reads CorrectiveAction; writes only QaRootCause and its events.
import { prisma } from "./prisma.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import * as R from "./b4-qa-rca-rules.js";

export const RCA_READ = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
] as const;
export const RCA_REVIEW = ["QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const ANALYSE = ["QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"];
const mayRead = (a: Actor) => {
  if (!(RCA_READ as readonly string[]).includes(a.role))
    fail(403, "Root-cause analysis is for quality, department and executive staff.");
};
const mayAnalyse = (a: Actor, assigneeId: string) => {
  if (!ANALYSE.includes(a.role) && a.id !== assigneeId)
    fail(
      403,
      "Only quality staff, department heads, programme coordinators or the person the action is assigned to can write the analysis.",
    );
};

export async function actions(actor: Actor) {
  mayRead(actor);
  const rows = await prisma.correctiveAction.findMany({
    where: { status: { in: ["open", "in_progress", "verified"] } },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  const rcs = await prisma.qaRootCause.findMany({
    where: { correctiveActionId: { in: rows.map((r) => r.id) } },
    select: { id: true, code: true, correctiveActionId: true, status: true },
  });
  const by = new Map(rcs.map((r) => [r.correctiveActionId, r]));
  const who = await people(rows.map((r) => r.assignedToId));
  const now = Date.now();
  const items = rows.map((r) => {
    const rc = by.get(r.id);
    return {
      id: r.id,
      description: r.description,
      status: r.status,
      dueDate: r.dueDate,
      overdue: !!r.dueDate && r.dueDate.getTime() < now && r.status !== "verified",
      assignee: nameOf(who, r.assignedToId, "Unassigned"),
      analysisId: rc?.id ?? null,
      analysisCode: rc?.code ?? null,
      analysisStatus: rc?.status ?? "none",
    };
  });
  return {
    items,
    tally: {
      none: items.filter((i) => i.analysisStatus === "none").length,
      draft: items.filter((i) => ["draft", "returned"].includes(i.analysisStatus)).length,
      submitted: items.filter((i) => i.analysisStatus === "submitted").length,
      accepted: items.filter((i) => i.analysisStatus === "accepted").length,
    },
  };
}
const shape = (a: any, who: Map<string, any>) => ({
  id: a.id,
  code: a.code,
  correctiveActionId: a.correctiveActionId,
  problem: a.problem,
  method: a.method,
  whys: a.whys as R.Why[],
  causes: a.causes as R.Cause[],
  rootCause: a.rootCause,
  rootCategory: a.rootCategory,
  verification: a.verification,
  recurrenceRisk: a.recurrenceRisk,
  status: a.status,
  analyst: nameOf(who, a.analystId),
  reviewer: nameOf(who, a.reviewerId),
  reviewNote: a.reviewNote,
  submittedAt: a.submittedAt,
  reviewedAt: a.reviewedAt,
  updatedAt: a.updatedAt,
});
export async function forAction(actor: Actor, actionId: string) {
  mayRead(actor);
  const act = await prisma.correctiveAction.findUnique({ where: { id: actionId } });
  if (!act) fail(404, "That corrective action does not exist.");
  const a = await prisma.qaRootCause.findUnique({
    where: { correctiveActionId: actionId },
    include: { events: { orderBy: { at: "asc" } } },
  });
  const who = await people([
    act.assignedToId,
    a?.analystId,
    a?.reviewerId,
    ...(a?.events.map((e) => e.actorId) ?? []),
  ]);
  return {
    action: {
      id: act.id,
      description: act.description,
      status: act.status,
      dueDate: act.dueDate,
      assignee: nameOf(who, act.assignedToId, "Unassigned"),
    },
    analysis: a
      ? {
          ...shape(a, who),
          warnings: R.warnings({
            problem: a.problem,
            method: a.method,
            whys: a.whys as R.Why[],
            causes: a.causes as R.Cause[],
            rootCause: a.rootCause,
            rootCategory: a.rootCategory,
            verification: a.verification,
            recurrenceRisk: a.recurrenceRisk,
          }),
          events: a.events.map((e) => ({
            id: e.id,
            action: e.action,
            note: e.note,
            by: nameOf(who, e.actorId, "System"),
            at: e.at,
          })),
        }
      : null,
    categories: R.CATEGORIES,
    canReview:
      (RCA_REVIEW as readonly string[]).includes(actor.role) && !!a && a.analystId !== actor.id,
  };
}
export type SaveBody = {
  problem: string;
  method: string;
  whys: R.Why[];
  causes: R.Cause[];
  rootCause: string;
  rootCategory: string | null;
  verification: string;
  recurrenceRisk: string;
};
export async function save(actor: Actor, actionId: string, b: SaveBody) {
  const act = await prisma.correctiveAction.findUnique({ where: { id: actionId } });
  if (!act) fail(404, "That corrective action does not exist.");
  mayAnalyse(actor, act.assignedToId);
  if (act.status === "closed") fail(409, "That action is closed.");
  const bad = R.draftProblem(b);
  if (bad) fail(400, bad);
  const prev = await prisma.qaRootCause.findUnique({ where: { correctiveActionId: actionId } });
  if (prev && !["draft", "returned"].includes(prev.status))
    fail(
      409,
      prev.status === "accepted"
        ? "This analysis was accepted and is locked."
        : "This analysis is with the reviewer.",
    );
  const data = {
    problem: b.problem.trim(),
    method: b.method,
    whys: b.whys as never,
    causes: b.causes as never,
    rootCause: b.rootCause.trim(),
    rootCategory: b.rootCategory,
    verification: b.verification.trim(),
    recurrenceRisk: b.recurrenceRisk,
  };
  if (prev) {
    await prisma.qaRootCause.update({
      where: { id: prev.id },
      data: { ...data, events: { create: { action: "saved", actorId: actor.id } } },
    });
    return { id: prev.id, code: prev.code, warnings: R.warnings(b) };
  }
  const year = new Date().getUTCFullYear();
  const n = await prisma.qaRootCause.count({ where: { code: { startsWith: `RC-${year}-` } } });
  const row = await prisma.qaRootCause.create({
    data: {
      ...data,
      code: R.codeFor(year, n + 1),
      correctiveActionId: actionId,
      analystId: actor.id,
      events: { create: { action: "started", actorId: actor.id } },
    },
  });
  await audit(actor, "QMS_RCA_STARTED", "QaRootCause", row.id, { actionId });
  return { id: row.id, code: row.code, warnings: R.warnings(b) };
}
export async function submit(actor: Actor, id: string) {
  const a = await prisma.qaRootCause.findUnique({ where: { id } });
  if (!a) fail(404, "That analysis does not exist.");
  const act = await prisma.correctiveAction.findUnique({ where: { id: a.correctiveActionId } });
  mayAnalyse(actor, act?.assignedToId ?? "");
  if (!R.canMove(a.status, "submitted")) fail(409, `A ${a.status} analysis cannot be submitted.`);
  const d: R.Draft = {
    problem: a.problem,
    method: a.method,
    whys: a.whys as R.Why[],
    causes: a.causes as R.Cause[],
    rootCause: a.rootCause,
    rootCategory: a.rootCategory,
    verification: a.verification,
    recurrenceRisk: a.recurrenceRisk,
  };
  const bad = R.submitProblem(d);
  if (bad) fail(400, bad);
  await prisma.qaRootCause.update({
    where: { id },
    data: {
      status: "submitted",
      submittedAt: new Date(),
      events: { create: { action: "submitted", actorId: actor.id } },
    },
  });
  await audit(actor, "QMS_RCA_SUBMITTED", "QaRootCause", id);
  const qa = await prisma.user.findMany({
    where: { role: "QA_OFFICER", isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    qa.map((u) => u.id),
    `Root-cause analysis ${a.code} is ready for review`,
    a.rootCause.slice(0, 160),
  );
  return { ok: true, warnings: R.warnings(d) };
}
export async function review(actor: Actor, id: string, accept: boolean, note: string) {
  if (!(RCA_REVIEW as readonly string[]).includes(actor.role))
    fail(403, "Only quality staff or the executive can review an analysis.");
  const a = await prisma.qaRootCause.findUnique({ where: { id } });
  if (!a) fail(404, "That analysis does not exist.");
  if (!R.canMove(a.status, accept ? "accepted" : "returned"))
    fail(409, `A ${a.status} analysis cannot be reviewed.`);
  if (a.analystId === actor.id)
    fail(403, "You wrote this analysis, so someone else must review it.");
  if (note.trim().length < 10) fail(400, "Write a review note of at least 10 characters.");
  await prisma.qaRootCause.update({
    where: { id },
    data: {
      status: accept ? "accepted" : "returned",
      reviewerId: actor.id,
      reviewNote: note.trim(),
      reviewedAt: new Date(),
      events: {
        create: { action: accept ? "accepted" : "returned", note: note.trim(), actorId: actor.id },
      },
    },
  });
  await audit(actor, accept ? "QMS_RCA_ACCEPTED" : "QMS_RCA_RETURNED", "QaRootCause", id);
  await notify(
    [a.analystId],
    `Root-cause analysis ${a.code} ${accept ? "accepted" : "returned"}`,
    note.trim(),
  );
  return { ok: true, status: accept ? "accepted" : "returned" };
}
export async function patterns(actor: Actor) {
  mayRead(actor);
  const rows = await prisma.qaRootCause.findMany({
    where: { status: "accepted" },
    select: { rootCategory: true, recurrenceRisk: true },
  });
  return {
    accepted: rows.length,
    byCategory: R.pattern(rows),
    highRisk: rows.filter((r) => r.recurrenceRisk === "high").length,
  };
}
