// A32 CER001 — when policy autoIssue is on and a student becomes eligible on completion, the certificate is issued without a person clicking. Off by default.
import { prisma } from "./prisma.js";
import { getCertPolicy } from "./certificate-issuance-gate-service.js";
import { evaluateEligibility } from "./certificate-eligibility-service.js";
import { issueCourseCertificate } from "./course-certificate-service.js";
import { recordCertificateEvent } from "./certificate-event-service.js";
import { buildGradebook } from "./gradebook-service.js";

export async function autoIssueOnCompletion(
  studentUserId: string,
  courseId: string,
): Promise<"issued" | "skipped"> {
  try {
    if (!(await getCertPolicy()).autoIssue) return "skipped";
    const student = await prisma.student.findUnique({
      where: { userId: studentUserId },
      select: { id: true },
    });
    if (!student) return "skipped";
    if (
      await prisma.courseCertificate.findFirst({
        where: { courseId, studentId: student.id, revoked: false },
        select: { id: true },
      })
    )
      return "skipped";
    if (!(await evaluateEligibility(student.id, courseId)).eligible) return "skipped";
    const gb = await buildGradebook(courseId, { forUserId: studentUserId });
    const letter = gb?.rows[0]?.overall.letter ?? "Pass";
    const cert = await issueCourseCertificate(
      { id: studentUserId, role: "SYSTEM" },
      courseId,
      student.id,
      letter,
    );
    await recordCertificateEvent({
      certificateId: cert.id,
      courseId,
      studentId: student.id,
      kind: "auto_issued",
      actorId: null,
      detail: `Course completion; grade ${letter}`,
    });
    return "issued";
  } catch (err) {
    console.error("Automatic certificate issue failed", err);
    return "skipped";
  }
}
