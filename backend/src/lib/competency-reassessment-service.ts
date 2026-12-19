// A38 CMP018 — competency reassessment workflow. A learner who is "developing" asks to be reassessed, saying how they will prepare; a trainer or coordinator approves and schedules; after the attempt the
// result is recorded through the normal competency record (so prerequisites and the grading scale apply). The attempt limit is the institution policy "assessment.reassessMaxAttempts" (LMS027), with a
// 7-day preparation gap; beyond the limit the coordinator must decide.
import { prisma } from "./prisma.js";
import { audit, fail, notify, studentOf } from "./a35-kit.js";
import { REASSESS_FLOW, reassessProblem, LEVELS } from "./a38-cmp-rules.js";
import { policy } from "./learning-policy-service.js";
const DECIDERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "TRAINER",
  "EXAMINATION_OFFICER",
];
export async function request(
  userId: string,
  competencyId: string,
  reason: string,
  now = new Date(),
) {
  const st = await studentOf(userId),
    c = await prisma.competency.findUnique({
      where: { id: competencyId },
      select: { id: true, programmeId: true, name: true },
    });
  if (!c) return fail(404, "Competency not found.");
  const s = await prisma.student.findUnique({
    where: { id: st.id },
    select: { programmeId: true },
  });
  if (s?.programmeId !== c.programmeId)
    return fail(400, "That competency is not in your programme.");
  const [rec, past, max] = await Promise.all([
    prisma.competencyRecord.findFirst({
      where: { studentId: st.id, competencyId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.competencyReassessment.findMany({
      where: { studentId: st.id, competencyId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    policy<number>("assessment.reassessMaxAttempts"),
  ]);
  const done = past.filter((p) => p.status === "done"),
    bad = reassessProblem({
      currentLevel: rec?.level ?? null,
      attempts: done.length,
      maxAttempts: max,
      lastDoneAt: done[0]?.scheduledFor ?? null,
      reason,
      now,
      openRequest: past.some((p) => ["requested", "approved"].includes(p.status)),
    });
  if (bad) return fail(409, bad);
  const row = await prisma.competencyReassessment.create({
    data: { studentId: st.id, competencyId, attempt: done.length + 1, reason: reason.trim() },
  });
  const tr = await prisma.programme.findUnique({
    where: { id: c.programmeId },
    select: { name: true },
  });
  void tr;
  await audit(userId, "COMPETENCY_REASSESSMENT_REQUESTED", "CompetencyReassessment", row.id, {
    competencyId,
  });
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  o: { approve: boolean; scheduledFor?: Date; note?: string },
  now = new Date(),
) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.competencyReassessment.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  const to = o.approve ? "approved" : "declined";
  if (!(REASSESS_FLOW[r.status] ?? []).includes(to))
    return fail(409, `A ${r.status} request cannot be ${to}.`);
  if (o.approve && (!o.scheduledFor || o.scheduledFor <= now))
    return fail(400, "Give a future date for the reassessment.");
  if (!o.approve && (o.note ?? "").trim().length < 10) return fail(400, "Explain the refusal.");
  await prisma.competencyReassessment.update({
    where: { id },
    data: { status: to, decidedById: actor.id, scheduledFor: o.approve ? o.scheduledFor : null },
  });
  const st = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (st)
    await notify(
      st.userId,
      `Reassessment ${to}`,
      o.approve ? `Scheduled for ${o.scheduledFor!.toISOString().slice(0, 10)}.` : (o.note ?? ""),
    );
  await audit(
    actor.id,
    "COMPETENCY_REASSESSMENT_" + to.toUpperCase(),
    "CompetencyReassessment",
    id,
  );
  return { id, status: to };
}
export async function complete(
  actor: { id: string; role: string },
  id: string,
  level: string,
  score?: number,
) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Not allowed.");
  if (![...LEVELS, "auto"].includes(level))
    return fail(400, "Level is developing, competent, advanced or auto.");
  const r = await prisma.competencyReassessment.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  if (r.status !== "approved") return fail(409, "Only an approved reassessment can be completed.");
  const { recordCompetency } = await import("./curriculum-coverage-db.js");
  const rec = await recordCompetency(actor as never, {
    studentId: r.studentId,
    competencyId: r.competencyId,
    level,
    assessmentScore: score,
    evidenceSummary: `Reassessment attempt ${r.attempt}`,
  });
  const got = (rec as { record: { level: string } }).record.level;
  await prisma.competencyReassessment.update({
    where: { id },
    data: { status: "done", outcomeLevel: got },
  });
  await audit(actor.id, "COMPETENCY_REASSESSMENT_DONE", "CompetencyReassessment", id, {
    level: got,
  });
  return { id, outcomeLevel: got };
}
export async function withdraw(userId: string, id: string) {
  const st = await studentOf(userId),
    r = await prisma.competencyReassessment.findFirst({ where: { id, studentId: st.id } });
  if (!r) return fail(404, "No such request.");
  if (!(REASSESS_FLOW[r.status] ?? []).includes("withdrawn"))
    return fail(409, "It can no longer be withdrawn.");
  await prisma.competencyReassessment.update({ where: { id }, data: { status: "withdrawn" } });
  return { id, status: "withdrawn" };
}
export async function mine(userId: string) {
  const st = await studentOf(userId);
  return prisma.competencyReassessment.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export const queue = async (actor: { role: string }) =>
  DECIDERS.includes(actor.role)
    ? prisma.competencyReassessment.findMany({
        where: { status: { in: ["requested", "approved"] } },
        orderBy: { createdAt: "asc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
