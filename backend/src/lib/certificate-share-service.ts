// A33 CER015 — sharing controls: the holder (or registry) makes an expiring, view-limited link; only the hash is stored; links can be switched off.
import { prisma } from "./prisma.js";
import { hashToken, newShareToken, shareProblem, shareUsable } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

export async function createShareLink(
  certificateId: string,
  input: { ttlHours: number; maxViews: number },
  actor: { id: string; role: string },
) {
  const c = await prisma.courseCertificate.findUnique({
    where: { id: certificateId },
    select: {
      id: true,
      revoked: true,
      courseId: true,
      studentId: true,
      student: { select: { userId: true } },
    },
  });
  if (!c) return fail(404, "Certificate not found.");
  if (
    actor.role === "STUDENT"
      ? c.student.userId !== actor.id
      : !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role)
  )
    fail(403, "You cannot share this certificate.");
  const bad = shareProblem({ ...input, revoked: c.revoked });
  if (bad) fail(400, bad);
  if (
    (await prisma.certificateShareLink.count({
      where: { certificateId, revokedAt: null, expiresAt: { gt: new Date() } },
    })) >= 5
  )
    fail(409, "Five links are already live; switch one off first.");
  const token = newShareToken();
  const row = await prisma.certificateShareLink.create({
    data: {
      certificateId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + input.ttlHours * 3_600_000),
      maxViews: input.maxViews,
      createdById: actor.id,
    },
  });
  await recordCertificateEvent({
    certificateId,
    courseId: c.courseId,
    studentId: c.studentId,
    kind: "shared",
    actorId: actor.id,
    detail: `Link ${row.id} for ${input.ttlHours}h`,
  });
  await audit(actor.id, "CERTIFICATE_LINK_CREATED", "CertificateShareLink", row.id);
  return { id: row.id, token, expiresAt: row.expiresAt, maxViews: row.maxViews }; // the token is shown once
}
/** Public: what a person with the link sees. Counts the view and refuses expired, exhausted or switched-off links. */
export async function viewSharedCertificate(token: string) {
  const link = await prisma.certificateShareLink.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  if (!link) return fail(404, "This link is not valid.");
  const bad = shareUsable(link, new Date());
  if (bad) fail(410, bad);
  const c = await prisma.courseCertificate.findUnique({
    where: { id: link.certificateId },
    include: { course: { select: { title: true } }, student: { select: { fullName: true } } },
  });
  if (!c || c.revoked) return fail(410, "This certificate has been withdrawn.");
  await prisma.certificateShareLink.update({
    where: { id: link.id },
    data: { viewCount: { increment: 1 } },
  });
  return {
    holder: c.student.fullName,
    course: c.course.title,
    grade: c.grade,
    code: c.certificateCode,
    issuedAt: c.issuedAt,
    viewsLeft: link.maxViews - link.viewCount - 1,
  };
}
export async function revokeShareLink(id: string, actor: { id: string; role: string }) {
  const l = await prisma.certificateShareLink.findUnique({ where: { id } });
  if (!l) return fail(404, "Link not found.");
  if (l.createdById !== actor.id && !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "You cannot switch off this link.");
  if (l.revokedAt) fail(409, "Already switched off.");
  await audit(actor.id, "CERTIFICATE_LINK_REVOKED", "CertificateShareLink", id);
  return prisma.certificateShareLink.update({
    where: { id },
    data: { revokedAt: new Date() },
    select: { id: true, revokedAt: true },
  });
}
export const listShareLinks = (certificateId: string) =>
  prisma.certificateShareLink.findMany({
    where: { certificateId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      expiresAt: true,
      maxViews: true,
      viewCount: true,
      revokedAt: true,
      createdAt: true,
    },
  });
