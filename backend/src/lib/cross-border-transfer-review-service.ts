// A36 SEC048 — cross-border data-transfer review support. When a processor handles data outside Kenya, someone records the destination, the legal mechanism (adequacy, standard clauses, binding rules, consent, or none) and the safeguards; a DIFFERENT person approves or rejects with a reason. A transfer with no legal mechanism, or to a processor with no valid agreement, can't be approved; approvals lapse after 12 months so they are reviewed again.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { transferDecisionProblem, transferExpiry, transferProblem } from "./a36-sec-rules.js";
import { dpaOf } from "./third-party-processor-service.js";
const REVIEWERS = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN", "AUDITOR"];
const REQUESTERS = [...REVIEWERS, "REGISTRAR", "HR_OFFICER", "FINANCE_OFFICER", "LIBRARIAN"];
export async function request(
  actor: { id: string; role: string },
  r: { processorId: string; country: string; mechanism: string; safeguards: string },
) {
  if (!REQUESTERS.includes(actor.role)) return fail(403, "Staff only.");
  const bad = transferProblem(r);
  if (bad) return fail(400, bad);
  const p = await prisma.processorRecord.findUnique({ where: { id: r.processorId } });
  if (!p) return fail(404, "Processor not found.");
  if (
    await prisma.transferReview.findFirst({
      where: { processorId: r.processorId, country: r.country.trim(), status: "pending" },
    })
  )
    return fail(409, "A review for this processor and country is already pending.");
  const row = await prisma.transferReview.create({
    data: {
      processorId: r.processorId,
      country: r.country.trim(),
      mechanism: r.mechanism,
      safeguards: r.safeguards.trim(),
      requestedById: actor.id,
    },
  });
  await audit(actor.id, "TRANSFER_REVIEW_REQUESTED", "TransferReview", row.id, {
    country: row.country,
  });
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  note: string,
  now = new Date(),
) {
  if (!REVIEWERS.includes(actor.role)) return fail(403, "Only senior staff can decide.");
  const t =
    (await prisma.transferReview.findUnique({ where: { id } })) ?? fail(404, "Review not found.");
  const bad = transferDecisionProblem(
    t,
    approve,
    actor.id,
    note,
    (await dpaOf(t.processorId, now)) ?? "missing",
  );
  if (bad) return fail(400, bad);
  const row = await prisma.transferReview.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      reviewerId: actor.id,
      decisionNote: note.trim(),
      decidedAt: now,
      expiresAt: approve ? transferExpiry(now) : null,
    },
  });
  await audit(actor.id, approve ? "TRANSFER_APPROVED" : "TRANSFER_REJECTED", "TransferReview", id);
  await notify(
    t.requestedById,
    `Transfer review ${approve ? "approved" : "rejected"}`,
    `${t.country}: ${note.trim()}`,
  );
  return row;
}
export async function register(actor: { role: string }, now = new Date()) {
  if (!REQUESTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.transferReview.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  const ps = await prisma.processorRecord.findMany({
    where: { id: { in: rows.map((r) => r.processorId) } },
    select: { id: true, name: true },
  });
  const nm = new Map(ps.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    ...r,
    processor: nm.get(r.processorId),
    lapsed: r.status === "approved" && !!r.expiresAt && r.expiresAt <= now,
  }));
}
/** Processors abroad with no current approved review — the list the registrar works through. */
export async function unreviewed(actor: { role: string }, now = new Date()) {
  if (!REQUESTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const ps = (
    await prisma.processorRecord.findMany({ where: { status: "active" }, take: 300 })
  ).filter((p) => !/^(ke|kenya)$/i.test(p.country.trim()));
  const ok = await prisma.transferReview.findMany({
    where: { status: "approved", expiresAt: { gt: now }, processorId: { in: ps.map((p) => p.id) } },
    select: { processorId: true },
  });
  const okSet = new Set(ok.map((o) => o.processorId));
  return ps
    .filter((p) => !okSet.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, country: p.country, service: p.service }));
}
