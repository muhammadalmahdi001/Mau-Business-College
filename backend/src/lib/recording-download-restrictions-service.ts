// A43 LIVE038 — recording download restrictions: per recording, downloads are allowed for all, staff only or nobody; watching can be limited to enrolled learners and the viewer's name is shown as a watermark; every download is logged.
import { prisma } from "./prisma.js";
import { recordingAccess } from "./a43-live-rules.js";
import { mustHost, mustJoin, logEvent, displayNameOf } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function set(
  actor: Actor,
  sessionId: string,
  input: { download: "all" | "staff" | "none"; watermark?: boolean },
) {
  await mustHost(actor, sessionId);
  await prisma.a43LiveSecurity.upsert({
    where: { sessionId },
    create: {
      sessionId,
      allowedEmailDomains: [],
      recordingDownload: input.download,
      watermark: input.watermark ?? true,
      updatedById: actor.id,
    },
    update: {
      recordingDownload: input.download,
      ...(input.watermark != null ? { watermark: input.watermark } : {}),
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  return { sessionId, ...input };
}
export async function access(actor: Actor, sessionId: string, now = new Date()) {
  const s = await mustJoin(actor, sessionId);
  const pol = await prisma.liveRecordingPolicy.findUnique({ where: { sessionId } });
  const sec = await prisma.a43LiveSecurity.findUnique({ where: { sessionId } });
  const r = recordingAccess(
    {
      publishedAt: pol?.unpublishedAt ? null : (pol?.publishedAt ?? null),
      expiresAt: pol?.expiresAt ?? null,
      access: pol?.access ?? "course",
      download: sec?.recordingDownload ?? "staff",
    },
    { role: actor.role, enrolled: true },
    now,
  );
  return {
    sessionId,
    ...r,
    url: r.view ? s.recordingUrl : null,
    watermarkText:
      r.watermark && sec?.watermark !== false
        ? `${await displayNameOf(actor.id)} · ${now.toISOString().slice(0, 10)}`
        : null,
  };
}
export async function download(actor: Actor, sessionId: string, now = new Date()) {
  const a = await access(actor, sessionId, now);
  if (!a.download) return fail(403, a.reason ?? "Downloading is not allowed.");
  await logEvent(sessionId, actor.id, "recording_download", {}, now);
  return { url: a.url };
}
export async function downloadLog(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const rows = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: "recording_download" },
    orderBy: { at: "desc" },
    take: 500,
  });
  const out = [];
  for (const r of rows)
    out.push({ userId: r.userId, name: await displayNameOf(r.userId), at: r.at });
  return out;
}
