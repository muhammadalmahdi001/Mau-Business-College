// A43 LIVE030 — live-class accessibility options: each participant stores captions, high contrast, large text, reduced motion and audio-only choices once; the class screen reads them as one client configuration.
import { prisma } from "./prisma.js";
import { clientConfig, type AccessPref } from "./a43-live-rules.js";
import { mustJoin } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
const DEFAULT: AccessPref = {
  captions: true,
  highContrast: false,
  largeText: false,
  reducedMotion: false,
  audioOnly: false,
  maxVideoKbps: 0,
  slidesOnly: false,
};
export async function get(actor: Actor): Promise<AccessPref> {
  const p = await prisma.a43LiveAccessPref.findUnique({ where: { userId: actor.id } });
  return p
    ? {
        captions: p.captions,
        highContrast: p.highContrast,
        largeText: p.largeText,
        reducedMotion: p.reducedMotion,
        audioOnly: p.audioOnly,
        maxVideoKbps: p.maxVideoKbps,
        slidesOnly: p.slidesOnly,
      }
    : DEFAULT;
}
export async function save(actor: Actor, input: Partial<AccessPref>) {
  if (input.maxVideoKbps != null && (input.maxVideoKbps < 0 || input.maxVideoKbps > 8000))
    fail(400, "Video limit is 0 to 8000 kbps (0 = automatic).");
  const data = { ...(await get(actor)), ...input };
  await prisma.a43LiveAccessPref.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, ...data },
    update: { ...data, updatedAt: new Date() },
  });
  return data;
}
export async function forClass(actor: Actor, sessionId: string, measuredKbps?: number) {
  await mustJoin(actor, sessionId);
  const pref = await get(actor);
  const cfg = clientConfig(pref, measuredKbps);
  return {
    sessionId,
    preferences: pref,
    ...cfg,
    shortcuts: [
      { keys: "Alt+M", does: "Mute or unmute" },
      { keys: "Alt+H", does: "Raise or lower hand" },
      { keys: "Alt+C", does: "Toggle captions" },
      { keys: "Alt+T", does: "Open the transcript" },
    ],
    announcements: "polite",
  };
}
