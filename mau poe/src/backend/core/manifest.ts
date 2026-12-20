import { canonicalJson, hmacHex, safeEqualHex, sha256Hex } from "./hash";

/** Export-package manifest: ordered entries with sizes and SHA-256, a Merkle root over the entry hashes, and an optional HMAC signature. */
export interface ManifestEntry {
  path: string;
  sizeBytes: number;
  sha256: string;
  kind?: string;
}
export interface Manifest {
  format: "poe-manifest-1";
  createdAt: string;
  subject: string;
  entries: ManifestEntry[];
  merkleRoot: string;
  totalBytes: number;
  signature?: string;
}

export function merkleRoot(hashes: string[]): string {
  if (!hashes.length) return sha256Hex("");
  let level = hashes.map((h) => sha256Hex("leaf:" + h));
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2)
      next.push(sha256Hex("node:" + level[i] + (level[i + 1] ?? level[i])));
    level = next;
  }
  return level[0];
}
/** Inclusion proof for entry `index`: sibling hashes bottom-up with their side. */
export function merkleProof(
  hashes: string[],
  index: number,
): Array<{ sibling: string; side: "left" | "right" }> {
  let level = hashes.map((h) => sha256Hex("leaf:" + h));
  let i = index;
  const proof: Array<{ sibling: string; side: "left" | "right" }> = [];
  while (level.length > 1) {
    const sib = i % 2 === 0 ? (level[i + 1] ?? level[i]) : level[i - 1];
    proof.push({ sibling: sib, side: i % 2 === 0 ? "right" : "left" });
    const next: string[] = [];
    for (let j = 0; j < level.length; j += 2)
      next.push(sha256Hex("node:" + level[j] + (level[j + 1] ?? level[j])));
    level = next;
    i = Math.floor(i / 2);
  }
  return proof;
}
export function verifyProof(
  hash: string,
  proof: Array<{ sibling: string; side: "left" | "right" }>,
  root: string,
): boolean {
  let cur = sha256Hex("leaf:" + hash);
  for (const p of proof)
    cur = sha256Hex("node:" + (p.side === "right" ? cur + p.sibling : p.sibling + cur));
  return cur === root;
}
export function buildManifest(
  subject: string,
  entries: ManifestEntry[],
  createdAt: string,
  signKey?: string,
): Manifest {
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  const m: Manifest = {
    format: "poe-manifest-1",
    createdAt,
    subject,
    entries: sorted,
    merkleRoot: merkleRoot(sorted.map((e) => e.sha256)),
    totalBytes: sorted.reduce((n, e) => n + e.sizeBytes, 0),
  };
  if (signKey) m.signature = hmacHex(signKey, canonicalJson({ ...m, signature: undefined }));
  return m;
}
export function verifyManifestSignature(m: Manifest, signKey: string): boolean {
  return (
    !!m.signature &&
    safeEqualHex(hmacHex(signKey, canonicalJson({ ...m, signature: undefined })), m.signature)
  );
}
