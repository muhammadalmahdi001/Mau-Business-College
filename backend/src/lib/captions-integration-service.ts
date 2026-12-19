// A43 LIVE031 — captions integration: caption lines arrive live from a speech provider or are typed by a captioner, are checked (timing, length), stored with the session and served as WebVTT/SRT or as a live feed. The speech-to-text provider needs a real account to run.
import { prisma } from "./prisma.js";
import { captionProblems, toWebVtt, toSrt, verifyWebhook } from "./a43-live-rules.js";
import { mustHost, mustJoin } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function push(
  actor: Actor,
  sessionId: string,
  lines: {
    startMs: number;
    endMs: number;
    text: string;
    speakerId?: string | null;
    source?: string;
  }[],
) {
  await mustHost(actor, sessionId);
  if (lines.length > 200) fail(400, "Send at most 200 lines at a time.");
  const pr = captionProblems(
    lines.map((l) => ({ startMs: l.startMs, endMs: l.endMs, text: l.text })),
  );
  if (pr.length) fail(400, pr.slice(0, 5).join(" "));
  await prisma.a43LiveCaption.createMany({
    data: lines.map((l) => ({
      sessionId,
      startMs: l.startMs,
      endMs: l.endMs,
      text: l.text.trim().slice(0, 200),
      speakerId: l.speakerId ?? null,
      source: l.source ?? "manual",
    })),
  });
  return { stored: lines.length };
}
export async function webhook(
  sessionId: string,
  rawBody: string,
  secret: string,
  timestamp: number,
  signature: string,
) {
  if (!verifyWebhook(rawBody, secret, timestamp, signature)) return fail(401, "Bad signature.");
  const body = JSON.parse(rawBody) as {
    lines: { startMs: number; endMs: number; text: string; speakerId?: string }[];
  };
  const s = await prisma.liveClassSession.findUnique({
    where: { id: sessionId },
    select: { hostUserId: true },
  });
  if (!s) return fail(404, "Class not found.");
  return push(
    { id: s.hostUserId, role: "TRAINER" },
    sessionId,
    body.lines.map((l) => ({ ...l, source: "provider" })),
  );
}
export async function feed(actor: Actor, sessionId: string, afterMs = 0) {
  await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveCaption.findMany({
    where: { sessionId, startMs: { gt: afterMs } },
    orderBy: { startMs: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    startMs: r.startMs,
    endMs: r.endMs,
    text: r.text,
    speakerId: r.speakerId,
  }));
}
export async function file(actor: Actor, sessionId: string, format: "vtt" | "srt") {
  await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveCaption.findMany({
    where: { sessionId },
    orderBy: { startMs: "asc" },
    take: 20000,
  });
  if (!rows.length) return fail(404, "No captions for this class.");
  const caps = rows.map((r) => ({
    startMs: r.startMs,
    endMs: r.endMs,
    text: r.text,
    speaker: r.speakerId,
  }));
  return {
    type: format === "vtt" ? "text/vtt" : "application/x-subrip",
    body: format === "vtt" ? toWebVtt(caps) : toSrt(caps),
  };
}
