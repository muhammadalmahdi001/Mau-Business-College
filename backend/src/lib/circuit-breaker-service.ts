// A39 PERF029 — circuit-breaker patterns. Administrator view of every breaker in this process (state, failures, when it opened), per-breaker thresholds, a manual reset, and the persistent log of every open / half-open / closed transition. The breaker runtime itself is circuit-breaker-core, used by the SMS gateway client today; any outbound client can wrap its calls with guard() or guardedFetch().
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  configure as setCfg,
  onTransition,
  reset as resetCircuit,
  snapshot,
} from "./circuit-breaker-core.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL"];
export const start = () =>
  onTransition(
    (name, from, to, detail) =>
      void prisma.circuitEvent
        .create({ data: { name, fromState: from, toState: to, detail: detail ?? null } })
        .catch(() => undefined),
  );
export const status = (actor: { role: string }) =>
  READ.includes(actor.role) ? snapshot() : fail(403, "Not allowed.");
export async function configure(
  actor: { id: string; role: string },
  name: string,
  threshold: number,
  cooldownSeconds: number,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (name.trim().length < 2) return fail(400, "Name the breaker.");
  try {
    setCfg(name, { threshold, cooldownMs: cooldownSeconds * 1000 });
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  await audit(actor.id, "CIRCUIT_CONFIGURED", "System", name, { threshold, cooldownSeconds });
  return { name, threshold, cooldownSeconds };
}
export async function reset(actor: { id: string; role: string }, name: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!resetCircuit(name)) return fail(404, "No such breaker in this process.");
  await audit(actor.id, "CIRCUIT_RESET", "System", name);
  return { name, state: "closed" };
}
export const history = async (actor: { role: string }, name?: string) =>
  READ.includes(actor.role)
    ? prisma.circuitEvent.findMany({
        where: name ? { name } : {},
        orderBy: { at: "desc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
