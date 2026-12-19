// A41 GAM020 — gamification configuration. One switchboard per institution ("global") and per course: master on/off, points, streaks, challenges, celebrations, and leaderboards (off by default). A course setting can switch things off for the course but cannot turn on leaderboards when the institution has them off. Every change is audited; `effective` is what all other gamification services read.
import { prisma } from "./prisma.js";
import { configProblem, effectiveConfig } from "./a41-gam-rules.js";
import { audit, fail, scopeOf, type Actor } from "./a41-kit.js";
import { canTeachCourse } from "./course-access.js";
type Flags = {
  enabled: boolean;
  pointsEnabled: boolean;
  streaksEnabled: boolean;
  challengesEnabled: boolean;
  leaderboardsEnabled: boolean;
  celebrationsEnabled: boolean;
};
const pick = (r: Flags | null): Flags | null =>
  r
    ? {
        enabled: r.enabled,
        pointsEnabled: r.pointsEnabled,
        streaksEnabled: r.streaksEnabled,
        challengesEnabled: r.challengesEnabled,
        leaderboardsEnabled: r.leaderboardsEnabled,
        celebrationsEnabled: r.celebrationsEnabled,
      }
    : null;
export async function effective(courseId?: string | null) {
  const [g, c] = await Promise.all([
    prisma.gamificationConfig.findUnique({ where: { scope: "global" } }),
    courseId
      ? prisma.gamificationConfig.findUnique({ where: { scope: courseId } })
      : Promise.resolve(null),
  ]);
  return effectiveConfig(pick(c), pick(g));
}
export async function get(actor: Actor, scope = "global") {
  const scoped = await scopeOf(actor);
  if (!scoped.staff && scope !== "global") return fail(403, "Not allowed.");
  const row = await prisma.gamificationConfig.findUnique({ where: { scope } });
  return { scope, stored: row, effective: await effective(scope === "global" ? null : scope) };
}
export async function set(
  actor: Actor,
  scope: string,
  flags: Partial<Flags>,
  settings: Record<string, unknown> = {},
) {
  const bad = configProblem({ scope });
  if (bad) return fail(400, bad);
  if (
    scope === "global"
      ? !["SUPER_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR"].includes(actor.role)
      : !(await canTeachCourse(actor, scope)) &&
        !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
  )
    return fail(
      403,
      scope === "global"
        ? "Only institution leaders change the global settings."
        : "You don't teach this course.",
    );
  const prev = await prisma.gamificationConfig.findUnique({ where: { scope } }),
    base = pick(prev) ?? {
      enabled: true,
      pointsEnabled: true,
      streaksEnabled: true,
      challengesEnabled: true,
      leaderboardsEnabled: false,
      celebrationsEnabled: true,
    },
    next = { ...base, ...flags };
  if (
    scope !== "global" &&
    next.leaderboardsEnabled &&
    !(await effective(null)).leaderboardsEnabled
  )
    return fail(
      409,
      "Leaderboards are off for the whole institution; ask a leader to allow them first.",
    );
  const row = await prisma.gamificationConfig.upsert({
    where: { scope },
    create: { scope, ...next, settings: settings as object, updatedById: actor.id },
    update: { ...next, settings: settings as object, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "GAMIFICATION_CONFIG_SET", "GamificationConfig", scope, {
    from: base,
    to: next,
  });
  return row;
}
export async function reset(actor: Actor, scope: string) {
  if (scope === "global") return fail(400, "The global settings cannot be removed.");
  if (
    !(await canTeachCourse(actor, scope)) &&
    !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
  )
    return fail(403, "You don't teach this course.");
  const r = await prisma.gamificationConfig.deleteMany({ where: { scope } });
  if (r.count) await audit(actor.id, "GAMIFICATION_CONFIG_RESET", "GamificationConfig", scope, {});
  return { reset: r.count > 0 };
}
