// A43 MOB015 — offline progress tracking: lesson completions and reading progress recorded without a connection are accepted later with their original timestamps, counted once, and shown as "pending sync" until they land.
import { prisma } from "./prisma.js";
import { opProblems, orderOps, type SyncOp } from "./a43-mob-rules.js";
import { mustStudent } from "./a43-mob-core.js";
import { type Actor } from "./a43-kit.js";
export async function ingest(
  actor: Actor,
  deviceId: string,
  events: {
    opId: string;
    lessonId: string;
    kind: "lesson_complete" | "lesson_progress";
    percent?: number;
    at: string;
  }[],
  now = new Date(),
) {
  const sid = await mustStudent(actor);
  const ops: SyncOp[] = events.map((e) => ({
    opId: e.opId,
    kind: e.kind,
    entityId: e.lessonId,
    payload: { percent: e.percent ?? 100 },
    clientAt: new Date(e.at),
  }));
  const results: { opId: string; status: string; reason?: string }[] = [];
  for (const o of orderOps(ops)) {
    const bad = opProblems(o, now);
    if (bad) {
      results.push({ opId: o.opId, status: "rejected", reason: bad });
      continue;
    }
    if (
      await prisma.a43SyncOp.findUnique({
        where: { userId_opId: { userId: actor.id, opId: o.opId } },
      })
    ) {
      results.push({ opId: o.opId, status: "duplicate" });
      continue;
    }
    const lesson = await prisma.lesson.findUnique({
      where: { id: o.entityId },
      select: { id: true },
    });
    if (!lesson) {
      results.push({ opId: o.opId, status: "rejected", reason: "Lesson not found." });
      continue;
    }
    if (o.kind === "lesson_complete")
      await prisma.lessonProgress.upsert({
        where: { studentId_lessonId: { studentId: sid, lessonId: o.entityId } },
        create: { studentId: sid, lessonId: o.entityId, completedAt: o.clientAt },
        update: {},
      });
    await prisma.a43SyncOp.create({
      data: {
        userId: actor.id,
        deviceId,
        opId: o.opId,
        kind: o.kind,
        entityId: o.entityId,
        payload: o.payload as never,
        clientAt: o.clientAt,
        status: "applied",
      },
    });
    results.push({ opId: o.opId, status: "applied" });
  }
  return { results, applied: results.filter((r) => r.status === "applied").length };
}
export async function pending(actor: Actor) {
  const sid = await mustStudent(actor);
  const ops = await prisma.a43SyncOp.findMany({
    where: { userId: actor.id, kind: { in: ["lesson_complete", "lesson_progress"] } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return {
    sid,
    recent: ops.map((o) => ({
      opId: o.opId,
      lessonId: o.entityId,
      kind: o.kind,
      clientAt: o.clientAt,
      syncedAt: o.createdAt,
      delayMinutes: Math.round((o.createdAt.getTime() - o.clientAt.getTime()) / 60_000),
    })),
  };
}
