// A38 CMP029 — competency moderation workflows. A competency decision (the assessor's proposed level) can be sent to a second marker for moderation: the moderator must be a different person, either confirms
// or changes the level (a change needs a written reason), and only the moderated level is written to the learner's competency record. A sample size helper picks how many decisions to moderate (20%, at least 3).
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { moderationProblem, sampleSize, LEVELS } from "./a38-cmp-rules.js";
const ASSESSORS = [
    "TRAINER",
    "SUPER_ADMIN",
    "REGISTRAR",
    "PRINCIPAL",
    "PROGRAMME_COORDINATOR",
    "EXAMINATION_OFFICER",
  ],
  MODERATORS = [
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "QA_OFFICER",
    "EXAMINATION_OFFICER",
    "PRINCIPAL",
    "SUPER_ADMIN",
    "TRAINER",
  ];
export async function submit(
  actor: { id: string; role: string },
  studentId: string,
  competencyId: string,
  proposedLevel: string,
) {
  if (!ASSESSORS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!LEVELS.includes(proposedLevel)) return fail(400, `Level is one of ${LEVELS.join(", ")}.`);
  const [s, c] = await Promise.all([
    prisma.student.findUnique({ where: { id: studentId }, select: { programmeId: true } }),
    prisma.competency.findUnique({ where: { id: competencyId }, select: { programmeId: true } }),
  ]);
  if (!s || !c) return fail(404, "Learner or competency not found.");
  if (s.programmeId !== c.programmeId)
    return fail(400, "That competency is not in the learner's programme.");
  if (
    await prisma.competencyModeration.findFirst({
      where: { studentId, competencyId, status: "pending" },
    })
  )
    return fail(409, "This decision is already waiting for moderation.");
  const row = await prisma.competencyModeration.create({
    data: { studentId, competencyId, proposedLevel, assessorId: actor.id },
  });
  await audit(actor.id, "COMPETENCY_MODERATION_SUBMITTED", "CompetencyModeration", row.id);
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  finalLevel: string,
  note: string,
  now = new Date(),
) {
  if (!MODERATORS.includes(actor.role)) return fail(403, "Not allowed.");
  const m = await prisma.competencyModeration.findUnique({ where: { id } });
  if (!m) return fail(404, "No such moderation.");
  if (m.status !== "pending") return fail(409, "Already moderated.");
  const bad = moderationProblem({
    assessorId: m.assessorId,
    moderatorId: actor.id,
    proposed: m.proposedLevel,
    final: finalLevel,
    note,
  });
  if (bad) return fail(400, bad);
  const { recordCompetency } = await import("./curriculum-coverage-db.js");
  await recordCompetency({ id: m.assessorId, role: "TRAINER" } as never, {
    studentId: m.studentId,
    competencyId: m.competencyId,
    level: finalLevel,
    evidenceSummary: `Moderated${finalLevel !== m.proposedLevel ? ` (changed from ${m.proposedLevel})` : ""}: ${note.trim().slice(0, 200)}`,
  });
  await prisma.competencyModeration.update({
    where: { id },
    data: {
      moderatorId: actor.id,
      status: finalLevel === m.proposedLevel ? "confirmed" : "changed",
      finalLevel,
      note: note.trim() || null,
      decidedAt: now,
    },
  });
  await notify(
    m.assessorId,
    `Moderation ${finalLevel === m.proposedLevel ? "confirmed" : "changed"} your decision`,
    `Final level: ${finalLevel}`,
  );
  await audit(actor.id, "COMPETENCY_MODERATED", "CompetencyModeration", id, {
    from: m.proposedLevel,
    to: finalLevel,
  });
  return { id, finalLevel, changed: finalLevel !== m.proposedLevel };
}
export const queue = async (actor: { id: string; role: string }) =>
  MODERATORS.includes(actor.role)
    ? prisma.competencyModeration.findMany({
        where: { status: "pending", assessorId: { not: actor.id } },
        orderBy: { createdAt: "asc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
export const mine = (actor: { id: string }) =>
  prisma.competencyModeration.findMany({
    where: { assessorId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
export async function sample(actor: { role: string }, competencyId: string) {
  if (!MODERATORS.includes(actor.role)) return fail(403, "Not allowed.");
  const ids = (
    await prisma.competencyRecord.findMany({
      where: { competencyId },
      select: { id: true },
      take: 2000,
    })
  ).map((r) => r.id);
  const n = sampleSize(ids.length),
    pick = [...ids].sort(() => Math.random() - 0.5).slice(0, n);
  return { total: ids.length, sampleSize: n, recordIds: pick };
}
