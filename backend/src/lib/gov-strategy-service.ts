// B2 BRD-003 — strategic-plan objectives with progress history.
import { prisma } from "./prisma.js";
import { assertCapability } from "./capability-matrix-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import {
  expectedProgress,
  lagging,
  objectiveCode,
  objectiveProblem,
  overdue,
  rollup,
  updateProblem,
} from "./gov-strategy-rules.js";

export async function create(
  actor: Actor,
  i: {
    title: string;
    description: string;
    perspective: string;
    ownerId: string;
    startDate: string;
    targetDate: string;
  },
) {
  await assertCapability(actor, "governance.objective.edit");
  const start = new Date(i.startDate);
  const target = new Date(i.targetDate);
  const bad = objectiveProblem({
    title: i.title,
    description: i.description,
    perspective: i.perspective,
    start,
    target,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: i.ownerId }, select: { id: true } })))
    fail(404, "Owner not found.");
  const year = start.getUTCFullYear();
  const seq =
    (await prisma.govObjective.count({ where: { code: { startsWith: `SP-${year}-` } } })) + 1;
  const o = await prisma.govObjective.create({
    data: {
      code: objectiveCode(year, seq),
      title: i.title.trim(),
      description: i.description.trim(),
      perspective: i.perspective,
      ownerId: i.ownerId,
      startDate: start,
      targetDate: target,
      createdById: actor.id,
      status: "not_started",
    },
  });
  await notify([i.ownerId], `You own objective ${o.code}`, o.title);
  await audit(actor, "OBJECTIVE_CREATE", "GovObjective", o.id, { code: o.code });
  return o;
}

export async function list(now = new Date()) {
  const rows = await prisma.govObjective.findMany({
    orderBy: [{ perspective: "asc" }, { code: "asc" }],
  });
  const who = await people(rows.map((r) => r.ownerId));
  return {
    summary: rollup(rows),
    objectives: rows.map((o) => ({
      id: o.id,
      code: o.code,
      title: o.title,
      description: o.description,
      perspective: o.perspective,
      owner: nameOf(who, o.ownerId),
      ownerId: o.ownerId,
      status: o.status,
      progress: o.progress,
      startDate: o.startDate,
      targetDate: o.targetDate,
      expected: expectedProgress(o.startDate, o.targetDate, now),
      lagging: lagging(o.progress, o.status, o.startDate, o.targetDate, now),
      overdue: overdue(o.status, o.targetDate, now),
    })),
  };
}

export async function detail(id: string) {
  const o = await prisma.govObjective.findUnique({
    where: { id },
    include: { updates: { orderBy: { createdAt: "desc" }, take: 50 } },
  });
  if (!o) fail(404, "Objective not found.");
  const who = await people(o.updates.map((u) => u.actorId));
  return {
    id: o.id,
    code: o.code,
    title: o.title,
    status: o.status,
    progress: o.progress,
    updates: o.updates.map((u) => ({
      id: u.id,
      progress: u.progress,
      status: u.status,
      note: u.note,
      by: nameOf(who, u.actorId),
      at: u.createdAt,
    })),
  };
}

export async function update(
  actor: Actor,
  id: string,
  i: { progress: number; status: string; note: string },
) {
  const o = await prisma.govObjective.findUnique({ where: { id } });
  if (!o) fail(404, "Objective not found.");
  if (o.ownerId !== actor.id) await assertCapability(actor, "governance.objective.edit");
  const bad = updateProblem({
    currentStatus: o.status,
    currentProgress: o.progress,
    progress: i.progress,
    status: i.status,
    note: i.note,
  });
  if (bad) fail(409, bad);
  await prisma.govObjective.update({
    where: { id },
    data: {
      progress: i.progress,
      status: i.status,
      updates: {
        create: { progress: i.progress, status: i.status, note: i.note.trim(), actorId: actor.id },
      },
    },
  });
  if (["at_risk", "off_track"].includes(i.status)) {
    const board = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] }, isActive: true },
      select: { id: true },
      take: 10,
    });
    await notify(
      board.map((b) => b.id),
      `Objective ${o.code} is ${i.status.replace("_", " ")}`,
      i.note.trim(),
    );
  }
  await audit(actor, "OBJECTIVE_UPDATE", "GovObjective", id, {
    progress: i.progress,
    status: i.status,
  });
  return { ok: true };
}
