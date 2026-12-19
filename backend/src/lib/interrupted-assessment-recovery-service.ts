// A43 MOB019 — interrupted assessment recovery: answers are autosaved on the server as the learner goes; after a call, crash or dropped signal the quiz reopens at the same question with saved answers and a fair amount of time (a short grace credit if the policy allows).
import { prisma } from "./prisma.js";
import { mergeAttempt, timeLeftAfterInterruption } from "./a43-mob-rules.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { fail, type Actor } from "./a43-kit.js";
async function assessmentOf(id: string) {
  const a = await prisma.assessment.findUnique({
    where: { id },
    select: { id: true, courseId: true, durationMinutes: true, closesAt: true },
  });
  if (!a) return fail(404, "Quiz not found.");
  return a;
}
export async function autosave(
  actor: Actor,
  assessmentId: string,
  input: {
    deviceId: string;
    answers: Record<string, unknown>;
    currentIndex: number;
    remainingSeconds?: number;
    savedAt?: string;
  },
  now = new Date(),
) {
  const a = await assessmentOf(assessmentId);
  await mustSeeCourse(actor, a.courseId);
  if (a.closesAt && now > new Date(a.closesAt.getTime() + 120_000))
    fail(409, "This quiz has closed.");
  if (Object.keys(input.answers).length > 500) fail(400, "Too many answers.");
  const cur = await prisma.a43AssessmentSnapshot.findUnique({
    where: { userId_assessmentId: { userId: actor.id, assessmentId } },
  });
  const local = {
    answers: input.answers,
    savedAt: input.savedAt ? new Date(input.savedAt) : now,
    currentIndex: input.currentIndex,
  };
  const m = mergeAttempt(
    cur
      ? {
          answers: cur.answers as Record<string, unknown>,
          savedAt: cur.savedAt,
          currentIndex: cur.currentIndex,
        }
      : null,
    local,
  );
  const data = {
    answers: m.answers as never,
    currentIndex: m.currentIndex,
    remainingSeconds: input.remainingSeconds ?? cur?.remainingSeconds ?? null,
    deviceId: input.deviceId,
    savedAt: now,
  };
  await prisma.a43AssessmentSnapshot.upsert({
    where: { userId_assessmentId: { userId: actor.id, assessmentId } },
    create: { userId: actor.id, assessmentId, ...data },
    update: data,
  });
  return { saved: true, answered: Object.keys(m.answers).length, conflicts: m.conflicts };
}
export async function recover(
  actor: Actor,
  assessmentId: string,
  now = new Date(),
  policy: "keep_running" | "grace" = "grace",
) {
  const a = await assessmentOf(assessmentId);
  await mustSeeCourse(actor, a.courseId);
  const s = await prisma.a43AssessmentSnapshot.findUnique({
    where: { userId_assessmentId: { userId: actor.id, assessmentId } },
  });
  if (!s) return { recoverable: false };
  const endsAt = new Date(
    now.getTime() + (s.remainingSeconds ?? (a.durationMinutes ?? 0) * 60) * 1000,
  );
  const t =
    s.remainingSeconds == null
      ? { remainingSeconds: null, credited: 0 }
      : timeLeftAfterInterruption(
          new Date(s.savedAt.getTime() + s.remainingSeconds * 1000),
          s.savedAt,
          now,
          policy,
        );
  return {
    recoverable: true,
    answers: s.answers,
    currentIndex: s.currentIndex,
    remainingSeconds: t.remainingSeconds,
    creditedSeconds: t.credited,
    savedAt: s.savedAt,
    endsAt,
    closesAt: a.closesAt,
  };
}
export async function clear(actor: Actor, assessmentId: string) {
  const r = await prisma.a43AssessmentSnapshot.deleteMany({
    where: { userId: actor.id, assessmentId },
  });
  return { cleared: r.count };
}
export async function staleSnapshots(maxAgeDays = 14, now = new Date()) {
  const r = await prisma.a43AssessmentSnapshot.deleteMany({
    where: { savedAt: { lt: new Date(now.getTime() - maxAgeDays * 86_400_000) } },
  });
  return { deleted: r.count };
}
