import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export type RedactMode = "remove" | "mask" | "last4" | "hash";
export interface RedactRule {
  path: string;
  mode: RedactMode;
  exemptRoles?: string[];
}
export interface RedactOutput {
  redacted: unknown;
  redactedPaths: string[];
}

function apply(v: unknown, mode: RedactMode): unknown {
  const s = String(v);
  if (mode === "mask") return "•".repeat(Math.min(8, Math.max(4, s.length)));
  if (mode === "last4") return s.length <= 4 ? "••••" : "•".repeat(s.length - 4) + s.slice(-4);
  if (mode === "hash") return "sha256:" + sha256Hex(s).slice(0, 12);
  return undefined;
}
function walk(node: any, parts: string[], rule: RedactRule, prefix: string, out: string[]): any {
  if (node === null || typeof node !== "object") return node;
  const [head, ...rest] = parts;
  if (head === "*") {
    return Array.isArray(node)
      ? node.map((n, i) => walk(n, rest, rule, `${prefix}${prefix ? "." : ""}${i}`, out))
      : Object.fromEntries(
          Object.entries(node).map(([k, n]) => [
            k,
            walk(n, rest, rule, `${prefix}${prefix ? "." : ""}${k}`, out),
          ]),
        );
  }
  if (Array.isArray(node))
    return node.map((n, i) => walk(n, parts, rule, `${prefix}${prefix ? "." : ""}${i}`, out));
  if (!(head in node)) return node;
  const copy: any = { ...node };
  const here = `${prefix}${prefix ? "." : ""}${head}`;
  if (rest.length === 0) {
    out.push(here);
    if (rule.mode === "remove") delete copy[head];
    else copy[head] = apply(copy[head], rule.mode);
  } else copy[head] = walk(copy[head], rest, rule, here, out);
  return copy;
}

/** Applies per-role redaction rules to a record by dotted path (with * wildcards) without mutating the original; reports exactly which paths were changed. */
export default defineService<
  { record: unknown; rules: RedactRule[]; viewerRole: string },
  RedactOutput
>(
  { code: "POE-SEC-028", name: "Support controlled redaction", roles: "any" },
  ({ record, rules, viewerRole }) => {
    ensure(
      record !== undefined && Array.isArray(rules) && typeof viewerRole === "string",
      "record, rules (array) and viewerRole (string) are required",
    );
    let cur: unknown = JSON.parse(JSON.stringify(record));
    const paths: string[] = [];
    for (const r of rules) {
      if (r.exemptRoles?.includes(viewerRole)) continue;
      cur = walk(cur, r.path.split("."), r, "", paths);
    }
    return { redacted: cur, redactedPaths: [...new Set(paths)].sort() };
  },
);
