// B6 retention review cycle (DPR-031), deletion evidence packs (DPR-030) and backup-expiry coordination (DPR-032).
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { DPR_DECIDE, DPR_READ, DPR_WORK, heldClasses } from "./b4-dpr-service.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b6-rvw-rules.js";

const read = (a: Actor) =>
  may(
    DPR_READ,
    a,
    "The retention desk is for the data protection team, the Principal and auditors.",
  );
const work = (a: Actor) => may(DPR_WORK, a, "Auditors can read this desk but not change it.");

/** Makes sure every retention rule has a review on the calendar. */
export async function schedule(actor: Actor) {
  work(actor);
  const rules = await prisma.retentionRule.findMany({ select: { recordClass: true } });
  const open = await prisma.b6RetentionReview.findMany({
    where: { status: { not: "completed" } },
    select: { recordClass: true },
  });
  const have = new Set(open.map((o) => o.recordClass));
  let made = 0;
  for (const r of rules)
    if (!have.has(r.recordClass)) {
      await prisma.b6RetentionReview.create({
        data: {
          recordClass: r.recordClass,
          dueAt: R.nextDue(new Date(Date.now() - 60 * 86_400_000)),
        },
      });
      made++;
    }
  await audit(actor, "RETENTION_REVIEWS_SCHEDULED", "B6RetentionReview", actor.id, { made });
  return { scheduled: made };
}
export async function reviews(actor: Actor) {
  read(actor);
  const now = new Date();
  const [rows, held, rules] = await Promise.all([
    prisma.b6RetentionReview.findMany({
      orderBy: [{ status: "asc" }, { dueAt: "asc" }],
      take: 200,
    }),
    heldClasses(),
    prisma.retentionRule.findMany({
      select: { recordClass: true, retainDays: true, action: true },
    }),
  ]);
  const who = await people(rows.map((r) => r.reviewerId ?? "").filter(Boolean));
  const rm = new Map(rules.map((r) => [r.recordClass, r]));
  const items = rows.map((r) => ({
    id: r.id,
    recordClass: r.recordClass,
    retainDays: rm.get(r.recordClass)?.retainDays ?? null,
    action: rm.get(r.recordClass)?.action ?? null,
    dueAt: r.dueAt,
    state: R.reviewState(r.status, r.dueAt, now),
    held: held.includes(r.recordClass),
    outcome: r.outcome,
    evidence: r.evidence as Record<string, unknown>,
    note: r.note,
    reviewer: r.reviewerId ? nameOf(who, r.reviewerId) : null,
    completedAt: r.completedAt,
    nextDueAt: r.nextDueAt,
  }));
  return {
    items,
    outcomes: R.OUTCOMES,
    canWork: DPR_WORK.includes(actor.role as never),
    tally: {
      overdue: items.filter((i) => i.state === "overdue").length,
      dueSoon: items.filter((i) => i.state === "due_soon").length,
      completed: items.filter((i) => i.state === "completed").length,
    },
  };
}
export async function completeReview(
  actor: Actor,
  id: string,
  i: { outcome: string; note: string },
) {
  work(actor);
  const r = await prisma.b6RetentionReview.findUnique({ where: { id } });
  if (!r) fail(404, "That review does not exist.");
  if (r.status === "completed") fail(409, "This review is already completed.");
  const held = (await heldClasses()).includes(r.recordClass);
  const bad = R.outcomeProblem(i.outcome, i.note, held);
  if (bad) fail(400, bad);
  const evCount = await prisma.b6DeletionEvidence.count({ where: { recordClass: r.recordClass } });
  const now = new Date();
  const next = R.nextDue(now);
  await prisma.b6RetentionReview.update({
    where: { id },
    data: {
      status: "completed",
      outcome: i.outcome,
      note: clean(i.note),
      reviewerId: actor.id,
      completedAt: now,
      nextDueAt: next,
      evidence: { held, deletionsRecorded: evCount, takenAt: now.toISOString() } as never,
    },
  });
  await prisma.b6RetentionReview.create({ data: { recordClass: r.recordClass, dueAt: next } });
  await audit(actor, "RETENTION_REVIEW_COMPLETED", "B6RetentionReview", id, {
    recordClass: r.recordClass,
    outcome: i.outcome,
  });
  if (i.outcome === "extend") {
    const d = await prisma.user.findMany({
      where: { role: { in: [...DPR_DECIDE] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      d.map((u) => u.id),
      `Retention extension: ${r.recordClass}`,
      "A reviewer proposed extending retention. Record a retention exception if it is approved.",
    );
  }
  return { nextDueAt: next };
}
export async function markOverdue(actor: Actor) {
  work(actor);
  const due = await prisma.b6RetentionReview.updateMany({
    where: { status: { in: ["scheduled", "in_progress"] }, dueAt: { lt: new Date() } },
    data: { status: "overdue" },
  });
  if (due.count) {
    const d = await prisma.user.findMany({
      where: { role: { in: [...DPR_WORK] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      d.map((u) => u.id),
      "Retention reviews overdue",
      `${due.count} retention review(s) are past their date.`,
    );
  }
  await audit(actor, "RETENTION_REVIEWS_OVERDUE", "B6RetentionReview", actor.id, {
    count: due.count,
  });
  return { marked: due.count };
}
// ---- deletion evidence
export async function evidence(actor: Actor) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6DeletionEvidence.findMany({
    orderBy: { executedAt: "desc" },
    take: 200,
  });
  const who = await people(
    rows.flatMap((r) => [r.executedById ?? "", r.verifiedById ?? ""]).filter(Boolean),
  );
  const items = rows.map((e) => ({
    id: e.id,
    code: e.code,
    recordClass: e.recordClass,
    source: e.source,
    sourceRef: e.sourceRef,
    itemCount: e.itemCount,
    method: R.METHODS.find((m) => m.id === e.method)?.label ?? e.method,
    executedAt: e.executedAt,
    executedBy: e.executedById ? nameOf(who, e.executedById) : "System",
    digest: e.digest,
    backupExpiresAt: e.backupExpiresAt,
    verifiedBy: e.verifiedById ? nameOf(who, e.verifiedById) : null,
    verifiedAt: e.verifiedAt,
    backup: R.backupStatus(e, now),
    intact:
      e.digest ===
        R.digestOf({
          recordClass: e.recordClass,
          itemCount: e.itemCount,
          method: e.method,
          executedAt: e.executedAt,
          sourceRef: e.sourceRef,
        }) || e.source !== "manual",
  }));
  return {
    items,
    methods: R.METHODS,
    backupDays: R.BACKUP_DAYS,
    canWork: DPR_WORK.includes(actor.role as never),
    tally: {
      inBackups: items.filter((i) => i.backup.state === "in_backups").length,
      toVerify: items.filter((i) => i.backup.state === "verify").length,
      complete: items.filter((i) => i.backup.state === "complete").length,
    },
  };
}
export async function recordDeletion(
  actor: Actor,
  i: {
    recordClass: string;
    itemCount: number;
    method: string;
    executedAt: Date;
    sourceRef?: string | null;
    backupDays?: number | null;
  },
) {
  work(actor);
  if (!(await prisma.retentionRule.findFirst({ where: { recordClass: i.recordClass } })))
    fail(400, "That record class is not in the retention schedule.");
  if (!Number.isInteger(i.itemCount) || i.itemCount < 1)
    fail(400, "Enter how many records were deleted.");
  if (!R.METHODS.some((m) => m.id === i.method)) fail(400, "Choose how the data was deleted.");
  if (i.executedAt.getTime() > Date.now() + 3_600_000)
    fail(400, "The deletion date is in the future.");
  if (i.backupDays != null && (i.backupDays < 0 || i.backupDays > 400))
    fail(400, "Backup retention must be between 0 and 400 days.");
  if ((await heldClasses()).includes(i.recordClass))
    fail(409, "This class is under a hold. Nothing should have been deleted.");
  const sourceRef = i.sourceRef ? clean(i.sourceRef) : null;
  const row = await prisma.b6DeletionEvidence.create({
    data: {
      code: await nextCode("b6DeletionEvidence", "DEL"),
      recordClass: i.recordClass,
      source: "manual",
      sourceRef,
      itemCount: i.itemCount,
      method: i.method,
      executedAt: i.executedAt,
      executedById: actor.id,
      digest: R.digestOf({
        recordClass: i.recordClass,
        itemCount: i.itemCount,
        method: i.method,
        executedAt: i.executedAt,
        sourceRef,
      }),
      backupExpiresAt: R.backupExpiry(i.executedAt, i.backupDays ?? R.BACKUP_DAYS),
    },
  });
  await audit(actor, "DELETION_EVIDENCE_RECORDED", "B6DeletionEvidence", row.id, {
    code: row.code,
    recordClass: i.recordClass,
    count: i.itemCount,
  });
  return { id: row.id, code: row.code, digest: row.digest, backupExpiresAt: row.backupExpiresAt };
}
export async function verify(actor: Actor, id: string) {
  work(actor);
  const e = await prisma.b6DeletionEvidence.findUnique({ where: { id } });
  if (!e) fail(404, "That evidence record does not exist.");
  const bad = R.verifyProblem(e, actor.id, e.executedById, new Date());
  if (bad) fail(409, bad);
  await prisma.b6DeletionEvidence.update({
    where: { id },
    data: { verifiedById: actor.id, verifiedAt: new Date() },
  });
  await audit(actor, "DELETION_VERIFIED", "B6DeletionEvidence", id, { code: e.code });
  return { ok: true };
}
/** A plain-text certificate with the digest, for the DPO file. */
export async function certificate(actor: Actor, id: string) {
  read(actor);
  const e = await prisma.b6DeletionEvidence.findUnique({ where: { id } });
  if (!e) fail(404, "That evidence record does not exist.");
  const who = await people([e.executedById ?? "", e.verifiedById ?? ""].filter(Boolean));
  await audit(actor, "DELETION_CERTIFICATE_DOWNLOADED", "B6DeletionEvidence", id, { code: e.code });
  const b = R.backupStatus(e, new Date());
  return [
    `CERTIFICATE OF DELETION ${e.code}`,
    `Record class: ${e.recordClass}`,
    `Records deleted: ${e.itemCount}`,
    `Method: ${R.METHODS.find((m) => m.id === e.method)?.label ?? e.method}`,
    `Deleted on: ${e.executedAt.toISOString()}`,
    `Deleted by: ${e.executedById ? nameOf(who, e.executedById) : "System"}`,
    `Source: ${e.source}${e.sourceRef ? ` (${e.sourceRef})` : ""}`,
    `Backups: ${b.label}${e.backupExpiresAt ? ` (expire ${e.backupExpiresAt.toISOString().slice(0, 10)})` : ""}`,
    `Verified: ${e.verifiedAt ? `${e.verifiedAt.toISOString()} by ${nameOf(who, e.verifiedById ?? "")}` : "not yet"}`,
    `SHA-256: ${e.digest}`,
    "",
  ].join("\n");
}
