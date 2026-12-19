// A40 PERF036 — performance regression testing. After a run is recorded, `gate` compares it with the median of the previous five passing runs of the same test (p95, throughput, error rate) and stores a pass / fail / no_baseline verdict; `releaseReady` answers "may we release?" from the latest verdict of every test.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { regressionGate } from "./a40-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "QA_OFFICER", "AUDITOR", "PRINCIPAL"];
type Actor = { id: string; role: string };
export async function gate(actor: Actor, runId: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const run = await prisma.perfTestRun.findUnique({ where: { id: runId } });
  if (!run) return fail(404, "Run not found.");
  const prior = await prisma.perfTestRun.findMany({
    where: { name: run.name, ranAt: { lt: run.ranAt } },
    orderBy: { ranAt: "desc" },
    take: 10,
  });
  const g = regressionGate(prior, run);
  const row = await prisma.perfGateDecision.create({
    data: {
      runId,
      name: run.name,
      baselineP95: g.baselineP95,
      p95: run.p95,
      verdict: g.verdict,
      reasons: g.reasons as never,
      decidedById: actor.id,
      decidedAt: now,
    },
  });
  if (g.verdict === "fail")
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(u, "Performance regression", `${run.name}: ${g.reasons[0]}`);
  await audit(actor.id, "PERF_GATE_DECIDED", "PerfGateDecision", row.id, { verdict: g.verdict });
  return { id: row.id, ...g };
}
export async function releaseReady(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.perfGateDecision.findMany({
      orderBy: { decidedAt: "desc" },
      take: 300,
    }),
    latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.name)) latest.set(r.name, r);
  const tests = [...latest.values()].map((r) => ({
      name: r.name,
      verdict: r.verdict,
      p95: r.p95,
      baselineP95: r.baselineP95,
      decidedAt: r.decidedAt,
    })),
    failing = tests.filter((t) => t.verdict === "fail");
  return {
    ready: tests.length > 0 && failing.length === 0,
    tests,
    failing: failing.map((f) => f.name),
    note: tests.length ? undefined : "No tests have been gated yet.",
  };
}
export const history = (actor: { role: string }, name?: string) =>
  READ.includes(actor.role)
    ? prisma.perfGateDecision.findMany({
        where: name ? { name } : {},
        orderBy: { decidedAt: "desc" },
        take: 50,
      })
    : fail(403, "Not allowed.");
