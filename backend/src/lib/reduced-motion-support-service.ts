// A42 ACC013 — reduced-motion support. Resolves whether a learner should see motion: the operating-system request, the saved accessibility preferences, the accessibility profile and the gamification setting all count, and any one of them turns motion off. Also audits the stylesheets for animation without a reduced-motion rule.
import { prisma } from "./prisma.js";
import { sourceAudit, mustViewA11y, type Actor, type SourceOpts } from "./a42-kit.js";
export function resolveMotion(f: {
  systemPrefersReduced?: boolean;
  prefs?: boolean | null;
  profile?: boolean | null;
  gamification?: boolean | null;
}) {
  const reasons = [
    f.systemPrefersReduced && "device setting",
    f.prefs && "accessibility preferences",
    f.profile && "accessibility profile",
    f.gamification && "gamification setting",
  ].filter(Boolean) as string[];
  return { reduceMotion: reasons.length > 0, reasons };
}
export async function forUser(actor: Actor, systemPrefersReduced = false) {
  const [p, prof, st] = await Promise.all([
    prisma.userAccessibilityPreferences.findUnique({
      where: { userId: actor.id },
      select: { reducedMotion: true },
    }),
    prisma.accessibilityProfile.findUnique({
      where: { userId: actor.id },
      select: { reduceAnimations: true },
    }),
    prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } }),
  ]);
  const g = st
    ? ((await prisma.gamificationPreference
        .findUnique({ where: { studentId: st.id } })
        .catch(() => null)) as { reduceMotion?: boolean; noAnimations?: boolean } | null)
    : null;
  return resolveMotion({
    systemPrefersReduced,
    prefs: p?.reducedMotion,
    profile: prof?.reduceAnimations,
    gamification: !!(g?.reduceMotion || g?.noAnimations),
  });
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  return sourceAudit("motion", o, [".tsx", ".css"]);
}
