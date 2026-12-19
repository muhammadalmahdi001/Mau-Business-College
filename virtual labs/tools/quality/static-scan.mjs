#!/usr/bin/env node
// @ts-check
// INT-184 (PRD-SEC-07): static analysis with no third-party tooling. Security rules over the code this project owns (integration/, shared/,
// launcher/, tools/, public pages) plus a syntax check (node --check) over every module including tests. Exit 1 on any HIGH finding.
// A finding that is understood and accepted is silenced with a trailing comment `// scan-ok: reason` on the same line.
//   node tools/quality/static-scan.mjs [--json FILE] [--root DIR]
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const argv = process.argv.slice(2),
  val = (f) => {
    const i = argv.indexOf(f);
    return i >= 0 ? argv[i + 1] : undefined;
  },
  ROOT = resolve(val("--root") || join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const SCOPE = ["integration", "shared", "launcher", "tools"],
  SYNTAX_SCOPE = [...SCOPE, "tests"];
export const RULES = [
  {
    id: "no-eval",
    sev: "high",
    re: /\beval\s*\(|new\s+Function\s*\(/,
    why: "dynamic code execution",
  },
  {
    id: "no-shell-exec",
    sev: "high",
    re: /(?<![.\w])(exec|execSync)\s*\(|child_process\.exec(Sync)?\s*\(|shell\s*:\s*true/,
    why: "shell command execution (use spawn/execFile with an argument array)",
  },
  {
    id: "no-dom-html",
    sev: "high",
    re: /\.(innerHTML|outerHTML)\s*=|document\.write\s*\(|insertAdjacentHTML/,
    why: "HTML injection sink (use textContent)",
    only: /public\//,
  },
  {
    id: "no-tls-off",
    sev: "high",
    re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/,
    why: "TLS verification disabled",
  },
  {
    id: "no-deprecated-crypto",
    sev: "high",
    re: /createCipher\s*\(|createDecipher\s*\(|createCredentials/,
    why: "deprecated, unauthenticated cipher API",
  },
  {
    id: "no-hardcoded-secret",
    sev: "high",
    re: /\b(secret|password|passwd|api_?key|private_?key)\w*\s*[:=]\s*['"`][A-Za-z0-9+/_=-]{20,}['"`]/i,
    why: "a secret-looking literal in source",
  },
  {
    id: "weak-hash",
    sev: "medium",
    re: /createHash\(\s*['"](md5|sha1)['"]/,
    why: "weak hash (fine for a non-security checksum; say so with scan-ok)",
  },
  {
    id: "math-random",
    sev: "medium",
    re: /Math\.random\s*\(/,
    why: "not a secure random source (use crypto.randomBytes for anything secret)",
  },
  {
    id: "plain-http",
    sev: "low",
    re: /['"`]http:\/\/(?!127\.0\.0\.1|localhost|\$\{|0\.0\.0\.0|gateway|example|portal\.example|\[::1\])/,
    why: "plain-http URL",
  },
  {
    id: "console-log",
    sev: "low",
    re: /console\.log\s*\(/,
    why: "use the structured logger",
    only: /^(integration|shared)\//,
  },
  { id: "empty-catch", sev: "low", re: /catch\s*(\([^)]*\))?\s*\{\s*\}/, why: "swallowed error" },
];
const walk = (d) =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.name === "node_modules"
          ? []
          : e.isDirectory()
            ? walk(join(d, e.name))
            : [join(d, e.name)],
      )
    : [];
export function scan(root = ROOT) {
  const findings = [],
    syntax = [];
  for (const dir of SYNTAX_SCOPE)
    for (const f of walk(join(root, dir))) {
      const ext = extname(f);
      if (ext !== ".mjs" && ext !== ".js") continue;
      const rel = relative(root, f).split("\\").join("/");
      if (ext === ".mjs" || /^integration\/gateway\/public/.test(rel)) {
        const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
        if (r.status !== 0)
          syntax.push({
            file: rel,
            error: r.stderr.split("\n").find((l) => /Error/.test(l)) || "syntax error",
          });
      }
    }
  for (const dir of SCOPE)
    for (const f of walk(join(root, dir))) {
      const ext = extname(f);
      if (![".mjs", ".js", ".html"].includes(ext)) continue;
      const rel = relative(root, f).split("\\").join("/");
      if (rel === "tools/quality/static-scan.mjs" || rel.startsWith("tools/quality/fixtures/"))
        continue;
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/scan-ok/.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line)) return;
          for (const r of RULES)
            if ((!r.only || r.only.test(rel)) && r.re.test(line))
              findings.push({
                rule: r.id,
                severity: r.sev,
                file: rel,
                line: i + 1,
                text: line.trim().slice(0, 110),
                why: r.why,
              });
        });
    }
  return {
    findings,
    syntax,
    counts: /** @type {Record<string, number>} */ (
      ["high", "medium", "low"]
        .map((s) => [s, findings.filter((x) => x.severity === s).length])
        .reduce((o, [k, v]) => ({ ...o, [k]: v }), { syntax_errors: syntax.length })
    ),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = scan();
  if (val("--json")) writeFileSync(val("--json"), JSON.stringify(r, null, 2));
  for (const s of r.syntax) console.log(`SYNTAX ${s.file}: ${s.error}`);
  for (const f of r.findings.filter((x) => x.severity === "high"))
    console.log(`HIGH   ${f.file}:${f.line} [${f.rule}] ${f.why}\n       ${f.text}`);
  console.log(
    `static scan: ${r.counts.high} high, ${r.counts.medium} medium, ${r.counts.low} low, ${r.counts.syntax_errors} syntax errors`,
  );
  process.exit(r.counts.high || r.syntax.length ? 1 : 0);
}
