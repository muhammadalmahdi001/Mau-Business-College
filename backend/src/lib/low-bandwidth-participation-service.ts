// A43 LIVE033 — low-bandwidth participation: from a quick speed test the class screen is told to drop to low video, audio only or slides only; quality reports from clients are stored so the trainer sees who struggled. Real speed tests need a browser on a real network.
import { prisma } from "./prisma.js";
import { clientConfig } from "./a43-live-rules.js";
import { get as getPref } from "./live-class-accessibility-options-service.js";
import { mustHost, mustJoin, logEvent, displayNameOf } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function adapt(
  actor: Actor,
  sessionId: string,
  m: { downKbps: number; rttMs?: number; packetLossPct?: number },
) {
  await mustJoin(actor, sessionId);
  if (m.downKbps < 0 || m.downKbps > 1_000_000) fail(400, "That speed does not look right.");
  const pref = await getPref(actor);
  const penalty = (m.packetLossPct ?? 0) > 8 || (m.rttMs ?? 0) > 800 ? 0.5 : 1;
  const cfg = clientConfig(pref, m.downKbps * penalty);
  await logEvent(sessionId, actor.id, "quality", {
    downKbps: m.downKbps,
    rttMs: m.rttMs ?? null,
    loss: m.packetLossPct ?? null,
    mode: cfg.mode,
  });
  return cfg;
}
export async function struggling(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const ev = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: "quality" },
    orderBy: { at: "asc" },
    take: 20000,
  });
  const by = new Map<string, { n: number; low: number; kbps: number[] }>();
  for (const e of ev) {
    const d = e.detail as { downKbps: number; mode: string };
    const x = by.get(e.userId) ?? { n: 0, low: 0, kbps: [] };
    x.n++;
    if (d.mode !== "normal") x.low++;
    x.kbps.push(d.downKbps);
    by.set(e.userId, x);
  }
  const out = [];
  for (const [u, x] of by)
    if (x.low / x.n >= 0.5)
      out.push({
        userId: u,
        name: await displayNameOf(u),
        reports: x.n,
        lowShare: Math.round((x.low / x.n) * 100),
        medianKbps: x.kbps.sort((a, b) => a - b)[Math.floor(x.kbps.length / 2)],
      });
  return out;
}
export const guidance = () => ({
  tips: [
    "Switch to audio only: the class keeps working with a few kilobits.",
    "Turn video off and use the slides view.",
    "Captions and chat stay on in every mode.",
    "Watch the recording later if the connection drops.",
  ],
  thresholds: { lowVideoBelowKbps: 600, audioOnlyBelowKbps: 250 },
});
