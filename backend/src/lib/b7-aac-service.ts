// B7 ATT-014 attachment assessment coordination: trainer, employer supervisor and learner are lined up for each workplace assessment.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-aac-rules.js";

export const WORK = [
  "ATTACHMENT_OFFICER",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const OFFICE = [
  "ATTACHMENT_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;

async function authorised(userId: string, at: Date) {
  const n = await prisma.assessorAuthorization.count({
    where: { userId, status: "active", validFrom: { lte: at }, validTo: { gte: at } },
  });
  return n > 0;
}
export async function board(actor: Actor, status?: string) {
  may(WORK, actor, "Assessment coordination is for attachment and teaching staff.");
  const now = new Date();
  const own = actor.role === "TRAINER";
  const rows = await prisma.b7AttAssessment.findMany({
    where: { ...(own ? { assessorUserId: actor.id } : {}), ...(status ? { status } : {}) },
    orderBy: { scheduledAt: "asc" },
    take: 300,
  });
  const ps = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) } },
    include: {
      employer: { select: { name: true } },
      student: { select: { fullName: true, studentNumber: true } },
    },
  });
  const who = await people(rows.map((r) => r.assessorUserId));
  const items = rows.map((r) => {
    const p = ps.find((x) => x.id === r.placementId);
    const mustMiss = R.missed(r.status, r.scheduledAt, r.durationMin, now);
    return {
      id: r.id,
      placementId: r.placementId,
      kind: r.kind,
      student: p ? `${p.student.fullName} (${p.student.studentNumber})` : "",
      employer: p?.employer.name ?? "",
      assessor: nameOf(who, r.assessorUserId),
      mine: r.assessorUserId === actor.id,
      scheduledAt: r.scheduledAt,
      durationMin: r.durationMin,
      mode: r.mode,
      status: mustMiss ? "missed" : r.status,
      confirmed: !!r.supervisorConfirmedAt,
      rescheduleCount: r.rescheduleCount,
      outcome: r.outcome,
      score: r.score,
      note: r.note,
    };
  });
  return {
    kinds: R.KINDS,
    modes: R.MODES,
    limits: { maxReschedules: R.MAX_RESCHEDULES, noticeDays: R.MIN_NOTICE_DAYS },
    items,
    tally: {
      upcoming: items.filter(
        (i) => ["planned", "confirmed"].includes(i.status) && new Date(i.scheduledAt) > now,
      ).length,
      unconfirmed: items.filter((i) => i.status === "planned").length,
      missed: items.filter((i) => i.status === "missed").length,
      done: items.filter((i) => i.status === "done").length,
    },
  };
}
export async function placements(actor: Actor) {
  may(WORK, actor, "Assessment coordination is for attachment and teaching staff.");
  const ps = await prisma.attachmentPlacement.findMany({
    where: { status: { in: ["pending", "active"] } },
    include: {
      employer: { select: { name: true } },
      student: { select: { fullName: true, studentNumber: true } },
    },
    orderBy: { endDate: "asc" },
    take: 300,
  });
  return {
    items: ps.map((p) => ({
      id: p.id,
      label: `${p.student.fullName} at ${p.employer.name}`,
      startDate: p.startDate,
      endDate: p.endDate,
    })),
  };
}
async function facts(placementId: string, now: Date) {
  const p = await prisma.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!p) fail(404, "Placement not found.");
  const logs = await prisma.logbookEntry.count({ where: { placementId } }).catch(() => 0);
  const fb = await prisma.b6SupervisorFeedback.count({ where: { placementId } });
  const weeks = Math.max(0, Math.floor((now.getTime() - p.startDate.getTime()) / (7 * 86_400_000)));
  return { p, logs, fb, weeks };
}
export async function schedule(
  actor: Actor,
  i: {
    placementId: string;
    kind: string;
    at: Date;
    mode: string;
    durationMin: number;
    assessorUserId?: string;
  },
) {
  may(WORK, actor, "Only attachment or teaching staff schedule assessments.");
  const now = new Date();
  const assessor = i.assessorUserId ?? actor.id;
  if (assessor !== actor.id && !(OFFICE as readonly string[]).includes(actor.role))
    fail(403, "Only the attachment office assigns another assessor.");
  const f = await facts(i.placementId, now);
  const existing = await prisma.b7AttAssessment.count({
    where: {
      placementId: i.placementId,
      kind: i.kind,
      status: { in: ["planned", "confirmed", "done"] },
    },
  });
  const bad = R.scheduleProblem({
    kind: i.kind,
    at: i.at,
    mode: i.mode,
    durationMin: i.durationMin,
    placement: { start: f.p.startDate, end: f.p.endDate, status: f.p.status },
    now,
    hasAuthorisation: await authorised(assessor, i.at),
    logbookEntries: f.logs,
    weeksElapsed: f.weeks,
    midFeedbackIn: f.fb > 0,
    existingOfKind: existing,
  });
  if (bad) fail(400, bad);
  const near = await prisma.b7AttAssessment.findMany({
    where: {
      status: { in: ["planned", "confirmed"] },
      scheduledAt: {
        gte: new Date(i.at.getTime() - 6 * 3_600_000),
        lte: new Date(i.at.getTime() + 6 * 3_600_000),
      },
      OR: [{ assessorUserId: assessor }, { placementId: i.placementId }],
    },
    select: { scheduledAt: true, durationMin: true },
  });
  if (R.clash(i.at, i.durationMin, near))
    fail(409, "That time clashes with another assessment for the assessor or the learner.");
  const row = await prisma.b7AttAssessment.create({
    data: {
      placementId: i.placementId,
      kind: i.kind,
      assessorUserId: assessor,
      scheduledAt: i.at,
      durationMin: i.durationMin,
      mode: i.mode,
      createdById: actor.id,
    },
  });
  await notify(
    [assessor],
    "Workplace assessment scheduled",
    `A ${i.kind} assessment is set for ${i.at.toISOString().slice(0, 16).replace("T", " ")}.`,
  );
  await audit(actor, "AAC_SCHEDULE", "B7AttAssessment", row.id);
  return { id: row.id };
}
async function load(id: string) {
  const a = await prisma.b7AttAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "Assessment not found.");
  return a;
}
export async function reschedule(actor: Actor, id: string, at: Date, reason: string) {
  may(WORK, actor, "Only attachment or teaching staff reschedule.");
  const a = await load(id);
  if (a.assessorUserId !== actor.id && !(OFFICE as readonly string[]).includes(actor.role))
    fail(403, "Only the assessor or the attachment office moves this.");
  const bad = R.rescheduleProblem(a.rescheduleCount, a.status, at, new Date());
  if (bad) fail(400, bad);
  if (reason.trim().length < 10) fail(400, "Give a reason in at least 10 characters.");
  const p = await prisma.attachmentPlacement.findUnique({ where: { id: a.placementId } });
  const w = R.windowFor(a.kind, { start: p!.startDate, end: p!.endDate })!;
  if (at < w.from || at > w.to)
    fail(400, "The new time falls outside the allowed window for this assessment.");
  const near = await prisma.b7AttAssessment.findMany({
    where: {
      id: { not: id },
      status: { in: ["planned", "confirmed"] },
      scheduledAt: {
        gte: new Date(at.getTime() - 6 * 3_600_000),
        lte: new Date(at.getTime() + 6 * 3_600_000),
      },
      OR: [{ assessorUserId: a.assessorUserId }, { placementId: a.placementId }],
    },
    select: { scheduledAt: true, durationMin: true },
  });
  if (R.clash(at, a.durationMin, near)) fail(409, "That time clashes with another assessment.");
  await prisma.b7AttAssessment.update({
    where: { id },
    data: {
      scheduledAt: at,
      status: "planned",
      supervisorConfirmedAt: null,
      rescheduleCount: { increment: 1 },
    },
  });
  await audit(actor, "AAC_RESCHEDULE", "B7AttAssessment", id);
  return { rescheduleCount: a.rescheduleCount + 1 };
}
export async function confirm(actor: Actor, id: string) {
  may(WORK, actor, "Only attachment or teaching staff record confirmation.");
  const a = await load(id);
  if (a.status !== "planned") fail(409, "Only a planned assessment can be confirmed.");
  const bad = R.confirmProblem(a.scheduledAt, new Date());
  if (bad) fail(400, bad);
  await prisma.b7AttAssessment.update({
    where: { id },
    data: { status: "confirmed", supervisorConfirmedAt: new Date() },
  });
  return { status: "confirmed" };
}
export async function cancel(actor: Actor, id: string, reason: string) {
  may(WORK, actor, "Only attachment or teaching staff cancel.");
  const a = await load(id);
  if (!["planned", "confirmed"].includes(a.status))
    fail(409, "This assessment is already finished.");
  if (a.assessorUserId !== actor.id && !(OFFICE as readonly string[]).includes(actor.role))
    fail(403, "Only the assessor or the attachment office cancels this.");
  if (reason.trim().length < 15) fail(400, "Give a reason in at least 15 characters.");
  await prisma.b7AttAssessment.update({
    where: { id },
    data: { status: "cancelled", note: reason.trim() },
  });
  return { status: "cancelled" };
}
export async function record(
  actor: Actor,
  id: string,
  i: { outcome: string; score: number | null; note: string },
) {
  const a = await load(id);
  if (a.assessorUserId !== actor.id) fail(403, "Only the assessor records the outcome.");
  if (!["planned", "confirmed"].includes(a.status))
    fail(409, "This assessment already has a final status.");
  const now = new Date();
  const bad = R.outcomeProblem({
    ...i,
    at: a.scheduledAt,
    now,
    confirmed: !!a.supervisorConfirmedAt,
  });
  if (bad) fail(400, bad);
  await prisma.b7AttAssessment.update({
    where: { id },
    data: {
      status: "done",
      outcome: i.outcome,
      score: i.score,
      note: i.note.trim(),
      recordedAt: now,
    },
  });
  if (i.outcome === "not_yet") {
    await prisma.b7AttFollowUp
      .create({
        data: {
          sourceType: "assessment",
          sourceId: id,
          placementId: a.placementId,
          action: `Reassess after a ${a.kind} assessment was not yet competent`,
          ownerId: actor.id,
          dueAt: new Date(now.getTime() + 14 * 86_400_000),
          createdById: actor.id,
        },
      })
      .catch(() => null);
  }
  await audit(actor, "AAC_RECORD", "B7AttAssessment", id, { outcome: i.outcome });
  return { status: "done", reassessmentFollowUp: i.outcome === "not_yet" };
}
export async function markMissed(actor: Actor) {
  may(OFFICE, actor, "Only the attachment office closes missed assessments.");
  const rows = await prisma.b7AttAssessment.findMany({
    where: { status: { in: ["planned", "confirmed"] } },
  });
  const now = new Date();
  const ids = rows
    .filter((r) => R.missed(r.status, r.scheduledAt, r.durationMin, now))
    .map((r) => r.id);
  if (ids.length)
    await prisma.b7AttAssessment.updateMany({
      where: { id: { in: ids } },
      data: { status: "missed" },
    });
  return { marked: ids.length };
}
