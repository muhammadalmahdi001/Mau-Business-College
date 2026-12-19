// A42 ACC027 — accessible multimedia playback. For a lesson: which alternatives a learner should be offered given their profile (captions, transcript, description, language), playback defaults (speed, captions on), and the source audit of the media components.
import { prisma } from "./prisma.js";
import { pickAlternatives } from "./a42-acc-rules.js";
import { sourceAudit, mustViewA11y, type Actor, type SourceOpts } from "./a42-kit.js";
import { lessonOf } from "./a42-acc-core.js";
export async function forLearner(actor: Actor, lessonId: string, language?: string) {
  const l = await lessonOf(lessonId);
  const [prof, prefs, alts] = await Promise.all([
    prisma.accessibilityProfile.findUnique({ where: { userId: actor.id } }),
    prisma.userAccessibilityPreferences.findUnique({ where: { userId: actor.id } }),
    prisma.a11yMediaAlternative.findMany({ where: { lessonId, status: "published" } }),
  ]);
  const wantLang = language ?? "en";
  const offered = pickAlternatives(alts, {
    captions: prof?.captions !== false,
    transcript: prof?.transcript ?? false,
    language: wantLang,
  });
  return {
    lessonId,
    title: l.title,
    defaults: {
      captionsOn:
        !!prof?.captions || prefs?.screenReaderOptimized === false
          ? !!prof?.captions
          : !!prof?.captions,
      autoplay: false,
      startSpeed: 1,
      reducedMotion: !!(prefs?.reducedMotion || prof?.reduceAnimations),
      lowBandwidth: !!prefs?.lowBandwidthMode,
    },
    language: wantLang,
    offered: offered.map((a) => ({
      id: a.id,
      kind: a.kind,
      language: a.language,
      hasUrl: !!a.url,
    })),
    missing: ["caption", "transcript"].filter((k) => !alts.some((a) => a.kind === k)),
  };
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  return sourceAudit("media", o);
}
