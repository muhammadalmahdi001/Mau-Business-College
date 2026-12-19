// B3 BRD-016 — schedule periodic review of institutional policies, remind owners, record outcomes.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  bandFor,
  CYCLES,
  daysUntil,
  nextDue,
  OUTCOMES,
  outcomeProblem,
  scheduleProblem,
  shouldRemind,
} from "./gov-policy-review-rules.js";

const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
const gate = (a: Actor, write = false) =>
  assertBusinessRecordAccess(a, "governance_registers", { write });
export const options = () => ({ cycles: CYCLES, outcomes: OUTCOMES });

export async function policyChoices(actor: Actor) {
  await gate(actor);
  const docs = await prisma.policyDocument.findMany({
    orderBy: { title: "asc" },
    take: 300,
    select: { id: true, title: true, category: true, version: true },
  });
  const taken = new Set(
    (
      await prisma.govPolicyReview.findMany({
        where: { status: "active", policyDocumentId: { not: null } },
        select: { policyDocumentId: true },
      })
    ).map((r) => r.policyDocumentId),
  );
  return docs.map((d) => ({
    id: d.id,
    title: d.title,
    category: d.category,
    version: d.version,
    scheduled: taken.has(d.id),
  }));
}

export async function schedule(
  actor: Actor,
  i: {
    policyDocumentId?: string | null;
    policyTitle?: string;
    ownerId: string;
    cycleMonths: number;
    nextReviewAt: string;
  },
) {
  await gate(actor, true);
  let title = i.policyTitle?.trim() ?? "";
  if (i.policyDocumentId) {
    const d = await prisma.policyDocument.findUnique({
      where: { id: i.policyDocumentId },
      select: { title: true },
    });
    if (!d) fail(404, "That policy document was not found.");
    title = d.title;
    if (
      await prisma.govPolicyReview.findFirst({
        where: { policyDocumentId: i.policyDocumentId, status: "active" },
      })
    )
      fail(409, "This policy is already on the review schedule.");
  }
  const next = new Date(i.nextReviewAt);
  const bad = scheduleProblem({
    title,
    cycleMonths: i.cycleMonths,
    nextReviewAt: next,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The policy owner was not found.");
  const row = await prisma.govPolicyReview.create({
    data: {
      policyTitle: title,
      policyDocumentId: i.policyDocumentId ?? null,
      ownerId: i.ownerId,
      cycleMonths: i.cycleMonths,
      nextReviewAt: next,
      createdById: actor.id,
    },
  });
  await notify(
    [i.ownerId],
    "You own a policy review",
    `${title} is due for review on ${next.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "POLICY_REVIEW_SCHEDULED", "GovPolicyReview", row.id, { title });
  return { id: row.id };
}

export async function board(actor: Actor, band?: string) {
  await gate(actor);
  const now = new Date();
  const rows = await prisma.govPolicyReview.findMany({
    where: { status: "active" },
    orderBy: { nextReviewAt: "asc" },
    take: 300,
    include: { outcomes: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  const who = await people(rows.map((r) => r.ownerId));
  const shaped = rows.map((r) => ({
    id: r.id,
    policy: r.policyTitle,
    owner: nameOf(who, r.ownerId),
    ownerId: r.ownerId,
    cycleMonths: r.cycleMonths,
    nextReviewAt: r.nextReviewAt.toISOString(),
    daysLeft: daysUntil(r.nextReviewAt, now),
    band: bandFor(r.nextReviewAt, now),
    lastReviewedAt: r.lastReviewedAt?.toISOString() ?? null,
    lastOutcome: r.outcomes[0]?.outcome ?? null,
  }));
  return {
    counts: {
      overdue: shaped.filter((s) => s.band === "overdue").length,
      due_soon: shaped.filter((s) => s.band === "due_soon").length,
      on_track: shaped.filter((s) => s.band === "on_track").length,
    },
    rows: band ? shaped.filter((s) => s.band === band) : shaped,
  };
}

export async function mine(actor: Actor) {
  const rows = await prisma.govPolicyReview.findMany({
    where: { ownerId: actor.id, status: "active" },
    orderBy: { nextReviewAt: "asc" },
  });
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    policy: r.policyTitle,
    nextReviewAt: r.nextReviewAt.toISOString(),
    daysLeft: daysUntil(r.nextReviewAt, now),
    band: bandFor(r.nextReviewAt, now),
  }));
}

export async function recordOutcome(
  actor: Actor,
  id: string,
  i: { outcome: string; note: string },
) {
  const r = await prisma.govPolicyReview.findUnique({ where: { id } });
  if (!r) fail(404, "Review not found.");
  const bad = outcomeProblem({
    status: r.status,
    outcome: i.outcome,
    note: i.note,
    ownerId: r.ownerId,
    actorId: actor.id,
    actorIsExec: EXEC.includes(actor.role),
  });
  if (bad) fail(r.status !== "active" ? 409 : 400, bad);
  const now = new Date();
  const due = nextDue(i.outcome, now, r.cycleMonths);
  await prisma.$transaction([
    prisma.govPolicyReviewOutcome.create({
      data: {
        reviewId: id,
        outcome: i.outcome,
        note: i.note.trim(),
        previousDue: r.nextReviewAt,
        newDue: due,
        reviewedById: actor.id,
      },
    }),
    prisma.govPolicyReview.update({
      where: { id },
      data: {
        lastReviewedAt: now,
        nextReviewAt: due ?? r.nextReviewAt,
        status: due ? "active" : "retired",
        lastReminderAt: null,
      },
    }),
  ]);
  await audit(actor, "POLICY_REVIEWED", "GovPolicyReview", id, { outcome: i.outcome });
  return { nextReviewAt: due?.toISOString() ?? null };
}

export async function history(actor: Actor, id: string) {
  await gate(actor);
  const rows = await prisma.govPolicyReviewOutcome.findMany({
    where: { reviewId: id },
    orderBy: { createdAt: "desc" },
  });
  const who = await people(rows.map((r) => r.reviewedById));
  return rows.map((o) => ({
    id: o.id,
    outcome: o.outcome,
    note: o.note,
    previousDue: o.previousDue.toISOString(),
    newDue: o.newDue?.toISOString() ?? null,
    by: nameOf(who, o.reviewedById),
    at: o.createdAt.toISOString(),
  }));
}

/** Daily job: remind owners of overdue or soon-due policies, at most once a week each. */
export async function dueReviewReminders() {
  const now = new Date();
  const horizon = new Date(now.getTime() + 30 * 86_400_000);
  const rows = await prisma.govPolicyReview.findMany({
    where: { status: "active", nextReviewAt: { lte: horizon } },
  });
  let sent = 0;
  for (const r of rows) {
    if (!shouldRemind(r.nextReviewAt, r.lastReminderAt, now)) continue;
    const overdue = r.nextReviewAt < now;
    await notify(
      [r.ownerId],
      overdue ? "Policy review overdue" : "Policy review due soon",
      `${r.policyTitle} ${overdue ? "was due" : "is due"} on ${r.nextReviewAt.toISOString().slice(0, 10)}.`,
    );
    await prisma.govPolicyReview.update({ where: { id: r.id }, data: { lastReminderAt: now } });
    sent += 1;
  }
  return { checked: rows.length, sent };
}
