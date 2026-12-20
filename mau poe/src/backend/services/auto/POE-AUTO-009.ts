import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { openBytes, sealBytes } from "../../core/crypto";
import { canonicalJson, sha256Hex } from "../../core/hash";
import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { C } from "../../runtime/collections";

/** Collections that are rebuildable or transient and therefore not worth backing up. */
const EXCLUDE = new Set([
  "queue.jobs",
  "queue.keys",
  "identity.sessions",
  "health.history",
  "notify.sent",
]);
/** Pseudo-collection that carries the id counters inside a backup. */
export const COUNTERS = "__counters";
export interface Retention {
  daily: number;
  weekly: number;
  monthly: number;
}
export interface BackupFile {
  name: string;
  at: string;
}

/** Grandfather-father-son rotation: keep the newest `daily` days, the newest Sunday of each of the last `weekly` weeks, and the newest of each of the last `monthly` months. Returns names to DELETE. Pure. */
export function rotation(
  files: BackupFile[],
  keep: Retention,
): { keep: string[]; remove: string[] } {
  const sorted = [...files].sort((a, b) => b.at.localeCompare(a.at));
  const kept = new Set<string>();
  const dayKeys = new Set<string>(),
    weekKeys = new Set<string>(),
    monthKeys = new Set<string>();
  const weekKey = (iso: string) => {
    const d = new Date(iso);
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const sunday = new Date(t - d.getUTCDay() * 86400000);
    return sunday.toISOString().slice(0, 10);
  };
  for (const f of sorted) {
    const d = f.at.slice(0, 10),
      w = weekKey(f.at),
      m = f.at.slice(0, 7);
    if (!dayKeys.has(d) && dayKeys.size < keep.daily) {
      dayKeys.add(d);
      kept.add(f.name);
    }
    if (!weekKeys.has(w) && weekKeys.size < keep.weekly) {
      weekKeys.add(w);
      kept.add(f.name);
    }
    if (!monthKeys.has(m) && monthKeys.size < keep.monthly) {
      monthKeys.add(m);
      kept.add(f.name);
    }
  }
  return {
    keep: sorted.filter((f) => kept.has(f.name)).map((f) => f.name),
    remove: sorted.filter((f) => !kept.has(f.name)).map((f) => f.name),
  };
}

export interface Manifest {
  format: "poe-backup-1";
  createdAt: string;
  collections: Record<string, { docs: number; sha256: string }>;
  totalDocs: number;
  payloadSha256: string;
  encrypted: true;
}

/** Builds the backup payload deterministically (sorted keys) so the same data always has the same hash. */
export function buildPayload(
  all: Record<string, Record<string, { version: number; doc: unknown }>>,
): {
  bytes: Uint8Array;
  manifest: Omit<Manifest, "createdAt" | "payloadSha256" | "encrypted" | "format">;
} {
  const cols: Manifest["collections"] = {};
  const lines: string[] = [];
  let total = 0;
  for (const c of Object.keys(all)
    .filter((x) => !EXCLUDE.has(x))
    .sort()) {
    const ids = Object.keys(all[c]).sort();
    const part: string[] = [];
    for (const id of ids)
      part.push(canonicalJson({ c, id, v: all[c][id].version, d: all[c][id].doc }));
    cols[c] = { docs: ids.length, sha256: sha256Hex(part.join("\n")) };
    lines.push(...part);
    total += ids.length;
  }
  return {
    bytes: new Uint8Array(Buffer.from(lines.join("\n"), "utf8")),
    manifest: { collections: cols, totalDocs: total },
  };
}

/**
 * Nightly metadata backup: serialise the store, compress, ENCRYPT (AES-256-GCM, purpose-bound key), write atomically, then
 * read it back, decrypt, decompress and re-hash to prove the copy is restorable before older copies are rotated away.
 * Evidence files are content-addressed and encrypted already; they are backed up by copying the blobs directory (see STO-017 notes).
 */
export default defineService<
  { keep?: Retention; verify?: boolean },
  { file: string; manifest: Manifest; bytes: number; verified: boolean; removed: string[] }
>(
  {
    code: "POE-AUTO-009",
    name: "Run, verify and rotate encrypted metadata backups",
    roles: ["system_admin", "institution_admin"],
  },
  ({ keep = { daily: 7, weekly: 4, monthly: 6 }, verify = true }, ctx) => {
    const rt = needRt(ctx);
    const dir = rt.config.dataDir;
    if (!dir)
      throw new PoeError(
        "NO_DATA_DIR",
        "backups need a data directory; this runtime is in-memory",
        409,
      );
    ensure(
      keep.daily >= 1 && keep.weekly >= 0 && keep.monthly >= 0,
      "retention counts must be non-negative and daily >= 1",
    );
    const bdir = join(dir, "backups");
    mkdirSync(bdir, { recursive: true });
    const at = ctx.now().toISOString();
    const { bytes, manifest: m } = buildPayload({
      ...rt.store.export(),
      [COUNTERS]: { all: { version: 1, doc: rt.store.counters() } },
    }); // counters travel with the data so a restored store never reissues an id
    const manifest: Manifest = {
      format: "poe-backup-1",
      createdAt: at,
      ...m,
      payloadSha256: sha256Hex(bytes),
      encrypted: true,
    };
    const key = rt.keys.derive("backup");
    const header = Buffer.from(JSON.stringify(manifest));
    const hl = Buffer.alloc(4);
    hl.writeUInt32BE(header.length);
    const sealed = sealBytes(key, new Uint8Array(gzipSync(bytes)), header);
    const name = `poe-${at.replace(/[:.]/g, "-")}.bak`;
    const final = join(bdir, name);
    const tmp = final + ".tmp";
    writeFileSync(tmp, Buffer.concat([hl, header, sealed]));
    renameSync(tmp, final);
    let verified = false;
    if (verify) {
      const raw = readFileSync(final);
      const n = raw.readUInt32BE(0);
      const hdr = raw.subarray(4, 4 + n);
      const back = gunzipSync(openBytes(key, new Uint8Array(raw.subarray(4 + n)), hdr));
      verified = sha256Hex(new Uint8Array(back)) === manifest.payloadSha256;
      if (!verified) {
        unlinkSync(final);
        throw new PoeError(
          "BACKUP_VERIFY_FAILED",
          "backup could not be read back correctly; it was discarded and older backups were kept",
          500,
        );
      }
    }
    const files: BackupFile[] = readdirSync(bdir)
      .filter((f) => f.endsWith(".bak"))
      .map((f) => ({
        name: f,
        at: f
          .slice(4, -4)
          .replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3}Z)$/, "$1:$2:$3.$4"),
      }));
    const { remove } = rotation(files, keep);
    for (const r of remove) unlinkSync(join(bdir, r));
    rt.store.put(C.backups, name, {
      name,
      at,
      ok: true,
      verifiedAt: verified ? at : undefined,
      bytes: sealed.length,
      docs: manifest.totalDocs,
      payloadSha256: manifest.payloadSha256,
      verified,
    });
    rt.bus.publish("backup.completed", { name, docs: manifest.totalDocs, verified });
    return { file: name, manifest, bytes: sealed.length, verified, removed: remove };
  },
);
