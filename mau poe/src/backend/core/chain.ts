import { canonicalJson, sha256Hex } from "./hash";

/** Append-only hash chain used by the Batch 4 history services (decision, verification, quality, audit). */
export interface ChainLink<P = unknown> {
  seq: number;
  at: string;
  prevHash: string;
  hash: string;
  payload: P;
}
export const GENESIS = "0".repeat(64);

export function linkHash(seq: number, at: string, prevHash: string, payload: unknown): string {
  return sha256Hex(`${seq}|${at}|${prevHash}|${canonicalJson(payload)}`);
}

export function appendLink<P>(chain: Array<ChainLink<P>>, payload: P, at: string): ChainLink<P> {
  const last = chain[chain.length - 1];
  const seq = last ? last.seq + 1 : 1;
  const prevHash = last ? last.hash : GENESIS;
  return { seq, at, prevHash, hash: linkHash(seq, at, prevHash, payload), payload };
}

export interface ChainVerdict {
  valid: boolean;
  brokenAtSeq: number | null;
  reason: string | null;
}

export function verifyChain<P>(chain: Array<ChainLink<P>>): ChainVerdict {
  let prev = GENESIS;
  let prevAt = -Infinity;
  for (let i = 0; i < chain.length; i++) {
    const l = chain[i];
    if (l.seq !== i + 1)
      return { valid: false, brokenAtSeq: l.seq, reason: "sequence gap or reorder" };
    if (l.prevHash !== prev)
      return { valid: false, brokenAtSeq: l.seq, reason: "previous-hash mismatch" };
    if (l.hash !== linkHash(l.seq, l.at, l.prevHash, l.payload))
      return { valid: false, brokenAtSeq: l.seq, reason: "content altered" };
    const t = Date.parse(l.at);
    if (isNaN(t) || t < prevAt)
      return { valid: false, brokenAtSeq: l.seq, reason: "timestamp out of order" };
    prevAt = t;
    prev = l.hash;
  }
  return { valid: true, brokenAtSeq: null, reason: null };
}
