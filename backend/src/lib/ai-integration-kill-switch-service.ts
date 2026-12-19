// A45 AI100 — AI integration kill switch: an administrator can stop AI at once for everything, one feature, one provider or one course; every gateway call checks the switches first, a release needs a reason, and the system can suggest tripping a switch when failures or safety blocks run away.
import { prisma } from "./prisma.js";
import { killDecision, killProblem, autoTripAdvice, KILL_SCOPES } from "./a45-ai-rules.js";
import {
  fail,
  audit,
  notify,
  mustAdminAi,
  mustViewAi,
  aiAdminIds,
  type Actor,
} from "./a45-ai-kit.js";

export async function engage(
  actor: Actor,
  s: { scope: string; target?: string; reason: string },
  auto = false,
) {
  const target = s.scope === "all" ? "" : (s.target ?? "").trim();
  const bad = killProblem({ scope: s.scope, target, reason: s.reason });
  if (bad) fail(400, bad);
  if (!auto) mustAdminAi(actor);
  const now = new Date();
  const row = await prisma.a45AiKillSwitch.upsert({
    where: { scope_target: { scope: s.scope, target } },
    create: {
      scope: s.scope,
      target,
      engaged: true,
      reason: s.reason,
      engagedById: actor.id,
      engagedAt: now,
      autoTripped: auto,
    },
    update: {
      engaged: true,
      reason: s.reason,
      engagedById: actor.id,
      engagedAt: now,
      releasedById: null,
      releasedAt: null,
      autoTripped: auto,
      updatedAt: now,
    },
  });
  await audit(actor.id, "ai.kill.engage", "A45AiKillSwitch", row.id, {
    scope: s.scope,
    target,
    auto,
  });
  for (const id of await aiAdminIds())
    if (id !== actor.id)
      await notify(
        id,
        "AI kill switch engaged",
        `${s.scope}${target ? ` ${target}` : ""}: ${s.reason}`,
      ).catch(() => undefined);
  return row;
}
export async function release(actor: Actor, scope: string, target: string, note: string) {
  mustAdminAi(actor);
  if (note.trim().length < 5)
    fail(400, "Say why it is safe to switch AI back on (at least 5 characters).");
  const row = await prisma.a45AiKillSwitch.findUnique({
    where: { scope_target: { scope, target: scope === "all" ? "" : target } },
  });
  if (!row || !row.engaged) return fail(404, "That switch is not engaged.");
  const r = await prisma.a45AiKillSwitch.update({
    where: { id: row.id },
    data: { engaged: false, releasedById: actor.id, releasedAt: new Date(), updatedAt: new Date() },
  });
  await audit(actor.id, "ai.kill.release", "A45AiKillSwitch", row.id, { scope, target, note });
  return r;
}
export const engagedSwitches = () =>
  prisma.a45AiKillSwitch.findMany({ where: { engaged: true }, take: 200 });
/** Gateway check, before anything else. If the lookup itself fails, AI stays available (the switch is an operator tool, not a dependency). */
export async function decide(ctx: {
  feature: string;
  provider?: string | null;
  courseId?: string | null;
}) {
  try {
    return killDecision(
      (await engagedSwitches()).map((s) => ({
        scope: s.scope,
        target: s.target,
        engaged: s.engaged,
        reason: s.reason ?? undefined,
      })),
      ctx,
    );
  } catch {
    return { blocked: false, rule: "kill_lookup_unavailable" };
  }
}
export async function status(actor: Actor) {
  mustViewAi(actor);
  return {
    scopes: KILL_SCOPES,
    switches: await prisma.a45AiKillSwitch.findMany({ orderBy: { updatedAt: "desc" }, take: 200 }),
  };
}
/** Looks at the last ten minutes; trips the feature switch if the advice says to. Meant for the sweep. */
export async function autoCheck(now = new Date()) {
  const since = new Date(now.getTime() - 600_000);
  const rows = await prisma.a45AiCallLog.groupBy({
    by: ["feature", "outcome"],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
  });
  const tripped = [];
  const features = [...new Set(rows.map((r) => r.feature))];
  for (const f of features) {
    const rs = rows.filter((r) => r.feature === f);
    const calls = rs.reduce((s, r) => s + r._count._all, 0);
    const failures = rs
      .filter((r) => r.outcome === "provider_error")
      .reduce((s, r) => s + r._count._all, 0);
    const safety = rs.filter((r) => r.outcome === "safety").reduce((s, r) => s + r._count._all, 0);
    const a = autoTripAdvice({ calls, failures, safetyBlocks: safety });
    if (!a.trip) continue;
    const on = await prisma.a45AiKillSwitch.findUnique({
      where: { scope_target: { scope: "feature", target: f } },
    });
    if (on?.engaged) continue;
    tripped.push(
      await engage(
        { id: "system", role: "SUPER_ADMIN" },
        { scope: "feature", target: f, reason: `Automatic: ${a.reason}` },
        true,
      ),
    );
  }
  return tripped;
}
