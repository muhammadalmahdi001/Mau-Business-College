#!/usr/bin/env node
// @ts-check
// INT-185 (PRD-SEC-06): software bill of materials (CycloneDX 1.5 JSON) and a supply-chain audit that is checked, not asserted.
//   * the gateway, shared code, launcher and tools may import ONLY node: built-ins and relative files (tests may use Playwright)
//   * VBL's optional Python packages are listed with whether they are pinned (VBL files are originals, so unpinned ranges are reported, not edited)
//   * VTL declares no dependencies
//   node tools/quality/sbom.mjs [--write]   (--write: documentation/security/SBOM.cdx.json and SUPPLY_CHAIN_AUDIT.md)
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname, relative, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  sha = (s) => createHash("sha256").update(s).digest("hex");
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
export function jsImports(root = ROOT) {
  const third = [],
    builtin = new Set();
  const re = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const dir of ["integration", "shared", "launcher", "tools", "tests"])
    for (const f of walk(join(root, dir))) {
      if (![".mjs", ".js"].includes(extname(f))) continue;
      const rel = relative(root, f).split("\\").join("/");
      if (rel.startsWith("tools/quality/fixtures/")) continue;
      const txt = readFileSync(f, "utf8");
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(txt))) {
        const spec = m[1];
        if (spec.startsWith("node:")) builtin.add(spec);
        else if (spec.startsWith(".") || spec.startsWith("/")) continue;
        else
          third.push({
            file: rel,
            spec,
            test_only:
              rel.startsWith("tests/") ||
              (/\bplaywright\b/.test(spec) && /createRequire/.test(txt)),
          });
      }
    }
  return { builtin: [...builtin].sort(), third_party: third };
}
export function pythonPackages(root = ROOT) {
  const out = [];
  for (const f of ["requirements-security.txt", "requirements-pdf.txt"]) {
    const p = join(root, "vbl/backend", f);
    if (!existsSync(p)) continue;
    for (const l of readFileSync(p, "utf8")
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => x && !x.startsWith("#"))) {
      const m = /^([A-Za-z0-9_.-]+)\s*(==|>=|<=|~=|>|<)?\s*([\w.]+)?/.exec(l);
      const installed = spawnSync(
        "python3",
        ["-c", `import importlib.metadata as m; print(m.version(${JSON.stringify(m[1])}))`],
        { encoding: "utf8" },
      );
      out.push({
        name: m[1],
        declared: l,
        pinned: m[2] === "==",
        file: `vbl/backend/${f}`,
        tested_with: installed.status === 0 ? installed.stdout.trim() : null,
      });
    }
  }
  return out;
}
export function build(root = ROOT) {
  const js = jsImports(root),
    py = pythonPackages(root),
    pkgVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version || "0.0.0";
  const own = ["integration", "shared", "launcher", "tools"]
      .flatMap((d) =>
        walk(join(root, d)).map(
          (f) => `${relative(root, f).split("\\").join("/")} ${sha(readFileSync(f))}`,
        ),
      )
      .sort(),
    vtlPkg = JSON.parse(readFileSync(join(root, "vtl/package.json"), "utf8"));
  const comps = [
    {
      type: "application",
      "bom-ref": "gateway",
      name: "mau-integration-gateway",
      version: pkgVersion,
      description: "gateway, shared code, launcher and tools (Node built-ins only)",
      hashes: [{ alg: "SHA-256", content: sha(own.join("\n")) }],
      properties: [
        {
          name: "third_party_runtime_imports",
          value: String(js.third_party.filter((x) => !x.test_only).length),
        },
      ],
    },
    {
      type: "application",
      "bom-ref": "vbl",
      name: "virtual-business-lab",
      description: "original, preserved byte-for-byte",
      hashes: [
        {
          alg: "SHA-256",
          content: sha(
            readFileSync(
              join(root, "documentation/feature-inventory/SHA256_MANIFEST_VBL_ORIGINAL.txt"),
            ),
          ),
        },
      ],
    },
    {
      type: "application",
      "bom-ref": "vtl",
      name: "virtual-technology-lab",
      version: vtlPkg.version,
      description: "original, preserved byte-for-byte; declares no dependencies",
      hashes: [
        {
          alg: "SHA-256",
          content: sha(
            readFileSync(
              join(root, "documentation/feature-inventory/SHA256_MANIFEST_VTL_ORIGINAL.txt"),
            ),
          ),
        },
      ],
    },
    {
      type: "platform",
      "bom-ref": "node",
      name: "nodejs",
      version: process.version.slice(1),
      description: "runtime; needs node:sqlite (Node 22+) for the gateway",
    },
    ...py.map((p) => ({
      type: "library",
      "bom-ref": `pypi-${p.name}`,
      name: p.name,
      version: p.tested_with || undefined,
      scope: "optional",
      purl: `pkg:pypi/${p.name.toLowerCase()}${p.tested_with ? "@" + p.tested_with : ""}`,
      properties: [
        { name: "declared", value: p.declared },
        { name: "pinned", value: String(p.pinned) },
        { name: "declared_in", value: p.file },
      ],
    })),
  ];
  return {
    bom: {
      bomFormat: "CycloneDX",
      specVersion: "1.5",
      serialNumber: `urn:uuid:${randomUUID()}`,
      version: 1,
      metadata: {
        timestamp: new Date().toISOString(),
        component: {
          type: "application",
          name: "mau-virtual-practical-platform",
          version: pkgVersion,
        },
      },
      components: comps,
      dependencies: [{ ref: "vbl", dependsOn: py.map((p) => `pypi-${p.name}`) }],
    },
    js,
    py,
    vtlDeps: Object.keys({ ...vtlPkg.dependencies, ...vtlPkg.devDependencies }),
  };
}
export function audit(root = ROOT) {
  const { js, py, vtlDeps } = build(root),
    runtime = js.third_party.filter((x) => !x.test_only),
    problems = [];
  if (runtime.length)
    problems.push(
      `third-party imports in runtime code: ${runtime.map((x) => `${x.file} -> ${x.spec}`).join("; ")}`,
    );
  if (vtlDeps.length) problems.push(`VTL declares dependencies: ${vtlDeps.join(", ")}`);
  return {
    ok: problems.length === 0,
    problems,
    node_builtins: js.builtin,
    third_party_test_only: [
      ...new Set(js.third_party.filter((x) => x.test_only).map((x) => x.spec)),
    ],
    vbl_python: py,
    unpinned: py.filter((p) => !p.pinned).map((p) => p.name),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = audit(),
    { bom } = build();
  console.log(
    `gateway runtime: ${a.ok ? "zero third-party packages" : "PROBLEMS: " + a.problems.join(" | ")}; Node built-ins used: ${a.node_builtins.length}; test-only: ${a.third_party_test_only.join(", ") || "none"}; VBL optional Python: ${a.vbl_python.map((p) => `${p.name} (${p.pinned ? "pinned" : "UNPINNED " + p.declared})`).join(", ")}`,
  );
  if (process.argv.includes("--write")) {
    writeFileSync(join(ROOT, "documentation/security/SBOM.cdx.json"), JSON.stringify(bom, null, 2));
    writeFileSync(
      join(ROOT, "documentation/security/SUPPLY_CHAIN_AUDIT.md"),
      [
        "# Supply-chain audit",
        "",
        `Generated by \`tools/quality/sbom.mjs\`. Machine-readable SBOM: \`SBOM.cdx.json\` (CycloneDX 1.5).`,
        "",
        `- Gateway, shared code, launcher, tools: **${a.ok ? "zero third-party packages" : "PROBLEMS"}**; only these Node built-ins are imported: ${a.node_builtins.map((x) => "`" + x + "`").join(", ")}.`,
        `- Test-only third-party: ${a.third_party_test_only.map((x) => "`" + x + "`").join(", ") || "none"} (browser tests; skipped when absent).`,
        "- VTL: no dependencies declared.",
        "- VBL optional Python packages (originals are never edited, so these are reported):",
        "",
        "| Package | Declared | Pinned | Tested with |",
        "|---|---|---|---|",
        ...a.vbl_python.map(
          (p) =>
            `| ${p.name} | \`${p.declared}\` | ${p.pinned ? "yes" : "**no**"} | ${p.tested_with || "not installed"} |`,
        ),
        "",
        "Recommendation: install VBL with a lock file that pins the versions above (`deployment/vbl-requirements.lock.txt`), because the originals declare ranges (`>=`).",
        "",
      ].join("\n"),
    );
    console.log("wrote SBOM.cdx.json and SUPPLY_CHAIN_AUDIT.md");
  }
  process.exit(a.ok ? 0 : 1);
}
