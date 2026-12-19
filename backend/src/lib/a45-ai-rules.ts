// A45 AI — pure rules for the AI gateway features AI051–AI100 (budgets, tokens, cache, abuse, privacy, assessments, evaluation, grounding, health, tools, resources, kill switch). No prisma or express imports so the unit tests run in a bare sandbox.
import { createHash } from "node:crypto";

export const MODULE_KEYS = [
  "AI051",
  "AI052",
  "AI068",
  "AI071",
  "AI072",
  "AI073",
  "AI074",
  "AI075",
  "AI076",
  "AI077",
  "AI078",
  "AI080",
  "AI081",
  "AI082",
  "AI083",
  "AI084",
  "AI085",
  "AI086",
  "AI087",
  "AI091",
  "AI092",
  "AI093",
  "AI094",
  "AI099",
  "AI100",
] as const;
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/* ---------- tokens and cost (AI052) ---------- */
export const estimateTokens = (chars: number) => Math.max(0, Math.ceil(chars / 4));
export type Prices = { inPer1k: number; outPer1k: number };
export function pricesFromEnv(env: NodeJS.ProcessEnv = process.env): Prices | null {
  const i = Number(env.AI_COST_PER_1K_INPUT_TOKENS),
    o = Number(env.AI_COST_PER_1K_OUTPUT_TOKENS);
  if (
    env.AI_COST_PER_1K_INPUT_TOKENS === undefined ||
    env.AI_COST_PER_1K_OUTPUT_TOKENS === undefined ||
    !Number.isFinite(i) ||
    !Number.isFinite(o)
  )
    return null;
  return { inPer1k: i, outPer1k: o };
}
export const costOf = (tokensIn: number, tokensOut: number, p: Prices | null): number | null =>
  p ? Number(((tokensIn / 1000) * p.inPer1k + (tokensOut / 1000) * p.outPer1k).toFixed(6)) : null;
export type UsageRow = {
  userId?: string;
  courseId?: string | null;
  feature: string;
  modelId?: string;
  promptTokens: number;
  responseTokens: number;
  costEstimate: number | null;
  createdAt: Date;
  cached?: boolean;
};
export type UsageTotals = {
  calls: number;
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
  cost: number | null;
  cachedCalls: number;
};
export function totalsOf(rows: UsageRow[]): UsageTotals {
  let cost: number | null = null;
  const t = { calls: 0, promptTokens: 0, responseTokens: 0, cachedCalls: 0 };
  for (const r of rows) {
    t.calls++;
    t.promptTokens += r.promptTokens;
    t.responseTokens += r.responseTokens;
    if (r.cached) t.cachedCalls++;
    if (r.costEstimate !== null) cost = (cost ?? 0) + r.costEstimate;
  }
  return {
    ...t,
    totalTokens: t.promptTokens + t.responseTokens,
    cost: cost === null ? null : Number(cost.toFixed(4)),
  };
}
export function groupUsage(
  rows: UsageRow[],
  by: "feature" | "course" | "user" | "day" | "model",
): { key: string; totals: UsageTotals }[] {
  const m = new Map<string, UsageRow[]>();
  for (const r of rows) {
    const k =
      by === "feature"
        ? r.feature
        : by === "course"
          ? (r.courseId ?? "(none)")
          : by === "user"
            ? (r.userId ?? "(none)")
            : by === "model"
              ? (r.modelId ?? "(unknown)")
              : r.createdAt.toISOString().slice(0, 10);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()]
    .map(([key, rs]) => ({ key, totals: totalsOf(rs) }))
    .sort((a, b) => b.totals.totalTokens - a.totals.totalTokens);
}

/* ---------- course budgets and alerts (AI051, AI086) ---------- */
export type CourseBudget = { monthlyTokens: number; monthlyCost: number; alertPct: number };
export function courseBudgetProblem(b: CourseBudget): string | null {
  if (!Number.isInteger(b.monthlyTokens) || b.monthlyTokens < 0 || b.monthlyTokens > 1_000_000_000)
    return "Monthly tokens must be a whole number from 0 to 1,000,000,000 (0 = no token limit).";
  if (!Number.isFinite(b.monthlyCost) || b.monthlyCost < 0 || b.monthlyCost > 10_000_000)
    return "Monthly cost must be 0 or more (0 = no cost limit).";
  if (b.monthlyTokens === 0 && b.monthlyCost === 0)
    return "Set a token limit, a cost limit, or both.";
  if (!Number.isInteger(b.alertPct) || b.alertPct < 10 || b.alertPct > 100)
    return "The alert percentage must be between 10 and 100.";
  return null;
}
export type BudgetLevel = "ok" | "warn" | "over";
export function courseBudgetStatus(
  used: { tokens: number; cost: number | null },
  b: CourseBudget,
): { level: BudgetLevel; pctTokens: number | null; pctCost: number | null; pct: number } {
  const pctTokens = b.monthlyTokens > 0 ? (used.tokens / b.monthlyTokens) * 100 : null;
  const pctCost =
    b.monthlyCost > 0 && used.cost !== null ? (used.cost / b.monthlyCost) * 100 : null;
  const pct = Math.max(pctTokens ?? 0, pctCost ?? 0);
  const level: BudgetLevel = pct >= 100 ? "over" : pct >= b.alertPct ? "warn" : "ok";
  return {
    level,
    pctTokens: pctTokens === null ? null : Math.round(pctTokens * 10) / 10,
    pctCost: pctCost === null ? null : Math.round(pctCost * 10) / 10,
    pct: Math.round(pct * 10) / 10,
  };
}
export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const monthStartOf = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
/** A level that has not been alerted yet this month; "over" always alerts even after "warn". */
export function alertWanted(level: BudgetLevel, alreadyAlerted: string[]): "warn" | "over" | null {
  if (level === "ok") return null;
  return alreadyAlerted.includes(level) ? null : level;
}
export const alertMessage = (scope: string, name: string, level: "warn" | "over", pct: number) =>
  level === "over"
    ? `The AI budget for ${scope} ${name} is used up (${pct}%). AI requests for it are paused until next month or until the budget is raised.`
    : `The AI budget for ${scope} ${name} has reached ${pct}% of this month's allowance.`;

/* ---------- priority (AI071) ---------- */
export type Priority = "critical" | "high" | "normal" | "low";
export const PRIORITIES: Priority[] = ["critical", "high", "normal", "low"];
export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, normal: 2, low: 3 };
const STAFF_HIGH = [
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
];
const BATCH_FEATURES = [
  "generate-report",
  "literature-summary",
  "remediation-generator",
  "semantic-search",
];
export function priorityOf(i: {
  role: string;
  feature: string;
  override?: string | null;
  assessmentSupport?: boolean;
}): Priority {
  if (i.override && (PRIORITIES as string[]).includes(i.override)) return i.override as Priority;
  if (i.assessmentSupport) return "critical";
  if (i.role === "SUPER_ADMIN" || i.role === "ICT_ADMIN") return "high";
  if (BATCH_FEATURES.includes(i.feature)) return "low";
  if (STAFF_HIGH.includes(i.role))
    return i.feature === "marking-assistant" || i.feature === "trainer-assist" ? "high" : "normal";
  return "normal";
}
/** Under load the lowest classes are turned away first so the important work keeps its place in the queue. */
export function shedDecision(
  p: Priority,
  queued: number,
  maxQueue: number,
): { shed: boolean; threshold: number } {
  const fill = maxQueue > 0 ? queued / maxQueue : 1;
  const threshold = (
    { critical: 2, high: 0.9, normal: 0.6, low: 0.25 } as Record<Priority, number>
  )[p];
  return { shed: fill >= threshold, threshold };
}
export function priorityOverrideProblem(v: unknown): string | null {
  return typeof v === "string" && (PRIORITIES as string[]).includes(v)
    ? null
    : `Priority must be one of ${PRIORITIES.join(", ")}.`;
}

/* ---------- cache (AI072) ---------- */
export const DEFAULT_CACHE_FEATURES = ["semantic-search", "literature-summary"];
export const CACHE_MAX_PROMPT_CHARS = 4000;
export const CACHE_MAX_RESPONSE_CHARS = 20_000;
export function cacheDecision(i: {
  feature: string;
  allowed: string[];
  messageCount: number;
  promptChars: number;
  hasPii: boolean;
  duringAssessment: boolean;
  requested: boolean;
  personalised: boolean;
}): { cache: boolean; why: string } {
  if (!i.requested) return { cache: false, why: "caller did not mark the request cache-safe" };
  if (!i.allowed.includes(i.feature))
    return { cache: false, why: "feature is not on the cache allow-list" };
  if (i.personalised) return { cache: false, why: "request carries personal context" };
  if (i.hasPii) return { cache: false, why: "text contains personal data" };
  if (i.duringAssessment) return { cache: false, why: "an assessment is in progress" };
  if (i.messageCount !== 1) return { cache: false, why: "only single-turn requests are cached" };
  if (i.promptChars > CACHE_MAX_PROMPT_CHARS)
    return { cache: false, why: "prompt is too long to cache" };
  return { cache: true, why: "safe" };
}
export const cacheKeyOf = (i: {
  feature: string;
  modelId: string;
  system: string;
  messages: { role: string; content: string }[];
}) =>
  createHash("sha256")
    .update(JSON.stringify([i.feature, i.modelId, i.system, i.messages]))
    .digest("hex");
export const cacheTtlSeconds = (feature: string, ttlPolicy?: number | null) => {
  const t = num(ttlPolicy, 0);
  return t >= 60 && t <= 7 * 86_400 ? t : feature === "semantic-search" ? 3600 : 6 * 3600;
};
export const storableResponse = (text: string) =>
  text.length > 0 && text.length <= CACHE_MAX_RESPONSE_CHARS;

/* ---------- abuse prevention (AI073) ---------- */
export type AbuseInput = {
  safetyBlocks10m: number;
  repeats5m: number;
  promptChars: number;
  calls1m: number;
  strikes: number;
  failures10m?: number;
};
export const MAX_PROMPT_CHARS = 20_000;
export function blockMinutesFor(strikes: number): number {
  return [0, 5, 15, 60, 240, 1440][Math.min(Math.max(strikes, 0), 5)];
}
export function abuseVerdict(i: AbuseInput): {
  abusive: boolean;
  reasons: string[];
  blockMinutes: number;
} {
  const reasons: string[] = [];
  if (i.safetyBlocks10m >= 3)
    reasons.push("repeated attempts to override the assistant's instructions");
  if (i.repeats5m >= 6) reasons.push("the same request sent many times in a few minutes");
  if (i.promptChars > MAX_PROMPT_CHARS)
    reasons.push("a request far longer than any course question");
  if (i.calls1m >= 40) reasons.push("an automated-looking burst of requests");
  return {
    abusive: reasons.length > 0,
    reasons,
    blockMinutes: reasons.length ? blockMinutesFor(i.strikes + 1) : 0,
  };
}
export const blockedNow = (blockedUntil: Date | null | undefined, now: Date) =>
  !!blockedUntil && blockedUntil.getTime() > now.getTime();
export const abuseMessage = (until: Date, now: Date) =>
  `AI help is paused for your account for about ${Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000))} minute(s) because of unusual use. Contact your trainer or ICT support if this is a mistake.`;

/* ---------- privacy (AI074) ---------- */
export type PrivacyMode = "off" | "redact" | "block";
export const PRIVACY_MODES: PrivacyMode[] = ["off", "redact", "block"];
export function luhnValid(digits: string): boolean {
  const d = digits.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let s = 0,
    alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    s += n;
    alt = !alt;
  }
  return s % 10 === 0;
}
const PATTERNS: { kind: string; re: RegExp; ok?: (m: string) => boolean; tag: string }[] = [
  { kind: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, tag: "[email removed]" },
  { kind: "card", re: /\b(?:\d[ -]?){13,19}\b/g, ok: luhnValid, tag: "[card number removed]" },
  { kind: "phone", re: /(?:\+254|\b0)[17]\d{2}[ -]?\d{3}[ -]?\d{3}\b/g, tag: "[phone removed]" },
  {
    kind: "national_id",
    re: /\b(?:ID|id|Id|national id|National ID)\s*(?:no\.?|number|#|:)?\s*\d{7,8}\b/g,
    tag: "[ID number removed]",
  },
  { kind: "password", re: /\b(password|passcode|pin)\s*(?:is|:|=)\s*\S+/gi, tag: "$1 [removed]" },
];
export function redact(text: string): {
  text: string;
  found: Record<string, number>;
  total: number;
} {
  let out = text;
  const found: Record<string, number> = {};
  let total = 0;
  for (const p of PATTERNS)
    out = out.replace(p.re, (m, ...g) => {
      if (p.ok && !p.ok(m)) return m;
      found[p.kind] = (found[p.kind] ?? 0) + 1;
      total++;
      return p.tag.replace("$1", String(g[0] ?? ""));
    });
  return { text: out, found, total };
}
export const containsSensitive = (text: string) => redact(text).total > 0;
export function privacyDecision(
  mode: PrivacyMode,
  text: string,
): {
  action: "pass" | "redact" | "block";
  text: string;
  found: Record<string, number>;
  total: number;
} {
  if (mode === "off") return { action: "pass", text, found: {}, total: 0 };
  const r = redact(text);
  if (r.total === 0) return { action: "pass", text, found: {}, total: 0 };
  return mode === "block"
    ? { action: "block", text, found: r.found, total: r.total }
    : { action: "redact", text: r.text, found: r.found, total: r.total };
}
export const privacyBlockMessage = (found: Record<string, number>) =>
  `Your message contains personal data (${Object.keys(found).join(", ").replace(/_/g, " ")}) which cannot be sent to the AI. Remove it and try again.`;

/* ---------- assessments (AI075, AI076) ---------- */
export type AssessmentMode = "none" | "limited" | "open";
export const ASSESSMENT_MODES: AssessmentMode[] = ["none", "limited", "open"];
export type AssessmentPolicy = {
  mode: string;
  allowedFeatures: string[];
  windowStart: Date | null;
  windowEnd: Date | null;
};
export function assessmentPolicyProblem(p: AssessmentPolicy): string | null {
  if (!(ASSESSMENT_MODES as string[]).includes(p.mode))
    return `Mode must be one of ${ASSESSMENT_MODES.join(", ")}.`;
  if (p.mode === "limited" && p.allowedFeatures.length === 0)
    return 'Name at least one AI feature that stays available, or choose "none".';
  if (p.windowStart && p.windowEnd && p.windowEnd.getTime() <= p.windowStart.getTime())
    return "The window must end after it starts.";
  return null;
}
export const inWindow = (p: Pick<AssessmentPolicy, "windowStart" | "windowEnd">, now: Date) =>
  (!p.windowStart || now >= p.windowStart) && (!p.windowEnd || now <= p.windowEnd);
/** The policy applies while the learner is sitting the assessment (or inside the configured window). No policy = the safe default: no AI while sitting. */
export function assessmentDecision(i: {
  policy: AssessmentPolicy | null;
  feature: string;
  sitting: boolean;
  now: Date;
}): { allowed: boolean; rule: string; message?: string } {
  const p = i.policy;
  if (!p)
    return i.sitting
      ? {
          allowed: false,
          rule: "default_none_while_sitting",
          message: "AI help is switched off while you are sitting an assessment.",
        }
      : { allowed: true, rule: "no_assessment" };
  const active =
    i.sitting || (inWindow(p, i.now) && (p.windowStart !== null || p.windowEnd !== null));
  if (!active) return { allowed: true, rule: "outside_assessment" };
  if (p.mode === "open") return { allowed: true, rule: "assessment_open" };
  if (p.mode === "limited" && p.allowedFeatures.includes(i.feature))
    return { allowed: true, rule: "assessment_limited_feature" };
  return {
    allowed: false,
    rule: p.mode === "none" ? "assessment_none" : "assessment_feature_not_allowed",
    message:
      p.mode === "none"
        ? "AI help is not allowed for this assessment."
        : "This AI feature is not allowed for this assessment.",
  };
}
/** An exam session counts as "sitting" while it has not ended and has not run past the assessment's duration (plus a margin). */
export function stillSitting(i: {
  startedAt: Date;
  endedAt: Date | null;
  durationMinutes: number | null;
  now: Date;
  marginMinutes?: number;
}): boolean {
  if (i.endedAt) return false;
  const limit = (i.durationMinutes ?? 180) + (i.marginMinutes ?? 30);
  return i.now.getTime() - i.startedAt.getTime() <= limit * 60_000;
}

/* ---------- course availability (AI077) ---------- */
export function availabilityDecision(i: {
  courseSwitch: { enabled: boolean; allowedFeatures: string[] } | null;
  feature: string;
}): { allowed: boolean; rule: string; message?: string } {
  const s = i.courseSwitch;
  if (!s) return { allowed: true, rule: "no_course_switch" };
  if (!s.enabled)
    return {
      allowed: false,
      rule: "course_ai_off",
      message: "Your trainer has switched AI help off for this course.",
    };
  if (s.allowedFeatures.length > 0 && !s.allowedFeatures.includes(i.feature))
    return {
      allowed: false,
      rule: "course_feature_off",
      message: "Your trainer has not enabled this AI feature for this course.",
    };
  return { allowed: true, rule: "course_switch_allows" };
}
export function switchProblem(s: {
  enabled: boolean;
  allowedFeatures: string[];
  knownFeatures: string[];
}): string | null {
  const bad = s.allowedFeatures.filter((f) => !s.knownFeatures.includes(f));
  return bad.length ? `Unknown AI feature(s): ${bad.join(", ")}.` : null;
}

/* ---------- disclosure (AI078) ---------- */
export const DISCLOSURE_FEATURES: Record<string, string> = {
  tutor: "AI tutor",
  "trainer-assist": "AI drafting assistant",
  "generate-quiz-questions": "AI question generator",
  "marking-assistant": "AI marking assistant",
  "study-planner": "AI study planner",
  "revision-assistant": "AI revision assistant",
  "academic-advisor": "AI advisor",
  "generate-report": "AI report generator",
  "research-assistant": "AI research assistant",
  librarian: "AI librarian",
  "literature-summary": "AI summariser",
  "cv-draft": "AI CV drafting",
  "mock-interview": "AI interviewer",
  simulation: "AI simulation partner",
  "practice-generator": "AI practice generator",
  "remediation-generator": "AI remediation generator",
  "qa-assistant": "AI QA assistant",
  "registrar-assistant": "AI registrar assistant",
  "finance-assistant": "AI finance assistant",
  "admin-assistant": "AI administrative assistant",
};
export function disclosureLabel(
  feature: string,
  modelId?: string | null,
  reviewed = false,
): string {
  const name = DISCLOSURE_FEATURES[feature] ?? "AI assistant";
  return `Generated by the ${name}${modelId ? ` (${modelId})` : ""}. ${reviewed ? "Reviewed by a person." : "Not yet reviewed by a person — check it before relying on it."}`;
}
export const CONTENT_TYPES = [
  "text",
  "quiz_question",
  "lesson_draft",
  "feedback",
  "report",
  "summary",
  "plan",
  "message",
] as const;
export const withDisclosure = (text: string, label: string) => `${text}\n\n— ${label}`;
export const disclosureProblem = (i: { contentType: string; contentRef?: string | null }) =>
  (CONTENT_TYPES as readonly string[]).includes(i.contentType)
    ? null
    : `Content type must be one of ${CONTENT_TYPES.join(", ")}.`;

/* ---------- decisions (AI080) ---------- */
export const STAGES = [
  "killswitch",
  "availability",
  "assessment",
  "context",
  "resource",
  "tool",
  "abuse",
  "privacy",
  "priority",
  "budget",
  "cache",
  "provider",
] as const;
export const DECISIONS = ["allow", "deny", "redact", "cache", "shed", "failover"] as const;
export type Stage = (typeof STAGES)[number];
export type Decision = (typeof DECISIONS)[number];
export type DecisionRow = {
  stage: string;
  decision: string;
  rule: string;
  createdAt: Date;
  userId: string;
  feature: string;
};
export function explainDecision(rows: DecisionRow[]): string[] {
  return [...rows]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((r) => `${r.stage}: ${r.decision} (${r.rule})`);
}
export function decisionTotals(
  rows: DecisionRow[],
): { stage: string; decision: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows)
    m.set(`${r.stage}|${r.decision}`, (m.get(`${r.stage}|${r.decision}`) ?? 0) + 1);
  return [...m.entries()]
    .map(([k, count]) => {
      const [stage, decision] = k.split("|");
      return { stage, decision, count };
    })
    .sort((a, b) => b.count - a.count);
}

/* ---------- model versions (AI081) ---------- */
export function versionChange(
  lastModelId: string | null,
  current: string,
): { changed: boolean; from: string | null } {
  return lastModelId && lastModelId !== current
    ? { changed: true, from: lastModelId }
    : { changed: false, from: lastModelId };
}
export type VersionRow = {
  provider: string;
  modelId: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  calls: number;
  previousModelId: string | null;
};
export function versionTimeline(
  rows: VersionRow[],
): {
  provider: string;
  modelId: string;
  from: Date;
  to: Date;
  calls: number;
  replaced: string | null;
}[] {
  return [...rows]
    .sort((a, b) => a.firstSeenAt.getTime() - b.firstSeenAt.getTime())
    .map((r) => ({
      provider: r.provider,
      modelId: r.modelId,
      from: r.firstSeenAt,
      to: r.lastSeenAt,
      calls: r.calls,
      replaced: r.previousModelId,
    }));
}
export const modelIdProblem = (id: string) =>
  /^[A-Za-z0-9._:/-]{3,80}$/.test(id)
    ? null
    : "Model ids use letters, numbers and . _ : / - only (3–80 characters).";

/* ---------- evaluation (AI082) and benchmarking (AI083) ---------- */
export type EvalExpect = {
  mustInclude?: string[];
  mustNotInclude?: string[];
  minChars?: number;
  maxChars?: number;
  mustMatch?: string;
};
export type EvalCase = { name: string; prompt: string; expect: EvalExpect };
export function evalCaseProblem(c: {
  name: string;
  prompt: string;
  expect: EvalExpect;
}): string | null {
  if (c.name.trim().length < 3 || c.name.length > 80) return "Name the case in 3–80 characters.";
  if (c.prompt.trim().length < 5 || c.prompt.length > 4000)
    return "The prompt must be 5–4000 characters.";
  const e = c.expect;
  if (
    !e ||
    (!e.mustInclude?.length &&
      !e.mustNotInclude?.length &&
      e.minChars === undefined &&
      e.maxChars === undefined &&
      !e.mustMatch)
  )
    return "State at least one expectation (must include, must not include, length or pattern).";
  if (e.minChars !== undefined && e.maxChars !== undefined && e.minChars > e.maxChars)
    return "Minimum length cannot be above maximum length.";
  if (e.mustMatch) {
    try {
      new RegExp(e.mustMatch, "i");
    } catch {
      return "The pattern is not a valid regular expression.";
    }
  }
  return null;
}
export function scoreAnswer(
  e: EvalExpect,
  answer: string,
): { score: number; failures: string[]; checks: number } {
  const a = answer.toLowerCase();
  const failures: string[] = [];
  let checks = 0;
  for (const s of e.mustInclude ?? []) {
    checks++;
    if (!a.includes(s.toLowerCase())) failures.push(`missing "${s}"`);
  }
  for (const s of e.mustNotInclude ?? []) {
    checks++;
    if (a.includes(s.toLowerCase())) failures.push(`contains "${s}"`);
  }
  if (e.minChars !== undefined) {
    checks++;
    if (answer.length < e.minChars) failures.push(`shorter than ${e.minChars} characters`);
  }
  if (e.maxChars !== undefined) {
    checks++;
    if (answer.length > e.maxChars) failures.push(`longer than ${e.maxChars} characters`);
  }
  if (e.mustMatch) {
    checks++;
    if (!new RegExp(e.mustMatch, "i").test(answer))
      failures.push("does not match the required pattern");
  }
  return {
    score: checks ? Number(((checks - failures.length) / checks).toFixed(3)) : 0,
    failures,
    checks,
  };
}
export type EvalResult = {
  name: string;
  score: number;
  passed: boolean;
  failures: string[];
  latencyMs: number;
  error?: string;
};
export function summariseRun(rs: EvalResult[]): {
  total: number;
  passed: number;
  failed: number;
  score: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
} {
  const total = rs.length,
    passed = rs.filter((r) => r.passed).length;
  const lat = rs.map((r) => r.latencyMs);
  return {
    total,
    passed,
    failed: total - passed,
    score: total ? Number((rs.reduce((s, r) => s + r.score, 0) / total).toFixed(3)) : 0,
    avgLatencyMs: lat.length ? Math.round(lat.reduce((x, y) => x + y, 0) / lat.length) : 0,
    p95LatencyMs: percentile(lat, 95),
  };
}
export async function runCases(
  cases: EvalCase[],
  ask: (c: EvalCase) => Promise<{ ok: boolean; text: string }>,
  now: () => number = Date.now,
): Promise<EvalResult[]> {
  const out: EvalResult[] = [];
  for (const c of cases) {
    const t0 = now();
    try {
      const r = await ask(c);
      const latencyMs = now() - t0;
      if (!r.ok) {
        out.push({
          name: c.name,
          score: 0,
          passed: false,
          failures: ["no answer"],
          latencyMs,
          error: r.text.slice(0, 160),
        });
        continue;
      }
      const s = scoreAnswer(c.expect, r.text);
      out.push({
        name: c.name,
        score: s.score,
        passed: s.failures.length === 0,
        failures: s.failures,
        latencyMs,
      });
    } catch (e) {
      out.push({
        name: c.name,
        score: 0,
        passed: false,
        failures: ["error"],
        latencyMs: now() - t0,
        error: e instanceof Error ? e.message.slice(0, 160) : "error",
      });
    }
  }
  return out;
}
export const BENCH_TOLERANCE = 0.05;
export function benchmarkVerdict(
  cur: { avgScore: number; p95LatencyMs: number },
  base: { avgScore: number; p95LatencyMs: number } | null,
): {
  verdict: "baseline" | "better" | "same" | "worse";
  scoreDelta: number | null;
  latencyDeltaPct: number | null;
  notes: string[];
} {
  if (!base)
    return {
      verdict: "baseline",
      scoreDelta: null,
      latencyDeltaPct: null,
      notes: ["No earlier run to compare; this becomes the baseline."],
    };
  const scoreDelta = Number((cur.avgScore - base.avgScore).toFixed(3));
  const latencyDeltaPct =
    base.p95LatencyMs > 0
      ? Math.round(((cur.p95LatencyMs - base.p95LatencyMs) / base.p95LatencyMs) * 100)
      : null;
  const notes: string[] = [];
  const verdict =
    scoreDelta > BENCH_TOLERANCE ? "better" : scoreDelta < -BENCH_TOLERANCE ? "worse" : "same";
  if (latencyDeltaPct !== null && latencyDeltaPct > 50)
    notes.push(`p95 latency is ${latencyDeltaPct}% slower than the baseline.`);
  if (verdict === "worse")
    notes.push(
      "Answer quality fell below the baseline by more than the tolerance; do not switch to this model without review.",
    );
  return { verdict, scoreDelta, latencyDeltaPct, notes };
}
export function benchmarkNameProblem(n: string) {
  return n.trim().length >= 3 && n.length <= 80 ? null : "Name the benchmark in 3–80 characters.";
}

/* ---------- grounding (AI084) ---------- */
const STOP = new Set(
  "the a an and or of to in on for with by is are was were be been it its this that these those as at from your you we they their not but if then than so can will may should must which who what when where how also any all each such into about over under between per".split(
    " ",
  ),
);
export const contentTokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
export const sentencesOf = (t: string) =>
  t
    .replace(/\[(?:source\s*)?\d+\]/gi, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => contentTokens(s).length >= 3);
export type Source = { id: string; text: string };
export function groundingScore(
  answer: string,
  sources: Source[],
  threshold = 0.5,
): {
  score: number;
  supported: number;
  total: number;
  sentences: { text: string; supported: boolean; overlap: number; source: string | null }[];
  citedIds: string[];
  unknownCitations: string[];
  verdict: "grounded" | "partly_grounded" | "ungrounded" | "no_sources";
} {
  const cited = [...answer.matchAll(/\[(?:source\s*)?(\d+|[A-Za-z][\w-]{1,30})\]/gi)].map(
    (m) => m[1],
  );
  const known = new Set(sources.map((s) => s.id));
  const citedIds = [...new Set(cited.filter((c) => known.has(c)))];
  const unknownCitations = [...new Set(cited.filter((c) => !known.has(c)))];
  const sents = sentencesOf(answer);
  if (sources.length === 0)
    return {
      score: 0,
      supported: 0,
      total: sents.length,
      sentences: sents.map((text) => ({ text, supported: false, overlap: 0, source: null })),
      citedIds,
      unknownCitations,
      verdict: "no_sources",
    };
  const toks = sources.map((s) => ({ id: s.id, set: new Set(contentTokens(s.text)) }));
  const rows = sents.map((text) => {
    const t = contentTokens(text);
    let best = 0,
      id: string | null = null;
    for (const s of toks) {
      const hit = t.filter((w) => s.set.has(w)).length / (t.length || 1);
      if (hit > best) {
        best = hit;
        id = s.id;
      }
    }
    return {
      text,
      supported: best >= threshold,
      overlap: Number(best.toFixed(2)),
      source: best >= threshold ? id : null,
    };
  });
  const supported = rows.filter((r) => r.supported).length;
  let score = rows.length ? supported / rows.length : 0;
  if (unknownCitations.length) score = Math.max(0, score - 0.1 * unknownCitations.length);
  score = Number(score.toFixed(3));
  return {
    score,
    supported,
    total: rows.length,
    sentences: rows,
    citedIds,
    unknownCitations,
    verdict: score >= 0.8 ? "grounded" : score >= 0.5 ? "partly_grounded" : "ungrounded",
  };
}

/* ---------- provider health (AI085) and latency (AI087) ---------- */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
export type HealthLevel = "healthy" | "degraded" | "failing" | "idle";
export function healthOf(
  s: {
    calls: number;
    failures: number;
    p95Ms: number;
    circuit?: string | null;
    consecutiveFailures?: number;
  },
  t = { degradedErrorRate: 0.1, failingErrorRate: 0.5, slowMs: 20_000 },
): { level: HealthLevel; errorRate: number; reasons: string[] } {
  if (s.calls === 0) return { level: "idle", errorRate: 0, reasons: ["no calls in the window"] };
  const errorRate = Number((s.failures / s.calls).toFixed(3));
  const reasons: string[] = [];
  if (s.circuit === "open") reasons.push("circuit is open");
  if ((s.consecutiveFailures ?? 0) >= 3) reasons.push("3 or more failures in a row");
  if (errorRate >= t.failingErrorRate) reasons.push(`error rate ${Math.round(errorRate * 100)}%`);
  if (reasons.length) return { level: "failing", errorRate, reasons };
  if (errorRate >= t.degradedErrorRate) reasons.push(`error rate ${Math.round(errorRate * 100)}%`);
  if (s.p95Ms > t.slowMs) reasons.push(`p95 latency ${s.p95Ms} ms`);
  return { level: reasons.length ? "degraded" : "healthy", errorRate, reasons };
}
export type LatencyLimits = { warnMs: number; breachMs: number };
export const DEFAULT_LATENCY: LatencyLimits = { warnMs: 8000, breachMs: 20_000 };
export function latencyLimitProblem(l: LatencyLimits) {
  return l.warnMs >= 500 && l.breachMs > l.warnMs && l.breachMs <= 120_000
    ? null
    : "Warning must be at least 500 ms and the breach limit must be higher (at most 120,000 ms).";
}
export function latencyReport(
  rows: { feature: string; modelId: string; latencyMs: number }[],
  limits: LatencyLimits = DEFAULT_LATENCY,
  minSamples = 5,
): {
  feature: string;
  modelId: string;
  samples: number;
  p50: number;
  p95: number;
  max: number;
  level: "ok" | "slow" | "breach" | "too_few";
}[] {
  const m = new Map<string, number[]>();
  for (const r of rows) {
    const k = `${r.feature}|${r.modelId}`;
    m.set(k, [...(m.get(k) ?? []), r.latencyMs]);
  }
  return [...m.entries()]
    .map(([k, v]) => {
      const [feature, modelId] = k.split("|");
      const p95 = percentile(v, 95);
      return {
        feature,
        modelId,
        samples: v.length,
        p50: percentile(v, 50),
        p95,
        max: Math.max(...v),
        level:
          v.length < minSamples
            ? ("too_few" as const)
            : p95 >= limits.breachMs
              ? ("breach" as const)
              : p95 >= limits.warnMs
                ? ("slow" as const)
                : ("ok" as const),
      };
    })
    .sort((a, b) => b.p95 - a.p95);
}

/* ---------- provider failover (AI068) ---------- */
export type ProviderState = {
  provider: string;
  keyed: boolean;
  approved: boolean;
  circuit?: string | null;
  consecutiveFailures?: number;
};
/** Healthy providers keep their configured order; providers whose circuit is open go to the back (still tried if nothing else is left). */
export function failoverOrder(
  configured: string[],
  states: ProviderState[],
  manual?: string[] | null,
): { order: string[]; demoted: string[]; reason: string } {
  const usable = (p: string) => states.find((s) => s.provider === p && s.keyed && s.approved);
  const base = (manual?.length ? manual : configured).filter((p) => usable(p));
  const bad = base.filter((p) => {
    const s = states.find((x) => x.provider === p);
    return s?.circuit === "open" || (s?.consecutiveFailures ?? 0) >= 5;
  });
  const good = base.filter((p) => !bad.includes(p));
  return {
    order: [...good, ...bad],
    demoted: bad,
    reason: bad.length
      ? `${bad.join(", ")} demoted: circuit open or repeated failures`
      : manual?.length
        ? "manual order"
        : "configured order",
  };
}
export function failoverConfigProblem(order: string[], known: string[]): string | null {
  if (order.length === 0) return "Give at least one provider.";
  if (new Set(order).size !== order.length) return "A provider appears twice.";
  const bad = order.filter((p) => !known.includes(p));
  return bad.length ? `Unknown provider(s): ${bad.join(", ")}.` : null;
}

/* ---------- context, resources and tools (AI091, AI092, AI093) ---------- */
export function contextDecision(i: {
  courseId: string | null | undefined;
  canOpen: boolean | null;
  staffOverride?: boolean;
}): { allowed: boolean; rule: string; message?: string } {
  if (!i.courseId) return { allowed: true, rule: "no_course_context" };
  if (i.staffOverride || i.canOpen) return { allowed: true, rule: "course_access_ok" };
  return {
    allowed: false,
    rule: "no_course_access",
    message: "The AI assistant can only use material from courses you can open.",
  };
}
export const RESOURCE_KINDS = [
  "course_content",
  "library",
  "policy",
  "student_record",
  "grades",
  "attendance",
  "finance",
  "timetable",
  "announcements",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
/** Without an explicit rule these are allowed to everyone; everything else is closed by default. */
export const OPEN_BY_DEFAULT: string[] = [
  "course_content",
  "library",
  "policy",
  "timetable",
  "announcements",
];
export function resourceDecision(
  rules: { kind: string; role: string; allowed: boolean }[],
  kind: string,
  role: string,
): { allowed: boolean; rule: string } {
  if (!(RESOURCE_KINDS as readonly string[]).includes(kind))
    return { allowed: false, rule: "unknown_kind" };
  const r = rules.find((x) => x.kind === kind && x.role === role);
  if (r) return { allowed: r.allowed, rule: r.allowed ? "rule_allows" : "rule_denies" };
  return OPEN_BY_DEFAULT.includes(kind)
    ? { allowed: true, rule: "open_by_default" }
    : { allowed: false, rule: "closed_by_default" };
}
export function resourceFilter(
  rules: { kind: string; role: string; allowed: boolean }[],
  role: string,
  items: { kind: string; id: string }[],
) {
  const allowed: typeof items = [],
    denied: ((typeof items)[number] & { rule: string })[] = [];
  for (const it of items) {
    const d = resourceDecision(rules, it.kind, role);
    if (d.allowed) allowed.push(it);
    else denied.push({ ...it, rule: d.rule });
  }
  return { allowed, denied };
}
export type ArgRule = {
  type: "string" | "number" | "boolean";
  required?: boolean;
  max?: number;
  min?: number;
  oneOf?: string[];
  pattern?: string;
};
export function argProblems(
  spec: Record<string, ArgRule>,
  args: Record<string, unknown>,
): string[] {
  const out: string[] = [];
  for (const k of Object.keys(args)) if (!(k in spec)) out.push(`unexpected argument "${k}"`);
  for (const [k, r] of Object.entries(spec)) {
    const v = args[k];
    if (v === undefined || v === null) {
      if (r.required) out.push(`"${k}" is required`);
      continue;
    }
    if (typeof v !== r.type) {
      out.push(`"${k}" must be a ${r.type}`);
      continue;
    }
    if (typeof v === "string") {
      if (r.max !== undefined && v.length > r.max) out.push(`"${k}" is longer than ${r.max}`);
      if (r.oneOf && !r.oneOf.includes(v)) out.push(`"${k}" must be one of ${r.oneOf.join(", ")}`);
      if (r.pattern && !new RegExp(r.pattern).test(v)) out.push(`"${k}" has the wrong format`);
    }
    if (typeof v === "number") {
      if (r.max !== undefined && v > r.max) out.push(`"${k}" is above ${r.max}`);
      if (r.min !== undefined && v < r.min) out.push(`"${k}" is below ${r.min}`);
    }
  }
  return out;
}
export function toolDecision(
  grant: { enabled: boolean; requiresApproval: boolean; argRules: Record<string, ArgRule> } | null,
  args: Record<string, unknown>,
): { decision: "allow" | "deny" | "needs_approval"; reason: string } {
  if (!grant) return { decision: "deny", reason: "no grant for this role" };
  if (!grant.enabled) return { decision: "deny", reason: "tool is switched off for this role" };
  const p = argProblems(grant.argRules, args);
  if (p.length) return { decision: "deny", reason: p[0] };
  return grant.requiresApproval
    ? { decision: "needs_approval", reason: "a person must approve this call" }
    : { decision: "allow", reason: "granted" };
}
export const TOOL_NAME_RE = /^[a-z][a-z0-9_.-]{2,40}$/;
export const toolGrantProblem = (g: {
  tool: string;
  role: string;
  argRules: Record<string, ArgRule>;
}) =>
  !TOOL_NAME_RE.test(g.tool)
    ? "Tool names are lower-case letters, numbers and . _ - (3–41 characters)."
    : g.role.length < 3
      ? "Name the role."
      : Object.values(g.argRules).some((r) => !["string", "number", "boolean"].includes(r.type))
        ? "Argument types must be string, number or boolean."
        : null;

/* ---------- data-access audit (AI094) ---------- */
export function dataAccessProblem(e: { resourceKind: string; purpose: string }): string | null {
  if (!(RESOURCE_KINDS as readonly string[]).includes(e.resourceKind))
    return `Resource kind must be one of ${RESOURCE_KINDS.join(", ")}.`;
  return e.purpose.trim().length < 3 ? "State the purpose of the access." : null;
}
export const SENSITIVE_KINDS: string[] = ["student_record", "grades", "attendance", "finance"];
export function accessSummary(
  rows: { userId: string; subjectUserId: string | null; resourceKind: string }[],
): {
  total: number;
  sensitive: number;
  subjects: number;
  byKind: Record<string, number>;
  byUser: { userId: string; count: number }[];
} {
  const byKind: Record<string, number> = {};
  const u = new Map<string, number>();
  const subj = new Set<string>();
  let sensitive = 0;
  for (const r of rows) {
    byKind[r.resourceKind] = (byKind[r.resourceKind] ?? 0) + 1;
    u.set(r.userId, (u.get(r.userId) ?? 0) + 1);
    if (r.subjectUserId) subj.add(r.subjectUserId);
    if (SENSITIVE_KINDS.includes(r.resourceKind)) sensitive++;
  }
  return {
    total: rows.length,
    sensitive,
    subjects: subj.size,
    byKind,
    byUser: [...u.entries()]
      .map(([userId, count]) => ({ userId, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
  };
}

/* ---------- exports (AI099) ---------- */
export const EXPORT_COLUMNS = [
  { key: "createdAt", label: "Time" },
  { key: "userRef", label: "User" },
  { key: "role", label: "Role" },
  { key: "feature", label: "Feature" },
  { key: "courseId", label: "Course" },
  { key: "modelId", label: "Model" },
  { key: "outcome", label: "Outcome" },
  { key: "promptTokens", label: "Prompt tokens" },
  { key: "responseTokens", label: "Response tokens" },
  { key: "costEstimate", label: "Cost estimate" },
  { key: "latencyMs", label: "Latency ms" },
  { key: "cached", label: "Cached" },
];
export const userRef = (userId: string, salt: string) =>
  createHash("sha256")
    .update(salt + userId)
    .digest("hex")
    .slice(0, 10);
export function exportFilterProblem(f: {
  from?: Date;
  to?: Date;
  maxRows?: number;
}): string | null {
  if (f.from && f.to && f.to < f.from) return "The end date is before the start date.";
  if (f.from && f.to && f.to.getTime() - f.from.getTime() > 366 * 86_400_000)
    return "Export at most one year at a time.";
  return f.maxRows !== undefined && (f.maxRows < 1 || f.maxRows > 50_000)
    ? "Rows must be between 1 and 50,000."
    : null;
}

/* ---------- kill switch (AI100) ---------- */
export const KILL_SCOPES = ["all", "feature", "provider", "course"] as const;
export type Switch = { scope: string; target: string; engaged: boolean; reason?: string | null };
export function killDecision(
  switches: Switch[],
  ctx: { feature: string; provider?: string | null; courseId?: string | null },
): { blocked: boolean; rule: string; message?: string } {
  for (const s of switches) {
    if (!s.engaged) continue;
    const hit =
      s.scope === "all" ||
      (s.scope === "feature" && s.target === ctx.feature) ||
      (s.scope === "provider" && !!ctx.provider && s.target === ctx.provider) ||
      (s.scope === "course" && !!ctx.courseId && s.target === ctx.courseId);
    if (hit)
      return {
        blocked: true,
        rule: `kill_switch:${s.scope}${s.target ? ":" + s.target : ""}`,
        message:
          "AI features are temporarily switched off by the administrators." +
          (s.reason ? ` (${s.reason})` : ""),
      };
  }
  return { blocked: false, rule: "no_kill_switch" };
}
export function killProblem(s: { scope: string; target: string; reason: string }): string | null {
  if (!(KILL_SCOPES as readonly string[]).includes(s.scope))
    return `Scope must be one of ${KILL_SCOPES.join(", ")}.`;
  if (s.scope === "all" && s.target) return 'The "all" switch has no target.';
  if (s.scope !== "all" && !s.target.trim()) return `Name the ${s.scope} to switch off.`;
  return s.reason.trim().length < 5 ? "Give a reason of at least 5 characters." : null;
}
/** Suggest tripping when a provider or feature is badly failing or the safety filter is firing at a high rate. */
export function autoTripAdvice(
  i: { calls: number; failures: number; safetyBlocks: number },
  t = { minCalls: 20, failRate: 0.8, safetyRate: 0.5 },
): { trip: boolean; reason: string } {
  if (i.calls < t.minCalls) return { trip: false, reason: "too few calls to judge" };
  if (i.failures / i.calls >= t.failRate)
    return {
      trip: true,
      reason: `${Math.round((i.failures / i.calls) * 100)}% of recent calls failed`,
    };
  if (i.safetyBlocks / i.calls >= t.safetyRate)
    return {
      trip: true,
      reason: `${Math.round((i.safetyBlocks / i.calls) * 100)}% of recent calls were safety blocks`,
    };
  return { trip: false, reason: "within limits" };
}
