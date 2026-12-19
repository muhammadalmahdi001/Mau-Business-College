// A45 AI — what the gateway does before and after every provider call: the kill switch, abuse check, course switch, course permissions, assessment policy, privacy filter, course budget, priority and cache come first; the call log, decisions, model version, disclosure and cache store come after. Each rule lives in its own service; this file only runs them in order and writes the decision trail.
import type { AiCallParams } from "./ai-gateway.js";
import * as kill from "./ai-integration-kill-switch-service.js";
import * as abuse from "./ai-abuse-prevention-service.js";
import * as avail from "./trainer-controlled-ai-availability-service.js";
import * as ctxPerm from "./contextual-ai-course-permissions-service.js";
import * as assess from "./ai-assessment-usage-restrictions-service.js";
import * as priv from "./ai-privacy-controls-service.js";
import * as courseBudget from "./per-course-ai-budgets-service.js";
import * as prio from "./ai-request-prioritization-service.js";
import * as cache from "./ai-response-caching-service.js";
import * as decisions from "./ai-decision-auditability-service.js";
import * as tracking from "./token-and-cost-tracking-service.js";
import * as versions from "./ai-model-version-tracking-service.js";
import * as disclosure from "./ai-generated-content-disclosure-service.js";

export type Refusal = { ok: false; outcome: string; reason: string; message: string; rule: string };
export type PreOk = {
  ok: true;
  params: AiCallParams;
  redactions: number;
  priority: string;
  cacheText?: string;
  cacheReq: cache.CacheReq;
  sitting: boolean;
  stages: decisions.DecisionIn[];
  startedAt: Date;
};
const FAIL_OPEN = process.env.AI_POLICY_FAIL_OPEN === "1";

/** Runs the checks in order and stops at the first refusal. A check that itself crashes is treated as a refusal for safety-critical stages (kill, assessment) only when AI_POLICY_FAIL_OPEN is not set. */
export async function preflight(
  params: AiCallParams,
  ctx: { queued: number; maxQueue: number; provider: string },
): Promise<PreOk | Refusal> {
  const stages: decisions.DecisionIn[] = [];
  const startedAt = new Date();
  const d = (stage: string, decision: string, rule: string, detail: Record<string, unknown> = {}) =>
    stages.push({
      userId: params.userId,
      feature: params.feature,
      courseId: params.courseId ?? null,
      stage,
      decision,
      rule,
      detail,
    });
  const refuse = async (
    outcome: string,
    stage: string,
    rule: string,
    message: string,
    reason: string,
  ): Promise<Refusal> => {
    d(stage, "deny", rule);
    await decisions.log(stages);
    return { ok: false, outcome, reason, message, rule };
  };
  const k = await kill.decide({
    feature: params.feature,
    provider: ctx.provider,
    courseId: params.courseId,
  });
  d("kill_switch", k.blocked ? "deny" : "allow", k.rule);
  if (k.blocked) {
    await decisions.log(stages);
    return {
      ok: false,
      outcome: "kill_switch",
      reason: "kill_switch",
      message: k.message ?? "AI is switched off at the moment.",
      rule: k.rule,
    };
  }
  const chars = params.system.length + params.messages.reduce((s, m) => s + m.content.length, 0);
  const ab = await abuse.check(params.userId, chars);
  d("abuse", ab.allowed ? "allow" : "deny", ab.rule);
  if (!ab.allowed)
    return refuse(
      "abuse",
      "abuse",
      ab.rule,
      ab.message ?? "AI help is paused for you.",
      "abuse_blocked",
    );
  const av = await avail.decide(params.courseId, params.feature);
  d("course_switch", av.allowed ? "allow" : "deny", av.rule);
  if (!av.allowed)
    return refuse(
      "course_off",
      "course_switch",
      av.rule,
      av.message ?? "AI is off for this course.",
      "course_ai_off",
    );
  if (params.courseId) {
    const cp = await ctxPerm.decide({ id: params.userId, role: params.role }, params.courseId);
    d("course_permission", cp.allowed ? "allow" : "deny", cp.rule);
    if (!cp.allowed)
      return refuse(
        "course_denied",
        "course_permission",
        cp.rule,
        cp.message ?? "You cannot use this course's material with AI.",
        "course_access",
      );
  }
  const as = await assess.decide({
    userId: params.userId,
    role: params.role,
    feature: params.feature,
    assessmentId: params.assessmentId,
  });
  d("assessment", as.allowed ? "allow" : "deny", as.rule, { assessmentId: as.assessmentId });
  if (!as.allowed)
    return refuse(
      "assessment",
      "assessment",
      as.rule,
      as.message ?? "AI is not allowed during this assessment.",
      "assessment_policy",
    );
  let redactions = 0;
  let next = params;
  if (params.screenInput) {
    const pv = await priv.apply(params.screenInput);
    d("privacy", pv.allowed ? (pv.redactions ? "redact" : "allow") : "deny", pv.rule, {
      redactions: pv.redactions,
    });
    if (!pv.allowed)
      return refuse(
        "privacy",
        "privacy",
        pv.rule,
        pv.message ?? "Remove personal data and try again.",
        "privacy_block",
      );
    if (pv.redactions) {
      redactions = pv.redactions;
      const last = [...params.messages].reverse().findIndex((m) => m.role === "user");
      const idx = last < 0 ? -1 : params.messages.length - 1 - last;
      next = {
        ...params,
        screenInput: pv.text,
        messages: params.messages.map((m, i) =>
          i === idx ? { ...m, content: m.content.replace(params.screenInput!, pv.text) } : m,
        ),
      };
    }
  }
  const cb = await courseBudget.admit(params.courseId);
  d("course_budget", cb.allowed ? "allow" : "deny", cb.rule, { pct: cb.pct });
  if (!cb.allowed)
    return refuse(
      "budget",
      "course_budget",
      cb.rule,
      cb.message ?? "The course AI allowance is used up.",
      "course_budget",
    );
  const p = await prio.classify({
    role: params.role,
    feature: params.feature,
    assessmentSupport: !!params.assessmentId,
  });
  const pa = await prio.admit(p, ctx.queued, ctx.maxQueue);
  d("priority", pa.allowed ? "allow" : "shed", pa.rule, { priority: p, queued: ctx.queued });
  if (!pa.allowed)
    return refuse(
      "shed",
      "priority",
      pa.rule,
      pa.message ?? "The AI service is busy.",
      "overloaded",
    );
  const cacheReq: cache.CacheReq = {
    feature: params.feature,
    modelId: "",
    system: next.system,
    messages: next.messages,
    requested: !!params.cacheSafe,
    personalised: !!params.personalised,
    duringAssessment: as.sitting,
  };
  return {
    ok: true,
    params: next,
    redactions,
    priority: p,
    cacheReq,
    sitting: as.sitting,
    stages,
    startedAt,
  };
}

export async function cachedAnswer(pre: PreOk, modelId: string) {
  pre.cacheReq.modelId = modelId;
  const r = await cache.lookup(pre.cacheReq);
  if (r.hit)
    pre.stages.push({
      userId: pre.params.userId,
      feature: pre.params.feature,
      courseId: pre.params.courseId ?? null,
      stage: "cache",
      decision: "cache_hit",
      rule: "cache_hit",
      detail: {},
    });
  return r;
}

/** After the call (success or not): write the call log, attach the decision trail, note the model, label the content, store the cache. Never throws. */
export async function postflight(
  pre: PreOk | null,
  params: AiCallParams,
  r: {
    outcome: string;
    reason?: string | null;
    provider: string;
    modelId: string;
    promptChars: number;
    responseChars: number;
    latencyMs: number;
    cached?: boolean;
    text?: string;
  },
) {
  try {
    const id = await tracking.record({
      userId: params.userId,
      role: params.role,
      feature: params.feature,
      courseId: params.courseId,
      assessmentId: params.assessmentId,
      provider: r.provider,
      modelId: r.modelId,
      priority: pre?.priority,
      cached: r.cached,
      outcome: r.outcome,
      reason: r.reason,
      promptChars: r.promptChars,
      responseChars: r.responseChars,
      latencyMs: r.latencyMs,
      redactions: pre?.redactions,
    });
    if (pre) {
      if (id) pre.stages.forEach((s) => (s.callLogId = id));
      if (r.outcome === "ok" && !pre.stages.some((s) => s.stage === "result"))
        pre.stages.push({
          userId: params.userId,
          feature: params.feature,
          courseId: params.courseId ?? null,
          stage: "result",
          decision: "allow",
          rule: r.cached ? "served_from_cache" : "served_by_provider",
          detail: { provider: r.provider, modelId: r.modelId },
          callLogId: id,
        });
      const copy = [...pre.stages];
      pre.stages.length = 0;
      await decisions.log(copy);
    }
    if (r.outcome === "ok" && !r.cached) {
      await versions.observe(r.provider, r.modelId);
      if (pre && r.text) {
        pre.cacheReq.modelId = r.modelId;
        await cache.store(pre.cacheReq, r.text);
      }
    }
    if (r.outcome === "ok" && params.contentType)
      await disclosure.mark(params.userId, {
        feature: params.feature,
        contentType: params.contentType,
        contentRef: params.contentRef ?? null,
        modelId: r.modelId,
        callLogId: id,
      });
    return id;
  } catch {
    return null;
  }
}
export const failOpen = () => FAIL_OPEN;
