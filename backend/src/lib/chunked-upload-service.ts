// A39 PERF008 — large-file upload optimisation. A learner or trainer uploads a big file in 64 KB–4 MB chunks (base64 in JSON): start() opens a session, putChunk() stores one chunk on disk (safe to repeat, so a dropped connection resumes), status() says which chunks are missing, and complete() joins the chunks, checks the size and SHA-256 and hands back the assembled path for the media pipeline. Sessions older than a day are swept. Works with the existing 520 MB limit.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { chunkCount, chunkSizeAt, missingChunks, uploadProblem } from "./a39-perf-rules.js";
const dir = (id: string) =>
  path.join(
    process.env.UPLOAD_TMP_DIR ?? path.join(os.tmpdir(), "lms-uploads"),
    id.replace(/[^a-z0-9]/gi, ""),
  );
export async function start(
  actor: { id: string },
  u: {
    fileName: string;
    mimeType: string;
    totalBytes: number;
    chunkBytes: number;
    purpose?: string;
  },
) {
  const bad = uploadProblem(u);
  if (bad) return fail(400, bad);
  const open = await prisma.uploadSession.count({ where: { ownerId: actor.id, status: "open" } });
  if (open >= 5) return fail(429, "Finish or cancel your open uploads first (limit 5).");
  const s = await prisma.uploadSession.create({
    data: {
      fileName: u.fileName.trim(),
      mimeType: u.mimeType,
      totalBytes: u.totalBytes,
      chunkBytes: u.chunkBytes,
      received: [] as never,
      ownerId: actor.id,
      purpose: u.purpose ?? "lesson",
    },
  });
  fs.mkdirSync(dir(s.id), { recursive: true });
  return { id: s.id, chunks: chunkCount(u.totalBytes, u.chunkBytes) };
}
const mine = async (actor: { id: string }, id: string) => {
  const s = await prisma.uploadSession.findUnique({ where: { id } });
  if (!s || s.ownerId !== actor.id) return fail(404, "No such upload.");
  return s;
};
export async function putChunk(actor: { id: string }, id: string, index: number, base64: string) {
  const s = await mine(actor, id);
  if (s.status !== "open") return fail(409, "This upload is closed.");
  const want = chunkSizeAt(s.totalBytes, s.chunkBytes, index);
  if (!want) return fail(400, "No such chunk number.");
  const buf = Buffer.from(base64, "base64");
  if (buf.length !== want)
    return fail(400, `Chunk ${index} should be ${want} bytes; got ${buf.length}.`);
  fs.mkdirSync(dir(id), { recursive: true });
  fs.writeFileSync(path.join(dir(id), String(index)), buf);
  const got = new Set(s.received as number[]);
  got.add(index);
  await prisma.uploadSession.update({
    where: { id },
    data: { received: [...got].sort((a, b) => a - b) as never },
  });
  return { received: got.size, of: chunkCount(s.totalBytes, s.chunkBytes) };
}
export async function status(actor: { id: string }, id: string) {
  const s = await mine(actor, id);
  const have = s.received as number[];
  return {
    id,
    status: s.status,
    received: have.length,
    of: chunkCount(s.totalBytes, s.chunkBytes),
    missing: missingChunks(s.totalBytes, s.chunkBytes, have).slice(0, 200),
  };
}
export async function complete(actor: { id: string }, id: string, expectedSha256?: string) {
  const s = await mine(actor, id);
  if (s.status !== "open") return fail(409, "This upload is closed.");
  const miss = missingChunks(s.totalBytes, s.chunkBytes, s.received as number[]);
  if (miss.length) return fail(409, `${miss.length} chunk(s) are still missing.`);
  const out = path.join(dir(id), "assembled"),
    h = crypto.createHash("sha256"),
    fd = fs.openSync(out, "w");
  try {
    for (let i = 0; i < chunkCount(s.totalBytes, s.chunkBytes); i++) {
      const b = fs.readFileSync(path.join(dir(id), String(i)));
      h.update(b);
      fs.writeSync(fd, b);
    }
  } finally {
    fs.closeSync(fd);
  }
  const sha = h.digest("hex"),
    size = fs.statSync(out).size;
  if (size !== s.totalBytes) return fail(422, "The assembled file is the wrong size.");
  if (expectedSha256 && expectedSha256.toLowerCase() !== sha) {
    await prisma.uploadSession.update({ where: { id }, data: { status: "failed", sha256: sha } });
    return fail(422, "The file's checksum does not match. Upload it again.");
  }
  await prisma.uploadSession.update({
    where: { id },
    data: { status: "complete", sha256: sha, completedAt: new Date() },
  });
  await audit(actor.id, "UPLOAD_COMPLETED", "UploadSession", id, { bytes: size });
  return {
    id,
    bytes: size,
    sha256: sha,
    path: out,
    fileName: s.fileName,
    mimeType: s.mimeType,
    purpose: s.purpose,
  };
}
export async function cancel(actor: { id: string }, id: string) {
  const s = await mine(actor, id);
  if (s.status === "complete") return fail(409, "Already complete.");
  fs.rmSync(dir(id), { recursive: true, force: true });
  await prisma.uploadSession.update({ where: { id }, data: { status: "cancelled" } });
  return { id, status: "cancelled" };
}
export async function sweep(now = new Date()) {
  const old = await prisma.uploadSession.findMany({
    where: { status: "open", createdAt: { lt: new Date(now.getTime() - 86_400_000) } },
    take: 200,
  });
  for (const s of old) {
    fs.rmSync(dir(s.id), { recursive: true, force: true });
    await prisma.uploadSession.update({ where: { id: s.id }, data: { status: "expired" } });
  }
  return { expired: old.length };
}
