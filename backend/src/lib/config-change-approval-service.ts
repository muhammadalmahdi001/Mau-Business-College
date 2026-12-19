// A39 ADM035 — LMS configuration change approvals. A change to a system setting is proposed with a reason, waits in a queue, and is applied only when a different administrator approves it; applying goes through setting-change-service.record so the history and revert still work. Rejections keep the note. Secret-looking keys are refused here; they are set on the server.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { changeRequestProblem, mayDecide } from "./a39-adm-rules.js";
import { record } from "./setting-change-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function propose(
  actor: { id: string; role: string },
  c: { key: string; value: unknown; reason: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = changeRequestProblem(c);
  if (bad) return fail(400, bad);
  if (await prisma.configChangeRequest.findFirst({ where: { key: c.key, status: "requested" } }))
    return fail(409, "A change to this setting is already waiting for approval.");
  const row = await prisma.configChangeRequest.create({
    data: {
      key: c.key.trim(),
      proposedValue: c.value as never,
      reason: c.reason.trim(),
      requestedById: actor.id,
    },
  });
  await audit(actor.id, "CONFIG_CHANGE_PROPOSED", "ConfigChangeRequest", row.id, { key: c.key });
  for (const id of await activeUsersWithRole("SUPER_ADMIN", 5))
    if (id !== actor.id)
      await notify(id, "Configuration change to approve", `${c.key}: ${c.reason.slice(0, 100)}`);
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  note?: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.configChangeRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  if (r.status !== "requested") return fail(409, "Already decided.");
  if (!mayDecide(r.requestedById, actor.id))
    return fail(403, "A different administrator must decide.");
  if (!approve && (note ?? "").trim().length < 5) return fail(400, "Say why it is rejected.");
  if (approve)
    await record(r.requestedById, r.key, r.proposedValue, `${r.reason} (approved by ${actor.id})`);
  const row = await prisma.configChangeRequest.update({
    where: { id },
    data: {
      status: approve ? "applied" : "rejected",
      decidedById: actor.id,
      decidedAt: now,
      decisionNote: note?.trim() ?? null,
      appliedAt: approve ? now : null,
    },
  });
  await audit(
    actor.id,
    approve ? "CONFIG_CHANGE_APPLIED" : "CONFIG_CHANGE_REJECTED",
    "ConfigChangeRequest",
    id,
    { key: r.key },
  );
  await notify(
    r.requestedById,
    approve ? "Configuration change applied" : "Configuration change rejected",
    `${r.key}${note ? `: ${note}` : ""}`,
  );
  return { id, status: row.status };
}
export async function withdraw(actor: { id: string; role: string }, id: string) {
  const r = await prisma.configChangeRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "No such request.");
  if (r.requestedById !== actor.id) return fail(403, "Only the requester can withdraw.");
  if (r.status !== "requested") return fail(409, "Already decided.");
  await prisma.configChangeRequest.update({
    where: { id },
    data: { status: "withdrawn", decidedAt: new Date() },
  });
  await audit(actor.id, "CONFIG_CHANGE_REJECTED", "ConfigChangeRequest", id, { withdrawn: true });
  return { id, status: "withdrawn" };
}
export const queue = async (actor: { role: string }, status = "requested") =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.configChangeRequest.findMany({
        where: { status },
        orderBy: { createdAt: "asc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
