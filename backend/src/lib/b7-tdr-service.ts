// B7 QMS-007 training delivery observations: observer scores a session, shares it, trainer acknowledges or disputes, actions are tracked.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean, addDays } from "./b6-util.js";
import * as R from "./b7-tdr-rules.js";

export const OBSERVERS = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const VIEWERS = [...OBSERVERS, "AUDITOR", "TRAINER"] as const;
const isObserver = (a: Actor) => (OBSERVERS as readonly string[]).includes(a.role);

type Row = Awaited<ReturnType<typeof prisma.b7DeliveryObservation.findMany>>[number];
function shape(
  o: Row,
  who: Map<string, { name: string }>,
  actions: {
    observationId: string;
    id: string;
    action: string;
    dueAt: Date;
    doneAt: Date | null;
    doneNote: string | null;
  }[],
  now: Date,
) {
  const mine = actions.filter((a) => a.observationId === o.id);
  return {
    id: o.id,
    code: o.code,
    trainer: nameOf(who, o.trainerUserId),
    trainerUserId: o.trainerUserId,
    observer: nameOf(who, o.observerId),
    unitLabel: o.unitLabel,
    mode: o.mode,
    observedAt: o.observedAt,
    durationMin: o.durationMin,
    scores: o.scores as R.Scores,
    comments: o.comments as Record<string, string>,
    strengths: o.strengths,
    improvements: o.improvements,
    overall: o.overall,
    band: o.band,
    status: o.status,
    sharedAt: o.sharedAt,
    acknowledgedAt: o.acknowledgedAt,
    trainerComment: o.trainerComment,
    reobserveBy: o.reobserveBy,
    ack: o.status === "shared" ? R.acknowledgeState(o.sharedAt, now) : null,
    actions: mine.map((a) => ({
      id: a.id,
      action: a.action,
      dueAt: a.dueAt,
      doneAt: a.doneAt,
      doneNote: a.doneNote,
      late: !a.doneAt && a.dueAt.getTime() < now.getTime(),
    })),
  };
}

export async function board(actor: Actor, filter: { trainerId?: string; status?: string } = {}) {
  may(VIEWERS, actor, "Observations are visible to quality staff and the trainer observed.");
  const now = new Date();
  const own = actor.role === "TRAINER";
  const rows = await prisma.b7DeliveryObservation.findMany({
    where: {
      ...(own ? { trainerUserId: actor.id, status: { not: "draft" } } : {}),
      ...(filter.trainerId && !own ? { trainerUserId: filter.trainerId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    orderBy: { observedAt: "desc" },
    take: 300,
  });
  const actions = await prisma.b7ObservationAction.findMany({
    where: { observationId: { in: rows.map((r) => r.id) } },
  });
  const who = await people(rows.flatMap((r) => [r.trainerUserId, r.observerId]));
  const items = rows.map((r) => shape(r, who, actions, now));
  const trainers = own
    ? []
    : await prisma.user.findMany({
        where: { role: "TRAINER", isActive: true },
        select: { id: true },
      });
  const missed = own
    ? []
    : R.uncovered(
        trainers,
        rows.filter((r) => r.status !== "draft"),
        now,
      );
  const tw = await people(missed.map((m) => m.id));
  return {
    items,
    canObserve: isObserver(actor),
    criteria: R.CRITERIA,
    modes: R.MODES,
    bands: R.BANDS,
    tally: {
      shared: items.filter((i) => i.status === "shared").length,
      unacknowledged: items.filter((i) => i.ack === "overdue").length,
      disputed: items.filter((i) => i.status === "disputed").length,
      actionsLate: items.reduce((n, i) => n + i.actions.filter((a) => a.late).length, 0),
      reobserveDue: items.filter(
        (i) => i.reobserveBy && new Date(i.reobserveBy) < now && i.status !== "closed",
      ).length,
    },
    averages: R.criterionAverages(items.filter((i) => i.status !== "draft").map((i) => i.scores)),
    notObserved: missed.map((m) => ({ id: m.id, name: nameOf(tw, m.id) })),
  };
}
export async function trainers(actor: Actor) {
  may(OBSERVERS, actor, "Only observers choose a trainer.");
  const t = await prisma.user.findMany({
    where: { role: "TRAINER", isActive: true },
    select: { id: true },
  });
  const who = await people(t.map((x) => x.id));
  return {
    items: t
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
async function monthLoad(trainerUserId: string, at: Date, exceptId?: string) {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  return prisma.b7DeliveryObservation.count({
    where: {
      trainerUserId,
      observedAt: { gte: start, lt: end },
      status: { not: "draft" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
}
export type Input = R.Draft & { trainerUserId: string; courseId?: string | null };
export async function save(actor: Actor, i: Input, id?: string) {
  may(OBSERVERS, actor, "Only quality staff, heads and coordinators observe sessions.");
  if (i.trainerUserId === actor.id) fail(400, "You cannot observe your own session.");
  const trainer = await prisma.user.findFirst({
    where: { id: i.trainerUserId, role: "TRAINER" },
    select: { id: true },
  });
  if (!trainer) fail(404, "That trainer was not found.");
  const bad = R.draftProblem(i);
  if (bad) fail(400, bad);
  if (i.observedAt.getTime() > Date.now() + 86_400_000)
    fail(400, "The observation date is in the future.");
  const overall = R.mean(i.scores);
  const data = {
    trainerUserId: i.trainerUserId,
    courseId: i.courseId ?? null,
    unitLabel: clean(i.unitLabel),
    mode: i.mode,
    observedAt: i.observedAt,
    durationMin: i.durationMin,
    scores: i.scores,
    comments: i.comments,
    strengths: i.strengths.trim(),
    improvements: i.improvements.trim(),
    overall,
    band: R.bandOf(overall && Object.keys(i.scores).length === R.CRITERIA.length ? overall : null),
  };
  if (id) {
    const cur = await prisma.b7DeliveryObservation.findUnique({ where: { id } });
    if (!cur) fail(404, "Observation not found.");
    if (cur.observerId !== actor.id) fail(403, "Only the observer can edit this observation.");
    if (cur.status !== "draft") fail(409, "A shared observation can no longer be edited.");
    await prisma.b7DeliveryObservation.update({ where: { id }, data });
    return { id };
  }
  const code = await nextCode("b7DeliveryObservation", "OBS");
  const row = await prisma.b7DeliveryObservation.create({
    data: { ...data, code, observerId: actor.id },
  });
  await audit(actor, "OBS_DRAFT", "B7DeliveryObservation", row.id);
  return { id: row.id, code };
}
export async function share(actor: Actor, id: string) {
  may(OBSERVERS, actor, "Only an observer can share an observation.");
  const o = await prisma.b7DeliveryObservation.findUnique({ where: { id } });
  if (!o) fail(404, "Observation not found.");
  if (o.observerId !== actor.id) fail(403, "Only the observer can share this observation.");
  if (o.status !== "draft") fail(409, "This observation was already shared.");
  const bad = R.shareProblem(
    {
      observedAt: o.observedAt,
      durationMin: o.durationMin,
      unitLabel: o.unitLabel,
      mode: o.mode,
      scores: o.scores as R.Scores,
      comments: o.comments as Record<string, string>,
      strengths: o.strengths,
      improvements: o.improvements,
    },
    new Date(),
  );
  if (bad) fail(400, bad);
  if ((await monthLoad(o.trainerUserId, o.observedAt, o.id)) >= R.MAX_PER_MONTH)
    fail(
      409,
      `This trainer already has ${R.MAX_PER_MONTH} observations that month. Observing more often stops being useful.`,
    );
  const now = new Date();
  await prisma.b7DeliveryObservation.update({
    where: { id },
    data: { status: "shared", sharedAt: now, reobserveBy: R.reobserveBy(o.band, o.observedAt) },
  });
  await notify(
    [o.trainerUserId],
    "A session observation was shared with you",
    `Observation ${o.code} is ready. Please read it and respond within 7 days.`,
  );
  await audit(actor, "OBS_SHARE", "B7DeliveryObservation", id, { band: o.band });
  return { shared: true, band: o.band, reobserveBy: R.reobserveBy(o.band, o.observedAt) };
}
export async function respond(
  actor: Actor,
  id: string,
  kind: "acknowledge" | "dispute",
  comment: string,
) {
  const o = await prisma.b7DeliveryObservation.findUnique({ where: { id } });
  if (!o || o.status === "draft") fail(404, "Observation not found.");
  if (o.trainerUserId !== actor.id) fail(403, "Only the trainer observed can respond.");
  if (o.status !== "shared") fail(409, "This observation has already been answered.");
  if (kind === "dispute" && comment.trim().length < 30)
    fail(400, "Say what you disagree with in at least 30 characters.");
  await prisma.b7DeliveryObservation.update({
    where: { id },
    data: {
      status: kind === "dispute" ? "disputed" : "acknowledged",
      acknowledgedAt: new Date(),
      trainerComment: comment.trim() || null,
    },
  });
  await notify(
    [o.observerId],
    `Observation ${o.code} ${kind === "dispute" ? "disputed" : "acknowledged"}`,
    kind === "dispute"
      ? "The trainer has disagreed with the observation. Please review."
      : "The trainer has read the observation.",
  );
  await audit(actor, kind === "dispute" ? "OBS_DISPUTE" : "OBS_ACK", "B7DeliveryObservation", id);
  return { status: kind === "dispute" ? "disputed" : "acknowledged" };
}
export async function addAction(actor: Actor, id: string, i: { action: string; dueAt: Date }) {
  may(OBSERVERS, actor, "Only observers set follow-up actions.");
  const o = await prisma.b7DeliveryObservation.findUnique({ where: { id } });
  if (!o || o.status === "draft") fail(404, "Share the observation first.");
  if (o.status === "closed") fail(409, "This observation is closed.");
  if (i.action.trim().length < 15) fail(400, "Describe the action in at least 15 characters.");
  const bad = R.actionDueProblem(i.dueAt, o.observedAt, o.reobserveBy, new Date());
  if (bad) fail(400, bad);
  const a = await prisma.b7ObservationAction.create({
    data: { observationId: id, action: clean(i.action), dueAt: i.dueAt, createdById: actor.id },
  });
  await notify(
    [o.trainerUserId],
    "A follow-up action was set",
    `Observation ${o.code} has a new action due ${i.dueAt.toISOString().slice(0, 10)}.`,
  );
  return { id: a.id };
}
export async function completeAction(actor: Actor, actionId: string, note: string) {
  const a = await prisma.b7ObservationAction.findUnique({ where: { id: actionId } });
  if (!a) fail(404, "Action not found.");
  const o = await prisma.b7DeliveryObservation.findUnique({ where: { id: a.observationId } });
  if (!o) fail(404, "Observation not found.");
  if (o.trainerUserId !== actor.id && !isObserver(actor))
    fail(403, "Only the trainer or an observer can mark this done.");
  if (a.doneAt) fail(409, "Already done.");
  if (note.trim().length < 15) fail(400, "Say what was done in at least 15 characters.");
  await prisma.b7ObservationAction.update({
    where: { id: actionId },
    data: { doneAt: new Date(), doneNote: note.trim() },
  });
  return { done: true };
}
export async function close(actor: Actor, id: string) {
  may(OBSERVERS, actor, "Only an observer closes an observation.");
  const o = await prisma.b7DeliveryObservation.findUnique({ where: { id } });
  if (!o) fail(404, "Observation not found.");
  if (o.status === "draft") fail(409, "Share it first.");
  if (o.status === "closed") fail(409, "Already closed.");
  if (o.status === "shared") fail(409, "Wait for the trainer to acknowledge or dispute.");
  const open = await prisma.b7ObservationAction.count({
    where: { observationId: id, doneAt: null },
  });
  if (open) fail(409, `${open} action(s) are still open.`);
  if (
    R.needsAction(o.band) &&
    (await prisma.b7ObservationAction.count({ where: { observationId: id } })) === 0
  )
    fail(
      409,
      "A session that needs improvement must have at least one action before it is closed.",
    );
  await prisma.b7DeliveryObservation.update({
    where: { id },
    data: { status: "closed", closedAt: new Date(), closedById: actor.id },
  });
  return { closed: true };
}
/** Nudge trainers who have not answered a shared observation for more than 7 days. */
export async function chase(actor: Actor) {
  may(OBSERVERS, actor, "Only observers send reminders.");
  const cutoff = addDays(new Date(), -7);
  const late = await prisma.b7DeliveryObservation.findMany({
    where: { status: "shared", sharedAt: { lt: cutoff } },
  });
  await notify(
    late.map((l) => l.trainerUserId),
    "Please respond to your observation",
    "A session observation has waited more than 7 days for your response.",
  );
  return { reminded: late.length };
}
