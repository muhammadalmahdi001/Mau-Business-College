// A38 GOV014 — data-sharing approvals. Giving a dataset to an outside party (a regulator, awarding body, sponsor, auditor) needs a stated purpose, a lawful basis, an agreement reference where the basis is
// a contract, and a second person's approval; approvals have an end date (default 90 days), can be revoked, and `isApproved()` is what the sharing code checks. The learner-level consent in PRV008 is separate.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { DAY, sharingApprovalProblem, twoPerson } from "./a38-prv-rules.js";
const REQ = [
    "SUPER_ADMIN",
    "REGISTRAR",
    "PRINCIPAL",
    "EXAMINATION_OFFICER",
    "QA_OFFICER",
    "ICT_ADMIN",
  ],
  APPROVE = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"];
export async function request(
  actor: { id: string; role: string },
  r: { recipient: string; dataset: string; purpose: string; basis: string; agreementRef?: string },
) {
  if (!REQ.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = sharingApprovalProblem(r.recipient, r.dataset, r.purpose, r.basis, r.agreementRef);
  if (bad) return fail(400, bad);
  const row = await prisma.dataSharingApproval.create({
    data: {
      recipient: r.recipient.trim(),
      dataset: r.dataset.trim(),
      purpose: r.purpose.trim(),
      basis: r.basis,
      agreementRef: r.agreementRef?.trim() || null,
      requestedById: actor.id,
    },
  });
  await audit(actor.id, "SHARING_APPROVAL_REQUESTED", "DataSharingApproval", row.id, {
    recipient: r.recipient,
  });
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  days = 90,
  now = new Date(),
) {
  if (!APPROVE.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.dataSharingApproval.findUnique({ where: { id } });
  if (!a) return fail(404, "No such request.");
  if (a.status !== "requested") return fail(409, `This request is ${a.status}.`);
  const bad = twoPerson(a.requestedById, actor.id);
  if (bad) return fail(403, bad);
  if (days < 1 || days > 365) return fail(400, "Approve for 1 to 365 days.");
  const status = approve ? "approved" : "rejected";
  await prisma.dataSharingApproval.update({
    where: { id },
    data: {
      status,
      approvedById: actor.id,
      expiresAt: approve ? new Date(now.getTime() + days * DAY) : null,
    },
  });
  await notify(a.requestedById, `Sharing request ${status}`, `${a.recipient}: ${a.dataset}`);
  await audit(actor.id, "SHARING_APPROVAL_" + status.toUpperCase(), "DataSharingApproval", id);
  return { id, status };
}
export async function revoke(actor: { id: string; role: string }, id: string, reason: string) {
  if (!APPROVE.includes(actor.role)) return fail(403, "Not allowed.");
  if (reason.trim().length < 5) return fail(400, "Say why.");
  const r = await prisma.dataSharingApproval.updateMany({
    where: { id, status: "approved" },
    data: { status: "revoked", expiresAt: new Date() },
  });
  if (!r.count) return fail(404, "No approved sharing with that id.");
  await audit(actor.id, "SHARING_APPROVAL_REVOKED", "DataSharingApproval", id, { reason });
  return { revoked: id };
}
export const isApproved = async (recipient: string, dataset: string, now = new Date()) =>
  (await prisma.dataSharingApproval.count({
    where: { recipient, dataset, status: "approved", expiresAt: { gt: now } },
  })) > 0;
export const list = async (actor: { role: string }, status?: string) =>
  [...REQ, "AUDITOR"].includes(actor.role)
    ? prisma.dataSharingApproval.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
export const expiring = async (actor: { role: string }, now = new Date()) =>
  APPROVE.includes(actor.role)
    ? prisma.dataSharingApproval.findMany({
        where: {
          status: "approved",
          expiresAt: { gt: now, lt: new Date(now.getTime() + 14 * DAY) },
        },
        take: 100,
      })
    : fail(403, "Not allowed.");
