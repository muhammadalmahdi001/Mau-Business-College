// B7 QMS-020 policy review cycles: every policy gets an interval, an independent review, and an approved outcome that updates the policy record.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, clean, addDays } from "./b6-util.js";
import * as R from "./b7-prc-rules.js";

export const WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const READ = [
  ...WORK,
  "AUDITOR",
  "REGISTRAR",
  "HR_OFFICER",
  "ICT_ADMIN",
  "DEPARTMENT_HEAD",
  "BOARD_MEMBER",
] as const;

export async function board(actor: Actor) {
  may(READ, actor, "Policy reviews are visible to management and quality staff.");
  const now = new Date();
  const [policies, cycles, reviews] = await Promise.all([
    prisma.policyDocument.findMany({ orderBy: { title: "asc" }, take: 300 }),
    prisma.b7PolicyReviewCycle.findMany(),
    prisma.b7PolicyReview.findMany({ orderBy: { createdAt: "desc" }, take: 600 }),
  ]);
  const who = await people([...cycles.map((c) => c.ownerId), ...reviews.map((r) => r.reviewerId)]);
  const items = policies.map((p) => {
    const c = cycles.find((x) => x.policyId === p.id) ?? null;
    const rs = reviews.filter((r) => r.policyId === p.id);
    const open = rs.find((r) => r.status !== "complete") ?? null;
    return {
      id: p.id,
      title: p.title,
      category: p.category,
      version: p.version,
      effectiveDate: p.effectiveDate,
      cycle: c && {
        intervalMonths: c.intervalMonths,
        owner: nameOf(who, c.ownerId),
        ownerId: c.ownerId,
        nextReviewAt: c.nextReviewAt,
        lastReviewedAt: c.lastReviewedAt,
        status: c.status,
        state: c.status === "active" ? R.dueState(c.nextReviewAt, now) : "paused",
      },
      suggestedMonths: R.intervalFor(p.category),
      open: open && {
        id: open.id,
        reviewer: nameOf(who, open.reviewerId),
        reviewerId: open.reviewerId,
        dueAt: open.dueAt,
        status: open.status,
        outcome: open.outcome,
        summary: open.summary,
        revisionPlan: open.revisionPlan,
        revisionDue: open.revisionDue,
        late: open.dueAt.getTime() < now.getTime() && open.status === "open",
      },
      history: rs
        .filter((r) => r.status === "complete")
        .slice(0, 5)
        .map((r) => ({
          id: r.id,
          outcome: r.outcome,
          completedAt: r.completedAt,
          reviewer: nameOf(who, r.reviewerId),
          summary: r.summary,
        })),
    };
  });
  return {
    items,
    outcomes: R.OUTCOMES,
    consultees: R.CONSULTEES,
    canManage: (WORK as readonly string[]).includes(actor.role),
    tally: {
      withoutCycle: items.filter((i) => !i.cycle).length,
      overdue: items.filter((i) => i.cycle?.state === "overdue").length,
      dueSoon: items.filter((i) => i.cycle?.state === "due_soon").length,
      inReview: items.filter((i) => i.open).length,
    },
  };
}
export async function people_(actor: Actor) {
  may(READ, actor, "Policy reviews are visible to management and quality staff.");
  const u = await prisma.user.findMany({
    where: { isActive: true, role: { in: [...READ] as never[] } },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
export async function setCycle(
  actor: Actor,
  policyId: string,
  i: { intervalMonths: number; ownerId: string; firstReviewAt?: Date | null },
) {
  may(WORK, actor, "Only quality or senior staff set review cycles.");
  const p = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!p) fail(404, "Policy not found.");
  const bad = R.intervalProblem(i.intervalMonths);
  if (bad) fail(400, bad);
  const owner = await prisma.user.findFirst({
    where: { id: i.ownerId, isActive: true },
    select: { id: true },
  });
  if (!owner) fail(404, "Choose an owner from the list.");
  const base = p.effectiveDate ?? p.createdAt;
  const next = i.firstReviewAt ?? R.addMonths(base, i.intervalMonths);
  const row = await prisma.b7PolicyReviewCycle.upsert({
    where: { policyId },
    create: { policyId, intervalMonths: i.intervalMonths, ownerId: i.ownerId, nextReviewAt: next },
    update: {
      intervalMonths: i.intervalMonths,
      ownerId: i.ownerId,
      nextReviewAt: next,
      status: "active",
    },
  });
  await audit(actor, "PRC_CYCLE", "B7PolicyReviewCycle", row.id, {
    policyId,
    months: i.intervalMonths,
  });
  return { id: row.id, nextReviewAt: next };
}
export async function open(actor: Actor, policyId: string, i: { reviewerId: string; dueAt: Date }) {
  may(WORK, actor, "Only quality or senior staff open reviews.");
  const c = await prisma.b7PolicyReviewCycle.findUnique({ where: { policyId } });
  if (!c) fail(409, "Set a review cycle for this policy first.");
  if (c.status !== "active") fail(409, "This policy's review cycle is not active.");
  if (await prisma.b7PolicyReview.findFirst({ where: { policyId, status: { not: "complete" } } }))
    fail(409, "A review is already open for this policy.");
  const bad = R.openProblem(c.ownerId, i.reviewerId, i.dueAt, new Date());
  if (bad) fail(400, bad);
  const reviewer = await prisma.user.findFirst({
    where: { id: i.reviewerId, isActive: true },
    select: { id: true },
  });
  if (!reviewer) fail(404, "Choose a reviewer from the list.");
  const r = await prisma.b7PolicyReview.create({
    data: {
      cycleId: c.id,
      policyId,
      openedById: actor.id,
      reviewerId: i.reviewerId,
      dueAt: i.dueAt,
    },
  });
  const p = await prisma.policyDocument.findUnique({
    where: { id: policyId },
    select: { title: true },
  });
  await notify(
    [i.reviewerId, c.ownerId],
    "A policy review was opened",
    `“${p?.title}” is due for review by ${i.dueAt.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "PRC_OPEN", "B7PolicyReview", r.id, { policyId });
  return { id: r.id };
}
export async function complete(
  actor: Actor,
  reviewId: string,
  i: {
    outcome: string;
    summary: string;
    consulted: string[];
    revisionPlan?: string | null;
    revisionDue?: Date | null;
  },
) {
  const r = await prisma.b7PolicyReview.findUnique({ where: { id: reviewId } });
  if (!r) fail(404, "Review not found.");
  if (r.reviewerId !== actor.id) fail(403, "Only the assigned reviewer completes the review.");
  if (r.status !== "open") fail(409, "This review has already been completed.");
  const now = new Date();
  const bad = R.completeProblem({ ...i, now });
  if (bad) fail(400, bad);
  const needs = R.needsApproval(i.outcome);
  await prisma.b7PolicyReview.update({
    where: { id: reviewId },
    data: {
      outcome: i.outcome,
      summary: clean(i.summary),
      consulted: i.consulted,
      revisionPlan: i.outcome === "revise" ? clean(i.revisionPlan ?? "") : null,
      revisionDue: i.outcome === "revise" ? i.revisionDue : null,
      status: needs ? "awaiting_approval" : "complete",
      completedAt: needs ? null : now,
    },
  });
  if (!needs) await finish(r.cycleId, r.policyId, i.outcome, now);
  else {
    const approvers = await prisma.user.findMany({
      where: {
        role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as never[] },
        isActive: true,
        id: { not: actor.id },
      },
      select: { id: true },
    });
    await notify(
      approvers.map((u) => u.id),
      "A policy review needs approval",
      "A reviewer recommended revising or retiring a policy.",
    );
  }
  await audit(actor, "PRC_COMPLETE", "B7PolicyReview", reviewId, { outcome: i.outcome });
  return { status: needs ? "awaiting_approval" : "complete" };
}
async function finish(cycleId: string, policyId: string, outcome: string, now: Date) {
  const c = await prisma.b7PolicyReviewCycle.findUnique({ where: { id: cycleId } });
  if (!c) return;
  if (outcome === "retire")
    await prisma.b7PolicyReviewCycle.update({
      where: { id: cycleId },
      data: { status: "retired", lastReviewedAt: now },
    });
  else
    await prisma.b7PolicyReviewCycle.update({
      where: { id: cycleId },
      data: { lastReviewedAt: now, nextReviewAt: R.addMonths(now, c.intervalMonths) },
    });
  if (outcome === "revise")
    await prisma.policyDocument.update({
      where: { id: policyId },
      data: { version: { increment: 1 }, effectiveDate: now, approvedById: null },
    });
}
export async function approve(
  actor: Actor,
  reviewId: string,
  decision: "approve" | "return",
  note: string,
) {
  may(
    ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
    actor,
    "Only the Principal or Deputy Principal approves a revision or retirement.",
  );
  const r = await prisma.b7PolicyReview.findUnique({ where: { id: reviewId } });
  if (!r) fail(404, "Review not found.");
  if (r.status !== "awaiting_approval") fail(409, "This review is not waiting for approval.");
  const bad = R.approveProblem(r.reviewerId, actor.id);
  if (bad) fail(400, bad);
  if (decision === "return") {
    if (note.trim().length < 15) fail(400, "Say why it is returned in at least 15 characters.");
    await prisma.b7PolicyReview.update({
      where: { id: reviewId },
      data: {
        status: "open",
        outcome: null,
        summary: `${r.summary}\n[Returned: ${note.trim()}]`.slice(0, 1800),
      },
    });
    await notify([r.reviewerId], "A policy review was returned", note.trim());
    return { status: "open" };
  }
  const now = new Date();
  await prisma.b7PolicyReview.update({
    where: { id: reviewId },
    data: { status: "complete", approvedById: actor.id, approvedAt: now, completedAt: now },
  });
  await finish(r.cycleId, r.policyId, r.outcome ?? "reaffirm", now);
  await audit(actor, "PRC_APPROVE", "B7PolicyReview", reviewId, { outcome: r.outcome });
  return { status: "complete" };
}
/** Opens reviews for every policy that is overdue and has none, assigned to the first eligible reviewer other than the owner. */
export async function sweep(actor: Actor) {
  may(WORK, actor, "Only quality or senior staff start reviews.");
  const now = new Date();
  const due = await prisma.b7PolicyReviewCycle.findMany({
    where: { status: "active", nextReviewAt: { lte: addDays(now, 30) } },
  });
  let opened = 0;
  for (const c of due) {
    if (
      await prisma.b7PolicyReview.findFirst({
        where: { policyId: c.policyId, status: { not: "complete" } },
      })
    )
      continue;
    const rv = await prisma.user.findFirst({
      where: {
        isActive: true,
        id: { not: c.ownerId },
        role: { in: ["QA_OFFICER", "DEPUTY_PRINCIPAL"] as never[] },
      },
      select: { id: true },
    });
    if (!rv) continue;
    await prisma.b7PolicyReview.create({
      data: {
        cycleId: c.id,
        policyId: c.policyId,
        openedById: actor.id,
        reviewerId: rv.id,
        dueAt: addDays(now, 30),
      },
    });
    await notify(
      [rv.id, c.ownerId],
      "A policy review was opened",
      "A policy has reached its review date.",
    );
    opened++;
  }
  return { opened, checked: due.length };
}
