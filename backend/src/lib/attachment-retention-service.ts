// A37 SUP034 — support attachment retention. When a ticket closes, each of its attachments gets a deletion date (365 days; 180 for confidential tickets — configurable 30 days to 7 years).
// A nightly sweep removes the stored file and marks the attachment deleted once the date passes, unless the ticket was reopened or a legal hold on "support_attachments" is open (SEC044).
// Setting the policy re-dates existing attachments of closed tickets. Nothing is deleted while a ticket is open.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  attachmentDue,
  attachmentExpiry,
  RETAIN_DAYS,
  retentionPolicyProblem,
} from "./a37-sup-rules.js";
import { softDelete } from "./file-recovery-service.js";
import { privacyOf } from "./ticket-access-37.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
const ADMINS = [...ADMIN_ROLES, "REGISTRAR", "PRINCIPAL"];
export const policy = () => ({
  normal: RETAIN_DAYS.normal,
  confidential: RETAIN_DAYS.confidential,
  ...peek<Partial<{ normal: number; confidential: number }>>("attachmentRetention", {}),
});
export async function setPolicy(
  actor: { id: string; role: string },
  normal: number,
  confidential: number,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = retentionPolicyProblem(normal, confidential);
  if (bad) return fail(400, bad);
  await set("attachmentRetention", { normal, confidential }, actor.id);
  await audit(
    actor.id,
    "SUPPORT_ATTACHMENT_RETENTION_SET",
    "SystemSetting",
    "sec37.attachmentRetention",
    { normal, confidential },
  );
  return { ...policy(), redated: await redate() };
}
/** Called when a ticket is resolved: dates its attachments. */
export async function onTicketClosed(ticketId: string, closedAt = new Date()) {
  const p = await privacyOf(ticketId),
    at = attachmentExpiry(closedAt, p.confidential, policy());
  return (
    await prisma.ticketAttachment.updateMany({
      where: { ticketId, deletedAt: null },
      data: { retainUntil: at },
    })
  ).count;
}
/** Called when a ticket is reopened: the clock stops. */
export async function onTicketReopened(ticketId: string) {
  return (
    await prisma.ticketAttachment.updateMany({
      where: { ticketId, deletedAt: null },
      data: { retainUntil: null },
    })
  ).count;
}
export async function redate() {
  let n = 0;
  for (const t of await prisma.helpdeskTicket.findMany({
    where: { status: "resolved", resolvedAt: { not: null } },
    select: { id: true, resolvedAt: true },
    take: 5000,
  })) {
    const p = await privacyOf(t.id);
    n += (
      await prisma.ticketAttachment.updateMany({
        where: { ticketId: t.id, deletedAt: null },
        data: { retainUntil: attachmentExpiry(t.resolvedAt!, p.confidential, policy()) },
      })
    ).count;
  }
  return n;
}
export async function sweep(now = new Date(), dryRun = false) {
  const held =
    (await prisma.legalHold.count({
      where: { recordClass: "support_attachments", releasedAt: null },
    })) > 0;
  const rows = await prisma.ticketAttachment.findMany({
    where: { deletedAt: null, retainUntil: { lte: now } },
    take: 500,
  });
  let removed = 0,
    skipped = 0;
  for (const a of rows) {
    const t = await prisma.helpdeskTicket.findUnique({
      where: { id: a.ticketId },
      select: { status: true },
    });
    if (
      !attachmentDue(
        { retainUntil: a.retainUntil, deletedAt: a.deletedAt },
        t?.status !== "resolved",
        held,
        now,
      )
    ) {
      skipped++;
      continue;
    }
    if (!dryRun) {
      await softDelete("system", a.assetId, "Support attachment retention period ended").catch(
        () => undefined,
      );
      await prisma.ticketAttachment.update({
        where: { id: a.id },
        data: { deletedAt: now, deleteReason: "retention period ended" },
      });
    }
    removed++;
  }
  if (!dryRun && removed)
    await audit(null, "SUPPORT_ATTACHMENTS_EXPIRED", "TicketAttachment", "sweep", {
      removed,
      held,
    });
  return { dryRun, removed, skipped, legalHold: held };
}
export const status = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? {
        policy: policy(),
        due: await prisma.ticketAttachment.count({
          where: { deletedAt: null, retainUntil: { lte: new Date() } },
        }),
        dated: await prisma.ticketAttachment.count({
          where: { deletedAt: null, retainUntil: { not: null } },
        }),
        kept: await prisma.ticketAttachment.count({ where: { deletedAt: null } }),
      }
    : fail(403, "Not allowed.");
let timer: NodeJS.Timeout | null = null;
export const startAttachmentSweep = () => {
  if (timer) return;
  timer = setInterval(() => {
    if (new Date().getUTCHours() === 2) void sweep().catch(() => undefined);
  }, 3_600_000);
  timer.unref();
};
export const stopAttachmentSweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
