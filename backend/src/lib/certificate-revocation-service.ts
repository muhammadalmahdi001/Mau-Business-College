// A33 CER012 — reason-coded withdrawal of a certificate, with a reversible record (except fraud / court order).
import { prisma } from "./prisma.js";
import { reinstateProblem, revocationProblem, REVOCATION_CODES } from "./a33-registry-rules.js";
import { audit, fail, notify } from "./a33-kit.js";
import { revokeCourseCertificate } from "./course-certificate-service.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

export const revocationCodes = () => [...REVOCATION_CODES];
export async function revokeWithReason(
  certificateId: string,
  input: { reasonCode: string; detail: string },
  actor: { id: string; role: string },
) {
  const bad = revocationProblem(input);
  if (bad) fail(400, bad);
  await revokeCourseCertificate(
    actor,
    certificateId,
    `${input.reasonCode}: ${input.detail.trim()}`,
  );
  const row = await prisma.certificateRevocation.create({
    data: {
      certificateId,
      reasonCode: input.reasonCode,
      detail: input.detail.trim(),
      revokedById: actor.id,
    },
  });
  await audit(actor.id, "CERTIFICATE_REVOKED_WITH_REASON", "CertificateRevocation", row.id, {
    reasonCode: input.reasonCode,
  });
  return row;
}
export async function reinstateCertificate(
  revocationId: string,
  note: string,
  actor: { id: string; role: string },
) {
  const r = await prisma.certificateRevocation.findUnique({ where: { id: revocationId } });
  if (!r) return fail(404, "Withdrawal record not found.");
  const bad = reinstateProblem(r);
  if (bad) fail(409, bad);
  if ((note ?? "").trim().length < 10) fail(400, "Say why the certificate is being restored.");
  if (!["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the registry can restore a certificate.");
  const cert = await prisma.courseCertificate.update({
    where: { id: r.certificateId },
    data: { revoked: false, revokedAt: null },
    include: { student: { select: { userId: true } } },
  });
  await prisma.certificateRevocation.update({
    where: { id: revocationId },
    data: { reinstatedAt: new Date(), reinstatedById: actor.id },
  });
  await recordCertificateEvent({
    certificateId: cert.id,
    courseId: cert.courseId,
    studentId: cert.studentId,
    kind: "reinstated",
    actorId: actor.id,
    detail: note.trim(),
  });
  await notify(
    cert.student.userId,
    "Certificate restored",
    "Your certificate was restored by the registrar's office.",
  );
  await audit(actor.id, "CERTIFICATE_REINSTATED", "CertificateRevocation", revocationId);
  return { ok: true };
}
export const revocationHistory = (certificateId: string) =>
  prisma.certificateRevocation.findMany({
    where: { certificateId },
    orderBy: { createdAt: "desc" },
  });
