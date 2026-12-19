// A45 AI068 — provider failover where configured: the order in which providers are tried comes from the approved list, which have keys, a manual order if an administrator set one, and the latest health, so a failing provider is moved to the back.
import { prisma } from "./prisma.js";
import { failoverOrder, failoverConfigProblem, type ProviderState } from "./a45-ai-rules.js";
import { approvedProviders, providerOrder, type AiProvider } from "./ai-provider-rules.js";
import {
  fail,
  audit,
  mustAdminAi,
  mustViewAi,
  getPolicy,
  setPolicy,
  type Actor,
} from "./a45-ai-kit.js";

const KNOWN: AiProvider[] = ["anthropic", "openai"];
const keyed = (p: string, env = process.env) =>
  !!(p === "openai" ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY);
export async function statesNow(env: NodeJS.ProcessEnv = process.env): Promise<ProviderState[]> {
  const approved = approvedProviders(env);
  const out: ProviderState[] = [];
  for (const p of KNOWN) {
    const h = await prisma.a45AiProviderHealth
      .findFirst({ where: { provider: p }, orderBy: { createdAt: "desc" } })
      .catch(() => null);
    const fresh = h && Date.now() - h.createdAt.getTime() < 15 * 60_000;
    out.push({
      provider: p,
      keyed: keyed(p, env),
      approved: approved.includes(p),
      circuit: fresh ? h!.circuit : null,
      consecutiveFailures: fresh && h!.level === "failing" ? 5 : 0,
    });
  }
  return out;
}
/** The order the gateway tries providers in for one call. */
export async function orderFor(primary: string, env: NodeJS.ProcessEnv = process.env) {
  const manual = await getPolicy<string[] | null>("failover_order", null);
  const configured = providerOrder(primary, env);
  return failoverOrder(configured, await statesNow(env), manual);
}
export async function setManualOrder(actor: Actor, order: string[]) {
  mustAdminAi(actor);
  if (order.length) {
    const bad = failoverConfigProblem(order, KNOWN);
    if (bad) fail(400, bad);
    const notApproved = order.filter((p) => !approvedProviders().includes(p as AiProvider));
    if (notApproved.length)
      fail(400, `${notApproved.join(", ")} is not an approved provider (AI_APPROVED_PROVIDERS).`);
  }
  await setPolicy(actor, "failover_order", order.length ? order : null);
  await audit(actor.id, "ai.failover.set", "A45AiPolicy", "failover_order", { order });
  return { order: order.length ? order : null };
}
export async function status(actor: Actor) {
  mustViewAi(actor);
  const primary = process.env.AI_PROVIDER || "anthropic";
  return {
    primary,
    manual: await getPolicy<string[] | null>("failover_order", null),
    states: await statesNow(),
    effective: await orderFor(primary),
  };
}
