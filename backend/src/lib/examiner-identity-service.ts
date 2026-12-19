// A35 EXT002 — identity verification and authorization: the examination office records the examiner's ID document reference (shown masked from then on), and two different staff members must each confirm the identity. When the setting "examiner.requireVerifiedId" is on, the examiner can't open papers until both checks are done.
import { prisma } from "./prisma.js";
import { idProblem, maskRef, verificationState, verifyProblem } from "./a35-ext-rules.js";
import { mayManageExaminers } from "./examiner-rules.js";
import { audit, fail, notify, setSetting, settingOn } from "./a35-kit.js";
import { REQUIRE_ID_SETTING } from "./examiner-access-gate.js";

type Actor = { id: string; role: string };
async function assignment(id: string) {
  return (
    (await prisma.examinerAssignment.findUnique({ where: { id } })) ??
    fail(404, "Appointment not found.")
  );
}
export async function recordIdDocument(
  actor: Actor,
  assignmentId: string,
  kind: string,
  ref: string,
) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can record identity documents.");
  const bad = idProblem(kind, ref);
  if (bad) fail(400, bad);
  const a = await assignment(assignmentId);
  const masked = maskRef(kind, ref);
  await prisma.examinerAppointmentMeta.upsert({
    where: { assignmentId },
    create: { assignmentId, idReference: masked },
    update: { idReference: masked, verifiedById: null, verifiedBySecondId: null, verifiedAt: null },
  });
  await audit(actor.id, "EXAMINER_ID_RECORDED", "ExaminerAssignment", assignmentId, {
    kind,
    examinerUserId: a.examinerUserId,
  });
  return { assignmentId, idReference: masked, verification: "unverified" as const };
}
export async function verifyIdentity(actor: Actor, assignmentId: string) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can verify an examiner's identity.");
  const a = await assignment(assignmentId);
  const m = await prisma.examinerAppointmentMeta.findUnique({ where: { assignmentId } });
  if (!m?.idReference) return fail(409, "Record the ID document first.");
  const bad = verifyProblem(m, actor.id, a.examinerUserId);
  if (bad) fail(409, bad);
  const second = !!m.verifiedById;
  const row = await prisma.examinerAppointmentMeta.update({
    where: { assignmentId },
    data: second
      ? { verifiedBySecondId: actor.id, verifiedAt: new Date() }
      : { verifiedById: actor.id },
  });
  await audit(
    actor.id,
    second ? "EXAMINER_ID_VERIFIED" : "EXAMINER_ID_FIRST_CHECK",
    "ExaminerAssignment",
    assignmentId,
  );
  if (second)
    await notify(
      a.examinerUserId,
      "Your identity has been verified",
      "You can now open the papers you are appointed to moderate.",
    );
  return { assignmentId, verification: verificationState(row), idReference: row.idReference };
}
export async function verificationStatus(actor: Actor, assignmentId: string) {
  const a = await assignment(assignmentId);
  if (!mayManageExaminers(actor.role) && actor.id !== a.examinerUserId)
    fail(403, "You can't see this.");
  const m = await prisma.examinerAppointmentMeta.findUnique({ where: { assignmentId } });
  return {
    assignmentId,
    verification: verificationState(m),
    idReference: m?.idReference ?? null,
    verifiedAt: m?.verifiedAt ?? null,
    required: await settingOn(REQUIRE_ID_SETTING),
  };
}
export async function setVerificationRequired(actor: Actor, on: boolean) {
  if (!["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the registrar or principal can change this.");
  await setSetting(REQUIRE_ID_SETTING, on, actor.id);
  await audit(actor.id, "EXAMINER_ID_REQUIREMENT_SET", "SystemSetting", REQUIRE_ID_SETTING, { on });
  return { required: on };
}
export async function unverifiedAppointments(actor: Actor) {
  if (!mayManageExaminers(actor.role)) fail(403, "You can't see this list.");
  const rows = await prisma.examinerAssignment.findMany({
    where: { status: { in: ["invited", "active"] } },
    select: { id: true, examinerUserId: true, validFrom: true, validTo: true },
    take: 500,
  });
  const metas = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: rows.map((r) => r.id) } },
  });
  const m = new Map(metas.map((x) => [x.assignmentId, x]));
  return rows
    .map((r) => ({
      ...r,
      verification: verificationState(m.get(r.id) ?? null),
      idReference: m.get(r.id)?.idReference ?? null,
    }))
    .filter((r) => r.verification !== "verified");
}
