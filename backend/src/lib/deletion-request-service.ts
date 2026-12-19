// A38 PRV013 — lawful deletion workflow for a learner's own data. The learner asks (choosing scopes and giving a reason); the registry office or privacy team approves or rejects within 30 days; approval
// lets the run delete what is allowed to go automatically (chat history, saved views, sharing permissions, AI choices) and reports, scope by scope, what is kept by law and why. A legal hold on the
// person or the scope stops the run. Reuses LegalHold (class) and RecordLegalHold (single record, GOV011).
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { DELETE_SCOPES, canMove, deletionDue, deletionProblem } from "./a38-prv-rules.js";
const DECIDERS = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"];
export async function request(userId: string, scopes: string[], reason: string) {
  const bad = deletionProblem(scopes, reason);
  if (bad) return fail(400, bad);
  if (
    await prisma.deletionRequest.count({
      where: { userId, status: { in: ["requested", "approved"] } },
    })
  )
    return fail(409, "You already have a request being handled.");
  const row = await prisma.deletionRequest.create({
    data: {
      userId,
      requestedById: userId,
      scope: [...new Set(scopes)].join(","),
      reason: reason.trim(),
    },
  });
  for (const r of DECIDERS.slice(1, 3)) {
    const ids = await prisma.user.findMany({
      where: { role: r as never, isActive: true },
      select: { id: true },
      take: 3,
    });
    for (const u of ids)
      await notify(
        u.id,
        "Data deletion request",
        "A learner has asked for their data to be deleted. Reply within 30 days.",
      );
  }
  await audit(userId, "DELETION_REQUESTED", "DeletionRequest", row.id, { scopes });
  return { id: row.id, status: row.status, explanation: scopesText(row.scope.split(",")) };
}
const scopesText = (s: string[]) =>
  s.map((k) => ({
    scope: k,
    willBeDeleted: DELETE_SCOPES[k]?.auto ?? false,
    note: DELETE_SCOPES[k]?.why ?? "",
  }));
export const mine = async (userId: string) =>
  (
    await prisma.deletionRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 20,
    })
  ).map((r) => ({ ...r, scopes: scopesText(r.scope.split(",")) }));
export async function withdraw(userId: string, id: string) {
  const r = await prisma.deletionRequest.findFirst({ where: { id, userId } });
  if (!r) return fail(404, "No such request.");
  if (!canMove(r.status, "withdrawn")) return fail(409, "It can no longer be withdrawn.");
  await prisma.deletionRequest.update({ where: { id }, data: { status: "withdrawn" } });
  return { id, status: "withdrawn" };
}
export async function queue(actor: { role: string }, now = new Date()) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.deletionRequest.findMany({
    where: { status: { in: ["requested", "approved"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    ...r,
    daysLeft: deletionDue(r.createdAt, now),
    scopes: scopesText(r.scope.split(",")),
  }));
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  note: string,
  now = new Date(),
) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.deletionRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  const to = approve ? "approved" : "rejected";
  if (!canMove(r.status, to)) return fail(409, `A ${r.status} request cannot be ${to}.`);
  if (!approve && note.trim().length < 10)
    return fail(400, "Explain the refusal; the learner will read it.");
  await prisma.deletionRequest.update({
    where: { id },
    data: { status: to, decidedById: actor.id, decidedAt: now, decisionNote: note.trim() || null },
  });
  await notify(
    r.userId,
    `Your deletion request was ${to}`,
    note.trim() || "We will now carry out the deletion.",
  );
  await audit(actor.id, `DELETION_${to.toUpperCase()}`, "DeletionRequest", id);
  return { id, status: to };
}
export async function execute(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.deletionRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  if (r.status !== "approved") return fail(409, "Only an approved request can be carried out.");
  const [personHold, classHolds] = await Promise.all([
    prisma.recordLegalHold.count({ where: { recordId: r.userId, releasedAt: null } }),
    prisma.legalHold.findMany({
      where: { releasedAt: null },
      select: { recordClass: true },
      take: 200,
    }),
  ]);
  if (personHold)
    return fail(
      409,
      "This person's records are under a legal hold; nothing can be deleted until it is released.",
    );
  const held = new Set(classHolds.map((h) => h.recordClass)),
    uid = r.userId,
    result: { scope: string; outcome: string; count: number }[] = [];
  for (const scope of r.scope.split(",")) {
    const def = DELETE_SCOPES[scope];
    if (!def?.auto) {
      result.push({ scope, outcome: `kept: ${def?.why ?? "not an automatic scope"}`, count: 0 });
      continue;
    }
    if (held.has(scope)) {
      result.push({ scope, outcome: "held by a legal hold", count: 0 });
      continue;
    }
    let n = 0;
    if (scope === "ai_chats") {
      const ss = await prisma.supportChatSession.findMany({
          where: { userId: uid },
          select: { id: true },
          take: 2000,
        }),
        ids = ss.map((s) => s.id);
      n = (await prisma.supportChatMessage.deleteMany({ where: { sessionId: { in: ids } } })).count;
      await prisma.supportChatSession.deleteMany({ where: { id: { in: ids }, ticketId: null } });
    } else if (scope === "saved_views") {
      n =
        (await prisma.savedListView.deleteMany({ where: { userId: uid } })).count +
        (await prisma.accessibilityPreference.deleteMany({ where: { userId: uid } })).count;
    } else if (scope === "sharing_grants")
      n = (
        await prisma.dataSharingGrant.updateMany({
          where: { subjectUserId: uid, status: "active" },
          data: { status: "revoked", revokedAt: now },
        })
      ).count;
    else if (scope === "ai_opt_outs")
      n = (await prisma.aiOptOut.deleteMany({ where: { userId: uid } })).count;
    result.push({ scope, outcome: "deleted", count: n });
  }
  await prisma.deletionRequest.update({
    where: { id },
    data: { status: "executed", executedAt: now, result: result as never },
  });
  await notify(
    uid,
    "Your data deletion is complete",
    result
      .map((x) => `${x.scope}: ${x.outcome}`)
      .join("; ")
      .slice(0, 400),
  );
  await audit(actor.id, "DELETION_EXECUTED", "DeletionRequest", id, { result });
  return { id, status: "executed", result };
}
