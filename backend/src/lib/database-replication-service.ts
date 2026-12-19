// A40 PERF038 — database replication. Validates DATABASE_REPLICA_URL against DATABASE_URL (a real second host, same database, read-only credentials) and judges replica lag from a measurement (ok ≤ 5 s, behind ≤ 30 s, stale above). Black: needs a live PostgreSQL replica.
import { replicaLagVerdict, replicaProblems, type Finding } from "./a40-perf-rules.js";
import { history, mustAdmin, store, type Actor } from "./infra-readiness-kit.js";
export function check(
  actor: Actor,
  o: { lagSeconds?: number | null } = {},
  env: Record<string, string | undefined> = process.env,
  now = new Date(),
) {
  mustAdmin(actor);
  const p = replicaProblems(env.DATABASE_URL, env.DATABASE_REPLICA_URL),
    f: Finding[] = p.map((t) => ({ level: "fail" as const, text: t }));
  const lag = replicaLagVerdict(o.lagSeconds ?? null);
  f.push({
    level: lag === "ok" ? "ok" : lag === "unknown" ? "warn" : "fail",
    text:
      lag === "unknown"
        ? "Replica lag was not measured (select now() - pg_last_xact_replay_timestamp() on the replica)."
        : `Replica lag ${o.lagSeconds} s: ${lag}.`,
  });
  if (!p.length)
    f.unshift({ level: "ok", text: "Replica URL is a distinct host with the same database." });
  return store(actor, "PERF038", f, undefined, now);
}
export const runs = (actor: { role: string }) => history(actor, "PERF038");
