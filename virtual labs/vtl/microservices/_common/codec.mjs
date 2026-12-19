// Generic helpers shared by every VTL microservice: canonical JSON and content hashing, short random ids, and a JSON
// codec that keeps NaN / +-Infinity (plain JSON turns them into null). Moved here from AILAB so NETLAB uses the same code.
import crypto from "node:crypto";

// Deterministic JSON: object keys sorted, typed arrays expanded, non-finite numbers tagged.
export function canonical(value) {
  const norm = (v) => {
    if (v === null || typeof v !== "object") {
      if (typeof v === "number" && !Number.isFinite(v)) return `__num:${v}`;
      return v;
    }
    if (ArrayBuffer.isView(v)) return Array.from(v, norm);
    if (Array.isArray(v)) return v.map(norm);
    const out = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = norm(v[k]);
    return out;
  };
  return JSON.stringify(norm(value));
}

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const hashOf = (value) => sha256(canonical(value));
export const shortId = (bytes = 6) => crypto.randomBytes(bytes).toString("hex");

// JSON replacer / reviver pair that keeps NaN and +-Infinity (plain JSON turns them into null).
export const safeStringify = (v) =>
  JSON.stringify(v, (k, x) =>
    typeof x === "number" && !Number.isFinite(x)
      ? `__num:${x}`
      : x instanceof Float64Array
        ? Array.from(x)
        : x,
  );
export const safeParse = (s) =>
  JSON.parse(s, (k, x) =>
    typeof x === "string" && x.startsWith("__num:") ? Number(x.slice(6)) : x,
  );
