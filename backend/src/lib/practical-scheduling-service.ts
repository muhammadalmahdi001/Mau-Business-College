// A33 CBA029 — practical assessment scheduling: sessions with an assessor, venue and capacity; assessor and venue clashes refused; candidates booked with capacity checks and told.
import { prisma } from "./prisma.js";
import { bookingProblem, practicalSessionProblem } from "./a33-cba-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";

export async function scheduleSession(
  input: {
    assessmentId: string;
    assessorId: string;
    venue: string;
    startsAt: Date;
    endsAt: Date;
    capacity: number;
  },
  actorId: string,
) {
  const overlap = {
    status: "scheduled",
    startsAt: { lt: input.endsAt },
    endsAt: { gt: input.startsAt },
  };
  const [aClash, vClash, a] = await Promise.all([
    prisma.practicalSession.count({ where: { ...overlap, assessorId: input.assessorId } }),
    prisma.practicalSession.count({ where: { ...overlap, venue: input.venue.trim() } }),
    prisma.assessment.findUnique({ where: { id: input.assessmentId }, select: { id: true } }),
  ]);
  if (!a) return fail(404, "Assessment not found.");
  const bad = practicalSessionProblem(
    { ...input, assessorClash: aClash > 0, venueClash: vClash > 0 },
    new Date(),
  );
  if (bad) fail(409, bad);
  const row = await prisma.practicalSession.create({
    data: { ...input, venue: input.venue.trim(), createdById: actorId },
  });
  await notify(
    input.assessorId,
    "Practical session scheduled",
    `${input.venue.trim()} at ${input.startsAt.toISOString().slice(0, 16).replace("T", " ")}.`,
  );
  await audit(actorId, "PRACTICAL_SESSION_SCHEDULED", "PracticalSession", row.id);
  return row;
}
export async function bookCandidate(sessionId: string, studentId: string, actorId: string) {
  const s = await prisma.practicalSession.findUnique({ where: { id: sessionId } });
  if (!s) return fail(404, "Session not found.");
  const [booked, already] = await Promise.all([
    prisma.practicalAttendance.count({ where: { sessionId, status: { not: "cancelled" } } }),
    prisma.practicalAttendance.findUnique({
      where: { sessionId_studentId: { sessionId, studentId } },
      select: { status: true },
    }),
  ]);
  const bad = bookingProblem({
    status: s.status,
    booked,
    capacity: s.capacity,
    already: !!already && already.status !== "cancelled",
  });
  if (bad) fail(409, bad);
  const row = await prisma.practicalAttendance.upsert({
    where: { sessionId_studentId: { sessionId, studentId } },
    create: { sessionId, studentId },
    update: { status: "booked" },
  });
  const uid = await userIdOfStudent(studentId);
  if (uid)
    await notify(
      uid,
      "Practical assessment booked",
      `${s.venue}, ${s.startsAt.toISOString().slice(0, 16).replace("T", " ")}.`,
    );
  await audit(actorId, "PRACTICAL_CANDIDATE_BOOKED", "PracticalAttendance", row.id);
  return row;
}
export async function cancelSession(sessionId: string, reason: string, actorId: string) {
  const s = await prisma.practicalSession.findUnique({ where: { id: sessionId } });
  if (!s || s.status !== "scheduled") return fail(404, "No active session.");
  if ((reason ?? "").trim().length < 8) fail(400, "Give the reason.");
  const cands = await prisma.practicalAttendance.findMany({
    where: { sessionId },
    select: { studentId: true },
  });
  await prisma.practicalSession.update({ where: { id: sessionId }, data: { status: "cancelled" } });
  for (const c of cands) {
    const uid = await userIdOfStudent(c.studentId);
    if (uid) await notify(uid, "Practical session cancelled", reason.trim());
  }
  await audit(actorId, "PRACTICAL_SESSION_CANCELLED", "PracticalSession", sessionId);
  return { ok: true, told: cands.length };
}
export const listSessions = (f: { assessmentId?: string; assessorId?: string }) =>
  prisma.practicalSession.findMany({
    where: {
      status: "scheduled",
      ...(f.assessmentId ? { assessmentId: f.assessmentId } : {}),
      ...(f.assessorId ? { assessorId: f.assessorId } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 300,
  });
