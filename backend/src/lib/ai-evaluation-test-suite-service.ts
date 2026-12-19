// A45 AI082 — AI evaluation test suite: a set of fixed prompts with expectations (must include, must not include, length, pattern) that is run against the active model; each run keeps a score per case so a model or prompt change can be judged before it ships.
import { prisma } from "./prisma.js";
import {
  evalCaseProblem,
  runCases,
  summariseRun,
  type EvalCase,
  type EvalExpect,
} from "./a45-ai-rules.js";
import { fail, audit, mustAdminAi, mustViewAi, j, bounded, type Actor } from "./a45-ai-kit.js";

export async function addCase(
  actor: Actor,
  c: {
    name: string;
    feature?: string;
    prompt: string;
    systemPrompt?: string | null;
    expect: EvalExpect;
  },
) {
  mustAdminAi(actor);
  const bad = evalCaseProblem(c);
  if (bad) fail(400, bad);
  const dup = await prisma.a45AiEvalCase.findUnique({ where: { name: c.name.trim() } });
  if (dup) return fail(409, "A case with that name exists.");
  const row = await prisma.a45AiEvalCase.create({
    data: {
      name: c.name.trim(),
      feature: c.feature ?? "tutor",
      prompt: c.prompt,
      systemPrompt: c.systemPrompt ?? null,
      expect: j(c.expect),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "ai.eval.case.add", "A45AiEvalCase", row.id, { name: row.name });
  return row;
}
export async function setEnabled(actor: Actor, id: string, enabled: boolean) {
  mustAdminAi(actor);
  const r = await prisma.a45AiEvalCase.updateMany({ where: { id }, data: { enabled } });
  if (!r.count) return fail(404, "Case not found.");
  return { id, enabled };
}
export async function removeCase(actor: Actor, id: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiEvalCase.deleteMany({ where: { id } });
  if (!r.count) return fail(404, "Case not found.");
  return { removed: true };
}
export async function cases(actor: Actor) {
  mustViewAi(actor);
  return prisma.a45AiEvalCase.findMany({ orderBy: { name: "asc" }, take: 500 });
}
export type Asker = (c: EvalCase) => Promise<{ ok: boolean; text: string }>;
/** Runs every enabled case through `ask` (the gateway by default). */
export async function run(actor: Actor, opts: { ask?: Asker; names?: string[] } = {}) {
  mustAdminAi(actor);
  const rows = await prisma.a45AiEvalCase.findMany({
    where: { enabled: true, ...(opts.names?.length ? { name: { in: opts.names } } : {}) },
    orderBy: { name: "asc" },
    take: 100,
  });
  if (!rows.length) return fail(400, "There are no enabled test cases.");
  const gw = await import("./ai-gateway.js");
  const model = (await gw.getActiveModelConfig()).modelId;
  const ask: Asker =
    opts.ask ??
    (async (c) => {
      const r = await gw.callAiModel({
        feature: "eval-suite",
        userId: actor.id,
        role: actor.role,
        system: c.expect
          ? (rows.find((x) => x.name === c.name)?.systemPrompt ??
            "You are a helpful assistant for a Kenyan TVET college.")
          : "",
        messages: [{ role: "user", content: c.prompt }],
        maxTokens: 600,
      });
      return r.ok ? { ok: true, text: r.text } : { ok: false, text: r.message };
    });
  const t0 = Date.now();
  const results = await runCases(
    rows.map((r) => ({ name: r.name, prompt: r.prompt, expect: r.expect as EvalExpect })),
    ask,
  );
  const s = summariseRun(results);
  const saved = await prisma.a45AiEvalRun.create({
    data: {
      startedById: actor.id,
      modelId: model,
      total: s.total,
      passed: s.passed,
      failed: s.failed,
      score: s.score,
      results: j(results),
      durationMs: Date.now() - t0,
    },
  });
  await audit(actor.id, "ai.eval.run", "A45AiEvalRun", saved.id, {
    score: s.score,
    failed: s.failed,
  });
  return { id: saved.id, modelId: model, ...s, results };
}
export async function runs(actor: Actor, limit = 20) {
  mustViewAi(actor);
  return prisma.a45AiEvalRun.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
    select: {
      id: true,
      modelId: true,
      total: true,
      passed: true,
      failed: true,
      score: true,
      durationMs: true,
      createdAt: true,
    },
  });
}
export async function runDetail(actor: Actor, id: string) {
  mustViewAi(actor);
  return (await prisma.a45AiEvalRun.findUnique({ where: { id } })) ?? fail(404, "Run not found.");
}
