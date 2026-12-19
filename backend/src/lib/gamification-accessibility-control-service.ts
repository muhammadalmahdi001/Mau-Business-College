// A41 GAM014 — gamification accessibility controls. Each learner can hide every game element (points, streaks, levels, challenges, leaderboards), turn off celebration pop-ups, reduce motion, hide leaderboards only, or choose the cooperative view. `visibleParts` is the one function the screens call to decide what to draw; the reduce-motion choice also follows the learner's accessibility profile when they have one.
import { prisma } from "./prisma.js";
import { DEFAULT_PREF } from "./a41-gam-rules.js";
import { audit, mustBeStudent, type Actor } from "./a41-kit.js";
type Pref = typeof DEFAULT_PREF;
export async function get(actor: Actor): Promise<Pref> {
  const st = await mustBeStudent(actor),
    p = await prisma.gamificationPreference.findUnique({ where: { studentId: st.id } });
  return p
    ? {
        hideAll: p.hideAll,
        reduceMotion: p.reduceMotion,
        muteCelebrations: p.muteCelebrations,
        hideLeaderboards: p.hideLeaderboards,
        cooperativeOnly: p.cooperativeOnly,
      }
    : { ...DEFAULT_PREF };
}
export async function set(actor: Actor, o: Partial<Pref>) {
  const st = await mustBeStudent(actor),
    next = { ...(await get(actor)), ...o };
  await prisma.gamificationPreference.upsert({
    where: { studentId: st.id },
    create: { studentId: st.id, ...next },
    update: { ...next, updatedAt: new Date() },
  });
  await audit(actor.id, "GAMIFICATION_PREF_SET", "GamificationPreference", st.id, next);
  return next;
}
export function partsFor(p: Pref) {
  return p.hideAll
    ? {
        points: false,
        streak: false,
        levels: false,
        challenges: false,
        leaderboard: false,
        celebrations: false,
        personalProgress: true,
        cooperative: false,
        animate: false,
      }
    : {
        points: !p.cooperativeOnly,
        streak: true,
        levels: !p.cooperativeOnly,
        challenges: true,
        leaderboard: !p.hideLeaderboards && !p.cooperativeOnly,
        celebrations: !p.muteCelebrations,
        personalProgress: true,
        cooperative: true,
        animate: !p.reduceMotion,
      };
}
export async function visibleParts(actor: Actor) {
  const p = await get(actor),
    st = await mustBeStudent(actor),
    profile = (await prisma.accessibilityProfile
      .findUnique({ where: { userId: st.userId } })
      .catch(() => null)) as unknown as { reduceMotion?: boolean } | null;
  const eff = { ...p, reduceMotion: p.reduceMotion || !!profile?.reduceMotion };
  return { preferences: eff, parts: partsFor(eff) };
}
