// A38 GOV011 — legal hold support for individual records (the class-level LegalHold from SEC044 stays). A hold on one record (a student, a course, a ticket…) blocks its archival, disposal, deletion
// requests and owner transfers until released; the case reference and reason are mandatory; only principal or super administrator can place or release. `isHeld()` is the check other services call.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { holdProblem } from "./a38-prv-rules.js";
const ROLES = ["SUPER_ADMIN", "PRINCIPAL"],
  READ = [...ROLES, "REGISTRAR", "AUDITOR", "ICT_ADMIN", "QA_OFFICER"];
export async function place(
  actor: { id: string; role: string },
  h: { recordClass: string; recordId: string; reference: string; reason: string },
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = holdProblem(h.recordClass, h.recordId, h.reference, h.reason);
  if (bad) return fail(400, bad);
  if (
    await prisma.recordLegalHold.findFirst({
      where: { recordClass: h.recordClass, recordId: h.recordId, releasedAt: null },
    })
  )
    return fail(409, "That record is already on hold.");
  const row = await prisma.recordLegalHold.create({
    data: {
      ...h,
      reference: h.reference.trim(),
      reason: h.reason.trim(),
      placedById: actor.id,
      placedAt: now,
    },
  });
  await audit(actor.id, "RECORD_HOLD_PLACED", "RecordLegalHold", row.id, {
    recordClass: h.recordClass,
    recordId: h.recordId,
    reference: h.reference,
  });
  return row;
}
export async function release(
  actor: { id: string; role: string },
  id: string,
  note: string,
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  if (note.trim().length < 5) return fail(400, "Say why the hold ends.");
  const r = await prisma.recordLegalHold.updateMany({
    where: { id, releasedAt: null },
    data: { releasedAt: now, releasedById: actor.id },
  });
  if (!r.count) return fail(404, "No active hold with that id.");
  await audit(actor.id, "RECORD_HOLD_RELEASED", "RecordLegalHold", id, { note });
  return { released: id };
}
export const isHeld = async (recordClass: string, recordId: string) =>
  (await prisma.recordLegalHold.count({ where: { recordClass, recordId, releasedAt: null } })) > 0;
export const active = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.recordLegalHold.findMany({
        where: { releasedAt: null },
        orderBy: { placedAt: "desc" },
        take: 300,
      })
    : fail(403, "Not allowed.");
export const forRecord = async (actor: { role: string }, recordClass: string, recordId: string) =>
  READ.includes(actor.role)
    ? prisma.recordLegalHold.findMany({
        where: { recordClass, recordId },
        orderBy: { placedAt: "desc" },
        take: 20,
      })
    : fail(403, "Not allowed.");
