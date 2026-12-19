// A32 CER022 — every certificate action (issue, re-issue, withdraw, download, export, refusal, template change) is written to one trail.
import { prisma } from "./prisma.js";
import { eventLabel } from "./certificate-ops-rules.js";

export async function recordCertificateEvent(e: {
  certificateId?: string | null;
  courseId: string;
  studentId: string;
  kind: string;
  actorId?: string | null;
  detail?: string | null;
}) {
  try {
    await prisma.certificateEvent.create({
      data: {
        certificateId: e.certificateId ?? null,
        courseId: e.courseId,
        studentId: e.studentId,
        kind: e.kind,
        actorId: e.actorId ?? null,
        detail: e.detail?.slice(0, 300) ?? null,
      },
    });
  } catch (err) {
    console.error("Certificate event failed", err);
  }
}
export async function certificateTrail(filter: {
  certificateId?: string;
  courseId?: string;
  studentId?: string;
}) {
  if (!filter.certificateId && !filter.courseId && !filter.studentId)
    throw Object.assign(new Error("Give a certificate, course or student."), { status: 400 });
  const rows = await prisma.certificateEvent.findMany({
    where: {
      ...(filter.certificateId ? { certificateId: filter.certificateId } : {}),
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.studentId ? { studentId: filter.studentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.actorId).filter(Boolean) as string[])] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    ...r,
    label: eventLabel(r.kind),
    actorEmail: r.actorId ? (m.get(r.actorId) ?? "") : "system",
  }));
}
