// B3 HRM-023 — confidential personnel documents open only through an approved, time-limited request, and every view is logged.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./hr-common.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  CATEGORIES,
  declineProblem,
  effectiveStatus,
  expiryFor,
  mayDecide,
  requestProblem,
  revokeProblem,
  viewProblem,
} from "./hr-doc-access-rules.js";

const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export async function requestAccess(
  actor: Actor,
  i: { ownerUserId: string; category: string; reason: string },
) {
  const bad = requestProblem({ ...i, requesterId: actor.id });
  if (bad) fail(400, bad);
  const owner = await prisma.user.findFirst({
    where: { id: i.ownerUserId, isActive: true },
    select: { id: true },
  });
  if (!owner) fail(404, "That staff member was not found.");
  const has = await prisma.hrPersonnelDocument.count({
    where: { userId: i.ownerUserId, category: i.category, confidential: true, supersededAt: null },
  });
  if (has === 0)
    fail(409, `There are no confidential ${catLabel(i.category).toLowerCase()} on this file.`);
  const dup = await prisma.hrDocAccessRequest.findFirst({
    where: {
      requesterId: actor.id,
      ownerUserId: i.ownerUserId,
      category: i.category,
      status: { in: ["pending", "approved"] },
    },
  });
  if (dup && effectiveStatus(dup, new Date()) !== "expired")
    fail(409, "You already have an open request or active access for this file and category.");
  const row = await prisma.hrDocAccessRequest.create({
    data: {
      ownerUserId: i.ownerUserId,
      category: i.category,
      requesterId: actor.id,
      reason: i.reason.trim(),
    },
  });
  const approvers = await prisma.user.findMany({
    where: {
      role: { in: ["HR_OFFICER", "PRINCIPAL"] },
      isActive: true,
      id: { notIn: [actor.id, i.ownerUserId] },
    },
    select: { id: true },
  });
  await notify(
    approvers.map((a) => a.id),
    "Access request for confidential papers",
    `A ${catLabel(i.category).toLowerCase()} request needs a decision.`,
  );
  await audit(actor, "DOC_ACCESS_REQUESTED", "HrDocAccessRequest", row.id, {
    category: i.category,
  });
  return row;
}

export async function decide(
  actor: Actor,
  id: string,
  to: "approved" | "declined",
  note: string,
  days?: number,
) {
  const r = await prisma.hrDocAccessRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  if (r.status !== "pending") fail(409, "This request was already decided.");
  const barred = mayDecide(r.category, actor.role, actor.id, r.requesterId, r.ownerUserId);
  if (barred) fail(403, barred);
  let expiresAt: Date | null = null;
  if (to === "approved") {
    const e = expiryFor(days, new Date());
    if (e.problem) fail(400, e.problem);
    expiresAt = e.at;
  } else {
    const d = declineProblem(r.status, note);
    if (d) fail(400, d);
  }
  await prisma.hrDocAccessRequest.update({
    where: { id },
    data: {
      status: to,
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note.trim() || null,
      expiresAt,
    },
  });
  await notify(
    [r.requesterId],
    to === "approved" ? "Access granted" : "Access declined",
    to === "approved"
      ? `You can open the ${catLabel(r.category).toLowerCase()} until ${expiresAt!.toDateString()}.`
      : note.trim(),
  );
  await audit(actor, `DOC_ACCESS_${to.toUpperCase()}`, "HrDocAccessRequest", id, {
    category: r.category,
  });
  return { ok: true, expiresAt };
}

export async function revoke(actor: Actor, id: string, reason: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const r = await prisma.hrDocAccessRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  const bad = revokeProblem(
    effectiveStatus(r, new Date()) === "active" ? "approved" : r.status,
    reason,
  );
  if (bad) fail(409, bad);
  await prisma.hrDocAccessRequest.update({
    where: { id },
    data: {
      status: "revoked",
      revokedById: actor.id,
      revokedAt: new Date(),
      revokeReason: reason.trim(),
    },
  });
  await notify([r.requesterId], "Access withdrawn", reason.trim());
  await audit(actor, "DOC_ACCESS_REVOKED", "HrDocAccessRequest", id, {});
  return { ok: true };
}

export async function mine(actor: Actor) {
  const rows = await prisma.hrDocAccessRequest.findMany({
    where: { requesterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.map((r) => r.ownerUserId));
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    owner: nameOf(who, r.ownerUserId, "Staff member"),
    category: r.category,
    categoryLabel: catLabel(r.category),
    reason: r.reason,
    status: effectiveStatus(r, now),
    expiresAt: r.expiresAt?.toISOString() ?? null,
    decisionNote: r.decisionNote ?? r.revokeReason,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function approvalQueue(actor: Actor, status = "pending") {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrDocAccessRequest.findMany({
    where: status === "active" ? { status: "approved", expiresAt: { gt: new Date() } } : { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.ownerUserId, r.requesterId, r.decidedById]));
  return rows
    .filter((r) => r.ownerUserId !== actor.id)
    .map((r) => ({
      id: r.id,
      owner: nameOf(who, r.ownerUserId),
      requester: nameOf(who, r.requesterId),
      category: r.category,
      categoryLabel: catLabel(r.category),
      reason: r.reason,
      status: effectiveStatus(r, new Date()),
      decidedBy: nameOf(who, r.decidedById),
      expiresAt: r.expiresAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      needsPrincipal:
        mayDecide(r.category, "HR_OFFICER", "x", r.requesterId, r.ownerUserId) !== null,
    }));
}

/** What a requester may open under an active grant. */
export async function documentsUnderGrant(actor: Actor, requestId: string) {
  const g = await prisma.hrDocAccessRequest.findUnique({ where: { id: requestId } });
  if (!g || g.requesterId !== actor.id) fail(404, "Request not found.");
  const status = effectiveStatus(g, new Date());
  if (status !== "active")
    fail(403, status === "expired" ? "Your access has expired." : `Your access is ${status}.`);
  const docs = await prisma.hrPersonnelDocument.findMany({
    where: { userId: g.ownerUserId, category: g.category, confidential: true, supersededAt: null },
    orderBy: { createdAt: "desc" },
  });
  return docs.map((d) => ({ id: d.id, title: d.title, uploadedAt: d.createdAt.toISOString() }));
}

export async function openDocument(actor: Actor, requestId: string, documentId: string) {
  const g = await prisma.hrDocAccessRequest.findUnique({ where: { id: requestId } });
  if (!g) fail(404, "Request not found.");
  const d = await prisma.hrPersonnelDocument.findUnique({ where: { id: documentId } });
  if (!d) fail(404, "Document not found.");
  const bad = viewProblem(g, d, actor.id, new Date());
  if (bad) fail(403, bad);
  await prisma.hrDocViewLog.create({
    data: { requestId, documentId, ownerUserId: g.ownerUserId, viewerId: actor.id },
  });
  await audit(actor, "DOC_ACCESS_VIEWED", "HrPersonnelDocument", documentId, { requestId });
  return { title: d.title, fileUrl: d.fileUrl };
}

export async function viewLog(actor: Actor, ownerUserId?: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrDocViewLog.findMany({
    where: ownerUserId ? { ownerUserId } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.ownerUserId, r.viewerId]));
  const docs = new Map(
    (
      await prisma.hrPersonnelDocument.findMany({
        where: { id: { in: rows.map((r) => r.documentId) } },
        select: { id: true, title: true, category: true },
      })
    ).map((d) => [d.id, d]),
  );
  return rows.map((r) => ({
    id: r.id,
    owner: nameOf(who, r.ownerUserId),
    viewer: nameOf(who, r.viewerId),
    document: docs.get(r.documentId)?.title ?? "Document",
    category: catLabel(docs.get(r.documentId)?.category ?? ""),
    at: r.createdAt.toISOString(),
  }));
}

export async function categoriesFor(ownerUserId: string) {
  const counts = await prisma.hrPersonnelDocument.groupBy({
    by: ["category"],
    where: { userId: ownerUserId, confidential: true, supersededAt: null },
    _count: { _all: true },
  });
  return CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    documents: counts.find((x) => x.category === c.id)?._count._all ?? 0,
  })).filter((c) => c.documents > 0);
}
