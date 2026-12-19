// A43 LIVE008 — audio-conferencing integration: join a class with audio only (no camera sent or received), optional dial-in details set by the host, and an automatic audio-only fallback when the provider allows it.
import { providerFor, join } from "./video-conferencing-integration-service.js";
import { mustHost, mustJoin, sessionCtx } from "./a43-live-support.js";
import { prisma } from "./prisma.js";
import { upsertSetting } from "./a43-kit.js";
import { fail, type Actor } from "./a43-kit.js";
void upsertSetting;
export async function joinAudio(actor: Actor, sessionId: string, now = new Date()) {
  const s = await mustJoin(actor, sessionId);
  const p = await providerFor(s.courseId);
  if (p && !(p.features as string[]).includes("audio"))
    fail(409, "This provider does not support audio-only joins.");
  return join(actor, sessionId, { audioOnly: true }, now);
}
export async function setDialIn(
  actor: Actor,
  sessionId: string,
  d: { phone: string; pin: string; country?: string },
) {
  await mustHost(actor, sessionId);
  if (!/^\+?[\d\s()-]{7,20}$/.test(d.phone)) fail(400, "That phone number looks wrong.");
  if (!/^\d{4,10}$/.test(d.pin)) fail(400, "The PIN is 4 to 10 digits.");
  const s = await sessionCtx(sessionId);
  await prisma.liveClassSession.update({
    where: { id: sessionId },
    data: {
      description:
        `${(await prisma.liveClassSession.findUnique({ where: { id: sessionId }, select: { description: true } }))?.description?.replace(/\n?Dial-in:.*$/s, "") ?? ""}\nDial-in: ${d.phone} PIN ${d.pin}${d.country ? ` (${d.country})` : ""}`.trim(),
    },
  });
  return { sessionId: s.id, dialIn: d };
}
export async function options(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const p = await providerFor(s.courseId);
  const row = await prisma.liveClassSession.findUnique({
    where: { id: sessionId },
    select: { description: true },
  });
  const m = /Dial-in: (\S+) PIN (\d+)/.exec(row?.description ?? "");
  return {
    audioOnlyJoin: !p || (p.features as string[]).includes("audio"),
    fallback: p?.audioOnlyFallback ?? true,
    dialIn: m ? { phone: m[1], pin: m[2] } : null,
  };
}
