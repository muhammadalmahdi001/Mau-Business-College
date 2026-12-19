// A38 FIL029 — image optimisation. Queues an optimisation job for an uploaded PNG/JPEG/WebP; the worker (registered with the job queue) shrinks it to at most 1600 px on the long side and writes a WebP
// copy beside the original (the original is never changed). Needs the `sharp` package, which this server does not have installed unless added: without it the job fails with a clear reason. Black.
import fs from "node:fs";
import { enqueue, registerRunner } from "./media-job-queue-service.js";
import { resolveStoragePath } from "./media-storage.js";
import { fitWithin } from "./a38-lib-rules.js";
import { prisma } from "./prisma.js";
export const queue = (actor: { id: string; role: string }, assetId: string, maxSide = 1600) =>
  enqueue(actor, assetId, "image_optimize", {
    maxSide: Math.min(4000, Math.max(200, Math.round(maxSide))),
  });
registerRunner("image_optimize", async (job, asset) => {
  const mod = "sharp";
  let sharp: (p: string) => {
    metadata(): Promise<{ width?: number; height?: number }>;
    resize(o: object): {
      webp(o: object): {
        toFile(p: string): Promise<{ size: number; width: number; height: number }>;
      };
    };
  };
  try {
    sharp = ((await import(/* webpackIgnore: true */ mod)) as { default: typeof sharp }).default;
  } catch {
    throw new Error("Image optimisation needs the 'sharp' package; install it on the server.");
  }
  const src = resolveStoragePath(asset.storageKey);
  if (!src || !fs.existsSync(src)) throw new Error("The original file is not on this server.");
  const meta = await sharp(src).metadata(),
    max = Number(job.params.maxSide ?? 1600),
    fit = fitWithin(meta.width ?? max, meta.height ?? max, max),
    out = `${src}.opt.webp`;
  const info = await sharp(src)
    .resize({ width: fit.width, height: fit.height, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(out);
  await prisma.fileMeta.updateMany({ where: { assetId: job.assetId }, data: {} }).catch(() => null);
  return {
    variant: `${asset.storageKey}.opt.webp`,
    bytes: info.size,
    width: info.width,
    height: info.height,
  };
});
