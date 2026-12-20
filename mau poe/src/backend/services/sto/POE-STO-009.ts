import { inflateRawSync } from "node:zlib";
import { defineService, needRt, notFound } from "../../core/service";
import { verifyManifestSignature, merkleRoot, type Manifest } from "../../core/manifest";
import { sha256Hex } from "../../core/hash";
/** Reads an exported ZIP package straight from storage (central directory, then each entry), checks that MANIFEST.json exists, that every listed file is present with the stated size and SHA-256, that no unlisted file slipped in, that the Merkle root matches and the HMAC signature is valid. This is what a recipient's verifier does. */
function readZip(buf: Uint8Array): Array<{ name: string; data: Buffer }> {
  const b = Buffer.from(buf);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a ZIP file");
  const n = b.readUInt16LE(e + 10);
  let p = b.readUInt32LE(e + 16);
  const out: Array<{ name: string; data: Buffer }> = [];
  for (let k = 0; k < n; k++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error("corrupt central directory");
    const method = b.readUInt16LE(p + 10);
    const csz = b.readUInt32LE(p + 20);
    const nl = b.readUInt16LE(p + 28);
    const el = b.readUInt16LE(p + 30);
    const cl = b.readUInt16LE(p + 32);
    const off = b.readUInt32LE(p + 42);
    const name = b.toString("utf8", p + 46, p + 46 + nl);
    const lnl = b.readUInt16LE(off + 26);
    const lel = b.readUInt16LE(off + 28);
    const start = off + 30 + lnl + lel;
    const raw = b.subarray(start, start + csz);
    out.push({ name, data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nl + el + cl;
  }
  return out;
}
export default defineService<
  { blobKey?: string; bytes?: Uint8Array },
  {
    valid: boolean;
    problems: string[];
    files: number;
    unlisted: string[];
    missing: string[];
    hashMismatches: string[];
    merkleOk: boolean;
    signatureOk: boolean;
  }
>(
  {
    code: "POE-STO-009",
    name: "Include a manifest in exported packages",
    roles: [
      "registrar",
      "external_verifier",
      "internal_verifier",
      "qa_officer",
      "system_admin",
      "institution_admin",
      "student",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    let bytes = i.bytes;
    if (!bytes) {
      if (!i.blobKey) throw notFound("give a blob key or bytes");
      bytes = await rt.blobs.readAll(i.blobKey, 1024 ** 3);
    }
    const problems: string[] = [];
    let entries: ReturnType<typeof readZip>;
    try {
      entries = readZip(bytes);
    } catch (e: any) {
      return {
        valid: false,
        problems: [e.message],
        files: 0,
        unlisted: [],
        missing: [],
        hashMismatches: [],
        merkleOk: false,
        signatureOk: false,
      };
    }
    const mf = entries.find((e) => e.name === "MANIFEST.json");
    if (!mf)
      return {
        valid: false,
        problems: ["MANIFEST.json is missing"],
        files: entries.length,
        unlisted: [],
        missing: [],
        hashMismatches: [],
        merkleOk: false,
        signatureOk: false,
      };
    const m = JSON.parse(mf.data.toString("utf8")) as Manifest;
    const by = new Map(entries.map((e) => [e.name, e.data]));
    const missing: string[] = [];
    const bad: string[] = [];
    for (const e of m.entries) {
      const d = by.get(e.path);
      if (!d) {
        missing.push(e.path);
        continue;
      }
      if (d.length !== e.sizeBytes || sha256Hex(new Uint8Array(d)) !== e.sha256) bad.push(e.path);
    }
    const listed = new Set(m.entries.map((e) => e.path));
    const unlisted = entries
      .map((e) => e.name)
      .filter((n) => n !== "MANIFEST.json" && !listed.has(n));
    const merkleOk = merkleRoot(m.entries.map((e) => e.sha256)) === m.merkleRoot;
    const sigOk = verifyManifestSignature(
      m,
      Buffer.from(rt.keys.derive("export-manifest")).toString("hex"),
    );
    if (missing.length) problems.push(`${missing.length} listed file(s) missing`);
    if (bad.length) problems.push(`${bad.length} file(s) do not match their hash`);
    if (unlisted.length) problems.push(`${unlisted.length} file(s) are not in the manifest`);
    if (!merkleOk) problems.push("Merkle root does not match");
    if (!sigOk) problems.push("signature does not verify with this system's key");
    return {
      valid: !problems.length,
      problems,
      files: m.entries.length,
      unlisted,
      missing,
      hashMismatches: bad,
      merkleOk,
      signatureOk: sigOk,
    };
  },
);
