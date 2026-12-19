// A32 CER014 (download) and CER016 (accessible output) — builds the certificate from its template as a screen-reader-friendly, printable HTML page or a plain-text version; the owner or authorised staff only; every download is logged.
import { prisma } from "./prisma.js";
import { certificateHtml, certificateText, renderTemplate } from "./certificate-ops-rules.js";
import { templateFor } from "./certificate-template-service.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const STAFF = ["REGISTRAR", "SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR"];

export async function buildCertificate(
  certificateId: string,
  viewer: { id: string; role: string },
  format: "html" | "txt",
) {
  const c = await prisma.courseCertificate.findUnique({
    where: { id: certificateId },
    include: {
      student: { select: { userId: true, fullName: true, studentNumber: true } },
      course: { select: { title: true } },
    },
  });
  if (!c) return fail(404, "Certificate not found.");
  const own = c.student.userId === viewer.id;
  if (!own && !STAFF.includes(viewer.role))
    fail(403, "You can only download your own certificate.");
  if (c.revoked && own)
    fail(410, "This certificate has been withdrawn. Contact the registrar's office.");
  const t = await templateFor("course");
  const institution = process.env.INSTITUTION_NAME || "MAU Business College";
  const issuedOn = c.issuedAt.toISOString().slice(0, 10);
  const body = renderTemplate(t.bodyText, {
    student: c.student.fullName,
    studentNumber: c.student.studentNumber,
    course: c.course.title,
    grade: c.grade ?? "Pass",
    date: issuedOn,
    code: c.certificateCode ?? "",
    institution,
    signatory: t.signatoryName ?? "",
  });
  const base = process.env.PUBLIC_APP_URL || "";
  const doc = {
    institution,
    title: `Certificate of Completion — ${c.course.title}`,
    body,
    code: c.certificateCode,
    verifyUrl: c.certificateCode ? `${base}/verify/${c.certificateCode}` : null,
    issuedOn,
    footer: t.footerText,
    signatory: t.signatoryName,
    signatoryTitle: t.signatoryTitle,
    revoked: c.revoked,
  };
  await recordCertificateEvent({
    certificateId,
    courseId: c.courseId,
    studentId: c.studentId,
    kind: "downloaded",
    actorId: viewer.id,
    detail: format,
  });
  return {
    fileName: `certificate-${c.certificateCode ?? c.id}.${format}`,
    contentType: format === "html" ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
    content: format === "html" ? certificateHtml(doc) : certificateText(doc),
  };
}
