// B3 ADS-013 — find duplicate applications and let an officer decide: merge (close the later one) or dismiss.
import { prisma } from "./prisma.js";
import { audit, fail, logEvent, staffNames, type Actor } from "./adm-common.js";
import {
  candidatePairs,
  confidence,
  decisionProblem,
  OPEN_THRESHOLD,
  scorePair,
  type AppLite,
  type Signal,
} from "./adm-duplicate-rules.js";

export async function scan(actor: Actor, days = 180) {
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 730) * 86_400_000);
  const rows = await prisma.application.findMany({
    where: { createdAt: { gte: since }, status: { not: "REJECTED" } },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      kcseIndex: true,
      programmeId: true,
      createdAt: true,
    },
    take: 5000,
  });
  const apps: AppLite[] = rows;
  let created = 0;
  for (const [a, b] of candidatePairs(apps)) {
    const { score, signals } = scorePair(a, b);
    if (score < OPEN_THRESHOLD) continue;
    const exists = await prisma.admDuplicateCase.findUnique({
      where: { applicationAId_applicationBId: { applicationAId: a.id, applicationBId: b.id } },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.admDuplicateCase.create({
      data: { applicationAId: a.id, applicationBId: b.id, score, signals },
    });
    created += 1;
  }
  await audit(actor, "DUPLICATE_SCAN", "scan", { checked: apps.length, created });
  return { checked: apps.length, created };
}

export async function cases(status = "open") {
  const rows = await prisma.admDuplicateCase.findMany({
    where: { status },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  const ids = rows.flatMap((r) => [r.applicationAId, r.applicationBId]);
  const apps = await prisma.application.findMany({
    where: { id: { in: ids } },
    include: { programme: { select: { name: true } } },
  });
  const byId = new Map(apps.map((a) => [a.id, a]));
  const names = await staffNames(rows.map((r) => r.decidedById));
  const card = (id: string) => {
    const a = byId.get(id);
    return a
      ? {
          id: a.id,
          refNumber: a.refNumber,
          name: a.fullName,
          email: a.email,
          phone: a.phone,
          programme: a.programme.name,
          status: a.status,
          appliedAt: a.createdAt.toISOString(),
        }
      : null;
  };
  return rows.map((r) => ({
    id: r.id,
    score: r.score,
    confidence: confidence(r.score),
    signals: r.signals as unknown as Signal[],
    a: card(r.applicationAId),
    b: card(r.applicationBId),
    status: r.status,
    decisionNote: r.decisionNote,
    decidedBy: r.decidedById ? (names.get(r.decidedById) ?? "") : "",
    decidedAt: r.decidedAt?.toISOString() ?? null,
  }));
}

export async function decide(actor: Actor, caseId: string, to: string, note: string) {
  const c = await prisma.admDuplicateCase.findUnique({ where: { id: caseId } });
  if (!c) fail(404, "Case not found.");
  const bad = decisionProblem(c.status, to, note);
  if (bad) fail(400, bad);
  const [a, b] = await Promise.all([
    prisma.application.findUnique({ where: { id: c.applicationAId } }),
    prisma.application.findUnique({ where: { id: c.applicationBId } }),
  ]);
  if (!a || !b) fail(409, "One of the applications no longer exists. Dismiss this case.");
  await prisma.$transaction(async (tx) => {
    await tx.admDuplicateCase.update({
      where: { id: caseId },
      data: { status: to, decisionNote: note.trim(), decidedById: actor.id, decidedAt: new Date() },
    });
    if (to === "merged") {
      const keep = a.createdAt <= b.createdAt ? a : b;
      const drop = keep.id === a.id ? b : a;
      const closed = await tx.admClosure.findUnique({
        where: { applicationId: drop.id },
        select: { id: true },
      });
      if (!closed) {
        const retainUntil = new Date();
        retainUntil.setUTCMonth(retainUntil.getUTCMonth() + 12);
        await tx.admClosure.create({
          data: {
            applicationId: drop.id,
            kind: "closed_by_staff",
            reason: `Duplicate of ${keep.refNumber}. ${note.trim()}`,
            closedById: actor.id,
            retentionMonths: 12,
            retainUntil,
          },
        });
      }
    }
  });
  if (to === "merged") {
    const keep = a.createdAt <= b.createdAt ? a : b;
    const drop = keep.id === a.id ? b : a;
    await logEvent(drop.id, "closed_duplicate", "Application closed as a duplicate", {
      detail: `Your earlier application ${keep.refNumber} continues.`,
      actor,
    });
    await logEvent(keep.id, "duplicate_merged", "A duplicate application was closed", {
      detail: `Application ${drop.refNumber} was closed.`,
      actor,
      visible: false,
    });
  }
  await audit(actor, `DUPLICATE_${to.toUpperCase()}`, c.applicationAId, {
    caseId,
    other: c.applicationBId,
  });
  return { ok: true };
}

export async function summary() {
  const g = await prisma.admDuplicateCase.groupBy({ by: ["status"], _count: { _all: true } });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  return { open: n("open"), merged: n("merged"), dismissed: n("dismissed") };
}

/** Called when a new application is submitted or viewed: the likely duplicates of one application. */
export async function possibleDuplicatesOf(applicationId: string) {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      kcseIndex: true,
      programmeId: true,
      createdAt: true,
    },
  });
  if (!app) fail(404, "Application not found.");
  const others = await prisma.application.findMany({
    where: {
      id: { not: app.id },
      OR: [
        { email: { equals: app.email, mode: "insensitive" } },
        { phone: app.phone },
        ...(app.kcseIndex ? [{ kcseIndex: app.kcseIndex }] : []),
        { fullName: { equals: app.fullName, mode: "insensitive" as const } },
      ],
    },
    select: {
      id: true,
      refNumber: true,
      fullName: true,
      email: true,
      phone: true,
      kcseIndex: true,
      programmeId: true,
      createdAt: true,
      status: true,
    },
    take: 20,
  });
  return others
    .map((o) => ({
      ...scorePair(app, o),
      id: o.id,
      refNumber: o.refNumber,
      name: o.fullName,
      status: o.status,
    }))
    .filter((o) => o.score >= 30)
    .sort((a, b) => b.score - a.score);
}
