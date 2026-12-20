import { defineService } from "../../core/service";
import { scrub } from "../ops/POE-OPS-008";
/** Privacy-aware logging: a pure redaction policy for any structured log record. Known-sensitive fields are dropped, free text is scrubbed, evidence content/file bytes/transcripts are replaced by their length and hash prefix, and IDs are kept (they are needed for tracing). Returns what was removed so tests and reviewers can see the policy at work. */
const DROP = new Set([
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "otp",
  "apikey",
  "api_key",
  "cookie",
  "signature",
]);
const SUMMARISE = new Set([
  "bytes",
  "content",
  "transcript",
  "body",
  "csv",
  "text",
  "captionsvtt",
  "altText".toLowerCase(),
  "contributionstatement",
]);
import { createHash } from "node:crypto";
export default defineService<
  { record: unknown; keep?: string[] },
  { safe: unknown; dropped: string[]; summarised: string[]; scrubbed: number }
>(
  {
    code: "POE-SEC-030",
    name: "Maintain privacy-aware logs without unnecessarily duplicating sensitive evidence",
    roles: "any",
  },
  ({ record, keep = [] }) => {
    const dropped: string[] = [];
    const sum: string[] = [];
    let scr = 0;
    const keepSet = new Set(keep.map((k) => k.toLowerCase()));
    const walk = (v: any, path: string, depth: number): any => {
      if (depth > 8) return "[depth limit]";
      if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean")
        return v;
      if (typeof v === "string") {
        const s = scrub(v);
        if (s !== v) scr++;
        return s.length > 300 ? s.slice(0, 300) + "…" : s;
      }
      if (v instanceof Uint8Array) {
        sum.push(path);
        return {
          length: v.length,
          sha256_prefix: createHash("sha256").update(v).digest("hex").slice(0, 12),
        };
      }
      if (Array.isArray(v))
        return v.slice(0, 20).map((x, k) => walk(x, `${path}[${k}]`, depth + 1));
      if (typeof v === "object") {
        const o: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) {
          const lk = k.toLowerCase();
          const p = path ? `${path}.${k}` : k;
          if (DROP.has(lk)) {
            dropped.push(p);
            continue;
          }
          if (SUMMARISE.has(lk) && !keepSet.has(lk) && x != null) {
            sum.push(p);
            const str = typeof x === "string" ? x : JSON.stringify(x);
            o[k] = {
              length: str.length,
              sha256_prefix: createHash("sha256").update(str).digest("hex").slice(0, 12),
            };
            continue;
          }
          o[k] = walk(x, p, depth + 1);
        }
        return o;
      }
      return String(v);
    };
    return { safe: walk(record, "", 0), dropped, summarised: sum, scrubbed: scr };
  },
);
