// A34 TRN012 — examination creation subject to permissions: when the institution requires it (trainer.examCreation.requiresGrant), a trainer needs an 'exam.create' grant (all courses or one) to create a final exam, CAT or practical. exam-service.createAssessment asks creationBlock().
import { prisma } from "./prisma.js";
import { examCreationProblem, permissionGrantProblem } from "./a34-trn-rules.js";
import { audit, fail, notify, setSetting, settingOn } from "./a34-kit.js";

type Actor = { id: string; role: string };
export const SETTING = "trainer.examCreation.requiresGrant";
export const setRequirement = (on: boolean, actor: Actor) => {
  if (!["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the examination office can change this.");
  return setSetting(SETTING, on, actor.id);
};
export async function grantPermission(
  input: { userId: string; permission: string; courseId?: string | null; reason?: string | null },
  actor: Actor,
) {
  const target = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true },
  });
  if (!target) return fail(404, "Trainer not found.");
  const bad = permissionGrantProblem({
    permission: input.permission,
    granterRole: actor.role,
    targetRole: target.role,
    reason: input.reason ?? null,
  });
  if (bad) fail(403, bad);
  if (
    input.courseId &&
    !(await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } }))
  )
    fail(404, "Course not found.");
  if (
    await prisma.trainerPermission.findFirst({
      where: {
        userId: input.userId,
        permission: input.permission,
        courseId: input.courseId ?? null,
        revokedAt: null,
      },
      select: { id: true },
    })
  )
    fail(409, "That permission is already granted.");
  const row = await prisma.trainerPermission.create({
    data: {
      userId: input.userId,
      permission: input.permission,
      courseId: input.courseId ?? null,
      grantedById: actor.id,
      reason: input.reason?.trim() || null,
    },
  });
  await notify(
    input.userId,
    "Permission granted",
    `${input.permission}${input.courseId ? " for one course" : ""}`,
  );
  await audit(actor.id, "TRAINER_PERMISSION_GRANTED", "TrainerPermission", row.id, { ...input });
  return row;
}
export async function revokePermission(id: string, actor: Actor) {
  const p = await prisma.trainerPermission.findUnique({ where: { id } });
  if (!p || p.revokedAt) return fail(404, "Permission not found.");
  if (
    !["SUPER_ADMIN", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PRINCIPAL", "REGISTRAR"].includes(
      actor.role,
    )
  )
    fail(403, "You can't revoke trainer permissions.");
  const row = await prisma.trainerPermission.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  await audit(actor.id, "TRAINER_PERMISSION_REVOKED", "TrainerPermission", id);
  return row;
}
export const permissionsOf = (userId: string) =>
  prisma.trainerPermission.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
/** The hook: returns the refusal message, or null when the actor may create this kind of assessment. */
export async function creationBlock(
  actor: Actor,
  input: { courseId: string; type: string },
): Promise<string | null> {
  if (actor.role !== "TRAINER") return null;
  const requireGrant = await settingOn(SETTING);
  if (!requireGrant) return null;
  const grants = await prisma.trainerPermission.findMany({
    where: { userId: actor.id, permission: "exam.create" },
    select: { permission: true, courseId: true, revokedAt: true },
  });
  return examCreationProblem({
    requireGrant,
    assessmentType: input.type,
    role: actor.role,
    grants,
    courseId: input.courseId,
  });
}
