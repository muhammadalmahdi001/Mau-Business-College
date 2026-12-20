import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { openBytes } from "../../core/crypto";
import { sha256Hex } from "../../core/hash";
import { defineService, ensure, needRt, PoeError } from "../../core/service";
import type { Manifest } from "../auto/POE-AUTO-009";
/** Backup catalogue and verification: lists backup files with their manifests (read from the authenticated header without decrypting), and `verify` decrypts one, checks the payload hash and every collection hash, and counts documents — proof a backup is restorable without restoring it. */
type In = { op: "list" } | { op: "verify"; name: string };
export default defineService<In, any>(
  {
    code: "POE-STO-017",
    name: "Support backups of portfolio metadata",
    roles: ["system_admin", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const dir = rt.config.dataDir;
    if (!dir) throw new PoeError("NO_DATA_DIR", "no data directory", 409);
    const bdir = join(dir, "backups");
    const read = (name: string) => {
      ensure(/^poe-[\w.-]+\.bak$/.test(name), "invalid backup name");
      const f = join(bdir, name);
      if (!existsSync(f)) throw new PoeError("NOT_FOUND", "backup not found", 404);
      const raw = readFileSync(f);
      const n = raw.readUInt32BE(0);
      return { raw, n, header: raw.subarray(4, 4 + n) };
    };
    if (i.op === "list") {
      if (!existsSync(bdir)) return { backups: [] };
      return {
        backups: readdirSync(bdir)
          .filter((f) => f.endsWith(".bak"))
          .sort()
          .reverse()
          .map((name) => {
            try {
              const { header } = read(name);
              const m = JSON.parse(header.toString()) as Manifest;
              return {
                name,
                createdAt: m.createdAt,
                docs: m.totalDocs,
                collections: Object.keys(m.collections).length,
                bytes: statSync(join(bdir, name)).size,
              };
            } catch {
              return { name, error: "unreadable header" };
            }
          }),
      };
    }
    const { raw, n, header } = read(i.name);
    const m = JSON.parse(header.toString()) as Manifest;
    const problems: string[] = [];
    let payload: Buffer | null = null;
    try {
      payload = gunzipSync(
        openBytes(
          rt.keys.derive("backup"),
          new Uint8Array(raw.subarray(4 + n)),
          new Uint8Array(header),
        ),
      );
    } catch {
      problems.push("cannot decrypt: wrong key or the file was altered");
    }
    let docs = 0;
    if (payload) {
      if (sha256Hex(new Uint8Array(payload)) !== m.payloadSha256)
        problems.push("payload hash does not match the manifest");
      const per: Record<string, string[]> = {};
      for (const line of payload.toString("utf8").split("\n").filter(Boolean)) {
        const o = JSON.parse(line) as { c: string };
        (per[o.c] ??= []).push(line);
        docs++;
      }
      for (const [c, v] of Object.entries(m.collections)) {
        if ((per[c]?.length ?? 0) !== v.docs)
          problems.push(`${c}: has ${per[c]?.length ?? 0} documents, manifest says ${v.docs}`);
        else if (sha256Hex((per[c] ?? []).join("\n")) !== v.sha256)
          problems.push(`${c}: collection hash differs`);
      }
      if (docs !== m.totalDocs)
        problems.push(`total ${docs} documents, manifest says ${m.totalDocs}`);
    }
    return {
      name: i.name,
      restorable: !problems.length,
      problems,
      documents: docs,
      createdAt: m.createdAt,
    };
  },
);
