// B3 ADS-015 — watch programme capacity: thresholds, alerts when intakes fill, and waitlist suggestions.
import { prisma } from "./prisma.js";
import { audit, fail, notifyStaff, staffNames, type Actor } from "./adm-common.js";
import {
  alertAction,
  DEFAULT_THRESHOLDS,
  effectiveCommitted,
  LEVEL_TEXT,
  levelFor,
  seatsForWaitlist,
  thresholdProblem,
  utilisation,
  type Level,
  type Thresholds,
} from "./adm-capacity-watch-rules.js";

async function thresholdMap(): Promise<{ all: Thresholds; byProgramme: Map<string, Thresholds> }> {
  const rows = await prisma.admCapacityThreshold.findMany();
  const toT = (r: (typeof rows)[number]): Thresholds => ({
    warnPct: r.warnPct,
    criticalPct: r.criticalPct,
    declineBufferPct: r.declineBufferPct,
  });
  const star = rows.find((r) => r.programmeId === "*");
  return {
    all: star ? toT(star) : DEFAULT_THRESHOLDS,
    byProgramme: new Map(
      rows.filter((r) => r.programmeId !== "*").map((r) => [r.programmeId, toT(r)]),
    ),
  };
}

async function lines() {
  const [caps, offers, programmes, { all, byProgramme }] = await Promise.all([
    prisma.admIntakeCapacity.findMany(),
    prisma.admOffer.findMany({
      where: { status: { in: ["issued", "accepted"] } },
      select: { programmeId: true, intakeKey: true },
    }),
    prisma.programme.findMany({ select: { id: true, name: true } }),
    thresholdMap(),
  ]);
  const names = new Map(programmes.map((p) => [p.id, p.name]));
  return caps.map((c) => {
    const t = byProgramme.get(c.programmeId) ?? all;
    const committed = offers.filter(
      (o) => o.programmeId === c.programmeId && o.intakeKey === c.intakeKey,
    ).length;
    const used = utilisation(committed, c.capacity);
    return {
      programmeId: c.programmeId,
      programme: names.get(c.programmeId) ?? "Programme",
      intakeKey: c.intakeKey,
      capacity: c.capacity,
      committed,
      free: Math.max(0, c.capacity - committed),
      used,
      level: levelFor(used, t),
      seatsForWaitlist: seatsForWaitlist(c.capacity, committed, t),
      thresholds: t,
    };
  });
}

export async function board() {
  const rows = await lines();
  const open = await prisma.admCapacityAlert.findMany({ where: { resolvedAt: null } });
  return rows
    .map((r) => {
      const alert = open.find(
        (a) => a.programmeId === r.programmeId && a.intakeKey === r.intakeKey,
      );
      return {
        ...r,
        levelText: LEVEL_TEXT[r.level],
        alertId: alert?.id ?? null,
        acknowledged: !!alert?.acknowledgedAt,
      };
    })
    .sort((a, b) => b.used - a.used);
}

/** Sweep: raise, escalate or resolve alerts to match the current offers. Safe to run on a schedule or from the screen. */
export async function sweep(actor: Actor) {
  const rows = await lines();
  const open = await prisma.admCapacityAlert.findMany({ where: { resolvedAt: null } });
  let raised = 0;
  let resolved = 0;
  for (const r of rows) {
    const current = open.find(
      (a) => a.programmeId === r.programmeId && a.intakeKey === r.intakeKey,
    );
    const act = alertAction((current?.level as Level | undefined) ?? null, r.level);
    if (act === "raise" || act === "escalate") {
      if (current)
        await prisma.admCapacityAlert.update({
          where: { id: current.id },
          data: { resolvedAt: new Date() },
        });
      await prisma.admCapacityAlert.create({
        data: {
          programmeId: r.programmeId,
          intakeKey: r.intakeKey,
          level: r.level,
          utilisation: r.used,
          committed: r.committed,
          capacity: r.capacity,
        },
      });
      raised += 1;
      await notifyStaff(
        ["REGISTRAR", "PRINCIPAL"],
        r.level === "critical" ? "Intake is full" : "Intake is nearly full",
        `${r.programme}, ${r.intakeKey}: ${r.committed} of ${r.capacity} seats committed (${r.used}%).`,
      );
    } else if (act === "resolve" && current) {
      await prisma.admCapacityAlert.update({
        where: { id: current.id },
        data: { resolvedAt: new Date() },
      });
      resolved += 1;
    }
  }
  await audit(actor, "CAPACITY_SWEEP", "capacity", { raised, resolved });
  return { checked: rows.length, raised, resolved };
}

export async function acknowledgeAlert(actor: Actor, id: string) {
  const a = await prisma.admCapacityAlert.findUnique({ where: { id } });
  if (!a || a.resolvedAt) fail(404, "Alert not found or already resolved.");
  if (a.acknowledgedAt) fail(409, "Already acknowledged.");
  return prisma.admCapacityAlert.update({
    where: { id },
    data: { acknowledgedById: actor.id, acknowledgedAt: new Date() },
  });
}

export async function alertHistory(days = 120) {
  const rows = await prisma.admCapacityAlert.findMany({
    where: { raisedAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    orderBy: { raisedAt: "desc" },
    take: 200,
  });
  const names = await staffNames(rows.map((r) => r.acknowledgedById));
  const progs = new Map(
    (
      await prisma.programme.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.programmeId))] } },
        select: { id: true, name: true },
      })
    ).map((p) => [p.id, p.name]),
  );
  return rows.map((r) => ({
    id: r.id,
    programme: progs.get(r.programmeId) ?? "Programme",
    intakeKey: r.intakeKey,
    level: r.level,
    used: r.utilisation,
    committed: r.committed,
    capacity: r.capacity,
    raisedAt: r.raisedAt.toISOString(),
    acknowledgedBy: r.acknowledgedById ? (names.get(r.acknowledgedById) ?? "") : "",
    resolved: !!r.resolvedAt,
  }));
}

export async function thresholds() {
  const { all, byProgramme } = await thresholdMap();
  const progs = await prisma.programme.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return {
    standard: all,
    programmes: progs.map((p) => ({ id: p.id, name: p.name, own: byProgramme.get(p.id) ?? null })),
  };
}

export async function setThresholds(actor: Actor, programmeId: string, t: Thresholds) {
  const bad = thresholdProblem(t);
  if (bad) fail(400, bad);
  if (programmeId !== "*") {
    const p = await prisma.programme.findUnique({
      where: { id: programmeId },
      select: { id: true },
    });
    if (!p) fail(404, "Programme not found.");
  }
  const row = await prisma.admCapacityThreshold.upsert({
    where: { programmeId },
    update: { ...t, updatedById: actor.id },
    create: { programmeId, ...t, updatedById: actor.id },
  });
  await audit(actor, "CAPACITY_THRESHOLDS", programmeId, { ...t });
  return row;
}

export async function clearThresholds(actor: Actor, programmeId: string) {
  if (programmeId === "*")
    fail(400, "The standard thresholds cannot be removed. Change them instead.");
  await prisma.admCapacityThreshold.deleteMany({ where: { programmeId } });
  await audit(actor, "CAPACITY_THRESHOLDS_CLEARED", programmeId, {});
  return { programmeId, cleared: true };
}

/** Waitlisted applicants in the order they applied, limited to the seats that can be offered now. */
export async function waitlistSuggestions(programmeId: string, intakeKey: string) {
  const row = (await lines()).find(
    (l) => l.programmeId === programmeId && l.intakeKey === intakeKey,
  );
  if (!row) fail(404, "No capacity is set for that intake.");
  const people = await prisma.application.findMany({
    where: { programmeId, status: "WAITLISTED" },
    orderBy: { createdAt: "asc" },
    select: { id: true, refNumber: true, fullName: true, createdAt: true },
  });
  const closed = new Set(
    (
      await prisma.admClosure.findMany({
        where: { applicationId: { in: people.map((p) => p.id) } },
        select: { applicationId: true },
      })
    ).map((c) => c.applicationId),
  );
  const open = people.filter((p) => !closed.has(p.id));
  const seats = row.seatsForWaitlist;
  return {
    programme: row.programme,
    intakeKey,
    seats,
    effectiveCommitted: effectiveCommitted(row.committed, row.thresholds),
    waiting: open.length,
    suggested: open
      .slice(0, seats)
      .map((p) => ({
        id: p.id,
        refNumber: p.refNumber,
        name: p.fullName,
        waitingSince: p.createdAt.toISOString(),
      })),
  };
}
