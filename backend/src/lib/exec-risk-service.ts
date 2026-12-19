// B3 DIR-015 — risk register with scoring history and treatment actions, plus incidents that escalate to the Principal.
import { prisma } from "./prisma.js";
import {
  assertExec,
  audit,
  fail,
  isExec,
  nameOf,
  notify,
  people,
  type Actor,
} from "./exec-common.js";
import {
  actionProblem,
  CATEGORIES,
  closeProblem,
  heatmap,
  incidentProblem,
  incidentRef,
  INCIDENT_CATEGORIES,
  mustEscalate,
  ratingOf,
  rescoreProblem,
  resolveIncidentProblem,
  reviewOverdue,
  riskProblem,
  score,
  SEVERITIES,
} from "./exec-risk-rules.js";

const LEVEL: Record<string, number> = { low: 2, medium: 3, high: 4 };
export const options = () => ({
  categories: CATEGORIES,
  incidentCategories: INCIDENT_CATEGORIES,
  severities: SEVERITIES,
});
const execIds = async () =>
  (
    await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] }, isActive: true },
      select: { id: true },
    })
  ).map((u) => u.id);

export async function addRisk(
  actor: Actor,
  i: {
    title: string;
    description: string;
    category: string;
    likelihood: number;
    impact: number;
    ownerId: string;
    mitigation?: string;
    reviewDate: string;
  },
) {
  assertExec(actor);
  const review = new Date(i.reviewDate);
  const bad = riskProblem({ ...i, reviewDate: review, now: new Date() });
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The risk owner was not found.");
  const s = score(i.likelihood, i.impact);
  const row = await prisma.govRiskRecord.create({
    data: {
      title: i.title.trim(),
      description: i.description.trim(),
      category: i.category,
      likelihood: i.likelihood,
      impact: i.impact,
      score: s,
      ownerId: i.ownerId,
      mitigation: i.mitigation?.trim() || null,
      reviewDate: review,
      createdById: actor.id,
      changes: {
        create: {
          fromScore: null,
          toScore: s,
          likelihood: i.likelihood,
          impact: i.impact,
          reason: "Risk registered.",
          byId: actor.id,
        },
      },
    },
  });
  await notify([i.ownerId], "You own a risk", `${row.title} is rated ${ratingOf(s)}.`);
  await audit(actor, "RISK_ADDED", "GovRiskRecord", row.id, { score: s });
  return { id: row.id };
}

/** Bring an entry from the older risk register into this one, keeping a link back to it. */
export async function legacyEntries(actor: Actor) {
  assertExec(actor);
  const taken = new Set(
    (
      await prisma.govRiskRecord.findMany({
        where: { legacyRiskId: { not: null } },
        select: { legacyRiskId: true },
      })
    ).map((r) => r.legacyRiskId),
  );
  const rows = await prisma.riskRegisterEntry.findMany({
    where: { status: { not: "closed" } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows
    .filter((r) => !taken.has(r.id))
    .map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      likelihood: r.likelihood,
      impact: r.impact,
    }));
}
export async function adoptLegacy(actor: Actor, legacyId: string, reviewDate: string) {
  assertExec(actor);
  const e = await prisma.riskRegisterEntry.findUnique({ where: { id: legacyId } });
  if (!e) fail(404, "That register entry was not found.");
  if (await prisma.govRiskRecord.findFirst({ where: { legacyRiskId: legacyId } }))
    fail(409, "This entry has already been brought across.");
  const l = LEVEL[e.likelihood] ?? 3,
    im = LEVEL[e.impact] ?? 3;
  const category = (CATEGORIES as readonly string[]).includes(e.category)
    ? e.category
    : "operational";
  const row = await prisma.govRiskRecord.create({
    data: {
      title: e.title,
      description:
        e.description.length >= 20
          ? e.description
          : `${e.description} (brought from the earlier risk register)`,
      category,
      likelihood: l,
      impact: im,
      score: score(l, im),
      ownerId: e.ownerId,
      mitigation: e.mitigation,
      reviewDate: new Date(reviewDate),
      legacyRiskId: e.id,
      createdById: actor.id,
      changes: {
        create: {
          toScore: score(l, im),
          likelihood: l,
          impact: im,
          reason:
            "Brought from the earlier risk register. Low, medium and high were read as 2, 3 and 4.",
          byId: actor.id,
        },
      },
    },
  });
  await audit(actor, "RISK_ADOPTED", "GovRiskRecord", row.id, { legacyId });
  return { id: row.id };
}

export async function register(actor: Actor, status = "active") {
  assertExec(actor);
  const now = new Date();
  const rows = await prisma.govRiskRecord.findMany({
    where: status === "active" ? { status: { not: "closed" } } : status === "all" ? {} : { status },
    orderBy: [{ score: "desc" }, { reviewDate: "asc" }],
    take: 300,
    include: { actions: { where: { status: "open" }, select: { id: true, dueDate: true } } },
  });
  const who = await people(rows.map((r) => r.ownerId));
  const shaped = rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    likelihood: r.likelihood,
    impact: r.impact,
    score: r.score,
    rating: ratingOf(r.score),
    owner: nameOf(who, r.ownerId),
    status: r.status,
    reviewDate: r.reviewDate.toISOString(),
    reviewOverdue: reviewOverdue(r.reviewDate, r.status, now),
    openActions: r.actions.length,
    overdueActions: r.actions.filter((a) => a.dueDate < now).length,
  }));
  return {
    heatmap: heatmap(shaped.filter((s) => s.status !== "closed")),
    counts: {
      extreme: shaped.filter((s) => s.rating === "extreme").length,
      high: shaped.filter((s) => s.rating === "high").length,
      overdueReviews: shaped.filter((s) => s.reviewOverdue).length,
    },
    rows: shaped,
  };
}

export async function detail(actor: Actor, id: string) {
  assertExec(actor);
  const r = await prisma.govRiskRecord.findUnique({
    where: { id },
    include: {
      changes: { orderBy: { createdAt: "desc" } },
      actions: { orderBy: { dueDate: "asc" } },
    },
  });
  if (!r) fail(404, "Risk not found.");
  const incidents = await prisma.govIncidentRecord.findMany({
    where: { riskId: id },
    select: { id: true, ref: true, title: true, severity: true, status: true },
  });
  const who = await people([
    r.ownerId,
    ...r.changes.map((c) => c.byId),
    ...r.actions.map((a) => a.ownerId),
  ]);
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    likelihood: r.likelihood,
    impact: r.impact,
    score: r.score,
    rating: ratingOf(r.score),
    mitigation: r.mitigation,
    status: r.status,
    owner: nameOf(who, r.ownerId),
    reviewDate: r.reviewDate.toISOString(),
    closeNote: r.closeNote,
    changes: r.changes.map((c) => ({
      id: c.id,
      from: c.fromScore,
      to: c.toScore,
      reason: c.reason,
      by: nameOf(who, c.byId),
      at: c.createdAt.toISOString(),
    })),
    actions: r.actions.map((a) => ({
      id: a.id,
      title: a.title,
      detail: a.detail,
      owner: nameOf(who, a.ownerId),
      dueDate: a.dueDate.toISOString(),
      status: a.status,
      outcome: a.outcome,
      overdue: a.status === "open" && a.dueDate < new Date(),
    })),
    incidents,
  };
}

export async function rescore(
  actor: Actor,
  id: string,
  i: { likelihood: number; impact: number; reason: string; reviewDate?: string },
) {
  assertExec(actor);
  const r = await prisma.govRiskRecord.findUnique({ where: { id } });
  if (!r) fail(404, "Risk not found.");
  const bad = rescoreProblem({
    status: r.status,
    likelihood: i.likelihood,
    impact: i.impact,
    reason: i.reason,
    from: r.score,
  });
  if (bad) fail(400, bad);
  const s = score(i.likelihood, i.impact);
  await prisma.$transaction([
    prisma.govRiskRecord.update({
      where: { id },
      data: {
        likelihood: i.likelihood,
        impact: i.impact,
        score: s,
        lastReviewedAt: new Date(),
        ...(i.reviewDate ? { reviewDate: new Date(i.reviewDate) } : {}),
      },
    }),
    prisma.govRiskScoreChange.create({
      data: {
        riskId: id,
        fromScore: r.score,
        toScore: s,
        likelihood: i.likelihood,
        impact: i.impact,
        reason: i.reason.trim(),
        byId: actor.id,
      },
    }),
  ]);
  if (ratingOf(s) !== ratingOf(r.score))
    await notify([r.ownerId], "A risk you own changed rating", `${r.title} is now ${ratingOf(s)}.`);
  await audit(actor, "RISK_RESCORED", "GovRiskRecord", id, { from: r.score, to: s });
  return { score: s, rating: ratingOf(s) };
}

export async function setStatus(actor: Actor, id: string, to: "treating" | "accepted") {
  assertExec(actor);
  const r = await prisma.govRiskRecord.findUnique({ where: { id } });
  if (!r || r.status === "closed") fail(404, "Risk not found.");
  await prisma.govRiskRecord.update({ where: { id }, data: { status: to } });
  await audit(actor, "RISK_STATUS", "GovRiskRecord", id, { to });
  return { ok: true };
}

export async function closeRisk(actor: Actor, id: string, note: string) {
  assertExec(actor);
  const r = await prisma.govRiskRecord.findUnique({
    where: { id },
    include: { actions: { where: { status: "open" }, select: { id: true } } },
  });
  if (!r) fail(404, "Risk not found.");
  const bad = closeProblem({ status: r.status, openActions: r.actions.length, note });
  if (bad) fail(409, bad);
  await prisma.govRiskRecord.update({
    where: { id },
    data: { status: "closed", closedAt: new Date(), closeNote: note.trim() },
  });
  await audit(actor, "RISK_CLOSED", "GovRiskRecord", id);
  return { ok: true };
}

export async function addAction(
  actor: Actor,
  riskId: string,
  i: { title: string; detail?: string; ownerId: string; dueDate: string },
) {
  assertExec(actor);
  const r = await prisma.govRiskRecord.findUnique({ where: { id: riskId } });
  if (!r) fail(404, "Risk not found.");
  const due = new Date(i.dueDate);
  const bad = actionProblem({ title: i.title, due, now: new Date(), riskStatus: r.status });
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The action owner was not found.");
  const a = await prisma.govRiskAction.create({
    data: {
      riskId,
      title: i.title.trim(),
      detail: i.detail?.trim() || null,
      ownerId: i.ownerId,
      dueDate: due,
      createdById: actor.id,
    },
  });
  if (r.status === "open")
    await prisma.govRiskRecord.update({ where: { id: riskId }, data: { status: "treating" } });
  await notify(
    [i.ownerId],
    "A risk action is yours",
    `${i.title.trim()}, due ${due.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "RISK_ACTION_ADDED", "GovRiskAction", a.id, { riskId });
  return { id: a.id };
}

export async function myActions(actor: Actor) {
  const rows = await prisma.govRiskAction.findMany({
    where: { ownerId: actor.id, status: "open" },
    orderBy: { dueDate: "asc" },
  });
  const risks = await prisma.govRiskRecord.findMany({
    where: { id: { in: rows.map((r) => r.riskId) } },
    select: { id: true, title: true },
  });
  const t = new Map(risks.map((r) => [r.id, r.title]));
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    risk: t.get(a.riskId) ?? "",
    dueDate: a.dueDate.toISOString(),
    overdue: a.dueDate < new Date(),
  }));
}

export async function finishAction(
  actor: Actor,
  actionId: string,
  to: "done" | "cancelled",
  outcome: string,
) {
  const a = await prisma.govRiskAction.findUnique({ where: { id: actionId } });
  if (!a) fail(404, "Action not found.");
  if (a.ownerId !== actor.id && !isExec(actor.role))
    fail(403, "Only the action owner or the Principal can close this.");
  if (a.status !== "open") fail(409, "This action is already closed.");
  if (outcome.trim().length < 5) fail(400, "Say what was done, in at least 5 characters.");
  await prisma.govRiskAction.update({
    where: { id: actionId },
    data: { status: to, doneAt: new Date(), outcome: outcome.trim() },
  });
  await audit(actor, "RISK_ACTION_CLOSED", "GovRiskAction", actionId, { to });
  return { ok: true };
}

export async function reportIncident(
  actor: Actor,
  i: {
    title: string;
    description: string;
    category: string;
    severity: string;
    occurredAt: string;
    riskId?: string | null;
  },
) {
  const at = new Date(i.occurredAt);
  const bad = incidentProblem({ ...i, occurredAt: at, now: new Date() });
  if (bad) fail(400, bad);
  if (
    i.riskId &&
    !(await prisma.govRiskRecord.findUnique({ where: { id: i.riskId }, select: { id: true } }))
  )
    fail(404, "The linked risk was not found.");
  const year = new Date().getUTCFullYear();
  const seq =
    (await prisma.govIncidentRecord.count({ where: { ref: { startsWith: `INC-${year}-` } } })) + 1;
  const escalate = mustEscalate(i.severity);
  const row = await prisma.govIncidentRecord.create({
    data: {
      ref: incidentRef(year, seq),
      title: i.title.trim(),
      description: i.description.trim(),
      category: i.category,
      severity: i.severity,
      occurredAt: at,
      reportedById: actor.id,
      riskId: i.riskId ?? null,
      status: escalate ? "escalated" : "reported",
      escalatedAt: escalate ? new Date() : null,
      steps: {
        create: [
          { action: "reported", byId: actor.id },
          ...(escalate
            ? [
                {
                  action: "escalated",
                  note: "Escalated automatically because of the severity.",
                  byId: actor.id,
                },
              ]
            : []),
        ],
      },
    },
  });
  if (escalate)
    await notify(
      await execIds(),
      `${i.severity === "critical" ? "Critical" : "High"} incident ${row.ref}`,
      row.title,
    );
  await audit(actor, "INCIDENT_REPORTED", "GovIncidentRecord", row.id, { severity: i.severity });
  return { id: row.id, ref: row.ref, escalated: escalate };
}

export async function incidents(actor: Actor, status = "open") {
  assertExec(actor);
  const rows = await prisma.govIncidentRecord.findMany({
    where: status === "open" ? { status: { not: "resolved" } } : status === "all" ? {} : { status },
    orderBy: [{ occurredAt: "desc" }],
    take: 200,
    include: { steps: { orderBy: { createdAt: "asc" } } },
  });
  const who = await people(rows.flatMap((r) => [r.reportedById, ...r.steps.map((s) => s.byId)]));
  return rows.map((r) => ({
    id: r.id,
    ref: r.ref,
    title: r.title,
    description: r.description,
    category: r.category,
    severity: r.severity,
    status: r.status,
    occurredAt: r.occurredAt.toISOString(),
    reportedBy: nameOf(who, r.reportedById),
    riskId: r.riskId,
    resolution: r.resolution,
    steps: r.steps.map((s) => ({
      action: s.action,
      note: s.note,
      by: nameOf(who, s.byId),
      at: s.createdAt.toISOString(),
    })),
  }));
}

export async function incidentStep(
  actor: Actor,
  id: string,
  action: "note" | "escalate" | "resolve",
  note: string,
  riskId?: string | null,
) {
  assertExec(actor);
  const r = await prisma.govIncidentRecord.findUnique({ where: { id } });
  if (!r) fail(404, "Incident not found.");
  if (r.status === "resolved") fail(409, "This incident is already resolved.");
  if (action === "resolve") {
    const bad = resolveIncidentProblem(r.status, note);
    if (bad) fail(400, bad);
    await prisma.govIncidentRecord.update({
      where: { id },
      data: {
        status: "resolved",
        resolvedAt: new Date(),
        resolvedById: actor.id,
        resolution: note.trim(),
        steps: { create: { action: "resolved", note: note.trim(), byId: actor.id } },
      },
    });
  } else if (action === "escalate") {
    if (r.status === "escalated") fail(409, "This incident is already escalated.");
    await prisma.govIncidentRecord.update({
      where: { id },
      data: {
        status: "escalated",
        escalatedAt: new Date(),
        escalatedById: actor.id,
        steps: { create: { action: "escalated", note: note.trim() || null, byId: actor.id } },
      },
    });
    await notify(await execIds(), `Incident ${r.ref} escalated`, r.title);
  } else {
    if (note.trim().length < 5 && !riskId) fail(400, "Write a note or choose a risk to link.");
    if (
      riskId &&
      !(await prisma.govRiskRecord.findUnique({ where: { id: riskId }, select: { id: true } }))
    )
      fail(404, "The linked risk was not found.");
    await prisma.govIncidentRecord.update({
      where: { id },
      data: {
        status: r.status === "reported" ? "investigating" : r.status,
        ...(riskId ? { riskId } : {}),
        steps: {
          create: { action: riskId ? "linked" : "note", note: note.trim() || null, byId: actor.id },
        },
      },
    });
  }
  await audit(actor, `INCIDENT_${action.toUpperCase()}`, "GovIncidentRecord", id);
  return { ok: true };
}
