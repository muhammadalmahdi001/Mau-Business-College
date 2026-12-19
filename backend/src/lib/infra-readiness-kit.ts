// A40 PERF001/002/007/031/032/034/038 — shared mechanics for the infrastructure readiness services: read the deployment's real settings, store each run with its findings (and any generated config text) so the history is auditable. Each feature has its own service; infrastructure rows are black until run on real hosting.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { countLocalState, worst, type Finding } from "./a40-perf-rules.js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
export const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export type Actor = { id: string; role: string };
export const mustAdmin = (a: Actor) => (ADMINS.includes(a.role) ? true : fail(403, "Not allowed."));
/** Counts top-level Map / Set caches in the server's own source (src/lib and src/routes). Returns 0 when the source is not deployed. */
export function scanLocalState(root = new URL("..", import.meta.url).pathname): number {
  let n = 0;
  const walk = (d: string, depth: number) => {
    let names: string[] = [];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const f of names) {
      const p = join(d, f);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < 2 && f !== "node_modules") walk(p, depth + 1);
      } else if (/\.(ts|js)$/.test(f) && !/\.test\./.test(f)) {
        try {
          n += countLocalState(readFileSync(p, "utf8"));
        } catch {
          /* unreadable file */
        }
      }
    }
  };
  walk(root, 0);
  return n;
}
export async function store(
  actor: Actor,
  feature: string,
  findings: Finding[],
  generated?: string,
  now = new Date(),
) {
  const status = worst(findings),
    row = await prisma.infraReadinessRun.create({
      data: {
        feature,
        status,
        findings: findings as never,
        generated: generated ?? null,
        ranBy: actor.id,
        ranAt: now,
      },
    });
  await audit(actor.id, "INFRA_READINESS_RUN", "InfraReadinessRun", row.id, { feature, status });
  return { id: row.id, feature, status, findings, generated: generated ?? null, ranAt: now };
}
export const history = (actor: { role: string }, feature: string) =>
  READ.includes(actor.role)
    ? prisma.infraReadinessRun.findMany({
        where: { feature },
        orderBy: { ranAt: "desc" },
        take: 20,
      })
    : fail(403, "Not allowed.");
