#!/usr/bin/env node
// @ts-check
// INT-171 (PRD-OPS-04): backup and restore of the THREE stores taken together: the gateway SQLite database, the VBL database and the VTL
// data directory. Every part is a consistent snapshot of that store (SQLite: VACUUM INTO, which is safe against a running writer; VTL: a
// file copy repeated until nothing changed while it ran). One manifest records the SHA-256 of every file, the time window in which all
// three were taken, and the audit-chain state of the gateway snapshot; it can be HMAC-signed (MAU_BACKUP_KEY).
//   node tools/ops/backup.mjs backup  --out DIR      (env: MAU_INTEGRATION_DB, VBL_DB, MAU_VTL_DATA)
//   node tools/ops/backup.mjs verify  --from DIR
//   node tools/ops/backup.mjs restore --from DIR --to DIR [--force]
// Honest limit: the three snapshots are separate instants inside the reported window. Exact cross-store atomicity needs the labs'
// write path paused for that window (the manifest reports how long it was); the restore drill proves each part and the chain are intact.
import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  statSync,
  rmSync,
} from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash, createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";

const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const walk = (d, base = d) =>
  readdirSync(d, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name), base) : [relative(base, join(d, e.name))],
    )
    .sort();
const isSqlite = (f) => {
  try {
    return readFileSync(f).subarray(0, 15).toString() === "SQLite format 3";
  } catch {
    return false;
  }
};
const fileEntry = (dir, rel) => ({
  path: rel.split("\\").join("/"),
  bytes: statSync(join(dir, rel)).size,
  sha256: sha(join(dir, rel)),
});
function snapshotSqlite(src, dst) {
  mkdirSync(dirname(dst), { recursive: true });
  const db = new DatabaseSync(src);
  try {
    db.exec("PRAGMA busy_timeout=10000");
    db.exec(`VACUUM INTO '${dst.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
}
const signature = (m, key) =>
  createHmac("sha256", key)
    .update(JSON.stringify({ ...m, signature: undefined }))
    .digest("hex");
const treeSig = (d) =>
  walk(d)
    .map((r) => `${r}:${statSync(join(d, r)).size}:${statSync(join(d, r)).mtimeMs}`)
    .join("|");
function copyTree(src, dst) {
  for (const r of walk(src)) {
    mkdirSync(dirname(join(dst, r)), { recursive: true });
    copyFileSync(join(src, r), join(dst, r));
  }
}
// Opening a database with Store runs the schema (and WAL), which would modify the file being checked; so the chain is verified on a scratch copy.
export function chainState(dbFile) {
  const dir = mkdtempSync(join(tmpdir(), "chain-")),
    copy = join(dir, "c.db");
  copyFileSync(dbFile, copy);
  try {
    const s = new Store(copy),
      a = new Audit(s);
    try {
      const v = a.verify();
      return {
        ok: v.ok,
        entries: s.get("SELECT COUNT(*) n FROM audit_log").n,
        head: s.get("SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1")?.hash ?? null,
      };
    } finally {
      s.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function integrity(f) {
  const d = new DatabaseSync(f, { readOnly: true });
  try {
    return d.prepare("PRAGMA integrity_check").get().integrity_check === "ok";
  } finally {
    d.close();
  }
}

export function backup({ out, integrationDb, vblDb, vtlData, key = "", now = new Date() }) {
  if (existsSync(out) && readdirSync(out).length)
    throw new Error(`backup target ${out} is not empty`);
  mkdirSync(out, { recursive: true });
  const parts = [],
    start = Date.now();
  if (integrationDb && existsSync(integrationDb)) {
    snapshotSqlite(integrationDb, join(out, "integration", "integration.db"));
    parts.push({
      name: "integration",
      kind: "sqlite",
      files: [fileEntry(out, "integration/integration.db")],
    });
  } else throw new Error("integration database not found");
  if (vblDb && existsSync(vblDb) && isSqlite(vblDb)) {
    snapshotSqlite(vblDb, join(out, "vbl", "vbl.db"));
    parts.push({ name: "vbl", kind: "sqlite", files: [fileEntry(out, "vbl/vbl.db")] });
  } else if (vblDb && existsSync(`${vblDb}.sealed`)) {
    mkdirSync(join(out, "vbl"), { recursive: true });
    copyFileSync(`${vblDb}.sealed`, join(out, "vbl", "vbl.db.sealed"));
    parts.push({
      name: "vbl",
      kind: "sealed",
      files: [fileEntry(out, "vbl/vbl.db.sealed")],
      note: "sealed (encrypted) VBL database copied as is; it is rewritten atomically by VBL, and needs VBL_DATA_KEY to open",
    });
  } else
    parts.push({
      name: "vbl",
      kind: "absent",
      files: [],
      note: "no VBL database file (in-memory/demo mode)",
    });
  let retries = 0;
  if (vtlData && existsSync(vtlData)) {
    let before;
    for (; retries < 4; retries++) {
      before = treeSig(vtlData);
      rmSync(join(out, "vtl"), { recursive: true, force: true });
      copyTree(vtlData, join(out, "vtl"));
      if (treeSig(vtlData) === before) break;
    }
    if (retries >= 4)
      throw new Error("VTL data kept changing during the copy; try again when it is quieter");
    parts.push({
      name: "vtl",
      kind: "tree",
      files: walk(join(out, "vtl")).map((r) => fileEntry(out, `vtl/${r}`)),
    });
  } else parts.push({ name: "vtl", kind: "absent", files: [], note: "no VTL data directory" });
  const m = {
    format: "mau-backup/1",
    created_at: now.toISOString(),
    window_ms: Date.now() - start,
    vtl_copy_retries: retries,
    parts,
    integrity: chainState(join(out, "integration", "integration.db")),
  };
  if (key) m.signature = signature(m, key);
  writeFileSync(join(out, "manifest.json"), JSON.stringify(m, null, 2));
  return m;
}

export function verifyBackup(dir, { key = "" } = {}) {
  const problems = [],
    mf = join(dir, "manifest.json");
  if (!existsSync(mf)) return { ok: false, problems: ["manifest.json is missing"] };
  const m = JSON.parse(readFileSync(mf, "utf8"));
  if (m.format !== "mau-backup/1") problems.push("unknown backup format");
  if (m.signature || key) {
    if (!m.signature) problems.push("the backup is not signed");
    else if (!key) problems.push("the backup is signed; MAU_BACKUP_KEY is needed to verify it");
    else if (signature(m, key) !== m.signature)
      problems.push(
        "manifest signature does not match: the manifest was altered or the key is wrong",
      );
  }
  const listed = new Set(["manifest.json"]);
  for (const p of m.parts)
    for (const f of p.files) {
      listed.add(f.path);
      const full = join(dir, f.path);
      if (!existsSync(full)) {
        problems.push(`${f.path}: missing`);
        continue;
      }
      if (sha(full) !== f.sha256) problems.push(`${f.path}: content differs from the manifest`);
      else if (f.path.endsWith(".db") && p.kind === "sqlite" && !integrity(full))
        problems.push(`${f.path}: SQLite integrity_check failed`);
    }
  for (const r of walk(dir))
    if (!listed.has(r.split("\\").join("/"))) problems.push(`${r}: not in the manifest`);
  const ig = join(dir, "integration", "integration.db");
  if (existsSync(ig)) {
    const c = chainState(ig);
    if (!c.ok) problems.push("the audit chain in the gateway snapshot does not verify");
    else if (m.integrity && (c.head !== m.integrity.head || c.entries !== m.integrity.entries))
      problems.push("audit chain head differs from the manifest");
  }
  for (const p of m.parts)
    if (p.name === "vtl")
      for (const f of p.files)
        if (f.path.endsWith(".json")) {
          try {
            JSON.parse(readFileSync(join(dir, f.path), "utf8"));
          } catch {
            problems.push(`${f.path}: not valid JSON`);
          }
        }
  return { ok: problems.length === 0, problems, manifest: m };
}

export function restore({ from, to, key = "", force = false }) {
  const v = verifyBackup(from, { key });
  if (!v.ok) throw new Error(`refusing to restore a backup that does not verify: ${v.problems[0]}`);
  if (existsSync(to) && readdirSync(to).length && !force)
    throw new Error(`restore target ${to} is not empty (use --force to overwrite)`);
  const map = { integration: "integration", vbl: "vbl", vtl: "vtl" };
  mkdirSync(to, { recursive: true });
  for (const p of v.manifest.parts)
    for (const f of p.files) {
      const dst = join(to, f.path);
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(join(from, f.path), dst);
      if (sha(dst) !== f.sha256) throw new Error(`${f.path}: copy differs after restore`);
    }
  const ig = join(to, map.integration, "integration.db"),
    c = chainState(ig);
  if (!c.ok) throw new Error("restored gateway database: audit chain does not verify");
  for (const p of v.manifest.parts)
    if (p.kind === "sqlite")
      for (const f of p.files)
        if (!integrity(join(to, f.path)))
          throw new Error(`${f.path}: integrity_check failed after restore`);
  return {
    restored_to: resolve(to),
    created_at: v.manifest.created_at,
    audit_entries: c.entries,
    parts: v.manifest.parts.map((p) => `${p.name}:${p.kind}`),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const [cmd, ...rest] = process.argv.slice(2),
    a = Object.fromEntries(
      rest
        .filter((x) => x.startsWith("--"))
        .map((x, i, all) => [
          x.slice(2),
          rest[rest.indexOf(x) + 1]?.startsWith("--") || rest[rest.indexOf(x) + 1] === undefined
            ? true
            : rest[rest.indexOf(x) + 1],
        ]),
    ),
    E = process.env,
    key = E.MAU_BACKUP_KEY || "";
  try {
    if (cmd === "backup")
      console.log(
        JSON.stringify(
          backup({
            out: a.out,
            integrationDb: E.MAU_INTEGRATION_DB || "data/integration/integration.db",
            vblDb: E.VBL_DB || "data/vbl/vbl.db",
            vtlData: E.MAU_VTL_DATA || "data/vtl",
            key,
          }),
          null,
          2,
        ),
      );
    else if (cmd === "verify") {
      const v = verifyBackup(a.from, { key });
      console.log(JSON.stringify({ ok: v.ok, problems: v.problems }, null, 2));
      process.exit(v.ok ? 0 : 1);
    } else if (cmd === "restore")
      console.log(
        JSON.stringify(restore({ from: a.from, to: a.to, key, force: !!a.force }), null, 2),
      );
    else {
      console.error(
        "usage: backup.mjs backup --out DIR | verify --from DIR | restore --from DIR --to DIR [--force]",
      );
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
