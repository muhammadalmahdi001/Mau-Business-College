// A45 INTG007 — master timetable integration: slots from the scheduling system are validated, matched to courses, checked for room and trainer double-bookings, and stored by external id so a re-import updates instead of duplicating; conflicts are listed for the timetable officer and slots that vanish from the feed are cancelled.
import { prisma } from "./prisma.js";
import { slotProblems, slotConflicts, type SlotIn } from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  mustRegistryIntg,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

export async function importSlots(
  actor: Actor,
  slots: SlotIn[],
  opts: { source: string; dryRun?: boolean; fullFeed?: boolean },
) {
  mustRegistryIntg(actor);
  if (!slots.length) fail(400, "Send at least one slot.");
  if (slots.length > 3000) fail(400, "Send at most 3,000 slots at a time.");
  if (!/^[a-z0-9_-]{2,30}$/i.test(opts.source))
    fail(400, "Name the source system (letters, digits, - or _).");
  const rejected: { row: number; externalId: string; problems: string[] }[] = [];
  const ok: (SlotIn & { startsAtD: Date; endsAtD: Date })[] = [];
  const ids = new Set<string>();
  for (const [i, s] of slots.entries()) {
    const p = slotProblems(s);
    if (ids.has(s.externalId)) p.push("externalId appears twice.");
    ids.add(s.externalId);
    if (p.length) rejected.push({ row: i + 1, externalId: s.externalId, problems: p });
    else ok.push({ ...s, startsAtD: new Date(s.startsAt), endsAtD: new Date(s.endsAt) });
  }
  const conflicts = slotConflicts(
    ok.map((s) => ({
      externalId: s.externalId,
      venue: s.venue,
      trainerUserId: s.trainerUserId,
      startsAt: s.startsAtD,
      endsAt: s.endsAtD,
    })),
  );
  const dry = opts.dryRun ?? true;
  if (!dry) {
    const codes = [...new Set(ok.map((s) => s.courseCode).filter(Boolean) as string[])];
    const courses = codes.length
      ? await prisma.course.findMany({
          where: { unit: { code: { in: codes } } },
          select: { id: true, unit: { select: { code: true } } },
          take: 2000,
        })
      : [];
    const idOf = new Map(courses.map((c) => [c.unit.code, c.id]));
    const run = await prisma.a45IntgTimetableRun.create({
      data: {
        source: opts.source,
        actorId: actor.id,
        received: slots.length,
        applied: ok.length,
        rejected: rejected.length,
        conflicts: conflicts.size,
      },
    });
    for (const s of ok) {
      const data = {
        courseCode: s.courseCode ?? null,
        courseId: s.courseCode ? (idOf.get(s.courseCode) ?? null) : null,
        title: s.title.trim(),
        kind: s.kind ?? "lecture",
        venue: s.venue ?? null,
        trainerUserId: s.trainerUserId ?? null,
        startsAt: s.startsAtD,
        endsAt: s.endsAtD,
        status: "active",
        conflicts: (conflicts.get(s.externalId) ?? []) as never,
        runId: run.id,
        updatedAt: new Date(),
      };
      const hit = await prisma.a45IntgTimetableSlot.findFirst({
        where: { source: opts.source, externalId: s.externalId },
      });
      if (hit) await prisma.a45IntgTimetableSlot.update({ where: { id: hit.id }, data });
      else
        await prisma.a45IntgTimetableSlot.create({
          data: { source: opts.source, externalId: s.externalId, ...data },
        });
    }
    let cancelled = 0;
    if (opts.fullFeed)
      cancelled = (
        await prisma.a45IntgTimetableSlot.updateMany({
          where: {
            source: opts.source,
            status: "active",
            externalId: { notIn: [...ids] },
            startsAt: { gt: new Date() },
          },
          data: { status: "cancelled", updatedAt: new Date() },
        })
      ).count;
    await audit(actor.id, "intg.timetable.import", "A45IntgTimetableRun", run.id, {
      applied: ok.length,
      rejected: rejected.length,
    });
    await reportOutcome("sis-timetable", rejected.length < slots.length);
    return {
      dryRun: false,
      applied: ok.length,
      rejected,
      conflicts: [...conflicts].map(([externalId, with_]) => ({ externalId, with: with_ })),
      cancelled,
    };
  }
  return {
    dryRun: true,
    wouldApply: ok.length,
    rejected,
    conflicts: [...conflicts].map(([externalId, with_]) => ({ externalId, with: with_ })),
  };
}
export async function conflicts(actor: Actor) {
  mustViewIntg(actor);
  return (
    await prisma.a45IntgTimetableSlot.findMany({
      where: { status: "active", NOT: { conflicts: { equals: [] } } },
      orderBy: { startsAt: "asc" },
      take: 500,
    })
  ).filter((s) => (s.conflicts as string[]).length);
}
export async function upcoming(actor: Actor, days = 14, now = new Date()) {
  return prisma.a45IntgTimetableSlot.findMany({
    where: {
      status: "active",
      startsAt: { gte: now, lt: new Date(now.getTime() + bounded(days, 14, 1, 120) * 86_400_000) },
    },
    orderBy: { startsAt: "asc" },
    take: 1000,
    select: {
      id: true,
      title: true,
      kind: true,
      venue: true,
      startsAt: true,
      endsAt: true,
      courseId: true,
    },
  });
  void actor;
}
export async function runs(actor: Actor, limit = 20) {
  mustViewIntg(actor);
  return prisma.a45IntgTimetableRun.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
  });
}
