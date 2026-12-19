// A41 REL018 — release approval workflow. The author sends a release with notes for approval; two different approvers (QA, ICT, principals) approve it, at least one from QA or ICT, and never the author; one rejection blocks it until the author reworks it. When the rule is met the release becomes "approved" automatically; each decision is audited in the deployment log.
import { prisma } from "./prisma.js";
import { approvalProblem, approvalState } from "./a41-rel-rules.js";
import { activeUsersWithRole, fail, notify, type Actor } from "./a41-kit.js";
import { mustManage, move, releaseOf } from "./release-kit.js";
import { ready } from "./release-notes-service.js";
import { append } from "./deployment-audit-record-service.js";
export async function submit(actor: Actor, releaseId: string) {
  mustManage(actor);
  const r = await releaseOf(releaseId);
  const miss = await ready(releaseId);
  if (miss) return fail(409, miss);
  const u = await move(actor, releaseId, "pending_approval");
  for (const role of ["QA_OFFICER", "ICT_ADMIN", "PRINCIPAL"])
    for (const id of await activeUsersWithRole(role, 5))
      if (id !== r.createdById)
        await notify(id, "Release waiting for approval", `Release ${r.version} needs approval.`);
  return u;
}
export async function decide(actor: Actor, releaseId: string, decision: string, comment?: string) {
  const r = await releaseOf(releaseId),
    bad = approvalProblem({
      role: actor.role,
      approverId: actor.id,
      createdById: r.createdById,
      status: r.status,
      decision,
      comment,
    });
  if (bad) return fail(403, bad);
  await prisma.releaseApproval.upsert({
    where: { releaseId_approverId: { releaseId, approverId: actor.id } },
    create: {
      releaseId,
      approverId: actor.id,
      approverRole: actor.role,
      decision,
      comment: comment?.trim() ?? null,
    },
    update: { decision, comment: comment?.trim() ?? null, approverRole: actor.role },
  });
  await append(
    actor.id,
    decision === "approve" ? "RELEASE_APPROVAL_GIVEN" : "RELEASE_REJECTION_GIVEN",
    { releaseId, detail: { comment: comment ?? null } },
  );
  const state = await status(releaseId);
  if (decision === "reject") await move(actor, releaseId, "rejected", { by: actor.id });
  else if (state.approved) await move(actor, releaseId, "approved", { approvals: state.approvals });
  return { ...state, release: (await releaseOf(releaseId)).status };
}
export async function status(releaseId: string) {
  const r = await releaseOf(releaseId),
    rows = await prisma.releaseApproval.findMany({
      where: { releaseId },
      orderBy: { createdAt: "asc" },
    });
  return {
    releaseId,
    version: r.version,
    status: r.status,
    ...approvalState(r.createdById, rows),
    decisions: rows.map((x) => ({
      approverId: x.approverId,
      role: x.approverRole,
      decision: x.decision,
      comment: x.comment,
      at: x.createdAt,
    })),
  };
}
export async function rework(actor: Actor, releaseId: string) {
  mustManage(actor);
  await prisma.releaseApproval.deleteMany({ where: { releaseId } });
  return move(actor, releaseId, "draft", { reason: "rework after approval stage" });
}
export async function waiting(actor: Actor) {
  if (
    !["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"].includes(
      actor.role,
    )
  )
    return fail(403, "Not allowed.");
  return prisma.releaseRecord.findMany({
    where: { status: "pending_approval" },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
}
