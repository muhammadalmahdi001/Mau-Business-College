// B2 ADS-015 — intake capacity per programme, and the live headcount against it.
import { prisma } from "./prisma.js";
import { fail, audit, staffNames, type Actor } from "./adm-common.js";
import {
  capacityProblem,
  capacityVerdict,
  rankWaitlist,
  type Verdict,
} from "./intake-capacity-rules.js";
import { nextIntakeKeys, intakeLabel, INTAKE_KEY } from "./admission-offer-rules.js";

export async function committedCount(programmeId: string, intakeKey: string): Promise<number> {
  return prisma.admOffer.count({
    where: { programmeId, intakeKey, status: { in: ["issued", "accepted"] } },
  });
}

export async function verdictFor(
  programmeId: string,
  intakeKey: string,
  adding = 0,
): Promise<Verdict & { capacity: number | null }> {
  const cap = await prisma.admIntakeCapacity.findUnique({
    where: { programmeId_intakeKey: { programmeId, intakeKey } },
  });
  if (!cap)
    return {
      level: "ok",
      remaining: Number.MAX_SAFE_INTEGER,
      utilisation: 0,
      message: "No capacity limit has been set for this intake.",
      capacity: null,
    };
  const v = capacityVerdict(cap.capacity, await committedCount(programmeId, intakeKey), adding);
  return { ...v, capacity: cap.capacity };
}

export async function setCapacity(
  actor: Actor,
  programmeId: string,
  intakeKey: string,
  capacity: number,
  note?: string,
) {
  if (!INTAKE_KEY.test(intakeKey)) fail(400, "Choose an intake such as 2027-JAN.");
  const bad = capacityProblem(capacity);
  if (bad) fail(400, bad);
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true },
  });
  if (!programme) fail(404, "Programme not found.");
  const row = await prisma.admIntakeCapacity.upsert({
    where: { programmeId_intakeKey: { programmeId, intakeKey } },
    create: { programmeId, intakeKey, capacity, note: note ?? null, updatedById: actor.id },
    update: { capacity, note: note ?? null, updatedById: actor.id },
  });
  await audit(actor, "CAPACITY_SET", programmeId, { intakeKey, capacity });
  return row;
}

export async function capacityBoard(now = new Date()) {
  const [programmes, caps] = await Promise.all([
    prisma.programme.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.admIntakeCapacity.findMany(),
  ]);
  const keys = new Set([...nextIntakeKeys(now, 3), ...caps.map((c) => c.intakeKey)]);
  const offers = await prisma.admOffer.groupBy({
    by: ["programmeId", "intakeKey", "status"],
    _count: { _all: true },
    where: { status: { in: ["issued", "accepted"] } },
  });
  const names = await staffNames(caps.map((c) => c.updatedById));
  const rows = [];
  for (const p of programmes) {
    for (const k of [...keys].sort()) {
      const cap = caps.find((c) => c.programmeId === p.id && c.intakeKey === k);
      const issued =
        offers.find((o) => o.programmeId === p.id && o.intakeKey === k && o.status === "issued")
          ?._count._all ?? 0;
      const accepted =
        offers.find((o) => o.programmeId === p.id && o.intakeKey === k && o.status === "accepted")
          ?._count._all ?? 0;
      if (!cap && issued + accepted === 0) continue;
      const v = cap ? capacityVerdict(cap.capacity, issued + accepted) : null;
      rows.push({
        programmeId: p.id,
        programme: p.name,
        intakeKey: k,
        intake: intakeLabel(k),
        capacity: cap?.capacity ?? null,
        issued,
        accepted,
        remaining: v?.remaining ?? null,
        utilisation: v?.utilisation ?? null,
        level: v?.level ?? "ok",
        note: cap?.note ?? null,
        updatedBy: cap ? (names.get(cap.updatedById) ?? "") : "",
      });
    }
  }
  return {
    intakes: [...keys].sort().map((k) => ({ key: k, label: intakeLabel(k) })),
    programmes,
    rows,
  };
}

export async function waitlist(programmeId: string) {
  const apps = await prisma.application.findMany({
    where: { programmeId, status: "WAITLISTED" },
    select: { id: true, refNumber: true, fullName: true, kcseGrade: true, createdAt: true },
  });
  const closed = await prisma.admClosure.findMany({
    where: { applicationId: { in: apps.map((a) => a.id) } },
    select: { applicationId: true },
  });
  const closedIds = new Set(closed.map((c) => c.applicationId));
  return rankWaitlist(apps.filter((a) => !closedIds.has(a.id)));
}
