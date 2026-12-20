import { sha256Hex } from "./hash";

/** Deterministic PRNG so that sampling decisions can be reproduced from a recorded seed (POE-VER-005). */
export function seedFromString(s: string): number {
  return parseInt(sha256Hex(s).slice(0, 8), 16) >>> 0;
}
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const rnd = mulberry32(seedFromString(seed));
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
