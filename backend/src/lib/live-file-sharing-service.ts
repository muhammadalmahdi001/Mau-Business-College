// A43 LIVE016 — file sharing in class: the host (or a permitted learner) shares an uploaded file with the whole class or staff only; type, size and executable checks; download counts.
import { prisma } from "./prisma.js";
import { liveFileProblems } from "./a43-live-rules.js";
import { mustJoin, mustHost, isHostLike, logEvent } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function share(
  actor: Actor,
  sessionId: string,
  input: { assetId: string; label?: string; audience?: "all" | "staff" },
) {
  const s = await mustJoin(actor, sessionId);
  if (!isHostLike(actor, s)) fail(403, "Only the host shares files in class.");
  const a = await prisma.mediaAsset.findUnique({ where: { id: input.assetId } });
  if (!a) return fail(404, "Upload the file first.");
  if (a.ownerUserId !== actor.id && actor.role === "TRAINER")
    fail(403, "You can only share your own uploads.");
  const pr = liveFileProblems({
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    name: a.originalName,
  });
  if (pr.length) fail(400, pr.join(" "));
  if ((await prisma.a43LiveFile.count({ where: { sessionId } })) >= 50)
    fail(409, "At most 50 files per class.");
  const row = await prisma.a43LiveFile.create({
    data: {
      sessionId,
      assetId: a.id,
      label: (input.label || a.originalName).slice(0, 150),
      audience: input.audience ?? "all",
      sizeBytes: a.sizeBytes,
      mimeType: a.mimeType,
      sharedById: actor.id,
    },
  });
  await logEvent(sessionId, actor.id, "file_shared", { fileId: row.id });
  return row;
}
export async function list(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const host = isHostLike(actor, s);
  const rows = await prisma.a43LiveFile.findMany({
    where: { sessionId, ...(host ? {} : { audience: "all" }) },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
    audience: r.audience,
    sharedAt: r.createdAt,
  }));
}
export async function open(actor: Actor, fileId: string) {
  const f = await prisma.a43LiveFile.findUnique({ where: { id: fileId } });
  if (!f) return fail(404, "File not found.");
  const s = await mustJoin(actor, f.sessionId);
  if (f.audience === "staff" && !isHostLike(actor, s)) fail(403, "This file is for staff.");
  await logEvent(f.sessionId, actor.id, "file_open", { fileId });
  return { assetId: f.assetId, label: f.label, url: `/api/media/${f.assetId}/url` };
}
export async function remove(actor: Actor, fileId: string) {
  const f = await prisma.a43LiveFile.findUnique({ where: { id: fileId } });
  if (!f) return fail(404, "File not found.");
  await mustHost(actor, f.sessionId);
  await prisma.a43LiveFile.delete({ where: { id: fileId } });
  return { removed: fileId };
}
