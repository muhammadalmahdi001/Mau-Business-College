// @ts-check
// INT-168 (PRD-OPS-03): log scrubbing. Anything that reaches a log line goes through scrub() first, so an e-mail address, a bearer
// token, a signed token or a long hex secret that slips into an error message is masked rather than written to disk.
const SENSITIVE_KEY =
  /(pass(word)?|secret|token|authorization|cookie|signature|api[-_]?key|assertion|grant|code)$/i;
/** @type {[RegExp, string][]} */
const PATTERNS = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [token]"],
  [/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(\.[A-Za-z0-9_-]{10,})?\b/g, "[signed-token]"],
  [/\b[a-f0-9]{40,}\b/gi, "[hex]"],
];
export const scrubString = (s) => PATTERNS.reduce((t, [re, to]) => t.replace(re, to), String(s));
export function scrub(v, depth = 0) {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") return scrubString(v);
  if (depth > 6) return "[deep]";
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => scrub(x, depth + 1));
  if (typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v))
      o[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : scrub(x, depth + 1);
    return o;
  }
  return String(v);
}
/** Names the kinds of personal data found in a text (used by the PII check over real log files). */
export function findPii(text) {
  const hits = new Set();
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) hits.add("email");
  if (/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/i.test(text)) hits.add("bearer");
  if (/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/.test(text)) hits.add("signed-token");
  return [...hits];
}
