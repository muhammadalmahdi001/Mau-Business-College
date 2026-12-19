// A42 SKL019 — accessible practice. For any activity and learner: the time limit with their approved extra time, keyboard-only alternatives for drag-and-drop kinds, a timer announced to screen readers instead of drawn, no animation and larger text when their profile asks.
import { prisma } from "./prisma.js";
import { accessAdjustments, NON_DRAG_KINDS } from "./a42-skl-rules.js";
import { loadActivity } from "./a42-skl-core.js";
import { mustBeStudent, type Actor } from "./a42-kit.js";
export async function forMe(actor: Actor, activityId: string) {
  await mustBeStudent(actor);
  const a = await loadActivity(activityId);
  const [prof, prefs, acc] = await Promise.all([
    prisma.accessibilityProfile.findUnique({ where: { userId: actor.id } }),
    prisma.userAccessibilityPreferences.findUnique({ where: { userId: actor.id } }),
    prisma.examAccommodation.findFirst({
      where: { studentUserId: actor.id, status: "approved" },
      orderBy: { extraTimeMinutes: "desc" },
      select: { extraTimeMinutes: true },
    }),
  ]);
  const extraPct = acc?.extraTimeMinutes
    ? Math.min(100, Math.round((acc.extraTimeMinutes / 60) * 25))
    : 0;
  const adj = accessAdjustments(
    {
      extraTimePct: extraPct,
      simplifiedUI: prof?.simplifiedUI,
      captions: prof?.captions,
      fontSize: prof?.fontSize ?? undefined,
      reducedMotion: prefs?.reducedMotion || prof?.reduceAnimations,
      screenReader: prefs?.screenReaderOptimized,
      keyboardOnly: false,
    },
    a.timeLimitMins,
  );
  return { activityId, kind: a.kind, usesDragAndDrop: NON_DRAG_KINDS.includes(a.kind), ...adj };
}
