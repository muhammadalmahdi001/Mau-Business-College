import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
const RULES = [
  [
    /\beval\s*\(|new\s+Function\s*\(/,
    "CWE-95",
    "Dynamic code evaluation",
    "Remove eval; parse data with JSON.parse or use a lookup table.",
    "high",
  ],
  [
    /(["'`])\s*(SELECT|INSERT|UPDATE|DELETE)\b[^"'`]*\1\s*\+|\$\{[^}]*\}[^`]*(WHERE|VALUES)/i,
    "CWE-89",
    "SQL built by string concatenation/interpolation",
    "Use parameterised queries / prepared statements.",
    "high",
  ],
  [
    /\.innerHTML\s*=|document\.write\s*\(/,
    "CWE-79",
    "Unescaped HTML sink (XSS)",
    "Use textContent or a sanitiser; encode output.",
    "high",
  ],
  [
    /Math\.random\(\)[^;]*(token|session|password|secret|key)|((token|session|password|secret|key)[^;]*Math\.random\(\))/i,
    "CWE-338",
    "Predictable random for a security value",
    "Use crypto.randomBytes / crypto.randomUUID.",
    "high",
  ],
  [
    /(password|passwd|secret|api[_-]?key)\s*[:=]\s*["'][^"']{4,}["']/i,
    "CWE-798",
    "Hard-coded credential",
    "Move to environment/secret store; rotate the value.",
    "high",
  ],
  [
    /child_process|\bexec(Sync)?\s*\(\s*[^)]*\+/,
    "CWE-78",
    "OS command built from input",
    "Use execFile with an argument array and an allow-list.",
    "high",
  ],
  [
    /createHash\(\s*["'](md5|sha1)["']\)/i,
    "CWE-327",
    "Weak hash",
    "Use scrypt/argon2/bcrypt for passwords, SHA-256+ for integrity.",
    "medium",
  ],
  [
    /cors\(\s*\)|Access-Control-Allow-Origin["']?\s*[:,]\s*["']\*/,
    "CWE-942",
    "CORS allows every origin",
    "Restrict to known origins.",
    "medium",
  ],
  [/http:\/\/(?!localhost|127\.)/, "CWE-319", "Cleartext HTTP URL", "Use HTTPS.", "low"],
  [
    /catch\s*\([^)]*\)\s*\{\s*\}/,
    "CWE-390",
    "Swallowed exception",
    "Log and handle the error.",
    "low",
  ],
];
export default svc({
  id: "SDL-029",
  lab: "SDLAB",
  title: "Secure coding review scanner",
  summary:
    "Pattern-based review of JavaScript for injection, XSS, weak crypto, hard-coded secrets and unsafe execution; returns CWE-tagged, line-anchored findings with the remediation to apply.",
  fields: [
    f(
      "code",
      "area",
      'const db = require("db");\napp.get("/user", (req, res) => {\n  const q = "SELECT * FROM users WHERE id = " + req.query.id;\n  db.run(q);\n  document.getElementById("out").innerHTML = req.query.name;\n  const token = Math.random().toString(36);\n  const password = "admin12345";\n  try { risky(); } catch (e) {}\n});',
    ),
  ],
  run(i) {
    const F = [];
    String(i.code)
      .split("\n")
      .forEach((s, k) => {
        for (const [re, cwe, title, fix, sev] of RULES)
          if (re.test(s))
            F.push({
              line: k + 1,
              cwe,
              severity: sev,
              issue: title,
              fix,
              code: s.trim().slice(0, 90),
            });
      });
    const w = { high: 3, medium: 2, low: 1 };
    return {
      findings: F,
      counts: {
        high: F.filter((x) => x.severity === "high").length,
        medium: F.filter((x) => x.severity === "medium").length,
        low: F.filter((x) => x.severity === "low").length,
      },
      riskScore: sum(F.map((x) => w[x.severity])),
      verdict: F.some((x) => x.severity === "high")
        ? "Not safe to release"
        : F.length
          ? "Fix before release"
          : "No issues found by these rules (not a proof of security)",
      limitation: "Pattern matching finds common mistakes only; manual review is still required.",
    };
  },
});
