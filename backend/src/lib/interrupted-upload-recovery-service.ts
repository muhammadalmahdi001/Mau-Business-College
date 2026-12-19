// A43 MOB018 — interrupted upload recovery: after a dropped connection or app restart the phone asks which chunks are missing, gets the next one to send and a retry delay, and picks up where it stopped; abandoned uploads are listed and cleaned up.
import { prisma } from "./prisma.js";
import { resumeAdvice, backoffMs } from "./a43-mob-rules.js";
import { owned } from "./chunked-file-upload-service.js";
import type { Actor } from "./a43-kit.js";
export async function resume(actor: Actor, uploadId: string, failedAttempts = 0, now = new Date()) {
  const u = await owned(actor, uploadId);
  const chunks = Math.ceil(u.totalBytes / u.chunkSize);
  const a = resumeAdvice(u.receivedChunks as number[], chunks, u.expiresAt, now);
  return {
    uploadId,
    status: u.status,
    ...a,
    retryAfterMs: failedAttempts ? backoffMs(failedAttempts) : 0,
    fileName: u.fileName,
    chunkSize: u.chunkSize,
    chunks,
    restartNeeded: a.expired && u.status === "open",
  };
}
export async function unfinished(actor: Actor, now = new Date()) {
  const rows = await prisma.a43MobileUpload.findMany({
    where: { userId: actor.id, status: "open" },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return rows.map((u) => {
    const chunks = Math.ceil(u.totalBytes / u.chunkSize);
    return {
      uploadId: u.id,
      fileName: u.fileName,
      ...resumeAdvice(u.receivedChunks as number[], chunks, u.expiresAt, now),
    };
  });
}
export async function extend(actor: Actor, uploadId: string, now = new Date()) {
  const u = await owned(actor, uploadId);
  if (u.status !== "open") return { extended: false, status: u.status };
  await prisma.a43MobileUpload.update({
    where: { id: uploadId },
    data: { expiresAt: new Date(now.getTime() + 24 * 3_600_000) },
  });
  return { extended: true };
}
