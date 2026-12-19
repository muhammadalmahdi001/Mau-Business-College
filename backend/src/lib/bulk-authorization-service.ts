// A35 COM034 — bulk communication authorization: a message to 50+ people (or 20+ by SMS) is not sent by its author; it waits for a second person (principal, registrar or administrator) who sees the audience size, text and channels, approves or rejects with a note, and only then is delivered through the pipeline. The author can't approve their own request. (Pattern: change-approval-core.)
import { prisma } from "./prisma.js";
import { approvalProblem, bulkNeedsApproval, bulkProblem } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import { resolveAudience } from "./notification-admin-service.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export type BulkInput = {
  title: string;
  body: string;
  audience: Record<string, unknown>;
  channels: string[];
  priority: "normal" | "urgent";
};
export async function requestBulk(i: BulkInput, actor: Actor, forceApproval = false) {
  const { userIds, inactive, truncated } = await resolveAudience(i.audience as never);
  const bad = bulkProblem({
    title: i.title,
    body: i.body,
    recipients: userIds.length,
    channels: i.channels,
    priority: i.priority,
  });
  if (bad) fail(400, bad);
  const needs = forceApproval || bulkNeedsApproval(userIds.length, i.channels);
  const row = await prisma.bulkSend.create({
    data: {
      title: i.title.trim(),
      body: i.body.trim(),
      audience: i.audience as object,
      priority: i.priority,
      channels: i.channels as unknown as object,
      status: needs ? "pending_approval" : "approved",
      recipientCount: userIds.length,
      requestedById: actor.id,
      ...(needs ? {} : { approvedById: actor.id, decidedAt: new Date() }),
    },
  });
  await audit(actor.id, "COMM_BULK_REQUESTED", "BulkSend", row.id, {
    recipients: userIds.length,
    channels: i.channels,
    needsApproval: needs,
    inactive,
    truncated,
  });
  if (needs)
    for (const a of [
      ...(await activeUsersWithRole("PRINCIPAL", 3)),
      ...(await activeUsersWithRole("REGISTRAR", 3)),
    ].filter((x) => x !== actor.id))
      await notify(
        a,
        "A bulk message needs your approval",
        `${i.title} — ${userIds.length} recipients`,
      );
  return needs
    ? { ...row, needsApproval: true }
    : { ...row, needsApproval: false, ...(await executeBulk(row.id)) };
}
export async function decideBulk(
  id: string,
  outcome: "approved" | "rejected",
  note: string | null,
  actor: Actor,
) {
  const r = await prisma.bulkSend.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = approvalProblem(r.requestedById, actor.id, actor.role, r.status);
  if (bad) fail(r.status !== "pending_approval" ? 409 : 403, bad);
  if (outcome === "rejected" && (note ?? "").trim().length < 5)
    fail(400, "Say why the message is being rejected.");
  const row = await prisma.bulkSend.update({
    where: { id },
    data: {
      status: outcome,
      approvedById: actor.id,
      decisionNote: note?.trim() ?? null,
      decidedAt: new Date(),
    },
  });
  await audit(
    actor.id,
    outcome === "approved" ? "COMM_BULK_APPROVED" : "COMM_BULK_REJECTED",
    "BulkSend",
    id,
    { note },
  );
  await notify(r.requestedById, `Bulk message ${outcome}`, `${r.title}${note ? " — " + note : ""}`);
  return outcome === "approved" ? { ...row, ...(await executeBulk(id)) } : row;
}
/** Sends an approved request exactly once: the status flips to "sending" first so a second call does nothing. */
export async function executeBulk(id: string) {
  const claim = await prisma.bulkSend.updateMany({
    where: { id, status: "approved" },
    data: { status: "sending" },
  });
  if (!claim.count) return { sent: 0, note: "Already sent or not approved." };
  const r = await prisma.bulkSend.findUnique({ where: { id } });
  if (!r) return { sent: 0 };
  const { userIds } = await resolveAudience(r.audience as never);
  let delivered = 0,
    held = 0,
    skipped = 0;
  for (const u of userIds) {
    const res = await deliver({
      userId: u,
      title: r.title,
      body: r.body,
      category: "announcement",
      priority: r.priority as "normal" | "urgent",
      channels: r.channels as never,
      ref: `bulk:${r.id}`,
      dedupeWindowMin: 7 * 1440,
    });
    for (const x of res) {
      if (x.status === "sent") delivered++;
      else if (x.status === "deferred") held++;
      else skipped++;
    }
  }
  await prisma.bulkSend.update({
    where: { id },
    data: { status: "sent", sentAt: new Date(), recipientCount: userIds.length },
  });
  await audit(r.approvedById, "COMM_BULK_SENT", "BulkSend", id, { delivered, held, skipped });
  return { sent: delivered, held, skipped };
}
export async function pendingBulk(actor: Actor) {
  if (
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
  )
    fail(403, "You can't see bulk requests.");
  return prisma.bulkSend.findMany({
    where: { status: "pending_approval" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}
export async function cancelBulk(id: string, actor: Actor) {
  const r = await prisma.bulkSend.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  if (r.requestedById !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the author can cancel.");
  if (r.status !== "pending_approval") fail(409, "Only a waiting request can be cancelled.");
  await audit(actor.id, "COMM_BULK_CANCELLED", "BulkSend", id);
  return prisma.bulkSend.update({
    where: { id },
    data: { status: "cancelled", decidedAt: new Date() },
  });
}
export const myBulkRequests = (actor: Actor) =>
  prisma.bulkSend.findMany({
    where: { requestedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
