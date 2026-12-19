// A32 CER023 — CSV export of issued certificates for an authorised audit (by course and date range); formula-injection safe; the export itself is logged.
import { prisma } from "./prisma.js";
import { certificateCsv } from "./certificate-ops-rules.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

export async function exportCertificates(
  filter: { courseId?: string; from?: Date; to?: Date; includeWithdrawn?: boolean },
  actorId: string,
) {
  const rows = await prisma.courseCertificate.findMany({
    where: {
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.from || filter.to
        ? {
            issuedAt: {
              ...(filter.from ? { gte: filter.from } : {}),
              ...(filter.to ? { lte: filter.to } : {}),
            },
          }
        : {}),
      ...(filter.includeWithdrawn ? {} : { revoked: false }),
    },
    include: {
      student: { select: { studentNumber: true, fullName: true } },
      course: { select: { title: true } },
    },
    orderBy: { issuedAt: "desc" },
    take: 20_000,
  });
  const csv = certificateCsv(
    rows.map((r) => ({
      code: r.certificateCode,
      studentNumber: r.student.studentNumber,
      studentName: r.student.fullName,
      course: r.course.title,
      grade: r.grade,
      issuedAt: r.issuedAt,
      revoked: r.revoked,
    })),
  );
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATES_EXPORTED",
      entityType: "CourseCertificate",
      entityId: filter.courseId ?? "all",
      metadata: { rows: rows.length },
    },
  });
  for (const r of rows.slice(0, 500))
    await recordCertificateEvent({
      certificateId: r.id,
      courseId: r.courseId,
      studentId: r.studentId,
      kind: "exported",
      actorId,
    });
  return {
    csv,
    rows: rows.length,
    fileName: `certificates-${new Date().toISOString().slice(0, 10)}.csv`,
  };
}
