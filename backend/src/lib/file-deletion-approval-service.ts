// A36 FIL026 — deletion approval for sensitive files. Files that are sensitive, exam, evidence or assessment material can't be deleted by their uploader alone: a request with a reason goes to a different approver (registrar, principal, QA, exam office, admin) who approves — the file then enters the recovery bin — or rejects.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import {
  approvalProblem,
  deletionReasonProblem,
  needsApproval,
  APPROVERS,
} from "./a36-fil-rules.js";
import { assetOf, managedAsset, metaOf, type Actor } from "./file-core.js";
import { softDelete } from "./file-recovery-service.js";
export async function fileNeedsApproval(assetId: string) {
  const m = await prisma.fileMeta.findUnique({ where: { assetId } });
  return needsApproval(m?.sensitivity ?? "normal", m?.category ?? "other");
}
export async function requestDeletion(
  actor: Actor,
  assetId: string,
  reason: string,
  system = false,
) {
  const a = system ? await assetOf(assetId) : await managedAsset(actor, assetId);
  const bad = deletionReasonProblem(reason);
  if (bad) return fail(400, bad);
  if (await prisma.fileDeletionRequest.findFirst({ where: { assetId, status: "pending" } }))
    return fail(409, "A deletion request for this file is already waiting.");
  const m = await metaOf(assetId);
  if (m.deletedAt) return fail(409, "This file is already in the recovery bin.");
  const r = await prisma.fileDeletionRequest.create({
    data: { assetId, requestedById: system ? "system" : actor.id, reason: reason.trim() },
  });
  await audit(system ? null : actor.id, "FILE_DELETION_REQUESTED", "MediaAsset", assetId, {
    requestId: r.id,
  });
  for (const role of ["REGISTRAR", "QA_OFFICER", "EXAMINATION_OFFICER"])
    for (const id of await activeUsersWithRole(role, 3))
      if (id !== actor.id)
        await notify(
          id,
          "File deletion needs approval",
          `"${a.originalName}": ${reason.trim().slice(0, 120)}`,
        );
  return r;
}
export async function pendingRequests(actor: Actor) {
  if (!APPROVERS.includes(actor.role))
    return fail(403, "Only approvers can see deletion requests.");
  return prisma.fileDeletionRequest.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}
export async function myRequests(actor: Actor) {
  return prisma.fileDeletionRequest.findMany({
    where: { requestedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function decideDeletion(
  actor: Actor,
  requestId: string,
  approve: boolean,
  note?: string,
) {
  if (!APPROVERS.includes(actor.role))
    return fail(403, "Only approvers can decide deletion requests.");
  const r =
    (await prisma.fileDeletionRequest.findUnique({ where: { id: requestId } })) ??
    fail(404, "Request not found.");
  const bad = approvalProblem(r, actor.id);
  if (bad) return fail(409, bad);
  const taken = await prisma.fileDeletionRequest.updateMany({
    where: { id: requestId, status: "pending" },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note?.slice(0, 300) ?? null,
    },
  });
  if (!taken.count) return fail(409, "This request was just decided by someone else.");
  if (approve) await softDelete(actor.id, r.assetId, r.reason);
  await audit(
    actor.id,
    approve ? "FILE_DELETION_APPROVED" : "FILE_DELETION_REJECTED",
    "MediaAsset",
    r.assetId,
    { requestId },
  );
  if (r.requestedById !== "system")
    await notify(
      r.requestedById,
      approve ? "File deletion approved" : "File deletion refused",
      note
        ? note.slice(0, 200)
        : approve
          ? "The file is in the recovery bin for 30 days."
          : "The file was kept.",
    );
  return { requestId, status: approve ? "approved" : "rejected" };
}
export async function cancelRequest(actor: Actor, requestId: string) {
  const r =
    (await prisma.fileDeletionRequest.findUnique({ where: { id: requestId } })) ??
    fail(404, "Request not found.");
  if (r.requestedById !== actor.id) return fail(403, "Only the requester can cancel.");
  const t = await prisma.fileDeletionRequest.updateMany({
    where: { id: requestId, status: "pending" },
    data: { status: "cancelled", decidedAt: new Date() },
  });
  return t.count ? { cancelled: true } : fail(409, "This request is no longer pending.");
}
