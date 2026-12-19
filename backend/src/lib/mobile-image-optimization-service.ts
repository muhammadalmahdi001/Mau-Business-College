// A43 MOB021 — image optimisation for mobile: plans responsive WebP variants from the original's size, the phone's pixel ratio and data-saver mode, produces srcset markup and estimated savings, and generates the files with sharp when it is installed.
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "./prisma.js";
import { imageVariants, estimateSavings } from "./a43-mob-rules.js";
import { uploadRoot } from "./media-storage.js";
import { fail, type Actor } from "./a43-kit.js";
export function plan(i: {
  width: number;
  height: number;
  bytes: number;
  dpr?: number;
  saveData?: boolean;
  effective?: string;
}) {
  if (i.width < 1 || i.height < 1) fail(400, "Give the image size.");
  const v = imageVariants(i.width, i.height, i);
  return { ...v, savings: estimateSavings(i.bytes, v.pick.width, i.width) };
}
export async function forAsset(
  actor: Actor,
  assetId: string,
  conn: { dpr?: number; saveData?: boolean; effective?: string } = {},
  dims?: { width: number; height: number },
) {
  const a = await prisma.mediaAsset.findUnique({ where: { id: assetId } });
  if (!a || a.kind !== "image") return fail(404, "Image not found.");
  const d = dims ?? { width: 1600, height: 1200 };
  return {
    assetId,
    ...plan({ ...d, bytes: a.sizeBytes, ...conn }),
    url: `/api/media/${assetId}/url`,
  };
}
export async function generate(actor: Actor, assetId: string, width: number) {
  const a = await prisma.mediaAsset.findUnique({ where: { id: assetId } });
  if (!a || a.kind !== "image") return fail(404, "Image not found.");
  if (a.ownerUserId !== actor.id && actor.role === "STUDENT") fail(403, "Not yours.");
  let sharp:
    | ((i: string) => {
        resize: (o: unknown) => { webp: (o: unknown) => { toBuffer: () => Promise<Buffer> } };
      })
    | null = null;
  try {
    const name = "sharp";
    sharp = (await import(name)).default;
  } catch {
    sharp = null;
  }
  if (!sharp)
    return {
      generated: false,
      reason: "The image library (sharp) is not installed on this server.",
    };
  const src = path.join(uploadRoot(), a.storageKey);
  const out = `${a.storageKey}.w${width}.webp`;
  const buf = await sharp(src)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 72 })
    .toBuffer();
  await fs.mkdir(path.dirname(path.join(uploadRoot(), out)), { recursive: true });
  await fs.writeFile(path.join(uploadRoot(), out), buf);
  return {
    generated: true,
    key: out,
    bytes: buf.length,
    savedPercent: Math.round((1 - buf.length / a.sizeBytes) * 100),
  };
}
