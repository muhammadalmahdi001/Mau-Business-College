// A34 QUIZ057 — network-disconnection handling: the sitting page sends a heartbeat; a long silence followed by a beat is recorded as a drop, the learner is given grace time (capped), and the last draft is restored.
import { prisma } from "./prisma.js";
import {
  classifyBeat,
  connectionSummary,
  DEFAULT_CONN_POLICY,
  insideGrace,
  type ConnEvent,
} from "./a34-quiz-rules.js";
import { audit, fail, teachingAssessment } from "./a34-kit.js";

type Actor = { id: string; role: string };
async function sittingStart(assessmentId: string, userId: string) {
  return (
    (await prisma.examSession.findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId: userId } },
      select: { startedAt: true, endedAt: true },
    })) ?? null
  );
}
async function eventsSince(
  assessmentId: string,
  userId: string,
  since: Date,
): Promise<ConnEvent[]> {
  return (
    await prisma.quizConnectionEvent.findMany({
      where: { assessmentId, studentUserId: userId, at: { gte: since } },
      orderBy: { at: "asc" },
      take: 2000,
    })
  ).map((e) => ({ kind: e.kind, at: e.at, meta: e.meta as ConnEvent["meta"] }));
}
/** Extra seconds this learner's current sitting is owed because of drops. Folded into the deadline everywhere via accommodationExtraMinutes. */
export async function graceSecondsForSitting(
  assessmentId: string,
  userId: string,
): Promise<number> {
  const s = await sittingStart(assessmentId, userId);
  if (!s || s.endedAt) return 0;
  return connectionSummary(await eventsSince(assessmentId, userId, s.startedAt)).graceSeconds;
}
export async function heartbeat(assessmentId: string, userId: string, now = new Date()) {
  const s = await sittingStart(assessmentId, userId);
  if (!s || s.endedAt) return fail(409, "No open attempt.");
  const ev = await eventsSince(assessmentId, userId, s.startedAt);
  const sum = connectionSummary(ev);
  const beat = classifyBeat(sum.lastBeatAt, now, DEFAULT_CONN_POLICY, sum.graceSeconds);
  if (beat.dropped) {
    await prisma.quizConnectionEvent.create({
      data: {
        assessmentId,
        studentUserId: userId,
        kind: "restored",
        at: now,
        meta: { gapSeconds: beat.gapSeconds, graceSeconds: beat.graceSeconds },
      },
    });
    await audit(userId, "QUIZ_CONNECTION_RESTORED", "Assessment", assessmentId, {
      gapSeconds: beat.gapSeconds,
      graceSeconds: beat.graceSeconds,
    });
  } else
    await prisma.quizConnectionEvent.create({
      data: { assessmentId, studentUserId: userId, kind: "heartbeat", at: now },
    });
  // keep the table small: drop this sitting's plain heartbeats older than the newest 20
  const old = await prisma.quizConnectionEvent.findMany({
    where: { assessmentId, studentUserId: userId, kind: "heartbeat", at: { gte: s.startedAt } },
    orderBy: { at: "desc" },
    skip: 20,
    select: { id: true },
    take: 500,
  });
  if (old.length)
    await prisma.quizConnectionEvent.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  const draft = beat.dropped
    ? await prisma.quizAttemptDraft.findUnique({
        where: { assessmentId_studentUserId: { assessmentId, studentUserId: userId } },
      })
    : null;
  const total = sum.graceSeconds + (beat.dropped ? beat.graceSeconds : 0);
  return {
    dropped: beat.dropped,
    gapSeconds: beat.gapSeconds,
    graceGivenSeconds: beat.graceSeconds,
    totalGraceSeconds: total,
    nextBeatInSeconds: 20,
    draft: draft
      ? {
          answers: draft.answers,
          flagged: draft.flagged,
          currentIndex: draft.currentIndex,
          savedAt: draft.updatedAt,
        }
      : null,
  };
}
/** The auto-submit sweep asks this before submitting an expired sitting: true = the learner is inside a grace window, leave it for now. */
export async function inGraceWindow(
  assessmentId: string,
  userId: string,
  startedAt: Date,
  now = new Date(),
) {
  return insideGrace(await eventsSince(assessmentId, userId, startedAt), now);
}
export async function connectionReport(assessmentId: string, actor: Actor) {
  await teachingAssessment(actor, assessmentId);
  const evs = await prisma.quizConnectionEvent.findMany({
    where: { assessmentId, kind: "restored" },
    orderBy: { at: "desc" },
    take: 2000,
  });
  const by = new Map<
    string,
    { studentUserId: string; drops: number; totalGapSeconds: number; graceSeconds: number }
  >();
  for (const e of evs) {
    const m = (e.meta ?? {}) as { gapSeconds?: number; graceSeconds?: number };
    const r = by.get(e.studentUserId) ?? {
      studentUserId: e.studentUserId,
      drops: 0,
      totalGapSeconds: 0,
      graceSeconds: 0,
    };
    r.drops++;
    r.totalGapSeconds += m.gapSeconds ?? 0;
    r.graceSeconds += m.graceSeconds ?? 0;
    by.set(e.studentUserId, r);
  }
  return {
    learnersWithDrops: by.size,
    learners: [...by.values()].sort((a, b) => b.drops - a.drops).slice(0, 100),
  };
}
