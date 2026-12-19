// A44 DEV — pure rules for dependency inventory, SBOM, licence review, secret scanning, static analysis, code quality, rollback SQL, API contract checks, error grouping, usage statistics and test data. No database, no file access.
import { createHash } from "node:crypto";

/* ---------- DEV017/018/019 dependencies ---------- */
export type Pkg = {
  name: string;
  version: string;
  dev: boolean;
  direct: boolean;
  license: string | null;
  resolved: string | null;
  integrity: string | null;
  optional: boolean;
};
export function parseLock(
  lock: {
    packages?: Record<
      string,
      {
        version?: string;
        dev?: boolean;
        optional?: boolean;
        license?: string | string[];
        resolved?: string;
        integrity?: string;
      }
    >;
  },
  directNames: Set<string>,
): Pkg[] {
  const out: Pkg[] = [];
  for (const [k, v] of Object.entries(lock.packages ?? {})) {
    if (!k || !k.includes("node_modules/")) continue;
    const name = k.slice(k.lastIndexOf("node_modules/") + 13);
    if (!v.version) continue;
    out.push({
      name,
      version: v.version,
      dev: !!v.dev,
      optional: !!v.optional,
      direct: k === `node_modules/${name}` && directNames.has(name),
      license: Array.isArray(v.license) ? v.license.join(" OR ") : (v.license ?? null),
      resolved: v.resolved ?? null,
      integrity: v.integrity ?? null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}
export function inventorySummary(p: Pkg[]) {
  const names = new Map<string, Set<string>>();
  for (const x of p) {
    const set = names.get(x.name) ?? new Set<string>();
    set.add(x.version);
    names.set(x.name, set);
  }
  const dupes = [...names.entries()]
    .filter(([, v]) => v.size > 1)
    .map(([name, v]) => ({ name, versions: [...v].sort() }));
  return {
    total: p.length,
    unique: names.size,
    production: p.filter((x) => !x.dev).length,
    development: p.filter((x) => x.dev).length,
    direct: p.filter((x) => x.direct).length,
    optional: p.filter((x) => x.optional).length,
    withoutIntegrity: p.filter((x) => !x.integrity && x.resolved).length,
    withoutLicence: p.filter((x) => !x.license).length,
    duplicatedVersions: dupes.sort((a, b) => b.versions.length - a.versions.length).slice(0, 25),
  };
}
export const purl = (name: string, version: string) =>
  `pkg:npm/${name.startsWith("@") ? "%40" + name.slice(1) : name}@${version}`;
export function cycloneDx(
  p: Pkg[],
  meta: { name: string; version: string; at: Date; serial?: string },
) {
  const serial =
    meta.serial ??
    `urn:uuid:${createHash("sha1")
      .update(meta.name + meta.version + meta.at.toISOString())
      .digest("hex")
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5")}`;
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: serial,
    version: 1,
    metadata: {
      timestamp: meta.at.toISOString(),
      component: { type: "application", name: meta.name, version: meta.version },
      tools: { components: [{ type: "application", name: "measur-lms-sbom", version: "a44" }] },
    },
    components: p.map((x) => ({
      type: "library",
      "bom-ref": purl(x.name, x.version),
      name: x.name,
      version: x.version,
      purl: purl(x.name, x.version),
      scope: x.dev ? "excluded" : x.optional ? "optional" : "required",
      ...(x.license ? { licenses: [{ expression: x.license }] } : {}),
      ...(x.integrity
        ? {
            hashes: [
              {
                alg: x.integrity.startsWith("sha512-") ? "SHA-512" : "SHA-1",
                content: Buffer.from(x.integrity.replace(/^sha\d+-/, ""), "base64").toString("hex"),
              },
            ],
          }
        : {}),
    })),
  };
}
export function sbomProblems(bom: ReturnType<typeof cycloneDx>): string[] {
  const p: string[] = [];
  if (bom.bomFormat !== "CycloneDX") p.push("Wrong format.");
  const seen = new Set<string>();
  for (const c of bom.components) {
    if (!c.name || !c.version) p.push(`Component without name or version: ${c.purl}`);
    if (seen.has(c["bom-ref"])) p.push(`Duplicate component ${c["bom-ref"]}`);
    seen.add(c["bom-ref"]);
  }
  return p.slice(0, 20);
}
const OK_LIC = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Unlicense",
  "Python-2.0",
  "CC-BY-4.0",
  "Zlib",
  "MIT-0",
]);
const REVIEW_LIC = new Set([
  "MPL-2.0",
  "LGPL-2.1",
  "LGPL-3.0",
  "LGPL-2.1-or-later",
  "LGPL-3.0-or-later",
  "EPL-2.0",
  "CC-BY-3.0",
  "CC-BY-SA-4.0",
  "Artistic-2.0",
]);
const DENY_LIC = /^(AGPL|GPL|SSPL|BUSL|CC-BY-NC|Commons-Clause|UNLICENSED$)/i;
export type LicenceVerdict = "allowed" | "review" | "denied" | "unknown";
/** SPDX expressions: `A OR B` is as good as its best option, `A AND B` as bad as its worst. */
export function licenceVerdict(expr: string | null): LicenceVerdict {
  if (!expr || /^\(?\s*$/.test(expr)) return "unknown";
  const rank: Record<LicenceVerdict, number> = { allowed: 0, review: 1, unknown: 2, denied: 3 };
  const one = (t: string): LicenceVerdict => {
    const s = t
      .replace(/[()]/g, "")
      .trim()
      .replace(/-only$|\+$/i, "");
    if (OK_LIC.has(s)) return "allowed";
    if (REVIEW_LIC.has(s)) return "review";
    if (DENY_LIC.test(s)) return "denied";
    return "unknown";
  };
  const ors = expr.split(/\s+OR\s+/i).map((o) =>
    o
      .split(/\s+AND\s+/i)
      .map(one)
      .reduce((w, x) => (rank[x] > rank[w] ? x : w), "allowed" as LicenceVerdict),
  );
  return ors.reduce((b, x) => (rank[x] < rank[b] ? x : b));
}
export function licenceReview(p: Pkg[]) {
  const rows = p
    .filter((x) => !x.dev)
    .map((x) => ({
      name: x.name,
      version: x.version,
      license: x.license,
      verdict: licenceVerdict(x.license),
    }));
  const count = (v: LicenceVerdict) => rows.filter((r) => r.verdict === v).length;
  return {
    checked: rows.length,
    allowed: count("allowed"),
    review: count("review"),
    denied: count("denied"),
    unknown: count("unknown"),
    flagged: rows.filter((r) => r.verdict !== "allowed").slice(0, 100),
    passes: count("denied") === 0,
  };
}

/* ---------- DEV027 secrets ---------- */
export type SecretFinding = {
  file: string;
  line: number;
  rule: string;
  preview: string;
  severity: "high" | "medium";
};
const RULES: { id: string; re: RegExp; sev: "high" | "medium" }[] = [
  { id: "aws-access-key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/, sev: "high" },
  {
    id: "private-key",
    re: /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/,
    sev: "high",
  },
  { id: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, sev: "high" },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, sev: "high" },
  { id: "stripe-live-key", re: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/, sev: "high" },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/, sev: "high" },
  {
    id: "jwt",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    sev: "medium",
  },
  {
    id: "db-url-with-password",
    re: /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\/[^:\s/@]+:[^@\s]{4,}@[^\s'"]+/,
    sev: "high",
  },
  {
    id: "hardcoded-secret",
    re: /\b(secret|password|passwd|api[_-]?key|token|private[_-]?key)\w*["']?\s*[:=]\s*["'][A-Za-z0-9+/=_\-.!@#$%^&*]{12,}["']/i,
    sev: "medium",
  },
];
const PLACEHOLDER =
  /(example|changeme|change-me|placeholder|your[_-]|xxxx|dummy|sample|test|fake|process\.env|<[a-z_ -]+>|\$\{|redacted|\*{4,}|dev-)/i;
export const redact = (s: string) => (s.length <= 8 ? "****" : s.slice(0, 4) + "…" + "*".repeat(4));
export function scanSecrets(file: string, text: string): SecretFinding[] {
  const out: SecretFinding[] = [];
  const lines = text.split("\n");
  lines.forEach((ln, i) => {
    if (ln.length > 2000) return;
    for (const r of RULES) {
      const m = ln.match(r.re);
      if (!m) continue;
      if (
        PLACEHOLDER.test(m[0]) ||
        (PLACEHOLDER.test(
          ln.slice(Math.max(0, (m.index ?? 0) - 20), (m.index ?? 0) + m[0].length + 20),
        ) &&
          r.id === "hardcoded-secret")
      )
        continue;
      out.push({ file, line: i + 1, rule: r.id, preview: redact(m[0]), severity: r.sev });
      break;
    }
  });
  return out;
}
export const secretFileSkipped = (rel: string) =>
  /(^|\/)(node_modules|dist|build|\.git|coverage)\//.test(rel) ||
  /\.(png|jpg|jpeg|gif|ico|woff2?|ttf|pdf|zip|lock)$/i.test(rel) ||
  /package-lock\.json$/.test(rel) ||
  /\.example$/.test(rel);

/* ---------- DEV023 static security ---------- */
export type Finding = {
  file: string;
  line: number;
  rule: string;
  severity: "high" | "medium" | "low";
  detail: string;
};
const SEC: {
  id: string;
  re: RegExp;
  sev: Finding["severity"];
  detail: string;
  skipTests?: boolean;
}[] = [
  { id: "eval", re: /\beval\s*\(/, sev: "high", detail: "eval runs text as code." },
  {
    id: "new-function",
    re: /\bnew Function\s*\(/,
    sev: "high",
    detail: "new Function runs text as code.",
  },
  {
    id: "exec-template",
    re: /\b(exec|execSync)\s*\(\s*`[^`]*\$\{/,
    sev: "high",
    detail: "Shell command built from a template string.",
  },
  {
    id: "raw-sql-unsafe",
    re: /\$(queryRawUnsafe|executeRawUnsafe)\s*\(/,
    sev: "high",
    detail: "Unsafe raw SQL; use a tagged template.",
  },
  {
    id: "tls-off",
    re: /rejectUnauthorized\s*:\s*false/,
    sev: "high",
    detail: "TLS certificate checking is switched off.",
  },
  {
    id: "inner-html",
    re: /\bdangerouslySetInnerHTML\b|\.innerHTML\s*=/,
    sev: "medium",
    detail: "Writes raw HTML; make sure it was sanitised.",
  },
  {
    id: "weak-hash",
    re: /createHash\(\s*["'](md5|sha1)["']\s*\)/,
    sev: "low",
    detail: "MD5/SHA-1 are fine for ids but not for passwords or signatures.",
  },
  {
    id: "random-token",
    re: /Math\.random\(\)[^;\n]*(token|secret|password|otp|code)|(token|secret|password|otp)[^;\n]*Math\.random\(\)/i,
    sev: "medium",
    detail: "Math.random is predictable; use crypto.randomBytes for tokens.",
  },
  {
    id: "cors-star",
    re: /origin\s*:\s*["']\*["']/,
    sev: "medium",
    detail: "CORS allows every origin.",
  },
  {
    id: "jwt-none",
    re: /algorithms?\s*:\s*\[?\s*["']none["']/i,
    sev: "high",
    detail: "JWT 'none' algorithm accepted.",
  },
  {
    id: "http-url",
    re: /["']http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0|schemas\.|www\.w3\.org|example\.)[a-z0-9.-]+\.[a-z]{2,}/i,
    sev: "low",
    detail: "Plain http URL; use https.",
  },
  {
    id: "sql-concat",
    re: /\b(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]{0,120}["']\s*\+\s*\w+/,
    sev: "medium",
    detail: "SQL built by joining strings.",
  },
];
export function staticSecurity(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  if (/\.(test|spec)\.[tj]sx?$/.test(file) || /(^|\/)tests?\//.test(file)) return out;
  text.split("\n").forEach((ln, i) => {
    if (ln.length > 3000 || /^\s*(\/\/|\*)/.test(ln)) return;
    for (const r of SEC)
      if (r.re.test(ln))
        out.push({ file, line: i + 1, rule: r.id, severity: r.sev, detail: r.detail });
  });
  return out;
}

/* ---------- DEV022 code quality ---------- */
export type Quality = {
  file: string;
  lines: number;
  longLines: number;
  anyCount: number;
  tsIgnore: number;
  todo: number;
  emptyCatch: number;
  consoleLogs: number;
};
export function codeQuality(file: string, text: string): Quality {
  const ls = text.split("\n");
  return {
    file,
    lines: ls.length,
    longLines: ls.filter((l) => l.length > 600).length,
    anyCount: (text.match(/:\s*any\b|as any\b|<any>/g) ?? []).length,
    tsIgnore: (text.match(/@ts-(ignore|nocheck|expect-error)/g) ?? []).length,
    todo: (text.match(/\b(TODO|FIXME|HACK|XXX)\b/g) ?? []).length,
    emptyCatch: (text.match(/catch\s*(\([^)]*\))?\s*\{\s*\}/g) ?? []).length,
    consoleLogs: (text.match(/\bconsole\.(log|debug)\(/g) ?? []).length,
  };
}
export const QUALITY_LIMITS = {
  lines: 1500,
  longLines: 40,
  anyCount: 25,
  tsIgnore: 3,
  todo: 10,
  emptyCatch: 5,
  consoleLogs: 10,
};
export function qualityFindings(q: Quality): Finding[] {
  const out: Finding[] = [];
  const add = (rule: string, sev: Finding["severity"], detail: string) =>
    out.push({ file: q.file, line: 0, rule, severity: sev, detail });
  if (q.lines > QUALITY_LIMITS.lines) add("file-size", "low", `${q.lines} lines; split the file.`);
  if (q.longLines > QUALITY_LIMITS.longLines)
    add("long-lines", "low", `${q.longLines} lines over 600 characters.`);
  if (q.anyCount > QUALITY_LIMITS.anyCount)
    add("any-types", "medium", `${q.anyCount} uses of any.`);
  if (q.tsIgnore > QUALITY_LIMITS.tsIgnore)
    add("ts-suppress", "medium", `${q.tsIgnore} type-check suppressions.`);
  if (q.todo > QUALITY_LIMITS.todo) add("todo", "low", `${q.todo} TODO/FIXME markers.`);
  if (q.emptyCatch > QUALITY_LIMITS.emptyCatch)
    add("empty-catch", "medium", `${q.emptyCatch} empty catch blocks hide errors.`);
  if (q.consoleLogs > QUALITY_LIMITS.consoleLogs)
    add("console-log", "low", `${q.consoleLogs} console.log calls.`);
  return out;
}
export const qualityScore = (all: Quality[]) => {
  const f = all.flatMap(qualityFindings);
  const pen = f.reduce(
    (s, x) => s + (x.severity === "high" ? 5 : x.severity === "medium" ? 2 : 0.5),
    0,
  );
  return Math.max(0, Math.round((100 - (pen / Math.max(all.length, 1)) * 20) * 10) / 10);
};

/* ---------- DEV028 rollback SQL ---------- */
export function downSql(up: string): { sql: string; irreversible: string[] } {
  const stmts = up
    .replace(/--[^\n]*/g, "")
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const down: string[] = [];
  const irreversible: string[] = [];
  for (const s of stmts) {
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^CREATE\s+TABLE\s+(?:IF NOT EXISTS\s+)?("?[\w.]+"?)/i)))
      down.push(`DROP TABLE IF EXISTS ${m[1]} CASCADE;`);
    else if ((m = s.match(/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF NOT EXISTS\s+)?("?[\w.]+"?)/i)))
      down.push(`DROP INDEX IF EXISTS ${m[1]};`);
    else if ((m = s.match(/^CREATE\s+TYPE\s+("?[\w.]+"?)/i)))
      down.push(`DROP TYPE IF EXISTS ${m[1]};`);
    else if (
      (m = s.match(
        /^ALTER\s+TABLE\s+("?[\w.]+"?)\s+ADD\s+COLUMN\s+(?:IF NOT EXISTS\s+)?("?\w+"?)/i,
      ))
    )
      down.push(`ALTER TABLE ${m[1]} DROP COLUMN IF EXISTS ${m[2]};`);
    else if ((m = s.match(/^ALTER\s+TABLE\s+("?[\w.]+"?)\s+ADD\s+CONSTRAINT\s+("?\w+"?)/i)))
      down.push(`ALTER TABLE ${m[1]} DROP CONSTRAINT IF EXISTS ${m[2]};`);
    else if ((m = s.match(/^ALTER\s+TYPE\s+("?[\w.]+"?)\s+ADD\s+VALUE/i)))
      irreversible.push(`Enum value added to ${m[1]}; Postgres cannot drop enum values.`);
    else if (/^(DROP|TRUNCATE|DELETE)\b/i.test(s))
      irreversible.push(`Destroys data and cannot be undone: ${s.slice(0, 60)}…`);
    else if (/^ALTER\s+TABLE[\s\S]*\bDROP\b/i.test(s))
      irreversible.push(`Drops a column or constraint: ${s.slice(0, 60)}…`);
    else if (/^(INSERT|UPDATE)\b/i.test(s))
      irreversible.push(`Data change needs a manual reversal: ${s.slice(0, 60)}…`);
  }
  return { sql: down.reverse().join("\n"), irreversible };
}
export const migrationOrderProblems = (names: string[]) => {
  const p: string[] = [];
  const sorted = [...names].sort();
  names.forEach((n, i) => {
    if (n !== sorted[i]) p.push("Migrations are not in timestamp order.");
  });
  for (const n of names)
    if (!/^\d{14}_/.test(n)) p.push(`${n} does not start with a 14-digit timestamp.`);
  return [...new Set(p)].slice(0, 10);
};

/* ---------- DEV003/004/005 API tests ---------- */
export type Op = {
  method: string;
  path: string;
  guard: string;
  security: unknown[];
  responses: string[];
  params: string[];
  hasBody: boolean;
  hasErrorRef: boolean;
};
export function opsOf(spec: { paths: Record<string, Record<string, any>> }): Op[] {
  const out: Op[] = [];
  for (const [path, item] of Object.entries(spec.paths))
    for (const [m, o] of Object.entries(item)) {
      if (!["get", "post", "put", "patch", "delete"].includes(m)) continue;
      out.push({
        method: m.toUpperCase(),
        path,
        guard: String(o["x-guard"] ?? "NONE"),
        security: Array.isArray(o.security) ? o.security : [],
        responses: Object.keys(o.responses ?? {}),
        params: (o.parameters ?? []).map((p: any) => p.name),
        hasBody: !!o.requestBody,
        hasErrorRef: JSON.stringify(o.responses ?? {}).includes("components/responses/Error"),
      });
    }
  return out;
}
const PUBLIC_PATH =
  /^\/api\/(auth\/(login|forgot-password|reset-password|refresh)|applications|complaints|rpl\/apply|health|registry-certificates\/share\/|compliance\/pub|finance\/mpesa\/callback|registry-mob43\/pwa|public)/;
export const SENSITIVE_PATH =
  /\/(admin|users?|roles?|finance|payments?|fees?|audit|security|secrets?|backup|settings|integrations?|api-keys?|impersonat)/i;
export function authFindings(ops: Op[]): Finding[] {
  const out: Finding[] = [];
  for (const o of ops) {
    const open = o.security.length === 0;
    const pub = PUBLIC_PATH.test(o.path) || o.guard === "signed/token";
    if (open && !pub)
      out.push({
        file: o.path,
        line: 0,
        rule: "no-auth",
        severity: "high",
        detail: `${o.method} ${o.path} has no authentication and is not on the public list.`,
      });
    if (!open && o.guard === "NONE")
      out.push({
        file: o.path,
        line: 0,
        rule: "guard-unknown",
        severity: "medium",
        detail: `${o.method} ${o.path} says it needs a token but the source shows no guard.`,
      });
    if (!open && !o.responses.includes("401"))
      out.push({
        file: o.path,
        line: 0,
        rule: "no-401",
        severity: "low",
        detail: `${o.method} ${o.path} does not document 401.`,
      });
  }
  return out;
}
export function authorizationFindings(ops: Op[]): Finding[] {
  const out: Finding[] = [];
  for (const o of ops) {
    if (o.security.length === 0) continue;
    const mutating = o.method !== "GET";
    if (SENSITIVE_PATH.test(o.path) && o.guard !== "role" && o.guard !== "signed/token")
      out.push({
        file: o.path,
        line: 0,
        rule: "sensitive-no-role",
        severity: mutating ? "high" : "medium",
        detail: `${o.method} ${o.path} touches a sensitive area but is guarded only by "${o.guard}".`,
      });
    if (mutating && !o.responses.includes("403") && o.guard === "role")
      out.push({
        file: o.path,
        line: 0,
        rule: "no-403",
        severity: "low",
        detail: `${o.method} ${o.path} is role-guarded but does not document 403.`,
      });
  }
  return out;
}
export function authzMatrix(ops: Op[]) {
  const g = new Map<string, number>();
  for (const o of ops) g.set(o.guard, (g.get(o.guard) ?? 0) + 1);
  return [...g.entries()]
    .map(([guard, count]) => ({ guard, count }))
    .sort((a, b) => b.count - a.count);
}
export function contractFindings(ops: Op[], schemas: Record<string, unknown>): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const o of ops) {
    const key = `${o.method} ${o.path}`;
    if (seen.has(key))
      out.push({
        file: o.path,
        line: 0,
        rule: "duplicate-operation",
        severity: "high",
        detail: `${key} appears twice.`,
      });
    seen.add(key);
    const declared = [...o.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const d of declared)
      if (!o.params.includes(d))
        out.push({
          file: o.path,
          line: 0,
          rule: "missing-path-param",
          severity: "medium",
          detail: `${key} does not declare {${d}}.`,
        });
    if (["POST", "PUT", "PATCH"].includes(o.method) && !o.hasBody)
      out.push({
        file: o.path,
        line: 0,
        rule: "no-body",
        severity: "low",
        detail: `${key} should describe a request body.`,
      });
    if (!o.responses.some((r) => r.startsWith("2")))
      out.push({
        file: o.path,
        line: 0,
        rule: "no-success",
        severity: "medium",
        detail: `${key} has no success response.`,
      });
    if (!o.hasErrorRef)
      out.push({
        file: o.path,
        line: 0,
        rule: "no-error-shape",
        severity: "low",
        detail: `${key} does not use the shared error body.`,
      });
  }
  if (!schemas.ErrorBody)
    out.push({
      file: "components",
      line: 0,
      rule: "no-error-schema",
      severity: "high",
      detail: "The shared ErrorBody schema is missing.",
    });
  return out;
}
/** Tiny JSON-schema subset (type, required, properties, items, enum) for checking real responses against the contract. */
export function validateJson(v: unknown, s: any, path = "$"): string[] {
  const p: string[] = [];
  if (!s || typeof s !== "object") return p;
  if (s.enum && !s.enum.includes(v)) p.push(`${path}: not one of ${s.enum.join(", ")}`);
  const t = s.type;
  const is = (x: string) =>
    x === "array"
      ? Array.isArray(v)
      : x === "object"
        ? !!v && typeof v === "object" && !Array.isArray(v)
        : x === "integer"
          ? Number.isInteger(v)
          : x === "null"
            ? v === null
            : typeof v === x;
  if (t && !is(t)) {
    p.push(`${path}: expected ${t}`);
    return p;
  }
  if (t === "object") {
    for (const r of s.required ?? [])
      if (!(v && typeof v === "object" && r in (v as object))) p.push(`${path}.${r}: required`);
    for (const [k, sub] of Object.entries(s.properties ?? {}))
      if (v && typeof v === "object" && k in (v as object))
        p.push(...validateJson((v as any)[k], sub, `${path}.${k}`));
  }
  if (t === "array" && s.items)
    (v as unknown[])
      .slice(0, 20)
      .forEach((x, i) => p.push(...validateJson(x, s.items, `${path}[${i}]`)));
  return p;
}
export const pathToUrl = (path: string) => path.replace(/\{(\w+)\}/g, "sample-$1");
export type ProbeResult = { op: string; expected: number[]; got: number | null; ok: boolean };
export const judgeProbe = (op: string, expected: number[], got: number | null): ProbeResult => ({
  op,
  expected,
  got,
  ok: got != null && expected.includes(got),
});

/* ---------- DEV016 errors ---------- */
export function fingerprint(message: string, stack?: string | null): string {
  const norm = message
    .replace(/\b[0-9a-f]{8,}\b/gi, "<hex>")
    .replace(/\b[a-z0-9]{24,}\b/gi, "<id>")
    .replace(/\d+/g, "<n>")
    .slice(0, 200);
  const frame =
    (stack ?? "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => /^at /.test(l) && !/node_modules/.test(l)) ?? "";
  return createHash("sha1")
    .update(norm + "|" + frame.replace(/:\d+:\d+\)?$/, ""))
    .digest("hex")
    .slice(0, 16);
}
export const scrubError = (s: string) =>
  s
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1<token>")
    .replace(/(password|token|secret)=([^&\s]+)/gi, "$1=<hidden>")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, "<email>")
    .slice(0, 2000);
export const errorStatusNext = (from: string, to: string) =>
  (
    ({ open: ["resolved", "ignored"], resolved: ["open"], ignored: ["open"] }) as Record<
      string,
      string[]
    >
  )[from]?.includes(to) ?? false;
export const isRegression = (status: string) => status === "resolved";

/* ---------- DEV029 API usage ---------- */
export const hourKey = (d: Date) => d.toISOString().slice(0, 13);
export const routeKey = (path: string) =>
  path
    .split("?")[0]
    .replace(/\/[0-9a-f]{8,}(?=\/|$)/gi, "/:id")
    .replace(/\/c[a-z0-9]{20,}(?=\/|$)/g, "/:id")
    .replace(/\/\d+(?=\/|$)/g, "/:n");
export type HourRow = {
  route: string;
  method: string;
  hour: string;
  calls: number;
  errors: number;
  slow: number;
  totalMs: number;
};
export function usageReport(rows: HourRow[], top = 15) {
  const by = new Map<
    string,
    { route: string; method: string; calls: number; errors: number; slow: number; totalMs: number }
  >();
  for (const r of rows) {
    const k = r.method + " " + r.route;
    const a = by.get(k) ?? {
      route: r.route,
      method: r.method,
      calls: 0,
      errors: 0,
      slow: 0,
      totalMs: 0,
    };
    a.calls += r.calls;
    a.errors += r.errors;
    a.slow += r.slow;
    a.totalMs += r.totalMs;
    by.set(k, a);
  }
  const all = [...by.values()].map((a) => ({
    ...a,
    avgMs: a.calls ? Math.round(a.totalMs / a.calls) : 0,
    errorRate: a.calls ? Math.round((a.errors / a.calls) * 1000) / 10 : 0,
  }));
  return {
    totalCalls: all.reduce((s, x) => s + x.calls, 0),
    totalErrors: all.reduce((s, x) => s + x.errors, 0),
    busiest: [...all].sort((a, b) => b.calls - a.calls).slice(0, top),
    slowest: all
      .filter((a) => a.calls >= 5)
      .sort((a, b) => b.avgMs - a.avgMs)
      .slice(0, top),
    failing: all
      .filter((a) => a.calls >= 5 && a.errorRate >= 5)
      .sort((a, b) => b.errorRate - a.errorRate)
      .slice(0, top),
  };
}
export function usageAnomalies(rows: HourRow[], currentHour: string) {
  const base = rows.filter((r) => r.hour !== currentHour);
  const cur = rows.filter((r) => r.hour === currentHour);
  const hours = new Set(base.map((r) => r.hour)).size || 1;
  const out: { route: string; method: string; kind: string; now: number; usual: number }[] = [];
  for (const c of cur) {
    const hist = base.filter((r) => r.route === c.route && r.method === c.method);
    const usual = hist.reduce((s, r) => s + r.calls, 0) / hours;
    if (c.calls >= 50 && c.calls > usual * 5 + 20)
      out.push({
        route: c.route,
        method: c.method,
        kind: "traffic-spike",
        now: c.calls,
        usual: Math.round(usual),
      });
    const er = c.calls ? c.errors / c.calls : 0;
    const hist5 =
      hist.reduce((s, r) => s + r.errors, 0) /
      Math.max(
        hist.reduce((s, r) => s + r.calls, 0),
        1,
      );
    if (c.calls >= 20 && er > 0.2 && er > hist5 * 3)
      out.push({
        route: c.route,
        method: c.method,
        kind: "error-spike",
        now: Math.round(er * 100),
        usual: Math.round(hist5 * 100),
      });
  }
  return out;
}

/* ---------- DEV011/010 test data ---------- */
function rng(seed: string) {
  let h = createHash("sha256").update(seed).digest().readUInt32LE(0) || 1;
  return () => {
    h ^= h << 13;
    h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    return h / 4294967296;
  };
}
const FIRST = [
  "Amina",
  "Brian",
  "Cynthia",
  "Daniel",
  "Esther",
  "Felix",
  "Grace",
  "Hassan",
  "Irene",
  "James",
  "Kevin",
  "Lilian",
  "Moses",
  "Naomi",
  "Omar",
  "Purity",
  "Quincy",
  "Ruth",
  "Samuel",
  "Tabitha",
  "Victor",
  "Winnie",
  "Yusuf",
  "Zawadi",
];
const LAST = [
  "Ochieng",
  "Mwangi",
  "Wanjiku",
  "Otieno",
  "Kamau",
  "Njoroge",
  "Abdi",
  "Chebet",
  "Kiptoo",
  "Achieng",
  "Mutua",
  "Barasa",
  "Wafula",
  "Onyango",
  "Karanja",
  "Mohamed",
];
export function generateTestData(seed: string, n: { students?: number; courses?: number }) {
  const r = rng(seed);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const students = Array.from({ length: Math.min(n.students ?? 20, 2000) }, (_, i) => {
    const f = pick(FIRST),
      l = pick(LAST);
    return {
      regNo: `TEST/${String(1000 + i).padStart(5, "0")}/${25 + (i % 3)}`,
      fullName: `${f} ${l}`,
      email: `${f}.${l}.${i}@sandbox.invalid`.toLowerCase(),
      intake: pick(["JAN", "MAY", "SEP"]) + " 2026",
    };
  });
  const courses = Array.from({ length: Math.min(n.courses ?? 3, 100) }, (_, i) => ({
    code: `SBX${100 + i}`,
    title: `${pick(["Introduction to", "Applied", "Advanced", "Foundations of"])} ${pick(["Business Analytics", "Marketing", "Accounting", "Entrepreneurship", "Supply Chain", "Digital Skills"])}`,
    credits: pick([2, 3, 4]),
  }));
  const scores = students.flatMap((s) =>
    courses.map((c) => ({
      regNo: s.regNo,
      course: c.code,
      cat: Math.round(r() * 30),
      exam: Math.round(r() * 70),
    })),
  );
  return { seed, students, courses, scores };
}
export const testDataProblems = (n: { students?: number; courses?: number }) => {
  const p: string[] = [];
  if ((n.students ?? 0) > 2000) p.push("At most 2000 students.");
  if ((n.courses ?? 0) > 100) p.push("At most 100 courses.");
  return p;
};
export const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");
export const sandboxKeyShape = (k: string) => /^sbx_[a-f0-9]{40}$/.test(k);

/* ---------- DEV013 / DEV030 documentation ---------- */
export function envUsage(
  files: { file: string; text: string }[],
): { name: string; files: string[]; hasDefault: boolean }[] {
  const map = new Map<string, { files: Set<string>; hasDefault: boolean }>();
  for (const f of files)
    for (const m of f.text.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)(\s*(\?\?|\|\|))?/g)) {
      const e = map.get(m[1]) ?? { files: new Set<string>(), hasDefault: false };
      e.files.add(f.file);
      if (m[2]) e.hasDefault = true;
      map.set(m[1], e);
    }
  return [...map.entries()]
    .map(([name, v]) => ({ name, files: [...v.files].slice(0, 5), hasDefault: v.hasDefault }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const envExampleNames = (text: string) =>
  new Set([...text.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]));
export type Runbook = {
  id: string;
  title: string;
  severity: "sev1" | "sev2" | "sev3";
  when: string;
  steps: string[];
  verify: string;
  rollback?: string;
  owner: string;
};
export function runbookProblems(rb: Runbook[]): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  for (const r of rb) {
    if (ids.has(r.id)) p.push(`Duplicate runbook ${r.id}.`);
    ids.add(r.id);
    if (r.steps.length < 2) p.push(`${r.id} needs at least 2 steps.`);
    if (!r.verify.trim()) p.push(`${r.id} has no verification step.`);
    if (r.severity === "sev1" && !r.rollback) p.push(`${r.id} is sev1 but has no rollback.`);
  }
  return p;
}
export const runbookMarkdown = (rb: Runbook[]) =>
  rb
    .map(
      (r) =>
        `## ${r.id}: ${r.title} (${r.severity})\n**When:** ${r.when}\n**Owner:** ${r.owner}\n\n${r.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n**Verify:** ${r.verify}${r.rollback ? `\n**Rollback:** ${r.rollback}` : ""}\n`,
    )
    .join("\n");

/* ---------- DEV020/024/025 release ---------- */
export function releaseReadiness(
  pkg: { scripts?: Record<string, string> },
  files: {
    dockerfile: boolean;
    compose: boolean;
    workflow: boolean;
    preflight: boolean;
    entrypoint: boolean;
    envExample: boolean;
    migrations: number;
  },
) {
  const s = pkg.scripts ?? {};
  const checks = [
    { id: "build-script", ok: !!s.build, note: "package.json has a build script" },
    { id: "start-script", ok: !!s.start, note: "package.json has a start script" },
    { id: "test-script", ok: !!s.test, note: "package.json has a test script" },
    { id: "dockerfile", ok: files.dockerfile, note: "Dockerfile present" },
    { id: "compose", ok: files.compose, note: "docker-compose.yml present" },
    { id: "ci-workflow", ok: files.workflow, note: "CI workflow present" },
    { id: "preflight", ok: files.preflight, note: "release preflight script present" },
    { id: "entrypoint", ok: files.entrypoint, note: "container entrypoint runs migrations" },
    { id: "env-example", ok: files.envExample, note: ".env.example present" },
    { id: "migrations", ok: files.migrations > 0, note: `${files.migrations} migrations found` },
  ];
  return {
    checks,
    ready: checks.every((c) => c.ok),
    score: Math.round((checks.filter((c) => c.ok).length / checks.length) * 100),
  };
}
export const deployPlan = (version: string, hasMigrations: boolean) => [
  { n: 1, step: "Run release preflight", cmd: "node scripts/release-preflight.mjs" },
  { n: 2, step: "Build images", cmd: "docker compose build" },
  { n: 3, step: "Back up the database", cmd: "pg_dump before deploying " + version },
  ...(hasMigrations ? [{ n: 4, step: "Apply migrations", cmd: "npx prisma migrate deploy" }] : []),
  { n: 5, step: "Start new containers", cmd: "docker compose up -d" },
  { n: 6, step: "Smoke test", cmd: "sh scripts/smoke.sh" },
  { n: 7, step: "Record the release", cmd: "POST /api/registry-dev44/releases" },
];
export const semverOk = (v: string) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v);
export function releaseNotes(
  version: string,
  items: { code: string; feature: string; module: string; note?: string }[],
  fixes: string[],
  at: Date,
) {
  const by = new Map<string, typeof items>();
  for (const i of items) by.set(i.module, [...(by.get(i.module) ?? []), i]);
  const lines = [
    `# Release ${version} (${at.toISOString().slice(0, 10)})`,
    "",
    `${items.length} features verified, ${fixes.length} fixes.`,
    "",
  ];
  for (const [m, list] of [...by.entries()].sort()) {
    lines.push(`## ${m}`);
    for (const i of list) lines.push(`- ${i.code}: ${i.feature}${i.note ? ` (${i.note})` : ""}`);
    lines.push("");
  }
  if (fixes.length) {
    lines.push("## Fixes");
    fixes.forEach((f) => lines.push(`- ${f}`));
  }
  return lines.join("\n");
}
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}
export const rollbackPlan = (live: { version: string; migrations: string[] }[], target: string) => {
  const i = live.findIndex((r) => r.version === target);
  if (i < 0)
    return {
      ok: false,
      reason: "Target release not found.",
      undo: [] as string[],
      releases: [] as string[],
    };
  const newer = live.slice(0, i);
  return {
    ok: true,
    reason: "",
    undo: newer.flatMap((r) => r.migrations),
    releases: newer.map((r) => r.version),
  };
};
