// A45 AI080 — AI decision auditability: every gateway decision (allow, deny, redact, cache, shed, failover) is stored with the stage and rule that made it, so any call can be explained step by step afterwards.
import { prisma } from "./prisma.js";
import { explainDecision, decisionTotals, STAGES, DECISIONS } from "./a45-ai-rules.js";
import { fail, mustViewAi, bounded, j, type Actor } from "./a45-ai-kit.js";

export type DecisionIn = {
  userId: string;
  feature: string;
  courseId?: string | null;
  stage: string;
  decision: string;
  rule: string;
  detail?: Record<string, unknown>;
  callLogId?: string | null;
};
/** Never throws; the audit trail must not break the AI call it describes. */
export async function log(rows: DecisionIn[]) {
  try {
    if (!rows.length) return 0;
    const r = await prisma.a45AiDecision.createMany({
      data: rows.map((d) => ({
        userId: d.userId,
        feature: d.feature,
        courseId: d.courseId ?? null,
        stage: d.stage,
        decision: d.decision,
        rule: d.rule.slice(0, 120),
        detail: j(d.detail ?? {}),
        callLogId: d.callLogId ?? null,
      })),
    });
    return r.count;
  } catch {
    return 0;
  }
}
export async function attachCall(
  actor: { id: string },
  userId: string,
  since: Date,
  callLogId: string,
) {
  try {
    await prisma.a45AiDecision.updateMany({
      where: { userId, callLogId: null, createdAt: { gte: since } },
      data: { callLogId },
    });
  } catch {
    /* best effort */
  }
}
export async function explain(actor: Actor, callLogId: string) {
  mustViewAi(actor);
  const call = await prisma.a45AiCallLog.findUnique({ where: { id: callLogId } });
  if (!call) return fail(404, "Call not found.");
  const rows = await prisma.a45AiDecision.findMany({
    where: { callLogId },
    orderBy: { createdAt: "asc" },
  });
  return {
    call: {
      id: call.id,
      feature: call.feature,
      outcome: call.outcome,
      reason: call.reason,
      modelId: call.modelId,
      at: call.createdAt,
    },
    steps: explainDecision(
      rows.map((r) => ({
        stage: r.stage,
        decision: r.decision,
        rule: r.rule,
        createdAt: r.createdAt,
        userId: r.userId,
        feature: r.feature,
      })),
    ),
    detail: rows.map((r) => ({ stage: r.stage, detail: r.detail })),
  };
}
export async function search(
  actor: Actor,
  f: {
    userId?: string;
    feature?: string;
    stage?: string;
    decision?: string;
    courseId?: string;
    limit?: number;
  },
) {
  mustViewAi(actor);
  if (f.stage && !(STAGES as readonly string[]).includes(f.stage))
    fail(400, `Stage must be one of ${STAGES.join(", ")}.`);
  if (f.decision && !(DECISIONS as readonly string[]).includes(f.decision))
    fail(400, `Decision must be one of ${DECISIONS.join(", ")}.`);
  return prisma.a45AiDecision.findMany({
    where: {
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.feature ? { feature: f.feature } : {}),
      ...(f.stage ? { stage: f.stage } : {}),
      ...(f.decision ? { decision: f.decision } : {}),
      ...(f.courseId ? { courseId: f.courseId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: bounded(f.limit, 100, 1, 500),
  });
}
export async function totals(actor: Actor, days = 7, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiDecision.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 7, 1, 90) * 86_400_000) } },
    select: {
      stage: true,
      decision: true,
      rule: true,
      createdAt: true,
      userId: true,
      feature: true,
    },
    take: 50_000,
  });
  return decisionTotals(rows);
}
export async function mineExplained(actor: Actor, limit = 20) {
  const calls = await prisma.a45AiCallLog.findMany({
    where: { userId: actor.id, outcome: { not: "ok" } },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 50),
  });
  const out = [];
  for (const c of calls) {
    const rows = await prisma.a45AiDecision.findMany({
      where: { callLogId: c.id, decision: { in: ["deny", "shed"] } },
      orderBy: { createdAt: "asc" },
    });
    out.push({
      at: c.createdAt,
      feature: c.feature,
      outcome: c.outcome,
      why: rows.map((r) => `${r.stage}: ${r.rule}`),
    });
  }
  return out;
}
