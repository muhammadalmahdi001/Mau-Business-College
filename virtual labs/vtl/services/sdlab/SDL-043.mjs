import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
const ent = (s) => {
    const m = {};
    for (const c of s) m[c] = (m[c] || 0) + 1;
    return -Object.values(m).reduce((e, n) => e + (n / s.length) * Math.log2(n / s.length), 0);
  },
  red = (s) => (s.length <= 8 ? "****" : s.slice(0, 4) + "…" + "*".repeat(6));
export default svc({
  id: "SDL-043",
  lab: "SDLAB",
  title: "Secret detection & handling practice",
  summary:
    "Finds credential-like strings (key patterns, assignments, private keys, JWTs, high-entropy literals) in synthetic project files, redacts them in the report and checks .gitignore protection of env files.",
  fields: [
    f("files", "json", [
      {
        path: "config.js",
        content:
          'const awsKey = "AKIAIOSFODNN7EXAMPLE";\nconst apiToken = "sk_test_51Habcdefghijklmnop123456";\nconst dbPassword = "hunter2hunter2";\nconst name = "just a normal string here";',
      },
      { path: ".env", content: "DB_URL=postgres://user:pw@localhost/db" },
    ]),
    f("gitignore", "text", "node_modules\n*.log"),
  ],
  run(i) {
    const F = [];
    for (const fl of i.files)
      fl.content.split("\n").forEach((l, k) => {
        const add = (type, v) => F.push({ file: fl.path, line: k + 1, type, preview: red(v) });
        let m;
        if ((m = l.match(/AKIA[0-9A-Z]{16}/))) add("AWS access key id", m[0]);
        if (/-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(l)) add("Private key", "privatekeyblock");
        if ((m = l.match(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/))) add("JWT", m[0]);
        if (
          (m = l.match(/(pass(word)?|secret|token|api[_-]?key)\w*\s*[:=]\s*["']([^"']{8,})["']/i))
        )
          add("Credential assignment", m[3]);
        else
          for (const q of l.match(/["']([A-Za-z0-9+/_\-]{20,})["']/g) || [])
            if (ent(q.slice(1, -1)) > 4) add("High-entropy literal", q.slice(1, -1));
      });
    const ig = i.gitignore.split("\n").map((s) => s.trim()),
      envFiles = i.files.filter((x) => /(^|\/)\.env/.test(x.path)),
      unprot = envFiles.filter(
        (x) =>
          !ig.some((g) => {
            const t = g.replace(/^\//, ""),
              base = g.startsWith("/") ? x.path : x.path.split("/").pop();
            if (!t || t.startsWith("#") || t.startsWith("!")) return false;
            if (t === x.path || t === base) return true;
            return (
              t.includes("*") &&
              new RegExp(
                "^" + t.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$",
              ).test(base)
            );
          }),
      );
    return {
      findings: F,
      unprotectedEnvFiles: unprot.map((x) => x.path),
      remediation: [
        "Rotate every exposed secret (assume compromised)",
        "Load secrets from environment variables or a secret manager",
        "Add .env to .gitignore and purge history (git filter-repo)",
        "Add a pre-commit secret scan",
      ],
      note: "Previews are redacted; training data only.",
    };
  },
});
