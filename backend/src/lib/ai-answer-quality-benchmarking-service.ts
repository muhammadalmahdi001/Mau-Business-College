// A45 AI083 — AI answer-quality benchmarking: the evaluation cases are run for a named benchmark and the average score and 95th-percentile latency are compared with the previous benchmark, giving a verdict (baseline, better, same, worse) before a model change is accepted.
import { prisma } from "./prisma.js";
import {
  benchmarkVerdict,
  benchmarkNameProblem,
  runCases,
  summariseRun,
  type EvalExpect,
} from "./a45-ai-rules.js";
import type { Asker } from "./ai-evaluation-test-suite-service.js";
import { fail, audit, mustAdminAi, mustViewAi, j, bounded, type Actor } from "./a45-ai-kit.js";

export async function run(
  actor: Actor,
  name: string,
  opts: { ask?: Asker; baselineId?: string | null } = {},
) {
  mustAdminAi(actor);
  const bad = benchmarkNameProblem(name);
  if (bad) fail(400, bad);
  const cases = await prisma.a45AiEvalCase.findMany({
    where: { enabled: true },
    orderBy: { name: "asc" },
    take: 100,
  });
  if (cases.length < 3) return fail(400, "A benchmark needs at least 3 enabled evaluation cases.");
  const gw = await import("./ai-gateway.js");
  const modelId = (await gw.getActiveModelConfig()).modelId;
  const ask: Asker =
    opts.ask ??
    (async (c) => {
      const r = await gw.callAiModel({
        feature: "eval-suite",
        userId: actor.id,
        role: actor.role,
        system: "You are a helpful assistant for a Kenyan TVET college.",
        messages: [{ role: "user", content: c.prompt }],
        maxTokens: 600,
      });
      return r.ok ? { ok: true, text: r.text } : { ok: false, text: r.message };
    });
  const results = await runCases(
    cases.map((c) => ({ name: c.name, prompt: c.prompt, expect: c.expect as EvalExpect })),
    ask,
  );
  const s = summariseRun(results);
  const base = opts.baselineId
    ? await prisma.a45AiBenchmark.findUnique({ where: { id: opts.baselineId } })
    : await prisma.a45AiBenchmark.findFirst({ orderBy: { createdAt: "desc" } });
  if (opts.baselineId && !base) return fail(404, "Baseline benchmark not found.");
  const v = benchmarkVerdict(
    { avgScore: s.score, p95LatencyMs: s.p95LatencyMs },
    base ? { avgScore: base.avgScore, p95LatencyMs: base.p95LatencyMs } : null,
  );
  const row = await prisma.a45AiBenchmark.create({
    data: {
      name: name.trim(),
      modelId,
      baselineId: base?.id ?? null,
      caseCount: s.total,
      avgScore: s.score,
      avgLatencyMs: s.avgLatencyMs,
      p95LatencyMs: s.p95LatencyMs,
      verdict: v.verdict,
      detail: j({ ...v, failedCases: results.filter((r) => !r.passed).map((r) => r.name) }),
      startedById: actor.id,
    },
  });
  await audit(actor.id, "ai.benchmark.run", "A45AiBenchmark", row.id, {
    verdict: v.verdict,
    score: s.score,
  });
  return { ...row, ...v };
}
export async function list(actor: Actor, limit = 20) {
  mustViewAi(actor);
  return prisma.a45AiBenchmark.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
  });
}
export async function compare(actor: Actor, aId: string, bId: string) {
  mustViewAi(actor);
  const [a, b] = await Promise.all([
    prisma.a45AiBenchmark.findUnique({ where: { id: aId } }),
    prisma.a45AiBenchmark.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b) return fail(404, "Benchmark not found.");
  return {
    a: {
      id: a.id,
      name: a.name,
      modelId: a.modelId,
      avgScore: a.avgScore,
      p95LatencyMs: a.p95LatencyMs,
    },
    b: {
      id: b.id,
      name: b.name,
      modelId: b.modelId,
      avgScore: b.avgScore,
      p95LatencyMs: b.p95LatencyMs,
    },
    ...benchmarkVerdict(
      { avgScore: b.avgScore, p95LatencyMs: b.p95LatencyMs },
      { avgScore: a.avgScore, p95LatencyMs: a.p95LatencyMs },
    ),
  };
}
/** Safe to switch? Only when the latest benchmark is not worse than its baseline. */
export async function gate(actor: Actor) {
  mustViewAi(actor);
  const last = await prisma.a45AiBenchmark.findFirst({ orderBy: { createdAt: "desc" } });
  if (!last) return { safeToSwitch: false, reason: "No benchmark has been run." };
  return {
    safeToSwitch: last.verdict !== "worse",
    reason:
      last.verdict === "worse"
        ? "The latest benchmark is worse than its baseline."
        : `Latest benchmark: ${last.verdict}.`,
    benchmark: { id: last.id, name: last.name, modelId: last.modelId },
  };
}
