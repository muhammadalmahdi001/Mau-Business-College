// A31 REG014-021 — builds, stores, lists and verifies audit-ready evidence packs.
import { prisma } from "./prisma.js";
import * as R from "./audit-pack-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
type Actor = { id: string; role: string };
const CAP = R.MAX_ROWS_PER_SECTION + 1; // one extra row so truncation is detectable

async function collect(kind: R.Kind, from: Date, to: Date): Promise<Record<string, unknown>[]> {
  const range = { gte: from, lte: to };
  if (kind === "learning") {
    const rows = await prisma.lessonProgress.findMany({
      where: { completedAt: range },
      include: {
        student: { select: { id: true, studentNumber: true } },
        lesson: { select: { title: true } },
      },
      orderBy: { completedAt: "asc" },
      take: CAP,
    });
    return rows.map((r) => ({
      student: R.studentRef(r.student),
      lesson: r.lesson.title,
      completedAt: r.completedAt,
    }));
  }
  if (kind === "assessment") {
    const rows = await prisma.submission.findMany({
      where: { gradedAt: range },
      include: { assessment: { select: { title: true } }, assignment: { select: { title: true } } },
      orderBy: { gradedAt: "asc" },
      take: CAP,
    });
    const st = await prisma.student.findMany({
      where: { userId: { in: [...new Set(rows.map((r) => r.studentUserId))] } },
      select: { id: true, userId: true, studentNumber: true },
    });
    const ref = new Map(st.map((s) => [s.userId, R.studentRef(s)]));
    return rows.map((r) => ({
      student: ref.get(r.studentUserId) ?? r.studentUserId,
      item: r.assessment?.title ?? r.assignment?.title ?? "",
      score: r.score,
      rawScore: r.rawScore,
      gradedBy: r.gradedById,
      gradedAt: r.gradedAt,
      submittedAt: r.submittedAt,
    }));
  }
  if (kind === "moderation") {
    const rows = await prisma.externalModerationReview.findMany({
      where: { reviewedAt: range },
      include: { assessment: { select: { title: true } } },
      orderBy: { reviewedAt: "asc" },
      take: CAP,
    });
    return rows.map((r) => ({
      assessment: r.assessment.title,
      examiner: r.examinerId,
      outcome: r.outcome,
      reviewedAt: r.reviewedAt,
      outcomeAt: r.outcomeAt,
    }));
  }
  if (kind === "grade_change") {
    const rows = await prisma.auditLog.findMany({
      where: {
        createdAt: range,
        OR: ["GRADE", "RESULT", "MARK", "APPEAL", "MODERAT"].map((c) => ({
          action: { contains: c },
        })),
      },
      orderBy: { createdAt: "asc" },
      take: CAP * 2,
    });
    return rows
      .filter((r) => R.isGradeChangeAction(r.action))
      .slice(0, CAP)
      .map((r) => ({
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        by: r.userId,
        at: r.createdAt,
      }));
  }
  if (kind === "competency") {
    const rows = await prisma.competencyStatusEvent.findMany({
      where: { createdAt: range },
      orderBy: { createdAt: "asc" },
      take: CAP,
    });
    const [st, co] = await Promise.all([
      prisma.student.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } },
        select: { id: true, studentNumber: true },
      }),
      prisma.competency.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.competencyId))] } },
        select: { id: true, name: true },
      }),
    ]);
    const sm = new Map(st.map((s) => [s.id, R.studentRef(s)])),
      cm = new Map(co.map((c) => [c.id, c.name]));
    return rows.map((r) => ({
      student: sm.get(r.studentId) ?? r.studentId,
      competency: cm.get(r.competencyId) ?? r.competencyId,
      from: r.fromLevel,
      to: r.toLevel,
      by: r.byUserId,
      at: r.createdAt,
    }));
  }
  const trainers = await prisma.trainer.findMany({ select: { userId: true, staffNumber: true } });
  const ids = trainers.map((t) => t.userId);
  const ref = new Map(trainers.map((t) => [t.userId, t.staffNumber ?? t.userId]));
  const [acts, live] = await Promise.all([
    prisma.auditLog.findMany({
      where: { userId: { in: ids }, createdAt: range },
      orderBy: { createdAt: "asc" },
      take: CAP,
    }),
    prisma.liveClassSession.findMany({
      where: { hostUserId: { in: ids }, scheduledAt: range },
      select: { hostUserId: true, title: true, scheduledAt: true, status: true },
      take: CAP,
    }),
  ]);
  return [
    ...acts.map((a) => ({
      trainer: ref.get(a.userId ?? "") ?? a.userId,
      type: "action",
      action: a.action,
      entity: a.entityType,
      at: a.createdAt,
    })),
    ...live.map((l) => ({
      trainer: ref.get(l.hostUserId) ?? l.hostUserId,
      type: "live_class",
      action: l.status,
      entity: l.title,
      at: l.scheduledAt,
    })),
  ]
    .sort((a, b) => (a.at as Date).getTime() - (b.at as Date).getTime())
    .slice(0, CAP);
}

export async function generate(
  actor: Actor,
  input: { kinds: string[]; from: Date; to: Date; purpose: string },
) {
  const bad = R.requestProblem(input, actor.role);
  if (bad) fail(input.kinds.length ? 403 : 400, bad);
  const kinds = [...new Set(input.kinds)] as R.Kind[];
  const sections = await Promise.all(
    kinds.map(async (k) => ({ kind: k, rows: await collect(k, input.from, input.to) })),
  );
  const pack = R.buildPack(
    {
      generatedAt: new Date(),
      requestedBy: actor.id,
      purpose: input.purpose.trim(),
      from: input.from,
      to: input.to,
    },
    sections,
  );
  const row = await prisma.auditPackExport.create({
    data: {
      requestedById: actor.id,
      kinds,
      fromDate: input.from,
      toDate: input.to,
      purpose: input.purpose.trim(),
      sha256: pack.sha256,
      counts: pack.counts,
      content: pack.content,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "AUDIT_PACK_EXPORTED",
      entityType: "AuditPackExport",
      entityId: row.id,
      metadata: { kinds, purpose: input.purpose.trim() },
    },
  });
  return { id: row.id, sha256: row.sha256, counts: pack.counts, truncated: pack.truncated };
}

export async function list(actor: Actor) {
  const own = ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR"].includes(actor.role)
    ? {}
    : { requestedById: actor.id };
  const rows = await prisma.auditPackExport.findMany({
    where: own,
    select: {
      id: true,
      requestedById: true,
      kinds: true,
      fromDate: true,
      toDate: true,
      purpose: true,
      sha256: true,
      counts: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows;
}
export async function download(actor: Actor, id: string) {
  const row = await prisma.auditPackExport.findUnique({ where: { id } });
  if (!row) fail(404, "Pack not found.");
  const privileged = ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR"].includes(actor.role);
  if (!privileged && row!.requestedById !== actor.id)
    fail(403, "You can only download your own exports.");
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "AUDIT_PACK_DOWNLOADED",
      entityType: "AuditPackExport",
      entityId: id,
    },
  });
  return { content: row!.content, sha256: row!.sha256 };
}
export async function verify(id: string, claimedHash?: string | null) {
  const row = await prisma.auditPackExport.findUnique({
    where: { id },
    select: { content: true, sha256: true },
  });
  if (!row) fail(404, "Pack not found.");
  const r = R.integrity(row!.content, row!.sha256, claimedHash);
  return { storedIntact: r.storedIntact, claimedMatches: r.claimedMatches, sha256: row!.sha256 };
}
export const allowed = (role: string) => R.allowedKinds(role);
