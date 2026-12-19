// A36 LIB029 — resource review and approval. With the "library.requireApproval" setting on, new resources start as drafts that learners can't see; staff submit them for review and a different person (QA officer, librarian, principal) approves or sends them back with a note. Approved resources appear in the catalogue.
import { prisma } from "./prisma.js";
import { audit, fail, notify, setSetting, activeUsersWithRole } from "./a35-kit.js";
import { APPROVERS, approvalTransition } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
export const setApprovalRequired = (actor: Actor, on: boolean) =>
  APPROVERS.includes(actor.role)
    ? setSetting("library.requireApproval", on, actor.id)
    : fail(403, "Only a library head or QA officer can change this.");
export async function submitForApproval(actor: Actor, resourceId: string) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  const m = await metaOfResource(resourceId);
  const bad = approvalTransition(m.approvalStatus, "in_review");
  if (bad) return fail(409, bad);
  await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: { approvalStatus: "in_review", ...touchMeta() },
  });
  await audit(actor.id, "LIBRARY_RESOURCE_SUBMITTED", "LibraryResource", resourceId);
  for (const role of ["QA_OFFICER", "LIBRARIAN"])
    for (const id of await activeUsersWithRole(role, 3))
      if (id !== actor.id)
        await notify(id, "Library resource awaiting approval", `"${r.title}" needs review.`);
  return { resourceId, status: "in_review" };
}
export async function decideApproval(
  actor: Actor,
  resourceId: string,
  approve: boolean,
  note?: string,
) {
  if (!APPROVERS.includes(actor.role)) return fail(403, "Only approvers can decide.");
  const r = await resourceOf(resourceId);
  const m = await metaOfResource(resourceId);
  const to = approve ? "approved" : "rejected";
  const bad = approvalTransition(m.approvalStatus, to);
  if (bad) return fail(409, bad);
  if (!approve && !note?.trim()) return fail(400, "Say what needs to change.");
  await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: { approvalStatus: to, ...touchMeta() },
  });
  await audit(
    actor.id,
    approve ? "LIBRARY_RESOURCE_APPROVED" : "LIBRARY_RESOURCE_REJECTED",
    "LibraryResource",
    resourceId,
    { note },
  );
  if (!approve)
    for (const id of await activeUsersWithRole("LIBRARIAN", 3))
      await notify(id, "Library resource sent back", `"${r.title}": ${note!.slice(0, 160)}`);
  return { resourceId, status: to };
}
export async function approvalQueue(actor: Actor, status = "in_review") {
  staffOnly(actor);
  const rows = await prisma.libraryResourceMeta.findMany({
    where: { approvalStatus: status },
    orderBy: { updatedAt: "asc" },
    take: 200,
  });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: rows.map((x) => x.resourceId) } },
        select: { id: true, title: true, type: true },
      })
    ).map((x) => [x.id, x]),
  );
  return rows.map((x) => ({
    resourceId: x.resourceId,
    status: x.approvalStatus,
    title: res.get(x.resourceId)?.title,
    type: res.get(x.resourceId)?.type,
    since: x.updatedAt,
  }));
}
