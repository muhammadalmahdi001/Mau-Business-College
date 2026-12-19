// A43 MOB011 — mobile file uploads: large files go up in small chunks that are checked one by one, stored on disk, then assembled, hash-verified and registered as a media asset. Works on weak connections because each chunk is retried alone.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { uploadPlan, chunkProblem, missingChunks, UPLOAD_LIMITS } from "./a43-mob-rules.js";
import { uploadRoot } from "./media-storage.js";
import { fail, type Actor } from "./a43-kit.js";
const dirOf = (id: string) => path.join(uploadRoot(), "a43-chunks", id);
const kindOf = (m: string) =>
  m.startsWith("image/")
    ? "image"
    : m.startsWith("video/")
      ? "video"
      : m.startsWith("audio/")
        ? "audio"
        : m === "application/zip"
          ? "archive"
          : "document";
export async function start(
  actor: Actor,
  i: {
    fileName: string;
    mimeType: string;
    totalBytes: number;
    chunkSize?: number;
    purpose?: string;
    sha256?: string;
  },
  now = new Date(),
) {
  const plan = uploadPlan(i.totalBytes, i.mimeType, i.chunkSize);
  if (!plan.ok) fail(400, plan.problems.join(" "));
  if (/[\\/\0]/.test(i.fileName) || i.fileName.length > 200)
    fail(400, "The file name is not valid.");
  if ((await prisma.a43MobileUpload.count({ where: { userId: actor.id, status: "open" } })) >= 5)
    fail(429, "Finish or cancel your open uploads first.");
  const row = await prisma.a43MobileUpload.create({
    data: {
      userId: actor.id,
      fileName: i.fileName,
      mimeType: i.mimeType,
      totalBytes: i.totalBytes,
      chunkSize: plan.chunkSize,
      receivedChunks: [],
      sha256: i.sha256 ?? null,
      purpose: i.purpose ?? "assignment",
      expiresAt: new Date(now.getTime() + UPLOAD_LIMITS.ttlHours * 3_600_000),
    },
  });
  await fs.mkdir(dirOf(row.id), { recursive: true });
  return {
    uploadId: row.id,
    chunkSize: plan.chunkSize,
    chunks: plan.chunks,
    expiresAt: row.expiresAt,
  };
}
export async function owned(actor: Actor, id: string) {
  const u = await prisma.a43MobileUpload.findUnique({ where: { id } });
  if (!u || u.userId !== actor.id) return fail(404, "Upload not found.");
  return u;
}
export async function putChunk(
  actor: Actor,
  id: string,
  index: number,
  data: Buffer,
  now = new Date(),
) {
  const u = await owned(actor, id);
  if (u.status !== "open") fail(409, `This upload is ${u.status}.`);
  if (u.expiresAt <= now) fail(410, "This upload expired; start again.");
  const chunks = Math.ceil(u.totalBytes / u.chunkSize);
  const bad = chunkProblem(index, chunks, data.length, u.chunkSize, u.totalBytes);
  if (bad) fail(400, bad);
  await fs.writeFile(path.join(dirOf(id), String(index)), data);
  const have = new Set(u.receivedChunks as number[]);
  have.add(index);
  const received = [...have].sort((a, b) => a - b);
  await prisma.a43MobileUpload.update({ where: { id }, data: { receivedChunks: received } });
  return { received: received.length, of: chunks, missing: missingChunks(received, chunks).length };
}
export async function complete(actor: Actor, id: string, now = new Date()) {
  const u = await owned(actor, id);
  if (u.status === "done" && u.assetId) return { assetId: u.assetId };
  const chunks = Math.ceil(u.totalBytes / u.chunkSize);
  const miss = missingChunks(u.receivedChunks as number[], chunks);
  if (miss.length) fail(409, `${miss.length} chunk(s) are still missing (first: ${miss[0]}).`);
  const key = `a43/${u.userId}/${id}-${u.fileName.replace(/[^\w.-]/g, "_")}`;
  const full = path.join(uploadRoot(), key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const h = createHash("sha256");
  const out = await fs.open(full, "w");
  try {
    for (let i = 0; i < chunks; i++) {
      const b = await fs.readFile(path.join(dirOf(id), String(i)));
      h.update(b);
      await out.write(b);
    }
  } finally {
    await out.close();
  }
  const digest = h.digest("hex");
  if (u.sha256 && u.sha256.toLowerCase() !== digest) {
    await fs.rm(full, { force: true });
    await prisma.a43MobileUpload.update({ where: { id }, data: { status: "failed" } });
    return fail(422, "The file arrived damaged (checksum mismatch). Upload it again.");
  }
  const asset = await prisma.mediaAsset.create({
    data: {
      ownerUserId: u.userId,
      originalName: u.fileName,
      mimeType: u.mimeType,
      kind: kindOf(u.mimeType),
      sizeBytes: u.totalBytes,
      storageKey: key,
      sha256: digest,
    },
  });
  await prisma.a43MobileUpload.update({
    where: { id },
    data: { status: "done", assetId: asset.id, sha256: digest },
  });
  await fs.rm(dirOf(id), { recursive: true, force: true });
  void now;
  return { assetId: asset.id, sha256: digest };
}
export async function cancel(actor: Actor, id: string) {
  const u = await owned(actor, id);
  await fs.rm(dirOf(id), { recursive: true, force: true });
  await prisma.a43MobileUpload.update({ where: { id }, data: { status: "cancelled" } });
  return { cancelled: u.id };
}
export async function sweepExpired(now = new Date()) {
  const old = await prisma.a43MobileUpload.findMany({
    where: { status: "open", expiresAt: { lt: now } },
    take: 500,
  });
  for (const u of old) {
    await fs.rm(dirOf(u.id), { recursive: true, force: true });
    await prisma.a43MobileUpload.update({ where: { id: u.id }, data: { status: "expired" } });
  }
  return { expired: old.length };
}
