import { createHash, createHmac, timingSafeEqual } from "node:crypto";
export const sha256Hex = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
export const hmacHex = (key: string, data: string) =>
  createHmac("sha256", key).update(data).digest("hex");
export const safeEqualHex = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v))
    return "[" + v.map((x) => (x === undefined ? "null" : canonicalJson(x))).join(",") + "]"; // JSON semantics: undefined in arrays is null
  const o = v as Record<string, unknown>;
  return (
    "{" +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k]))
      .join(",") +
    "}"
  );
}
