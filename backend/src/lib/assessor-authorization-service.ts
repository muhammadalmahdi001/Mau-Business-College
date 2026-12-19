// A33 CBA017 — assessor identity and authorisation records: who may assess which competency, on what qualification, valid when. assessorAuthBlock is wired into assessCandidate.
import { prisma } from "./prisma.js";
import { authorizationActive, authorizationProblem } from "./a33-cba-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function authoriseAssessor(
  input: {
    userId: string;
    competencyId: string;
    qualificationRef: string;
    awardingBody: string;
    validFrom: Date;
    validTo: Date;
  },
  actorId: string,
) {
  const bad = authorizationProblem(input, new Date());
  if (bad) fail(400, bad);
  const [u, c] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.userId }, select: { role: true } }),
    prisma.competency.findUnique({ where: { id: input.competencyId }, select: { id: true } }),
  ]);
  if (!u || !c) return fail(404, !u ? "Assessor not found." : "Competency not found.");
  if (
    !["TRAINER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "EXTERNAL_EXAMINER"].includes(u.role)
  )
    fail(400, "Only trainers and examiners can be authorised as assessors.");
  const row = await prisma.assessorAuthorization.create({
    data: {
      ...input,
      qualificationRef: input.qualificationRef.trim(),
      awardingBody: input.awardingBody.trim(),
      verifiedById: actorId,
    },
  });
  await audit(actorId, "ASSESSOR_AUTHORISED", "AssessorAuthorization", row.id);
  return row;
}
export async function revokeAuthorization(id: string, actorId: string) {
  const r = await prisma.assessorAuthorization.findUnique({ where: { id } });
  if (!r || r.status !== "active") return fail(404, "Active authorisation not found.");
  await audit(actorId, "ASSESSOR_AUTHORISATION_REVOKED", "AssessorAuthorization", id);
  return prisma.assessorAuthorization.update({ where: { id }, data: { status: "revoked" } });
}
export const listAuthorizations = (f: { userId?: string; competencyId?: string }) =>
  prisma.assessorAuthorization.findMany({
    where: {
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.competencyId ? { competencyId: f.competencyId } : {}),
    },
    orderBy: { validTo: "desc" },
    take: 200,
  });
export async function isAuthorised(userId: string, competencyId: string, now = new Date()) {
  return (
    await prisma.assessorAuthorization.findMany({
      where: { userId, competencyId, status: "active" },
    })
  ).some((a) => authorizationActive(a, now));
}
/** Gate for assessCandidate: once any authorisation exists for a competency, only an authorised assessor (or a manager) may sign it off. */
export async function assessorAuthBlock(
  userId: string,
  competencyId: string,
  isManager: boolean,
): Promise<string | null> {
  if (isManager) return null;
  if (!(await prisma.assessorAuthorization.count({ where: { competencyId } }))) return null;
  return (await isAuthorised(userId, competencyId))
    ? null
    : "Your assessor authorisation for this competency is missing or has expired.";
}
