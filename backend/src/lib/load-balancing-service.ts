// A40 PERF002 — load balancing. Generates the nginx upstream + proxy block for the listed instances (round robin, least connections or IP hash; health path and failover), and `verifyDistribution` judges real per-instance request counts from the balancer's log. Black: needs a real balancer to test against.
import {
  balanceVerdict,
  nginxProblem,
  nginxUpstream,
  type Finding,
  type NginxOpts,
} from "./a40-perf-rules.js";
import { fail } from "./a35-kit.js";
import { history, mustAdmin, store, type Actor } from "./infra-readiness-kit.js";
export function generate(actor: Actor, o: NginxOpts & { serverName?: string }, now = new Date()) {
  mustAdmin(actor);
  const bad = nginxProblem(o);
  if (bad) return fail(400, bad);
  const findings: Finding[] = [
    {
      level: "ok",
      text: `${o.servers.length} server(s) in the upstream, ${o.method ?? "round_robin"}.`,
    },
  ];
  if (o.servers.length < 2)
    findings.push({ level: "warn", text: "One server is not load balancing: add a second." });
  if (o.method === "ip_hash")
    findings.push({
      level: "warn",
      text: "ip_hash is not needed with JWT and spreads load unevenly behind NAT.",
    });
  return store(actor, "PERF002", findings, nginxUpstream(o, o.serverName), now);
}
export function verifyDistribution(actor: Actor, counts: Record<string, number>, now = new Date()) {
  mustAdmin(actor);
  const v = balanceVerdict(counts);
  return store(
    actor,
    "PERF002",
    [{ level: v.ok ? "ok" : "warn", text: `${v.reason} ${JSON.stringify(v.sharePct)}` }],
    undefined,
    now,
  );
}
export const runs = (actor: { role: string }) => history(actor, "PERF002");
