#!/usr/bin/env node
// Compares vbl/ and vtl/ with the SHA-256 manifests of the two ORIGINAL archives. Reports missing, modified and extra files.
// Exit code 0 only if every original file is present and byte-identical. Writes documentation/feature-inventory/PRESERVATION_CHECK.json
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  INV = join(ROOT, "documentation", "feature-inventory");
const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const out = { checked_at: new Date().toISOString(), subsystems: {} };
let bad = 0;
for (const [name, mf] of [
  ["vbl", "SHA256_MANIFEST_VBL_ORIGINAL.txt"],
  ["vtl", "SHA256_MANIFEST_VTL_ORIGINAL.txt"],
]) {
  const want = new Map(
    readFileSync(join(INV, mf), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const m = /^([a-f0-9]{64})\s+\.\/(.*)$/.exec(l);
        return [m[2], m[1]];
      }),
  );
  const have = new Set(
    walk(join(ROOT, name)).map((f) => relative(join(ROOT, name), f).split("\\").join("/")),
  );
  const missing = [],
    modified = [],
    extra = [];
  for (const [p, h] of want) {
    if (!have.has(p)) missing.push(p);
    else if (sha(join(ROOT, name, p)) !== h) modified.push(p);
  }
  for (const p of have) if (!want.has(p)) extra.push(p);
  out.subsystems[name] = {
    original_files: want.size,
    present_files: have.size,
    byte_identical: want.size - missing.length - modified.length,
    missing,
    modified,
    extra,
  };
  bad += missing.length + modified.length;
}
out.result = bad === 0 ? "every original file present and byte-identical" : "MISMATCH";
writeFileSync(join(INV, "PRESERVATION_CHECK.json"), JSON.stringify(out, null, 2) + "\n");
for (const [n, s] of Object.entries(out.subsystems))
  console.log(
    `${n.toUpperCase()}: original ${s.original_files}, identical ${s.byte_identical}, missing ${s.missing.length}, modified ${s.modified.length}, extra ${s.extra.length}`,
  );
console.log(out.result);
process.exit(bad ? 1 : 0);
