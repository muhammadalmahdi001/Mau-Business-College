// B2 HRM-015 — appraisal cycles, goals, self-assessment, manager review, finalising and acknowledgement.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./hr-common.js";
import {
  cycleProblem,
  goalsProblem,
  needsCalibration,
  ratingFor,
  reviewProblem,
  selfSubmitProblem,
  weighted,
  calibrationGap,
  type Goal,
} from "./hr-appraisal-rules.js";

const goalsOf = (j: unknown): Goal[] => (Array.isArray(j) ? (j as Goal[]) : []);

export async function createCycle(
  actor: Actor,
  i: { name: string; startDate: string; endDate: string },
) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all", { write: true });
  const bad = cycleProblem({
    name: i.name,
    start: new Date(i.startDate),
    end: new Date(i.endDate),
  });
  if (bad) fail(400, bad);
  if (await prisma.hrAppraisalCycle.findUnique({ where: { name: i.name.trim() } }))
    fail(409, "A cycle with this name already exists.");
  const c = await prisma.hrAppraisalCycle.create({
    data: {
      name: i.name.trim(),
      startDate: new Date(i.startDate),
      endDate: new Date(i.endDate),
      createdById: actor.id,
    },
  });
  await audit(actor, "CYCLE_CREATE", "HrAppraisalCycle", c.id, { name: c.name });
  return c;
}

export async function cycles(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all");
  const rows = await prisma.hrAppraisalCycle.findMany({
    orderBy: { startDate: "desc" },
    include: { appraisals: { select: { status: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate,
    endDate: c.endDate,
    status: c.status,
    total: c.appraisals.length,
    finalised: c.appraisals.filter((a) => ["finalised", "acknowledged"].includes(a.status)).length,
  }));
}

export async function assign(
  actor: Actor,
  cycleId: string,
  i: { staffUserId: string; reviewerId: string; goals: Goal[] },
) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all", { write: true });
  const cycle = await prisma.hrAppraisalCycle.findUnique({ where: { id: cycleId } });
  if (!cycle || cycle.status !== "open") fail(409, "This cycle is not open.");
  if (i.staffUserId === i.reviewerId) fail(400, "A person cannot review their own appraisal.");
  const bad = goalsProblem(i.goals);
  if (bad) fail(400, bad);
  if (
    (await prisma.user.count({
      where: { id: { in: [i.staffUserId, i.reviewerId] }, isActive: true },
    })) !== 2
  )
    fail(404, "Staff member or reviewer not found.");
  if (
    await prisma.hrAppraisal.findUnique({
      where: { cycleId_staffUserId: { cycleId, staffUserId: i.staffUserId } },
    })
  )
    fail(409, "This person already has an appraisal in this cycle.");
  const a = await prisma.hrAppraisal.create({
    data: {
      cycleId,
      staffUserId: i.staffUserId,
      reviewerId: i.reviewerId,
      goals: i.goals.map((g) => ({
        title: g.title.trim(),
        weight: g.weight,
        selfScore: null,
        managerScore: null,
      })),
    },
  });
  await notify(
    [i.staffUserId],
    "Your appraisal goals are set",
    `Open your appraisal for ${cycle.name} and write your self-assessment.`,
  );
  await notify(
    [i.reviewerId],
    "You are a reviewer",
    `You will review an appraisal in ${cycle.name}.`,
  );
  await audit(actor, "APPRAISAL_ASSIGN", "HrAppraisal", a.id, { cycleId });
  return a;
}

async function shape(
  a: Awaited<ReturnType<typeof prisma.hrAppraisal.findMany>>[number],
  cycleName: string,
  who: Map<string, { name: string }>,
) {
  const goals = goalsOf(a.goals);
  return {
    id: a.id,
    cycle: cycleName,
    staff: nameOf(who, a.staffUserId),
    staffUserId: a.staffUserId,
    reviewer: nameOf(who, a.reviewerId),
    reviewerId: a.reviewerId,
    status: a.status,
    goals,
    selfComment: a.selfComment,
    managerComment: a.managerComment,
    overallScore: a.overallScore,
    rating: a.rating,
    selfAverage: weighted(goals, "selfScore"),
    managerAverage: weighted(goals, "managerScore"),
    gap: calibrationGap(goals),
    needsCalibration:
      a.status !== "draft" && a.status !== "self_submitted" && needsCalibration(goals),
    acknowledgedAt: a.acknowledgedAt,
    staffResponse: a.staffResponse,
  };
}

export async function mine(userId: string) {
  const rows = await prisma.hrAppraisal.findMany({
    where: { staffUserId: userId },
    orderBy: { createdAt: "desc" },
  });
  const cy = await prisma.hrAppraisalCycle.findMany({
    where: { id: { in: rows.map((r) => r.cycleId) } },
  });
  const who = await people(rows.flatMap((r) => [r.staffUserId, r.reviewerId]));
  const names = new Map(cy.map((c) => [c.id, c.name]));
  return Promise.all(rows.map((r) => shape(r, names.get(r.cycleId) ?? "", who)));
}

export async function toReview(userId: string) {
  const rows = await prisma.hrAppraisal.findMany({
    where: { reviewerId: userId, status: { in: ["self_submitted", "reviewed"] } },
    orderBy: { createdAt: "asc" },
  });
  const cy = await prisma.hrAppraisalCycle.findMany({
    where: { id: { in: rows.map((r) => r.cycleId) } },
  });
  const who = await people(rows.flatMap((r) => [r.staffUserId, r.reviewerId]));
  const names = new Map(cy.map((c) => [c.id, c.name]));
  return Promise.all(rows.map((r) => shape(r, names.get(r.cycleId) ?? "", who)));
}

export async function cycleBoard(actor: Actor, cycleId: string) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all");
  const cycle = await prisma.hrAppraisalCycle.findUnique({ where: { id: cycleId } });
  if (!cycle) fail(404, "Cycle not found.");
  const rows = await prisma.hrAppraisal.findMany({
    where: { cycleId },
    orderBy: { createdAt: "asc" },
  });
  const who = await people(rows.flatMap((r) => [r.staffUserId, r.reviewerId]));
  return Promise.all(rows.map((r) => shape(r, cycle.name, who)));
}

async function load(id: string) {
  const a = await prisma.hrAppraisal.findUnique({ where: { id } });
  if (!a) fail(404, "Appraisal not found.");
  return a;
}

export async function selfSubmit(
  actor: Actor,
  id: string,
  input: { scores: number[]; comment: string },
) {
  const a = await load(id);
  if (a.staffUserId !== actor.id) fail(404, "Appraisal not found.");
  if (a.status !== "draft") fail(409, "You have already submitted your self-assessment.");
  const goals = goalsOf(a.goals);
  if (input.scores.length !== goals.length) fail(400, "Score every goal.");
  const scored = goals.map((g, n) => ({ ...g, selfScore: input.scores[n] }));
  const bad = selfSubmitProblem(scored, input.comment);
  if (bad) fail(400, bad);
  await prisma.hrAppraisal.update({
    where: { id },
    data: {
      goals: scored,
      selfComment: input.comment.trim(),
      status: "self_submitted",
      selfSubmittedAt: new Date(),
    },
  });
  await notify(
    [a.reviewerId],
    "An appraisal is ready for your review",
    "A staff member submitted their self-assessment.",
  );
  return { ok: true };
}

export async function review(
  actor: Actor,
  id: string,
  input: { scores: number[]; comment: string },
) {
  const a = await load(id);
  if (a.reviewerId !== actor.id) fail(404, "Appraisal not found.");
  if (a.status !== "self_submitted" && a.status !== "reviewed")
    fail(409, "This appraisal is not ready for review.");
  const goals = goalsOf(a.goals);
  if (input.scores.length !== goals.length) fail(400, "Score every goal.");
  const scored = goals.map((g, n) => ({ ...g, managerScore: input.scores[n] }));
  const bad = reviewProblem(scored, input.comment, actor.id, a.staffUserId);
  if (bad) fail(400, bad);
  const overall = weighted(scored, "managerScore");
  await prisma.hrAppraisal.update({
    where: { id },
    data: {
      goals: scored,
      managerComment: input.comment.trim(),
      status: "reviewed",
      reviewedAt: new Date(),
      overallScore: overall,
      rating: ratingFor(overall),
    },
  });
  return {
    ok: true,
    overall,
    rating: ratingFor(overall),
    needsCalibration: needsCalibration(scored),
  };
}

export async function finalise(actor: Actor, id: string) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all", { write: true });
  const a = await load(id);
  if (a.status !== "reviewed") fail(409, "Only a reviewed appraisal can be finalised.");
  if (a.reviewerId === actor.id)
    fail(409, "Someone other than the reviewer must finalise the appraisal.");
  if (a.staffUserId === actor.id) fail(409, "You cannot finalise your own appraisal.");
  await prisma.hrAppraisal.update({
    where: { id },
    data: { status: "finalised", finalisedAt: new Date(), finalisedById: actor.id },
  });
  await notify(
    [a.staffUserId],
    "Your appraisal is final",
    "Read the result and add your response.",
  );
  await audit(actor, "APPRAISAL_FINALISE", "HrAppraisal", id, { rating: a.rating });
  return { ok: true };
}

export async function acknowledge(actor: Actor, id: string, response?: string) {
  const a = await load(id);
  if (a.staffUserId !== actor.id) fail(404, "Appraisal not found.");
  if (a.status !== "finalised") fail(409, "Your appraisal is not ready to acknowledge.");
  await prisma.hrAppraisal.update({
    where: { id },
    data: {
      status: "acknowledged",
      acknowledgedAt: new Date(),
      staffResponse: response?.trim() || null,
    },
  });
  return { ok: true };
}

export async function closeCycle(actor: Actor, cycleId: string) {
  await assertBusinessRecordAccess(actor, "hr_appraisal_all", { write: true });
  if (!(await prisma.hrAppraisalCycle.findUnique({ where: { id: cycleId }, select: { id: true } })))
    fail(404, "Cycle not found."); // B4: was an unhandled P2025 (500)
  const open = await prisma.hrAppraisal.count({
    where: { cycleId, status: { in: ["draft", "self_submitted", "reviewed"] } },
  });
  if (open > 0) fail(409, `${open} appraisal${open === 1 ? " is" : "s are"} not finalised yet.`);
  await prisma.hrAppraisalCycle.update({ where: { id: cycleId }, data: { status: "closed" } });
  return { ok: true };
}
