// A34 STU049 — approved certificate access: the learner sees every certificate and its state (issued, awaiting approval, not approved, withdrawn), can open the document and make a time-limited share link — only for issued, un-withdrawn certificates.
import { prisma } from "./prisma.js";
import { certificateAccess, shareLinkProblem } from "./a34-stu-rules.js";
import { getCertPolicy } from "./certificate-issuance-gate-service.js";
import { buildCertificate } from "./certificate-document-service.js";
import { createShareLink } from "./certificate-share-service.js";
import { fail, studentOf } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function myCertificates(userId: string) {
  const st = await studentOf(userId);
  const policy = await getCertPolicy();
  const certs = await prisma.courseCertificate.findMany({
    where: { studentId: st.id },
    include: { course: { select: { title: true } } },
    orderBy: { issuedAt: "desc" },
    take: 100,
  });
  const reqs = await prisma.certificateIssueRequest.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const byCert = new Map(reqs.filter((r) => r.certificateId).map((r) => [r.certificateId!, r]));
  const issued = certs.map((c) => {
    const a = certificateAccess(c, byCert.get(c.id) ?? null, policy.requireApprovalForOthers);
    return {
      certificateId: c.id,
      course: c.course.title,
      grade: c.grade,
      code: c.certificateCode,
      issuedAt: c.issuedAt,
      state: c.revoked ? "withdrawn" : "issued",
      ...a,
    };
  });
  const certCourses = new Set(certs.map((c) => c.courseId));
  const courses = await prisma.course.findMany({
    where: { id: { in: reqs.map((r) => r.courseId) } },
    select: { id: true, title: true },
  });
  const title = new Map(courses.map((c) => [c.id, c.title]));
  const requests = reqs
    .filter((r) => !r.certificateId && !certCourses.has(r.courseId) && r.status !== "approved")
    .map((r) => ({
      requestId: r.id,
      course: title.get(r.courseId) ?? "",
      state: r.status === "pending" ? "awaiting_approval" : "not_approved",
      requestedAt: r.createdAt,
      ...certificateAccess({ revoked: false }, r, true),
    }));
  return { certificates: issued, requests };
}
async function ownAccessible(userId: string, certificateId: string) {
  const st = await studentOf(userId);
  const c = await prisma.courseCertificate.findUnique({ where: { id: certificateId } });
  if (!c || c.studentId !== st.id) return fail(404, "Certificate not found.");
  const r = await prisma.certificateIssueRequest.findFirst({
    where: { certificateId },
    select: { status: true },
  });
  const a = certificateAccess(c, r, (await getCertPolicy()).requireApprovalForOthers);
  if (!a.accessible) fail(403, a.reason!);
  return c;
}
export async function openCertificate(
  actor: Actor,
  certificateId: string,
  format: "html" | "txt" = "html",
) {
  await ownAccessible(actor.id, certificateId);
  return buildCertificate(certificateId, actor, format);
}
export async function shareCertificate(
  actor: Actor,
  certificateId: string,
  input: { ttlHours: number; maxViews: number },
) {
  await ownAccessible(actor.id, certificateId);
  const bad = shareLinkProblem(input.ttlHours, input.maxViews);
  if (bad) fail(400, bad);
  return createShareLink(certificateId, input, actor);
}
