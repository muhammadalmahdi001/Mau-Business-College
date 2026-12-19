// A37 SUP009 — ticket attachment uploads. The file is uploaded through the normal media endpoint (which applies quotas and integrity checks); this service attaches it to a ticket after
// checking type (PDF, PNG/JPEG/WebP, text, Word, Excel — never executables or HTML/SVG), size (10 MB each), count (10) and total (25 MB), that the uploader owns the file, and that the person
// attaching may open the ticket. The retention date is set when the ticket closes (SUP034). Download is audited and goes through the same ticket access rule.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { attachmentProblem } from "./a37-sup-rules.js";
import { ticketFor } from "./ticket-access-37.js";
export async function attach(
  actor: { id: string; role: string },
  ticketId: string,
  assetId: string,
  messageId?: string,
) {
  const { ticket } = await ticketFor(actor, ticketId);
  if (ticket.status === "resolved")
    return fail(409, "This ticket is resolved. Reopen it to add files.");
  const a =
    (await prisma.mediaAsset.findUnique({ where: { id: assetId } })) ??
    fail(404, "That uploaded file was not found.");
  if (a.ownerUserId !== actor.id) return fail(403, "You can only attach files you uploaded.");
  if (
    await prisma.ticketAttachment.findFirst({
      where: { ticketId, assetId, deletedAt: null },
      select: { id: true },
    })
  )
    return fail(409, "That file is already attached.");
  const cur = await prisma.ticketAttachment.aggregate({
    where: { ticketId, deletedAt: null },
    _count: { _all: true },
    _sum: { sizeBytes: true },
  });
  const bad = attachmentProblem(
    { name: a.originalName, mimeType: a.mimeType, sizeBytes: a.sizeBytes },
    { count: cur._count._all, bytes: cur._sum.sizeBytes ?? 0 },
  );
  if (bad) return fail(400, bad);
  if (
    messageId &&
    !(await prisma.ticketMessage.findFirst({
      where: { id: messageId, ticketId },
      select: { id: true },
    }))
  )
    return fail(400, "That message is not part of this ticket.");
  const row = await prisma.ticketAttachment.create({
    data: {
      ticketId,
      messageId: messageId ?? null,
      assetId,
      fileName: a.originalName.slice(0, 200),
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      uploadedById: actor.id,
    },
  });
  await prisma.ticketEvent.create({
    data: { ticketId, actorId: actor.id, type: "attachment", toValue: row.fileName },
  });
  return row;
}
export async function list(actor: { id: string; role: string }, ticketId: string) {
  await ticketFor(actor, ticketId);
  return prisma.ticketAttachment.findMany({
    where: { ticketId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      uploadedById: true,
      createdAt: true,
    },
  });
}
/** Returns the storage reference for a download, after the same access check; the route streams it through the file-access gate. */
export async function downloadRef(actor: { id: string; role: string }, attachmentId: string) {
  const a =
    (await prisma.ticketAttachment.findFirst({ where: { id: attachmentId, deletedAt: null } })) ??
    fail(404, "File not found.");
  await ticketFor(actor, a.ticketId);
  const m =
    (await prisma.mediaAsset.findUnique({
      where: { id: a.assetId },
      select: { storageKey: true, mimeType: true, originalName: true },
    })) ?? fail(404, "The stored file is missing.");
  await audit(actor.id, "TICKET_ATTACHMENT_DOWNLOADED", "TicketAttachment", attachmentId, {
    ticketId: a.ticketId,
  });
  return { ...m, attachmentId };
}
export async function remove(
  actor: { id: string; role: string },
  attachmentId: string,
  now = new Date(),
) {
  const a =
    (await prisma.ticketAttachment.findFirst({ where: { id: attachmentId, deletedAt: null } })) ??
    fail(404, "File not found.");
  await ticketFor(actor, a.ticketId);
  if (
    a.uploadedById !== actor.id &&
    !["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR"].includes(actor.role)
  )
    return fail(403, "Only the person who attached it, or the support desk, can remove it.");
  await prisma.ticketAttachment.update({
    where: { id: attachmentId },
    data: { deletedAt: now, deleteReason: "removed by user" },
  });
  await audit(actor.id, "TICKET_ATTACHMENT_REMOVED", "TicketAttachment", attachmentId);
  return { removed: true };
}
