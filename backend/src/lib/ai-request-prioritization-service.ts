// A45 AI071 — AI request prioritization: each request is given a class (critical, high, normal, low) from the role, the feature and any administrator override, and when the queue fills the lowest classes are turned away first.
import { prisma } from "./prisma.js";
import {
  priorityOf,
  shedDecision,
  priorityOverrideProblem,
  PRIORITIES,
  PRIORITY_RANK,
  type Priority,
} from "./a45-ai-rules.js";
import {
  fail,
  audit,
  mustAdminAi,
  mustViewAi,
  getPolicy,
  setPolicy,
  type Actor,
} from "./a45-ai-kit.js";

type Overrides = { features: Record<string, string>; roles: Record<string, string> };
const EMPTY: Overrides = { features: {}, roles: {} };
export async function classify(i: {
  role: string;
  feature: string;
  assessmentSupport?: boolean;
}): Promise<Priority> {
  const o = await getPolicy<Overrides>("priority_overrides", EMPTY);
  return priorityOf({
    role: i.role,
    feature: i.feature,
    assessmentSupport: i.assessmentSupport,
    override: o.features?.[i.feature] ?? o.roles?.[i.role] ?? null,
  });
}
/** Called by the gateway with the live queue size. */
export async function admit(p: Priority, queued: number, maxQueue: number) {
  const d = shedDecision(p, queued, maxQueue);
  return d.shed
    ? {
        allowed: false,
        rule: `shed_${p}`,
        message:
          "The AI service is busy; this kind of request is paused for a moment. Try again shortly.",
      }
    : { allowed: true, rule: `admit_${p}` };
}
export async function setOverride(
  actor: Actor,
  kind: "feature" | "role",
  key: string,
  priority: string | null,
) {
  mustAdminAi(actor);
  if (priority !== null) {
    const bad = priorityOverrideProblem(priority);
    if (bad) fail(400, bad);
  }
  if (!key.trim()) return fail(400, "Name the feature or role.");
  const o = await getPolicy<Overrides>("priority_overrides", EMPTY);
  const next: Overrides = { features: { ...o.features }, roles: { ...o.roles } };
  const bag = kind === "feature" ? next.features : next.roles;
  if (priority === null) delete bag[key];
  else bag[key] = priority;
  await setPolicy(actor, "priority_overrides", next);
  await audit(actor.id, "ai.priority.override", "A45AiPolicy", "priority_overrides", {
    kind,
    key,
    priority,
  });
  return next;
}
export async function overrides(actor: Actor) {
  mustViewAi(actor);
  return {
    overrides: await getPolicy<Overrides>("priority_overrides", EMPTY),
    classes: PRIORITIES,
  };
}
/** How the last day's calls split across classes and how many of each were turned away. */
export async function stats(actor: Actor, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiCallLog.groupBy({
    by: ["priority", "outcome"],
    where: { createdAt: { gte: new Date(now.getTime() - 86_400_000) } },
    _count: { _all: true },
  });
  const out = PRIORITIES.map((p) => ({
    priority: p,
    calls: rows.filter((r) => r.priority === p).reduce((s, r) => s + r._count._all, 0),
    shed: rows
      .filter((r) => r.priority === p && r.outcome === "shed")
      .reduce((s, r) => s + r._count._all, 0),
  }));
  return out.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
}
