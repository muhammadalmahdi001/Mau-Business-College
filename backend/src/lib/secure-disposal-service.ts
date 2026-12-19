// A38 GOV012 — secure disposal workflows. Disposal means permanently destroying archived records whose retention has ended (PRV012 archives past `purgeAfter`). One person requests, a different person
// witnesses and runs it; records under a class or individual hold are skipped; the sealed payload rows are deleted (crypto-shred) and a numbered certificate with a SHA-256 of what was destroyed is kept.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { certificateNo, twoPerson } from "./a38-prv-rules.js";
const ROLES = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"],
  METHODS = ["crypto_shred", "secure_delete"];
async function eligible(recordClass: string, now: Date) {
  const [rows, classHold, recHolds] = await Promise.all([
    prisma.recordArchive.findMany({ where: { recordClass, purgeAfter: { lt: now } }, take: 1000 }),
    prisma.legalHold.count({ where: { recordClass, releasedAt: null } }),
    prisma.recordLegalHold.findMany({
      where: { recordClass, releasedAt: null },
      select: { recordId: true },
      take: 2000,
    }),
  ]);
  if (classHold) return [];
  const held = new Set(recHolds.map((h) => h.recordId));
  return rows.filter((r) => !held.has(r.recordId));
}
export async function request(
  actor: { id: string; role: string },
  recordClass: string,
  method: string,
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  if (!METHODS.includes(method)) return fail(400, `Method is ${METHODS.join(" or ")}.`);
  const n = (await eligible(recordClass, now)).length;
  if (!n) return fail(409, "Nothing in that class is past its retention (or it is all on hold).");
  const seq = (await prisma.disposalCertificate.count()) + 1,
    row = await prisma.disposalCertificate.create({
      data: {
        certificateNo: certificateNo(now, seq),
        recordClass,
        count: n,
        method,
        requestedById: actor.id,
      },
    });
  await audit(actor.id, "DISPOSAL_REQUESTED", "DisposalCertificate", row.id, {
    recordClass,
    count: n,
  });
  return row;
}
export async function execute(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const c = await prisma.disposalCertificate.findUnique({ where: { id } });
  if (!c) return fail(404, "No such request.");
  if (c.status !== "requested") return fail(409, `This request is ${c.status}.`);
  const bad = twoPerson(c.requestedById, actor.id);
  if (bad) return fail(403, "A different person must witness and run the disposal.");
  const rows = await eligible(c.recordClass, now);
  if (!rows.length) return fail(409, "Nothing is eligible any more.");
  const digest = createHash("sha256")
    .update(
      rows
        .map((r) => `${r.id}:${r.sha256}`)
        .sort()
        .join("|"),
    )
    .digest("hex");
  const del = await prisma.recordArchive.deleteMany({
    where: { id: { in: rows.map((r) => r.id) } },
  });
  await prisma.disposalCertificate.update({
    where: { id },
    data: {
      status: "done",
      witnessId: actor.id,
      count: del.count,
      sha256: digest,
      disposedAt: now,
    },
  });
  await notify(
    c.requestedById,
    "Disposal complete",
    `${c.certificateNo}: ${del.count} archived records destroyed.`,
  );
  await audit(actor.id, "DISPOSAL_DONE", "DisposalCertificate", id, {
    count: del.count,
    sha256: digest,
  });
  return { certificateNo: c.certificateNo, destroyed: del.count, sha256: digest };
}
export async function cancel(actor: { id: string; role: string }, id: string) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.disposalCertificate.updateMany({
    where: { id, status: "requested" },
    data: { status: "cancelled" },
  });
  if (!r.count) return fail(404, "No open request.");
  return { cancelled: id };
}
export const certificates = async (actor: { role: string }) =>
  ROLES.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.disposalCertificate.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : fail(403, "Not allowed.");
export const due = async (actor: { role: string }, now = new Date()) => {
  if (!ROLES.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const rows = await prisma.recordArchive.groupBy({
    by: ["recordClass"],
    where: { purgeAfter: { lt: now } },
    _count: { recordClass: true },
  });
  return rows.map((r) => ({ recordClass: r.recordClass, expiredArchives: r._count.recordClass }));
};
