// A34 STU043 — offline learning sync. BLACK: the server side (idempotent batch of queued changes, conflict rules, per-operation results) is built and unit-tested, and the app keeps an offline queue (frontend/src/lib/offlineQueue.ts), but no browser, service worker or flaky network was available here to test the device side end to end.
import { prisma } from "./prisma.js";
import { dedupeBatch, MAX_SYNC_BATCH, staleAgainstServer, syncOpProblem } from "./a34-stu-rules.js";
import { addEntry } from "./learner-reflection-service.js";
import { rate } from "./self-assessment-service.js";
import { updateProgress } from "./learning-goals-service.js";
import { fail, myCourses } from "./a34-kit.js";

export type SyncOp = {
  clientOpId: string;
  kind: string;
  clientTime: Date;
  payload: Record<string, unknown>;
};
type Result = {
  clientOpId: string;
  status: "applied" | "duplicate" | "rejected" | "conflict";
  message?: string;
};
async function apply(
  userId: string,
  op: SyncOp,
): Promise<{ status: "applied" | "conflict"; message?: string }> {
  const p = op.payload;
  if (op.kind === "lesson_complete") {
    const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
    if (!st) return fail(403, "Learners only.");
    const lesson = await prisma.lesson.findUnique({
      where: { id: String(p.lessonId) },
      select: { id: true, module: { select: { courseId: true } } },
    });
    if (
      !lesson ||
      !(await myCourses(userId)).courses.some((c) => c.courseId === lesson.module?.courseId)
    )
      return fail(404, "Lesson not found.");
    if (
      await prisma.lessonProgress.findUnique({
        where: { studentId_lessonId: { studentId: st.id, lessonId: lesson.id } },
      })
    )
      return { status: "applied", message: "already complete" };
    await prisma.lessonProgress.create({
      data: { studentId: st.id, lessonId: lesson.id, completedAt: op.clientTime },
    });
    return { status: "applied" };
  }
  if (op.kind === "reflection_add") {
    await addEntry(userId, {
      prompt: String(p.prompt),
      body: String(p.body),
      courseId: (p.courseId as string) ?? null,
    });
    return { status: "applied" };
  }
  if (op.kind === "self_assessment") {
    await rate(userId, {
      courseId: String(p.courseId),
      outcomeId: String(p.outcomeId),
      rating: Number(p.rating),
    });
    return { status: "applied" };
  }
  if (op.kind === "goal_progress") {
    const g = await prisma.learningGoal.findUnique({ where: { id: String(p.goalId) } });
    if (g && staleAgainstServer(op.clientTime, g.achievedAt ?? null))
      return { status: "conflict", message: "The goal was changed on the server after this edit." };
    await updateProgress(userId, String(p.goalId), Number(p.progress));
    return { status: "applied" };
  }
  return fail(400, "Unknown change.");
}
export async function syncBatch(userId: string, raw: SyncOp[], now = new Date()) {
  if (!raw.length) fail(400, "Nothing to sync.");
  if (raw.length > MAX_SYNC_BATCH) fail(400, `Send at most ${MAX_SYNC_BATCH} changes at a time.`);
  const { ops, duplicates } = dedupeBatch(raw);
  const results: Result[] = duplicates.map((id) => ({
    clientOpId: id,
    status: "duplicate" as const,
  }));
  for (const op of ops.sort((a, b) => a.clientTime.getTime() - b.clientTime.getTime())) {
    const bad = syncOpProblem(op, now);
    if (bad) {
      results.push({ clientOpId: op.clientOpId, status: "rejected", message: bad });
      await record(userId, op, "rejected", bad);
      continue;
    }
    const seen = await prisma.offlineSyncOp.findUnique({
      where: { studentUserId_clientOpId: { studentUserId: userId, clientOpId: op.clientOpId } },
    });
    if (seen) {
      results.push({ clientOpId: op.clientOpId, status: "duplicate" });
      continue;
    }
    try {
      const r = await apply(userId, op);
      results.push({ clientOpId: op.clientOpId, status: r.status, message: r.message });
      await record(userId, op, r.status, r.message);
    } catch (e) {
      const m = (e as Error).message;
      results.push({ clientOpId: op.clientOpId, status: "rejected", message: m });
      await record(userId, op, "rejected", m);
    }
  }
  return {
    received: raw.length,
    applied: results.filter((r) => r.status === "applied").length,
    rejected: results.filter((r) => r.status === "rejected").length,
    conflicts: results.filter((r) => r.status === "conflict").length,
    duplicates: results.filter((r) => r.status === "duplicate").length,
    results,
    serverTime: now,
  };
}
const record = (userId: string, op: SyncOp, status: string, message?: string) =>
  prisma.offlineSyncOp
    .create({
      data: {
        studentUserId: userId,
        clientOpId: op.clientOpId,
        kind: op.kind,
        payload: op.payload as object,
        clientTime: op.clientTime,
        status,
        message: message ?? null,
      },
    })
    .catch(() => undefined);
