import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  writeFileSync,
  accessSync,
  constants,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { RemoteObjects } from "./b2";

/**
 * `check-storage`: proves, with real requests, that the storage configuration works before anyone relies on it.
 * It writes a small random object, reads it back and compares the bytes, checks the size the bucket reports, lists it, deletes it
 * and confirms it is gone. With `deep` it also uploads a larger object so the multipart path (video-sized files) is exercised.
 * Everything it creates is under the key "healthcheck/" and is removed again. Run it as: node dist-server/main.mjs check-storage
 */
export async function checkStorage(
  remote: RemoteObjects | undefined,
  opts: { dataDir?: string; deep?: boolean; sizeBytes?: number; minFreePct?: number } = {},
): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const pass = (m: string) => lines.push(`  ok    ${m}`);
  const fail = (m: string) => {
    ok = false;
    lines.push(`  FAIL  ${m}`);
  };
  if (opts.dataDir) {
    try {
      mkdirSync(opts.dataDir, { recursive: true });
      accessSync(opts.dataDir, constants.W_OK);
      pass(`data directory ${opts.dataDir} is writable`);
      const min = opts.minFreePct ?? 10;
      const fs = statfsSync(opts.dataDir);
      const freeGb = (fs.bavail * fs.bsize) / 1024 ** 3;
      const pct = (fs.bavail / fs.blocks) * 100;
      (pct < min ? fail : pass)(
        `${freeGb.toFixed(1)} GB free on the data volume (${pct.toFixed(0)}%)${pct < min ? ` - below ${min}%: add space before going live` : ""}`,
      );
    } catch (e: any) {
      fail(`data directory ${opts.dataDir} is not usable: ${e.message}`);
    }
  }
  if (!remote) {
    lines.push(
      '  skip  remote storage is not configured (POE_STORAGE is "local"); evidence is kept on this server\'s disk only',
    );
    return { ok, lines };
  }
  const dir = join(tmpdir(), `poe-storage-check-${randomBytes(4).toString("hex")}`);
  mkdirSync(dir, { recursive: true });
  const key = `healthcheck/${Date.now()}-${randomBytes(4).toString("hex")}.bin`;
  const body = randomBytes(opts.sizeBytes ?? 300_000);
  const src = join(dir, "up.bin");
  const dst = join(dir, "down.bin");
  writeFileSync(src, body);
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const keys: string[] = [];
  try {
    try {
      const p = await remote.ping();
      pass(`${remote.kind}: bucket reachable, keys accepted (${p.latencyMs} ms)`);
    } catch (e: any) {
      fail(`cannot reach the bucket: ${e.message}`);
      return { ok, lines };
    }
    try {
      keys.push(key);
      const r = await remote.putFile(key, src);
      const h = await remote.head(key);
      h && h.size === r.size && r.size === body.length
        ? pass(`uploaded ${body.length} bytes; the bucket reports the same size`)
        : fail(`size after upload is ${h?.size ?? "missing"}, expected ${body.length}`);
    } catch (e: any) {
      fail(
        `upload failed (does the application key have write access to this bucket?): ${e.message}`,
      );
    }
    try {
      await remote.getToFile(key, dst);
      sha(readFileSync(dst)) === sha(body)
        ? pass("downloaded the object back; the bytes are identical")
        : fail("the downloaded bytes differ from what was uploaded");
    } catch (e: any) {
      fail(`download failed (does the key have read access?): ${e.message}`);
    }
    try {
      const l = await remote.list("healthcheck/");
      l.some((x) => x.key === key)
        ? pass("the object appears in the bucket listing")
        : fail("the object is missing from the bucket listing (does the key allow listing?)");
    } catch (e: any) {
      fail(`listing failed: ${e.message}`);
    }
    if (opts.deep) {
      const big = `healthcheck/big-${randomBytes(4).toString("hex")}.bin`;
      keys.push(big);
      const bigBody = randomBytes(11 * 1024 * 1024);
      writeFileSync(src, bigBody);
      try {
        await remote.putFile(big, src);
        await remote.getToFile(big, dst);
        sha(readFileSync(dst)) === sha(bigBody)
          ? pass("an 11 MiB object round-tripped (multipart path)")
          : fail("the 11 MiB object came back different");
      } catch (e: any) {
        fail(`large upload failed: ${e.message}`);
      }
    }
    for (const k of keys) {
      try {
        await remote.delete(k);
        (await remote.head(k)) === null
          ? pass(`deleted ${k.split("/")[1].slice(0, 12)}... and confirmed it is gone`)
          : fail(`${k} still exists after delete (does the key allow deleting?)`);
      } catch (e: any) {
        fail(`delete failed (does the key allow deleting?): ${e.message}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  lines.push(ok ? "storage check passed" : "storage check FAILED");
  return { ok, lines };
}
