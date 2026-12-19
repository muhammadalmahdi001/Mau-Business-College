// A43 MOB017 — sync conflict resolution: when a queued action disagrees with what the server already has, a per-kind rule decides (progress only moves forward, completions are never undone, notes keep both versions, newer quiz answer wins) and the outcome is stored so the learner can see what happened.
import { prisma } from "./prisma.js";
import { resolveConflict, type SyncOp } from "./a43-mob-rules.js";
import { mustStudent } from "./a43-mob-core.js";
import { fail, type Actor } from "./a43-kit.js";
async function serverValue(
  actor: Actor,
  sid: string,
  o: SyncOp,
): Promise<{ value: unknown; at: Date | null }> {
  if (o.kind === "lesson_complete") {
    const p = await prisma.lessonProgress.findUnique({
      where: { studentId_lessonId: { studentId: sid, lessonId: o.entityId } },
    });
    return { value: !!p?.completedAt, at: p?.completedAt ?? null };
  }
  const last = await prisma.a43SyncOp.findFirst({
    where: {
      userId: actor.id,
      kind: o.kind,
      entityId: o.entityId,
      status: { in: ["applied", "conflict"] },
    },
    orderBy: { clientAt: "desc" },
  });
  const v = (last?.payload as Record<string, unknown> | undefined) ?? {};
  return {
    value:
      o.kind === "lesson_progress"
        ? v.percent
        : o.kind === "note_save"
          ? v.text
          : o.kind === "bookmark"
            ? v.on
            : (v.value ?? v.answer ?? v.text),
    at: last?.clientAt ?? null,
  };
}
const clientValue = (o: SyncOp) =>
  o.kind === "lesson_complete"
    ? true
    : o.kind === "lesson_progress"
      ? o.payload.percent
      : o.kind === "note_save"
        ? o.payload.text
        : o.kind === "bookmark"
          ? o.payload.on
          : (o.payload.value ?? o.payload.answer ?? o.payload.text);
export async function resolveAndApply(actor: Actor, deviceId: string, o: SyncOp) {
  const sid = await mustStudent(actor);
  const srv = await serverValue(actor, sid, o);
  const r = resolveConflict(o.kind, { value: clientValue(o), at: o.clientAt }, srv);
  if (o.kind === "lesson_complete" && r.winner !== "server")
    await prisma.lessonProgress.upsert({
      where: { studentId_lessonId: { studentId: sid, lessonId: o.entityId } },
      create: { studentId: sid, lessonId: o.entityId, completedAt: o.clientAt },
      update: {},
    });
  if (o.kind === "quiz_answer" && o.payload.assessmentId) {
    const snap = await prisma.a43AssessmentSnapshot.findUnique({
      where: {
        userId_assessmentId: { userId: actor.id, assessmentId: String(o.payload.assessmentId) },
      },
    });
    if (snap && r.winner === "server") {
      /* a newer server answer stays */
    }
  }
  const stored = {
    ...o.payload,
    ...(o.kind === "note_save"
      ? { text: r.value }
      : o.kind === "lesson_progress"
        ? { percent: r.value }
        : {}),
  };
  await prisma.a43SyncOp.create({
    data: {
      userId: actor.id,
      deviceId,
      opId: o.opId,
      kind: o.kind,
      entityId: o.entityId,
      payload: stored as never,
      clientAt: o.clientAt,
      status: r.conflict ? "conflict" : "applied",
      conflict: r.conflict
        ? ({
            winner: r.winner,
            reason: r.reason,
            clientValue: clientValue(o),
            serverValue: srv.value,
          } as never)
        : undefined,
    },
  });
  return r;
}
export async function open(actor: Actor) {
  const rows = await prisma.a43SyncOp.findMany({
    where: { userId: actor.id, status: "conflict" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((r) => ({
    opId: r.opId,
    kind: r.kind,
    entityId: r.entityId,
    ...(r.conflict as object),
    at: r.createdAt,
  }));
}
export async function acknowledge(actor: Actor, opId: string, keep: "mine" | "server") {
  const r = await prisma.a43SyncOp.findUnique({
    where: { userId_opId: { userId: actor.id, opId } },
  });
  if (!r || r.status !== "conflict") return fail(404, "No open conflict with that id.");
  const c = r.conflict as { clientValue?: unknown; serverValue?: unknown };
  if (keep === "mine" && r.kind === "note_save")
    await prisma.a43SyncOp.create({
      data: {
        userId: actor.id,
        deviceId: r.deviceId,
        opId: `${opId}-keep`,
        kind: "note_save",
        entityId: r.entityId,
        payload: { text: c.clientValue } as never,
        clientAt: new Date(),
        status: "applied",
      },
    });
  await prisma.a43SyncOp.update({ where: { id: r.id }, data: { status: "resolved" } });
  return { resolved: opId, kept: keep };
}
