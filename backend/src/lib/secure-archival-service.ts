// A38 PRV012 — secure archival. Before a record leaves the live tables it is snapshotted, sealed with AES-256-GCM under the active key version (SEC020) and stored with a SHA-256 of the plain snapshot so
// integrity can be re-checked later. Only whitelisted record classes can be archived; reading an archive needs a stated reason and is audited. Holds on the record or its class block archival.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { openField, sealField, sealedVersion } from "./a37-sec-rules.js";
import { current, secretFor } from "./key-management-service.js";
import { DAY } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"],
  READ = [...WRITE, "AUDITOR", "ICT_ADMIN"];
const SOURCES: Record<string, (id: string) => Promise<unknown>> = {
  student: (id) => prisma.student.findUnique({ where: { id } }),
  trainer: (id) => prisma.trainer.findUnique({ where: { id } }),
  course: (id) =>
    prisma.course.findUnique({
      where: { id },
      include: { modules: { include: { lessons: true } } },
    }),
  privacy_incident: (id) => prisma.privacyIncident.findUnique({ where: { id } }),
  processing_activity: (id) => prisma.processingActivity.findUnique({ where: { id } }),
};
export const archivable = () => Object.keys(SOURCES);
export async function isHeld(recordClass: string, recordId: string) {
  const [a, b] = await Promise.all([
    prisma.recordLegalHold.count({ where: { recordClass, recordId, releasedAt: null } }),
    prisma.legalHold.count({ where: { recordClass, releasedAt: null } }),
  ]);
  return a + b > 0;
}
export async function archive(
  actor: { id: string; role: string },
  recordClass: string,
  recordId: string,
  retainYears: number,
  now = new Date(),
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const src = SOURCES[recordClass];
  if (!src) return fail(400, `Archivable classes: ${archivable().join(", ")}.`);
  if (!Number.isInteger(retainYears) || retainYears < 1 || retainYears > 50)
    return fail(400, "Keep it between 1 and 50 years.");
  if (await isHeld(recordClass, recordId))
    return fail(409, "This record is under a legal hold and cannot be archived.");
  const rec = await src(recordId);
  if (!rec) return fail(404, "Record not found.");
  const plain = JSON.stringify(rec),
    k = await current();
  const row = await prisma.recordArchive.create({
    data: {
      recordClass,
      recordId,
      payload: sealField(plain, k.secret, k.version, "RecordArchive"),
      sha256: createHash("sha256").update(plain).digest("hex"),
      archivedById: actor.id,
      archivedAt: now,
      purgeAfter: new Date(now.getTime() + retainYears * 365 * DAY),
    },
  });
  await audit(actor.id, "PRIVACY_ARCHIVED", "RecordArchive", row.id, { recordClass, recordId });
  return { id: row.id, sha256: row.sha256, purgeAfter: row.purgeAfter };
}
export async function open(actor: { id: string; role: string }, id: string, reason: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  if (reason.trim().length < 5) return fail(400, "State why you are opening this archive.");
  const a = await prisma.recordArchive.findUnique({ where: { id } });
  if (!a) return fail(404, "No such archive.");
  const plain = openField(
    a.payload,
    await secretFor(sealedVersion(a.payload) ?? 0),
    "RecordArchive",
  );
  if (plain === null) return fail(500, "The archive could not be decrypted.");
  await audit(actor.id, "PRIVACY_ARCHIVE_OPENED", "RecordArchive", id, {
    reason: reason.slice(0, 200),
  });
  return { id, recordClass: a.recordClass, record: JSON.parse(plain) };
}
export async function verify(actor: { role: string }, id: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.recordArchive.findUnique({ where: { id } });
  if (!a) return fail(404, "No such archive.");
  const plain = openField(
    a.payload,
    await secretFor(sealedVersion(a.payload) ?? 0),
    "RecordArchive",
  );
  return {
    id,
    readable: plain !== null,
    intact: plain !== null && createHash("sha256").update(plain).digest("hex") === a.sha256,
  };
}
export const list = async (actor: { role: string }, recordClass?: string) =>
  READ.includes(actor.role)
    ? prisma.recordArchive.findMany({
        where: recordClass ? { recordClass } : {},
        orderBy: { archivedAt: "desc" },
        take: 200,
        select: {
          id: true,
          recordClass: true,
          recordId: true,
          sha256: true,
          archivedAt: true,
          purgeAfter: true,
        },
      })
    : fail(403, "Not allowed.");
