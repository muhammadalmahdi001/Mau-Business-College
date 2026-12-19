// A15 (SEC023) — pure: strips secrets from audit metadata before it is stored. A45 TST021: now recursive (nested objects and arrays used to slip through) and also catches api_key, authorization, cookie, otp and pin keys.
const SECRET_KEY =
  /password|passwd|secret|token|api[-_]?key|rawkey|hash|authorization|cookie|otp|^pin$|private[-_]?key/i;
const MAX_DEPTH = 6;
function clean(v: unknown, depth: number): unknown {
  if (typeof v === "string") return v.length > 500 ? `${v.slice(0, 500)}…` : v;
  if (depth >= MAX_DEPTH) return typeof v === "object" && v !== null ? "[too deep]" : v;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => clean(x, depth + 1));
  if (v && typeof v === "object" && !(v instanceof Date))
    return scrubObject(v as Record<string, unknown>, depth + 1);
  return v;
}
function scrubObject(meta: Record<string, unknown>, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SECRET_KEY.test(k)) continue;
    out[k] = clean(v, depth);
  }
  return out;
}
/** Drops anything that looks like a secret before it reaches the audit table. */
export function scrubMetadata(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  return scrubObject(meta, 0);
}
