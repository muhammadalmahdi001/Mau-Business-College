// A45 AI052 — token and cost tracking: every gateway call is written with its estimated tokens and cost; usage can be totalled by feature, course, user, day or model, and each person can see their own.
import { prisma } from "./prisma.js";
import {
  estimateTokens,
  costOf,
  pricesFromEnv,
  groupUsage,
  totalsOf,
  type UsageRow,
} from "./a45-ai-rules.js";
import { fail, mustViewAi, bounded, type Actor } from "./a45-ai-kit.js";

export type CallRecord = {
  userId: string;
  role: string;
  feature: string;
  courseId?: string | null;
  assessmentId?: string | null;
  provider: string;
  modelId: string;
  priority?: string;
  cached?: boolean;
  outcome: string;
  reason?: string | null;
  promptChars: number;
  responseChars: number;
  latencyMs: number;
  redactions?: number;
};
/** Writes one call. Never throws: tracking must not be the reason an AI feature fails. */
export async function record(c: CallRecord): Promise<string | null> {
  try {
    const promptTokens = estimateTokens(c.promptChars),
      responseTokens = estimateTokens(c.responseChars);
    const cost = c.cached ? 0 : costOf(promptTokens, responseTokens, pricesFromEnv());
    const row = await prisma.a45AiCallLog.create({
      data: {
        userId: c.userId,
        role: c.role,
        feature: c.feature,
        courseId: c.courseId ?? null,
        assessmentId: c.assessmentId ?? null,
        provider: c.provider,
        modelId: c.modelId,
        priority: c.priority ?? "normal",
        cached: !!c.cached,
        outcome: c.outcome,
        reason: c.reason ?? null,
        promptTokens,
        responseTokens,
        costEstimate: cost,
        latencyMs: Math.max(0, Math.round(c.latencyMs)),
        redactions: c.redactions ?? 0,
      },
    });
    return row.id;
  } catch {
    return null;
  }
}
const toUsage = (r: {
  userId: string;
  courseId: string | null;
  feature: string;
  modelId: string;
  promptTokens: number;
  responseTokens: number;
  costEstimate: number | null;
  createdAt: Date;
  cached: boolean;
}): UsageRow => ({
  userId: r.userId,
  courseId: r.courseId,
  feature: r.feature,
  modelId: r.modelId,
  promptTokens: r.promptTokens,
  responseTokens: r.responseTokens,
  costEstimate: r.costEstimate,
  createdAt: r.createdAt,
  cached: r.cached,
});
export async function report(
  actor: Actor,
  o: {
    by?: "feature" | "course" | "user" | "day" | "model";
    days?: number;
    courseId?: string;
    feature?: string;
  },
  now = new Date(),
) {
  mustViewAi(actor);
  const days = bounded(o.days, 30, 1, 366);
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - days * 86_400_000) },
      outcome: "ok",
      ...(o.courseId ? { courseId: o.courseId } : {}),
      ...(o.feature ? { feature: o.feature } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50_000,
  });
  const u = rows.map(toUsage);
  return {
    days,
    priced: pricesFromEnv() !== null,
    totals: totalsOf(u),
    groups: groupUsage(u, o.by ?? "feature").slice(0, 200),
    note: pricesFromEnv()
      ? null
      : "No prices are configured (AI_PRICE_IN_PER_1K / AI_PRICE_OUT_PER_1K), so cost is not estimated; tokens are.",
  };
}
/** Anyone may see their own usage. */
export async function mine(actor: Actor, days = 30, now = new Date()) {
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      userId: actor.id,
      createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  return {
    totals: totalsOf(rows.filter((r) => r.outcome === "ok").map(toUsage)),
    byFeature: groupUsage(rows.filter((r) => r.outcome === "ok").map(toUsage), "feature"),
    refused: rows.filter((r) => r.outcome !== "ok").length,
  };
}
export async function priceCheck(actor: Actor, promptChars: number, responseChars: number) {
  mustViewAi(actor);
  if (promptChars < 0 || responseChars < 0) return fail(400, "Sizes cannot be negative.");
  const p = estimateTokens(promptChars),
    r = estimateTokens(responseChars);
  return { promptTokens: p, responseTokens: r, cost: costOf(p, r, pricesFromEnv()) };
}
