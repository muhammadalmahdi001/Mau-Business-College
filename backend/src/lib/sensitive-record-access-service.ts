// A34 TRN050 — restricted trainer permissions for sensitive records: when the institution turns on trainer.sensitiveRecords.restricted, a trainer reads accommodation / disciplinary / welfare / finance records only under a time-boxed grant with a reason (max 30 days). exam-service.listAccommodations asks require().
import { prisma } from "./prisma.js";
import { sensitiveAllowed, sensitiveGrantProblem } from "./a34-trn-rules.js";
import { audit, fail, notify, setSetting, settingOn } from "./a34-kit.js";

type Actor = { id: string; role: string };
export const SETTING = "trainer.sensitiveRecords.restricted";
export const setRestriction = (on: boolean, actor: Actor) => {
  if (!["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the registry or principal can change this.");
  return setSetting(SETTING, on, actor.id);
};
export async function grantAccess(
  input: {
    trainerUserId: string;
    studentId?: string | null;
    recordType: string;
    reason: string;
    expiresAt: Date;
  },
  actor: Actor,
) {
  const t = await prisma.user.findUnique({
    where: { id: input.trainerUserId },
    select: { role: true },
  });
  if (!t || t.role !== "TRAINER") fail(404, "Trainer not found.");
  const bad = sensitiveGrantProblem({
    recordType: input.recordType,
    reason: input.reason,
    expiresAt: input.expiresAt,
    now: new Date(),
    granterRole: actor.role,
  });
  if (bad) fail(400, bad);
  if (
    input.studentId &&
    !(await prisma.student.findUnique({ where: { id: input.studentId }, select: { id: true } }))
  )
    fail(404, "Student not found.");
  const row = await prisma.sensitiveRecordGrant.create({
    data: {
      trainerUserId: input.trainerUserId,
      studentId: input.studentId ?? null,
      recordType: input.recordType,
      reason: input.reason.trim(),
      grantedById: actor.id,
      expiresAt: input.expiresAt,
    },
  });
  await notify(
    input.trainerUserId,
    "Access to a sensitive record",
    `${input.recordType} access until ${input.expiresAt.toISOString().slice(0, 10)}.`,
  );
  await audit(actor.id, "SENSITIVE_RECORD_ACCESS_GRANTED", "SensitiveRecordGrant", row.id, {
    recordType: input.recordType,
    studentId: input.studentId ?? null,
    expiresAt: input.expiresAt,
  });
  return row;
}
export async function revokeAccess(id: string, actor: Actor) {
  const g = await prisma.sensitiveRecordGrant.findUnique({ where: { id } });
  if (!g || g.revokedAt) return fail(404, "Grant not found.");
  if (
    ![
      "SUPER_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "DEPARTMENT_HEAD",
      "COUNSELLOR",
    ].includes(actor.role)
  )
    fail(403, "You can't revoke access.");
  const row = await prisma.sensitiveRecordGrant.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  await audit(actor.id, "SENSITIVE_RECORD_ACCESS_REVOKED", "SensitiveRecordGrant", id);
  return row;
}
export const activeGrants = (trainerUserId?: string) =>
  prisma.sensitiveRecordGrant.findMany({
    where: {
      ...(trainerUserId ? { trainerUserId } : {}),
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { expiresAt: "asc" },
    take: 200,
  });
/** The hook. Throws 403 for a trainer without a covering grant when the restriction is on; logs every allowed read of a restricted type. */
export async function requireAccess(
  actor: Actor,
  recordType: string,
  studentId: string | null,
  opts: { ownReferral?: boolean } = {},
) {
  if (actor.role !== "TRAINER" || !(await settingOn(SETTING))) return;
  const grants = await prisma.sensitiveRecordGrant.findMany({
    where: { trainerUserId: actor.id, recordType },
    select: { recordType: true, studentId: true, expiresAt: true, revokedAt: true },
  });
  const ok = sensitiveAllowed({
    recordType,
    studentId: studentId ?? "",
    now: new Date(),
    ownReferral: opts.ownReferral,
    grants: studentId ? grants : grants.filter((g) => g.studentId === null),
  });
  if (!ok)
    fail(
      403,
      `Records of type "${recordType.replace("_", " ")}" are restricted. Ask the registry for time-limited access.`,
    );
  await audit(actor.id, "SENSITIVE_RECORD_READ", "Student", studentId ?? "-", { recordType });
}
