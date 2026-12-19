// A45 AI093 — AI tool-call authorization: an AI feature may call a tool (look up a timetable, fetch a library record…) only if the user's role has a grant, the arguments match the grant's rules, and, where the grant says so, a person approves the call; every attempt is recorded.
import { prisma } from "./prisma.js";
import { toolDecision, toolGrantProblem, type ArgRule } from "./a45-ai-rules.js";
import {
  fail,
  audit,
  notify,
  mustAdminAi,
  mustViewAi,
  j,
  bounded,
  type Actor,
} from "./a45-ai-kit.js";

export async function grant(
  actor: Actor,
  g: {
    tool: string;
    role: string;
    enabled?: boolean;
    requiresApproval?: boolean;
    argRules?: Record<string, ArgRule>;
  },
) {
  mustAdminAi(actor);
  const bad = toolGrantProblem({ tool: g.tool, role: g.role, argRules: g.argRules ?? {} });
  if (bad) fail(400, bad);
  const row = await prisma.a45AiToolGrant.upsert({
    where: { tool_role: { tool: g.tool, role: g.role } },
    create: {
      tool: g.tool,
      role: g.role,
      enabled: g.enabled ?? true,
      requiresApproval: g.requiresApproval ?? false,
      argRules: j(g.argRules ?? {}),
      updatedById: actor.id,
    },
    update: {
      enabled: g.enabled ?? true,
      requiresApproval: g.requiresApproval ?? false,
      argRules: j(g.argRules ?? {}),
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "ai.tool.grant", "A45AiToolGrant", row.id, { tool: g.tool, role: g.role });
  return row;
}
export async function revoke(actor: Actor, tool: string, role: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiToolGrant.deleteMany({ where: { tool, role } });
  if (!r.count) return fail(404, "No such grant.");
  await audit(actor.id, "ai.tool.revoke", "A45AiToolGrant", `${tool}/${role}`, {});
  return { removed: true };
}
export async function grants(actor: Actor) {
  mustViewAi(actor);
  return prisma.a45AiToolGrant.findMany({ orderBy: [{ tool: "asc" }, { role: "asc" }], take: 500 });
}
/** The gateway (or a tool runner) calls this before running a tool. The attempt is stored whatever the outcome. */
export async function authorize(
  actor: Actor,
  tool: string,
  args: Record<string, unknown>,
  callLogId?: string | null,
) {
  const g = await prisma.a45AiToolGrant.findUnique({
    where: { tool_role: { tool, role: actor.role } },
  });
  const d = toolDecision(
    g
      ? {
          enabled: g.enabled,
          requiresApproval: g.requiresApproval,
          argRules: (g.argRules as Record<string, ArgRule>) ?? {},
        }
      : null,
    args,
  );
  const row = await prisma.a45AiToolCall.create({
    data: {
      userId: actor.id,
      role: actor.role,
      tool,
      args: j(args),
      decision: d.decision,
      reason: d.reason,
      approvalStatus: d.decision === "needs_approval" ? "pending" : "none",
      callLogId: callLogId ?? null,
    },
  });
  return { id: row.id, ...d, canRun: d.decision === "allow" };
}
export async function pending(actor: Actor) {
  mustAdminAi(actor);
  return prisma.a45AiToolCall.findMany({
    where: { approvalStatus: "pending" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}
export async function decideApproval(actor: Actor, id: string, approve: boolean) {
  mustAdminAi(actor);
  const c = await prisma.a45AiToolCall.findUnique({ where: { id } });
  if (!c) return fail(404, "Call not found.");
  if (c.approvalStatus !== "pending") return fail(409, `This call is already ${c.approvalStatus}.`);
  if (c.userId === actor.id) return fail(403, "You cannot approve your own tool call.");
  const r = await prisma.a45AiToolCall.update({
    where: { id },
    data: { approvalStatus: approve ? "approved" : "rejected", approvedById: actor.id },
  });
  await audit(actor.id, "ai.tool.approval", "A45AiToolCall", id, { approve });
  await notify(
    c.userId,
    approve ? "AI tool call approved" : "AI tool call refused",
    `The request to use ${c.tool} was ${approve ? "approved" : "refused"}.`,
  ).catch(() => undefined);
  return r;
}
export async function history(actor: Actor, tool?: string, limit = 100) {
  mustViewAi(actor);
  return prisma.a45AiToolCall.findMany({
    where: tool ? { tool } : {},
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
/** Is an approved call still usable? Approvals are single-use and expire after 30 minutes. */
export async function consume(callId: string, userId: string, now = new Date()) {
  const c = await prisma.a45AiToolCall.findUnique({ where: { id: callId } });
  if (!c || c.userId !== userId) return { ok: false, reason: "no such call" };
  const ok = c.decision === "allow" ? c.approvalStatus === "none" : c.approvalStatus === "approved";
  if (!ok) return { ok: false, reason: `call is ${c.approvalStatus}` };
  if (now.getTime() - c.createdAt.getTime() > 30 * 60_000)
    return { ok: false, reason: "approval expired" };
  await prisma.a45AiToolCall.update({ where: { id: callId }, data: { approvalStatus: "used" } });
  return { ok: true, reason: "consumed" };
}
