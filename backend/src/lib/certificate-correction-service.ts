// A33 CER013 — correct the grade on an issued certificate; the certificate code is reissued (-R1, -R2 …) and the old one is kept in history.
import { prisma } from "./prisma.js";
import { certCorrectionProblem, correctedCode } from "./a33-registry-rules.js";
import { audit, fail, notify } from "./a33-kit.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

export async function correctCertificate(
  certificateId: string,
  input: { newGrade: string; reason: string },
  actor: { id: string; role: string },
) {
  if (!["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the registry can correct a certificate.");
  const c = await prisma.courseCertificate.findUnique({
    where: { id: certificateId },
    include: { student: { select: { userId: true } } },
  });
  if (!c) return fail(404, "Certificate not found.");
  const bad = certCorrectionProblem({
    newGrade: input.newGrade,
    oldGrade: c.grade,
    reason: input.reason,
    revoked: c.revoked,
  });
  if (bad) fail(bad.includes("already") ? 409 : 400, bad);
  const newCode = correctedCode(c.certificateCode, `CC-${c.id.slice(-8).toUpperCase()}`);
  const [, row] = await prisma.$transaction([
    prisma.courseCertificate.update({
      where: { id: c.id },
      data: { grade: input.newGrade.trim(), certificateCode: newCode },
    }),
    prisma.certificateCorrection.create({
      data: {
        certificateId: c.id,
        field: "grade",
        oldValue: c.grade,
        newValue: input.newGrade.trim(),
        oldCode: c.certificateCode,
        newCode,
        reason: input.reason.trim(),
        correctedById: actor.id,
      },
    }),
  ]);
  await recordCertificateEvent({
    certificateId: c.id,
    courseId: c.courseId,
    studentId: c.studentId,
    kind: "reissued",
    actorId: actor.id,
    detail: `Grade ${c.grade ?? "none"} → ${input.newGrade.trim()}; code ${newCode}`,
  });
  await notify(
    c.student.userId,
    "Certificate corrected",
    `Your certificate now shows ${input.newGrade.trim()} and has the new code ${newCode}. The old code no longer verifies.`,
  );
  await audit(actor.id, "CERTIFICATE_CORRECTED", "CertificateCorrection", row.id);
  return row;
}
export const correctionHistory = (certificateId: string) =>
  prisma.certificateCorrection.findMany({
    where: { certificateId },
    orderBy: { createdAt: "desc" },
  });
