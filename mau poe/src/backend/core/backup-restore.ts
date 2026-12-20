import { gunzipSync } from "node:zlib";
import { openBytes } from "./crypto";
import { canonicalJson, sha256Hex } from "./hash";
import { PoeError } from "./service";
import type { Store } from "../runtime/types";

export interface BackupLine {
  c: string;
  id: string;
  v: number;
  d: unknown;
}
export interface ParsedBackup {
  manifest: {
    format: string;
    createdAt: string;
    collections: Record<string, { docs: number; sha256: string }>;
    totalDocs: number;
    payloadSha256: string;
  };
  lines: BackupLine[];
  problems: string[];
}
const COUNTERS = "__counters";
/** Collections the runtime writes by itself at every start (default schedules, automation rules, delivery cursors). They do not count as data when checking that a restore target is empty. */
export const BOOT_COLLECTIONS = ["sched.entries", "auto.rules", "bus.cursors"];
/** Ids whose content differs between two store exports (ignoring versions and boot-managed collections). */
export function diffExports(
  a: Record<string, Record<string, { doc: unknown }>>,
  b: Record<string, Record<string, { doc: unknown }>>,
  ignore: string[] = BOOT_COLLECTIONS,
): string[] {
  const out: string[] = [];
  const cols = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const c of cols) {
    if (ignore.includes(c)) continue;
    const ids = new Set([...Object.keys(a[c] ?? {}), ...Object.keys(b[c] ?? {})]);
    for (const id of ids)
      if (canonicalJson(a[c]?.[id]?.doc ?? null) !== canonicalJson(b[c]?.[id]?.doc ?? null))
        out.push(`${c}/${id}`);
  }
  return out;
}

/** Opens and checks a backup file written by POE-AUTO-009: authenticated decryption, payload hash, per-collection counts and hashes. A backup with any problem is never restored. */
export function readBackup(raw: Uint8Array, key: Uint8Array): ParsedBackup {
  const b = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = b.readUInt32BE(0);
  const header = b.subarray(4, 4 + n);
  const manifest = JSON.parse(header.toString()) as ParsedBackup["manifest"];
  const problems: string[] = [];
  let payload: Buffer;
  try {
    payload = gunzipSync(openBytes(key, new Uint8Array(b.subarray(4 + n)), new Uint8Array(header)));
  } catch {
    throw new PoeError(
      "BACKUP_UNREADABLE",
      "cannot decrypt the backup: wrong key or the file was altered",
      422,
    );
  }
  if (sha256Hex(new Uint8Array(payload)) !== manifest.payloadSha256)
    problems.push("payload hash does not match the manifest");
  const lines: BackupLine[] = [];
  const per: Record<string, string[]> = {};
  for (const l of payload.toString("utf8").split("\n").filter(Boolean)) {
    const o = JSON.parse(l) as BackupLine;
    lines.push(o);
    (per[o.c] ??= []).push(l);
  }
  for (const [c, v] of Object.entries(manifest.collections)) {
    if ((per[c]?.length ?? 0) !== v.docs)
      problems.push(`${c}: ${per[c]?.length ?? 0} documents, manifest says ${v.docs}`);
    else if (sha256Hex((per[c] ?? []).join("\n")) !== v.sha256)
      problems.push(`${c}: collection hash differs`);
  }
  return { manifest, lines, problems };
}

/**
 * Restores a verified backup into an EMPTY store (refuses otherwise, so a restore can never silently merge into or overwrite live data).
 * Everything goes in one transaction: it all lands or none of it does. Id counters are raised to the saved values.
 */
export function restoreInto(
  store: Store,
  backup: ParsedBackup,
): { documents: number; collections: number; counters: number } {
  if (backup.problems.length)
    throw new PoeError(
      "BACKUP_INVALID",
      `backup failed verification: ${backup.problems.slice(0, 3).join("; ")}`,
      422,
    );
  if (store.collections().some((c) => !BOOT_COLLECTIONS.includes(c)))
    throw new PoeError(
      "RESTORE_TARGET_NOT_EMPTY",
      "restore only into an empty data directory; found existing records",
      409,
    );
  let docs = 0;
  const cols = new Set<string>();
  let counters: Record<string, number> = {};
  store.transaction((tx) => {
    for (const l of backup.lines) {
      if (l.c === COUNTERS) {
        counters = l.d as Record<string, number>;
        continue;
      }
      tx.put(l.c, l.id, l.d);
      cols.add(l.c);
      docs++;
    }
  });
  for (const [n, v] of Object.entries(counters)) store.raiseSeq(n, v);
  return { documents: docs, collections: cols.size, counters: Object.keys(counters).length };
}
