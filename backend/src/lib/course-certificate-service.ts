// A23 (GAM002, GAM013, CER002, CER004) — issue / revoke course certificates; award the completion badge; achievement history.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { recordCertificateEvent } from "./certificate-event-service.js"; // A32 CER022
import { notifyAchievement } from "./achievement-notification-service.js"; // A32 CER021
import {
  certificateCodeFrom,
  certificateGrade,
  completionBadgeName,
  issueProblem,
  mergeHistory,
  revokeProblem,
  type HistoryEvent,
} from "./course-certificate-rules.js";

export class CertificateError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const audit = (
  userId: string,
  action: string,
  entityId: string,
  metadata: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({
      data: {
        userId,
        action,
        entityType: "CourseCertificate",
        entityId,
        metadata: metadata as object,
      },
    })
    .catch(() => undefined);

/** Caller has already checked that the actor teaches the course (or is the registrar). */
export async function issueCourseCertificate(
  actor: Actor,
  courseId: string,
  studentId: string,
  gradeInput: unknown,
) {
  const grade = certificateGrade(gradeInput);
  if (!grade.ok) throw new CertificateError(grade.message, 400);
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, unitId: true },
  });
  if (!course) throw new CertificateError("Course not found.", 404);
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { id: true, userId: true },
  });
  if (!student) throw new CertificateError("Student not found.", 404);
  const [enrolled, existing] = await Promise.all([
    prisma.enrollment.findFirst({
      where: { studentId, unitId: course.unitId, status: { not: "withdrawn" } },
      select: { id: true },
    }),
    prisma.courseCertificate.findUnique({
      where: { courseId_studentId: { courseId, studentId } },
      select: { revoked: true },
    }),
  ]);
  const problem = issueProblem({ enrolled: !!enrolled, existing });
  if (problem) throw new CertificateError(problem, existing ? 409 : 400);

  // A revoked certificate is re-issued in place with a NEW code, so the withdrawn code can never verify again.
  const code = certificateCodeFrom(randomBytes(6).toString("hex"));
  const certificate = existing
    ? await prisma.courseCertificate.update({
        where: { courseId_studentId: { courseId, studentId } },
        data: {
          revoked: false,
          revokedAt: null,
          grade: grade.value,
          certificateCode: code,
          issuedAt: new Date(),
        },
      })
    : await prisma.courseCertificate.create({
        data: { courseId, studentId, grade: grade.value, certificateCode: code },
      });
  await audit(
    actor.id,
    existing ? "COURSE_CERTIFICATE_REISSUED" : "COURSE_CERTIFICATE_ISSUED",
    certificate.id,
    { courseId, studentId, grade: grade.value },
  );
  await recordCertificateEvent({
    certificateId: certificate.id,
    courseId,
    studentId,
    kind: existing ? "reissued" : "issued",
    actorId: actor.role === "SYSTEM" ? null : actor.id,
    detail: `grade ${grade.value}`,
  }); // A32 CER022

  // GAM002: the matching completion badge. One badge per course title; awarding twice changes nothing.
  const name = completionBadgeName(course.title);
  const badge =
    (await prisma.badge.findFirst({ where: { name } })) ??
    (await prisma.badge.create({
      data: { name, description: `Awarded on completing ${course.title}.`, iconEmoji: "🎓" },
    }));
  const held = await prisma.studentBadge.findUnique({
    where: { studentId_badgeId: { studentId, badgeId: badge.id } },
    select: { id: true },
  });
  if (!held) {
    await prisma.studentBadge.create({
      data: { studentId, badgeId: badge.id, awardedById: actor.id },
    });
    await audit(actor.id, "BADGE_AWARDED", certificate.id, {
      badgeId: badge.id,
      studentId,
      source: "course_certificate",
    });
  }
  await notifyAchievement(
    student.userId,
    `Certificate issued: ${course.title}`,
    `Your certificate for ${course.title} is ready. See it on your Achievements page.`,
  ); // A32 CER021
  return certificate;
}

export async function revokeCourseCertificate(
  actor: Actor,
  certificateId: string,
  reason: string | undefined,
) {
  const cert = await prisma.courseCertificate.findUnique({
    where: { id: certificateId },
    include: { student: { select: { userId: true } }, course: { select: { title: true } } },
  });
  if (!cert) throw new CertificateError("Certificate not found.", 404);
  const problem = revokeProblem({ alreadyRevoked: cert.revoked, reason });
  if (problem) throw new CertificateError(problem, cert.revoked ? 409 : 400);
  const updated = await prisma.courseCertificate.update({
    where: { id: certificateId },
    data: { revoked: true, revokedAt: new Date() },
  });
  await audit(actor.id, "COURSE_CERTIFICATE_REVOKED", certificateId, {
    courseId: cert.courseId,
    studentId: cert.studentId,
    reason: reason!.trim(),
  });
  await recordCertificateEvent({
    certificateId,
    courseId: cert.courseId,
    studentId: cert.studentId,
    kind: "revoked",
    actorId: actor.id,
    detail: reason!.trim(),
  }); // A32 CER022
  await notifyAchievement(
    cert.student.userId,
    `Certificate withdrawn: ${cert.course.title}`,
    "Your certificate for this course was withdrawn. Contact the registrar's office if you think this is a mistake.",
  );
  return updated;
}

/** GAM013: this student's own badges, micro-credentials and course certificates in one newest-first list. */
export async function achievementHistory(studentId: string) {
  const [badges, micro, certs] = await Promise.all([
    prisma.studentBadge.findMany({
      where: { studentId },
      include: { badge: { select: { name: true, iconEmoji: true } } },
    }),
    prisma.studentMicrocredential.findMany({
      where: { studentId },
      include: { microcredential: { select: { name: true } } },
    }),
    prisma.courseCertificate.findMany({
      where: { studentId, revoked: false },
      include: { course: { select: { title: true } } },
    }),
  ]);
  const events: HistoryEvent[] = [
    ...badges.map((b) => ({
      kind: "badge" as const,
      title: b.badge.name,
      detail: b.badge.iconEmoji,
      at: b.awardedAt,
    })),
    ...micro.map((m) => ({
      kind: "microcredential" as const,
      title: m.microcredential.name,
      detail: null,
      at: m.awardedAt,
    })),
    ...certs.map((c) => ({
      kind: "course_certificate" as const,
      title: c.course.title,
      detail: c.grade,
      at: c.issuedAt,
    })),
  ];
  return mergeHistory(events);
}
