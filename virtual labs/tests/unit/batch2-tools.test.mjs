// INT-184..201, 203: the quality, release and operations tools, each proven to PASS on the real tree and FAIL on a deliberately broken one.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  cpSync,
  rmSync,
  mkdirSync,
  existsSync,
  symlinkSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "../helpers/stack.mjs";
import { scan, RULES } from "../../tools/quality/static-scan.mjs";
import { audit, build as sbom, jsImports } from "../../tools/quality/sbom.mjs";
import { compareSchemas, compareSets } from "../../shared/schemas/compat.mjs";
import { normalise } from "../../shared/schemas/versions.mjs";
import { ALL } from "../../shared/schemas/definitions.mjs";
import { diffUpstream } from "../../tools/release/upstream-diff.mjs";
import {
  build as buildRelease,
  verify as verifyRelease,
  newKeyPair,
} from "../../tools/release/build-release.mjs";
import { merge, envAudit } from "../../tools/release/monorepo-merge.mjs";
import { check as docsCheck, envReference, endpointList } from "../../tools/quality/docs-check.mjs";
import { check as ciCheck, commands } from "../../tools/quality/ci-check.mjs";
import { run as typecheck } from "../../tools/quality/typecheck.mjs";
import { check as rotationCheck, SECRETS, runbook } from "../../tools/ops/rotation.mjs";
import { units } from "../../tools/ops/systemd.mjs";
import {
  RULES as ALERTS,
  rulesYaml,
  dashboard,
  referencedMetrics,
} from "../../tools/ops/alerts.mjs";
import { planWorkers } from "../../launcher/workers.mjs";
import { Gate } from "../../integration/security/gate.mjs";
import { parse as parseCoverage } from "../../tools/quality/coverage.mjs";
import { judge, pct } from "../../tools/load/load.mjs";

const tmp = (p) => mkdtempSync(join(tmpdir(), p)),
  node = (args, o = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...o });
const copyTree = () => {
  const d = tmp("tree-");
  for (const f of [
    "integration",
    "shared",
    "launcher",
    "tools",
    "tests/helpers",
    "documentation",
    "package.json",
    ".github",
    ".gitlab-ci.yml",
    ".env.example",
    "tsconfig.check.json",
  ])
    if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(d, f), { recursive: true });
  for (const l of ["vbl", "vtl"]) symlinkSync(join(ROOT, l), join(d, l), "dir");
  return d;
}; // symlinks: tests that need to modify an original must replace the link with a real copy first

test("INT-184: the static scan passes the real tree (0 high) and catches each dangerous pattern in a bad file", () => {
  const r = scan(ROOT);
  assert.equal(
    r.counts.high,
    0,
    JSON.stringify(r.findings.filter((f) => f.severity === "high").slice(0, 3)),
  );
  assert.equal(r.syntax.length, 0);
  const d = copyTree();
  mkdirSync(join(d, "integration/bad"), { recursive: true });
  writeFileSync(
    join(d, "integration/bad/x.mjs"),
    [
      "import { exec } from 'node:child_process';",
      "export const a = (s) => eval(s);",
      "export const b = (c) => exec(c);",
      "export const secretKey = 'abcdefghijklmnopqrstuvwxyz0123456789';",
      "export const t = { rejectUnauthorized: false };",
      "export const ok = 'x'; // eval( is fine in a comment",
      'export const c = new RegExp("a").exec("a"); // not a shell',
      "export const allowed = eval('1'); // scan-ok: demo",
    ].join("\n"),
  );
  writeFileSync(
    join(d, "integration/gateway/public/bad.js"),
    "document.body.innerHTML = location.hash;\n",
  );
  writeFileSync(join(d, "integration/bad/broken.mjs"), "export const = ;");
  const bad = scan(d),
    ids = new Set(bad.findings.filter((f) => f.severity === "high").map((f) => f.rule));
  for (const id of ["no-eval", "no-shell-exec", "no-hardcoded-secret", "no-tls-off", "no-dom-html"])
    assert.ok(ids.has(id), `${id} not detected`);
  assert.equal(
    bad.findings.filter((f) => f.file === "integration/bad/x.mjs" && f.line === 8).length,
    0,
    "scan-ok silences a line",
  );
  assert.equal(
    bad.findings.filter((f) => f.file === "integration/bad/x.mjs" && f.line === 7).length,
    0,
    "regex .exec is not a shell",
  );
  assert.equal(bad.syntax.length, 1);
  assert.equal(node(["tools/quality/static-scan.mjs", "--root", d]).status, 1);
  assert.ok(RULES.length >= 10);
  rmSync(d, { recursive: true, force: true });
});
test("INT-185: the gateway has zero third-party runtime packages; the SBOM lists VBL's optional packages and flags the unpinned ones", () => {
  const a = audit(ROOT);
  assert.ok(a.ok, a.problems.join());
  assert.ok(a.node_builtins.length >= 8 && a.node_builtins.every((x) => x.startsWith("node:")));
  assert.deepEqual(
    a.unpinned.sort(),
    ["cryptography", "reportlab"],
    "VBL declares ranges, which the audit reports",
  );
  const { bom } = sbom(ROOT);
  assert.equal(bom.bomFormat, "CycloneDX");
  assert.equal(bom.specVersion, "1.5");
  assert.ok(
    bom.components.find((c) => c["bom-ref"] === "vbl").hashes[0].content.match(/^[a-f0-9]{64}$/),
  );
  assert.ok(bom.components.some((c) => c.purl?.startsWith("pkg:pypi/cryptography")));
  const d = copyTree();
  writeFileSync(
    join(d, "integration/leftpad.mjs"),
    "import leftPad from 'left-pad';\nexport default leftPad;\n",
  );
  assert.ok(!audit(d).ok);
  assert.match(audit(d).problems[0], /left-pad/);
  assert.ok(jsImports(d).third_party.some((x) => x.spec === "left-pad"));
  rmSync(d, { recursive: true, force: true });
});
test("INT-194: the frozen v1 contracts are unchanged; the compatibility rules classify changes correctly; a v2 migration keeps v1 clients working", () => {
  assert.equal(node(["tools/quality/contracts.mjs", "check"]).status, 0);
  const base = {
      type: "object",
      required: ["a"],
      additionalProperties: false,
      properties: {
        a: { type: "string", maxLength: 10, enum: ["x", "y"] },
        b: { type: "integer", minimum: 0 },
      },
    },
    c = (f) => {
      const n = JSON.parse(JSON.stringify(base));
      f(n);
      return compareSchemas(base, n);
    };
  assert.equal(
    c((n) => {
      n.properties.c = { type: "string" };
    }).breaking.length,
    0,
    "a new optional property is compatible",
  );
  assert.equal(
    c((n) => {
      n.properties.b.maximum = 99;
    }).breaking.length,
    1,
    "adding a bound is breaking (it was none)",
  );
  for (const [name, f] of [
    ["required added", (n) => n.required.push("b")],
    ["property removed", (n) => delete n.properties.b],
    [
      "type changed",
      (n) => {
        n.properties.b.type = "string";
      },
    ],
    [
      "enum value removed",
      (n) => {
        n.properties.a.enum = ["x"];
      },
    ],
    [
      "maxLength tightened",
      (n) => {
        n.properties.a.maxLength = 5;
      },
    ],
    [
      "minimum raised",
      (n) => {
        n.properties.b.minimum = 1;
      },
    ],
  ])
    assert.ok(c(f).breaking.length >= 1, name);
  assert.ok(
    c((n) => n.properties.a.enum.push("z")).warnings.length >= 1,
    "a widened enum is a warning, not silent",
  );
  assert.equal(
    c((n) => {
      n.properties.a.maxLength = 20;
    }).breaking.length,
    0,
    "a widened range is compatible",
  );
  const frozen = Object.fromEntries(
    Object.entries(ALL).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]),
  );
  assert.ok(compareSets(frozen, frozen).compatible);
  const brk = JSON.parse(JSON.stringify(frozen));
  delete brk["data-notification.created"];
  assert.ok(!compareSets(frozen, brk).compatible);
  const v1 = { version: "v1", type: "notification.created", data: { title: "t" } },
    v2 = { version: "v2", type: "notification.created", payload: { title: "t" } },
    mig = { v2: (e) => ({ ...e, version: "v1", data: e.payload, payload: undefined }) };
  assert.deepEqual(normalise(v1), v1, "v1 clients are untouched");
  assert.deepEqual(normalise(v2, { supported: ["v1", "v2"], migrations: mig }).data, {
    title: "t",
  });
  assert.throws(() => normalise(v2), /not supported/);
  assert.throws(() => normalise(v2, { supported: ["v1", "v2"], migrations: {} }), /no migration/);
  assert.throws(() => normalise({ version: "v9" }), /not supported/);
});
test("INT-195: the preservation gate blocks an unapproved change to an original file, accepts an approved one, and catches a tampered tree", () => {
  const run = (files, extra = [], env = {}) =>
    node(["tools/quality/preservation-gate.mjs", "--changed", "-", ...extra], {
      input: files,
      env: { ...process.env, ...env },
    });
  assert.equal(run("integration/gateway/gateway.mjs\nREADME.md\n").status, 0);
  const b = run("vbl/backend/vbl/gateway.py\n");
  assert.equal(b.status, 1);
  assert.match(b.stderr, /without approval/);
  assert.equal(run("vtl/core/app.mjs\n", ["--approved"]).status, 0);
  assert.equal(run("vtl/core/app.mjs\n", [], { MAU_ORIGINAL_CHANGE_APPROVED: "1" }).status, 0);
  const d = tmp("pres-");
  cpSync(
    join(ROOT, "documentation/feature-inventory"),
    join(d, "documentation/feature-inventory"),
    { recursive: true },
  );
  cpSync(join(ROOT, "vbl"), join(d, "vbl"), { recursive: true });
  cpSync(join(ROOT, "vtl"), join(d, "vtl"), { recursive: true });
  assert.equal(node(["tools/quality/preservation-gate.mjs", "--root", d]).status, 0);
  appendFileSync(join(d, "vtl/core/app.mjs"), "\n// tampered\n");
  const t = node(["tools/quality/preservation-gate.mjs", "--root", d]);
  assert.equal(t.status, 1);
  assert.match(t.stderr, /vtl: 1 modified/);
  rmSync(d, { recursive: true, force: true });
});
test("INT-196: the upstream-update diff reports exactly what changed and whether an integration touchpoint disappeared", () => {
  const d = tmp("up-");
  cpSync(join(ROOT, "vbl"), join(d, "vbl"), { recursive: true });
  cpSync(join(ROOT, "vtl"), join(d, "vtl"), { recursive: true });
  const same = diffUpstream({ root: ROOT, vbl: join(d, "vbl"), vtl: join(d, "vtl") });
  assert.equal(same.verdict, "identical to the preserved originals");
  assert.ok(
    same.touchpoints.length >= 14 && same.touchpoints.every((t) => t.status === "present"),
    "every touchpoint exists in the real originals",
  );
  appendFileSync(join(d, "vbl/backend/vbl/gateway.py"), "\n# upstream tweak\n");
  writeFileSync(join(d, "vtl/core/newfile.mjs"), "export {};\n");
  const t = join(d, "vtl/core/app.mjs");
  writeFileSync(t, readFileSync(t, "utf8").replace("portal/sso/exchange", "portal/sso/swap"));
  const r = diffUpstream({ root: ROOT, vbl: join(d, "vbl"), vtl: join(d, "vtl") });
  assert.deepEqual(r.systems.vbl.modified, ["backend/vbl/gateway.py"]);
  assert.deepEqual(r.systems.vtl.added, ["core/newfile.mjs"]);
  assert.ok(r.systems.vtl.modified.includes("core/app.mjs"));
  assert.match(r.verdict, /BREAKS THE INTEGRATION.*VTL-SSO-EXCHANGE/);
  assert.equal(r.touchpoints.find((x) => x.id === "VTL-SSO-EXCHANGE").status, "pattern gone");
  assert.equal(
    node(["tools/release/upstream-diff.mjs", "--vbl", join(d, "vbl"), "--vtl", join(d, "vtl")])
      .status,
    1,
  );
  const z = join(d, "vtl.zip");
  spawnSync("python3", [
    "-c",
    'import zipfile,os,sys\nz=zipfile.ZipFile(sys.argv[2],"w")\nfor dp,_,fs in os.walk(sys.argv[1]):\n  [z.write(os.path.join(dp,f), os.path.join("vtl-pkg", os.path.relpath(os.path.join(dp,f), sys.argv[1]))) for f in fs]',
    join(ROOT, "vtl"),
    z,
  ]);
  assert.equal(
    diffUpstream({ root: ROOT, vtl: z }).verdict,
    "identical to the preserved originals",
    "a zip with one wrapper folder is accepted",
  );
  rmSync(d, { recursive: true, force: true });
});
test("INT-197: the release builder makes a reproducible, signed archive that verifies, and verification fails after any tampering", () => {
  const out = tmp("rel-"),
    { privateKeyPem, publicKeyPem } = newKeyPair(),
    a = buildRelease({
      root: ROOT,
      out: join(out, "a"),
      version: "9.9.9",
      keyPem: privateKeyPem,
      now: new Date("2026-11-06T00:00:00Z"),
    }),
    b = buildRelease({
      root: ROOT,
      out: join(out, "b"),
      version: "9.9.9",
      keyPem: privateKeyPem,
      now: new Date("2026-11-06T00:00:00Z"),
    });
  assert.ok(a.signed && a.files > 900);
  assert.equal(a.zip_sha256, b.zip_sha256, "two builds of the same tree are byte-identical");
  assert.match(a.changelog, /Added \d+ integration feature/);
  const v = verifyRelease({ zip: a.zip, manifest: a.manifest, pubkeyPem: publicKeyPem });
  assert.ok(v.ok, JSON.stringify(v));
  assert.ok(
    !verifyRelease({ zip: a.zip, manifest: a.manifest, pubkeyPem: newKeyPair().publicKeyPem }).ok,
    "wrong public key",
  );
  const m = JSON.parse(readFileSync(a.manifest, "utf8"));
  m.files[3].sha256 = "0".repeat(64);
  writeFileSync(join(out, "tampered.manifest.json"), JSON.stringify(m));
  assert.ok(
    !verifyRelease({
      zip: a.zip,
      manifest: join(out, "tampered.manifest.json"),
      pubkeyPem: publicKeyPem,
    }).ok,
  );
  const cli = node([
    "tools/release/build-release.mjs",
    "verify",
    a.zip,
    "--manifest",
    a.manifest,
    "--pubkey",
    (writeFileSync(join(out, "p.pem"), publicKeyPem), join(out, "p.pem")),
  ]);
  assert.equal(cli.status, 0, cli.stderr);
  const prev = buildRelease({
    root: ROOT,
    out: join(out, "c"),
    version: "9.9.8",
    previous: a.manifest,
  });
  assert.match(prev.changelog, /No new integration features/);
  const d = copyTree();
  rmSync(join(d, "vbl"), { force: true });
  cpSync(join(ROOT, "vbl"), join(d, "vbl"), { recursive: true }); // a REAL copy: never write through the symlink into the originals appendFileSync(join(d, 'vbl/backend/vbl/gateway.py'), '\n#x\n'); assert.throws(() => buildRelease({ root: d, out: join(out, 'd') }), /refusing to release/); rmSync(out, { recursive: true, force: true }); rmSync(d, { recursive: true, force: true });
});
test("INT-193: the mono-repo merge kit dry-run into a skeleton portal repo succeeds, namespaces every variable, and refuses an unknown one", () => {
  const skel = tmp("portal-");
  writeFileSync(
    join(skel, "package.json"),
    JSON.stringify({
      name: "portal",
      private: true,
      workspaces: ["apps/*"],
      scripts: { build: "echo hi" },
    }),
  );
  mkdirSync(join(skel, "apps/web"), { recursive: true });
  const r = merge({ target: skel, dryRun: true });
  try {
    assert.ok(r.ok, JSON.stringify({ env: r.env, checks: r.checks }));
    assert.ok(r.preservation.ok);
    assert.equal(r.env.unknown.length, 0);
    assert.ok(existsSync(join(r.workdir, "packages/mau-platform/launcher/platform.mjs")));
    const pj = JSON.parse(readFileSync(join(r.workdir, "package.json"), "utf8"));
    assert.ok(
      pj.workspaces.includes("apps/*") && pj.workspaces.includes("packages/*"),
      "existing workspaces kept",
    );
    assert.equal(pj.scripts.build, "echo hi");
    assert.match(pj.scripts["mau:test"], /packages\/mau-platform/);
    assert.ok(existsSync(join(r.workdir, ".github/workflows/mau-platform.yml")));
    assert.match(readFileSync(join(r.workdir, "MAU_MERGE_CHECKLIST.md"), "utf8"), /preservation/);
    assert.deepEqual(
      readFileSync(join(skel, "package.json"), "utf8"),
      JSON.stringify({
        name: "portal",
        private: true,
        workspaces: ["apps/*"],
        scripts: { build: "echo hi" },
      }),
      "a dry run leaves the target untouched",
    );
    assert.ok(!existsSync(join(skel, "packages")));
    const gate = node([
      join(r.workdir, "packages/mau-platform/tools/quality/preservation-gate.mjs"),
      "--root",
      join(r.workdir, "packages/mau-platform"),
    ]);
    assert.equal(gate.status, 0);
    const lite = spawnSync(
      process.execPath,
      [
        "-e",
        "import('./packages/mau-platform/integration/configuration/config.mjs').then((m) => { console.log(Object.keys(m.loadConfig({})).length > 10 ? 'config-ok' : 'bad'); })",
      ],
      { cwd: r.workdir, encoding: "utf8" },
    );
    assert.match(lite.stdout, /config-ok/);
  } finally {
    rmSync(r.workdir, { recursive: true, force: true });
    rmSync(skel, { recursive: true, force: true });
  }
  const d = copyTree();
  writeFileSync(join(d, "integration/x.mjs"), "export const k = process.env.AWS_SECRET_KEY;\n");
  assert.deepEqual(envAudit(d).unknown, ["AWS_SECRET_KEY"]);
  rmSync(d, { recursive: true, force: true });
});
test("INT-200: the documentation checks pass, the generated references are complete, and a stale reference, an undocumented variable and a broken link are each reported", () => {
  const r = docsCheck(ROOT);
  assert.deepEqual(r.problems, []);
  assert.ok(r.env_vars >= 100);
  assert.equal(r.endpoints, endpointList(ROOT).length);
  assert.deepEqual(envReference(ROOT).missing, []);
  const d = copyTree();
  appendFileSync(join(d, "documentation/deployment/ENVIRONMENT_REFERENCE.md"), "stale\n");
  writeFileSync(
    join(d, "integration/newsetting.mjs"),
    "export const x = process.env.MAU_BRAND_NEW_SETTING;\n",
  );
  writeFileSync(
    join(d, "documentation/BROKEN.md"),
    "see [nothing](./does-not-exist.md) and [ok](../README.md)\n",
  );
  if (!existsSync(join(d, "README.md"))) writeFileSync(join(d, "README.md"), "# x\n");
  const bad = docsCheck(d).problems.join("\n");
  assert.match(bad, /MAU_BRAND_NEW_SETTING has no description/);
  assert.match(bad, /ENVIRONMENT_REFERENCE.md is stale/);
  assert.match(bad, /broken link \.\/does-not-exist\.md/);
  assert.ok(!/ok\]/.test(bad));
  mkdirSync(join(d, "documentation/x"), { recursive: true });
  writeFileSync(
    join(d, "documentation/x/EX.md"),
    "```sh doc-test\nexit 3\n```\n```sh doc-test\ntrue\n```\n",
  );
  const ex = docsCheck(d, { runExamples: true });
  assert.ok(
    ex.examples_found >= 2,
    "the two new examples plus the real ones in the copied documentation",
  );
  assert.match(ex.problems.join(), /example failed \(exit 3\)/);
  rmSync(d, { recursive: true, force: true });
});
test("INT-198: the CI definitions reference only real commands and contain every required gate; a bad one is caught", () => {
  assert.deepEqual(ciCheck(ROOT).problems, []);
  assert.ok(
    commands("  - run: node a.mjs\n  - uses: x\n    with: { y: 1 }\n- node b.mjs\n").length >= 2,
  );
  const d = copyTree();
  writeFileSync(
    join(d, ".gitlab-ci.yml"),
    "gates:\n  script:\n    - node tools/quality/nope.mjs\n    - npm run does-not-exist\n",
  );
  const bad = ciCheck(d).problems.join("\n");
  assert.match(bad, /file that does not exist: tools\/quality\/nope.mjs/);
  assert.match(bad, /npm script "does-not-exist"/);
  assert.match(bad, /required step missing: tools\/quality\/static-scan.mjs/);
  rmSync(d, { recursive: true, force: true });
});
test(
  "INT-201: the type check over the batch-2 modules reports zero errors (or says honestly that it was not executed)",
  { skip: !typecheck().executed && "tsc or @types/node not available" },
  () => {
    const r = typecheck();
    assert.equal(r.errors, 0, r.sample?.join("\n"));
  },
);
test("INT-203: the rotation check rejects weak, duplicated, placeholder and mismatched secrets and never prints a value; the runbook covers every secret", () => {
  const good = Object.fromEntries(
    SECRETS.filter(
      (x) =>
        !["MAU_PORTAL_SSO_SECRET", "MAU_VTL_PORTAL_JWT_SECRET", "MAU_VTL_PORTAL_SECRET"].includes(
          x.name,
        ),
    )
      .slice(0, 6)
      .map((s, i) => [
        s.name,
        `${i}-${"abcdefghijklmnopqrstuvwxyz0123456789"
          .split("")
          .sort(() => 0.5 - Math.random())
          .join("")}`,
      ]),
  );
  assert.ok(rotationCheck(good).ok, JSON.stringify(rotationCheck(good)));
  const weak = rotationCheck({
    MAU_EVENT_SECRET_VBL: "short",
    MAU_EVENT_SECRET_VTL: "change-me-change-me-change-me-change-me",
    MAU_EVENT_SECRET_PORTAL: "a".repeat(40),
  }).problems.join("|");
  assert.equal((weak.match(/is weak/g) || []).length, 3);
  const dup = "k3Jd9sLq0Pz7XcVb2NmQ8wErTy5UiOa1HgF";
  assert.match(
    rotationCheck({ MAU_EVENT_SECRET_VBL: dup, MAU_EVENT_SECRET_VTL: dup }).problems.join(),
    /same value as MAU_EVENT_SECRET_VBL/,
  );
  assert.match(
    rotationCheck({
      VTL_PORTAL_JWT_SECRET: dup,
      MAU_VTL_PORTAL_JWT_SECRET: dup + "x",
    }).problems.join(),
    /must be set and identical/,
  );
  assert.ok(
    !JSON.stringify(rotationCheck({ MAU_EVENT_SECRET_VBL: "short-secret-value" })).includes(
      "short-secret-value",
    ),
  );
  const rb = runbook();
  for (const s of SECRETS) assert.ok(rb.includes(`## ${s.name}`));
  assert.ok(
    SECRETS.every((s) => ["hot", "coordinated", "restart", "rewrap", "keypair"].includes(s.how)),
  );
  assert.equal(node(["tools/ops/rotation.mjs", "new"]).stdout.trim().length, 64);
});
test("INT-179: the systemd units verify with systemd-analyze, start the gateway after the labs, and reload on SIGHUP", () => {
  const u = units();
  assert.match(u["mau-gateway.service"], /After=.*mau-vbl\.service mau-vtl\.service/);
  assert.match(u["mau-gateway.service"], /ExecReload=\/bin\/kill -HUP \$MAINPID/);
  assert.match(u["mau-vbl.service"], /Restart=on-failure/);
  assert.match(u["mau-vtl.service"], /NoNewPrivileges=true/);
  assert.ok(!u["mau.env.example"].match(/=[A-Za-z0-9+/]{40,}$/m), "no real secret in the example");
  const d = tmp("sd-");
  writeFileSync(join(d, "env"), "");
  const r = node([
    "tools/ops/systemd.mjs",
    "--out",
    d,
    "--prefix",
    ROOT,
    "--node",
    process.execPath,
    "--python",
    spawnSync("which", ["python3"], { encoding: "utf8" }).stdout.trim(),
    "--envfile",
    join(d, "env"),
  ]);
  assert.equal(r.status, 0, r.stderr);
  const sd = spawnSync(
    "systemd-analyze",
    [
      "verify",
      "--man=no",
      ...[
        "mau-gateway.service",
        "mau-vbl.service",
        "mau-vtl.service",
        "mau-vbl-webhooks.service",
        "mau.target",
      ].map((f) => join(d, f)),
    ],
    { encoding: "utf8" },
  );
  if (sd.error) return console.log("# systemd-analyze not available: unit syntax NOT verified");
  assert.equal(sd.status, 0, sd.stderr + sd.stdout);
  assert.equal((sd.stderr + sd.stdout).trim(), "");
  rmSync(d, { recursive: true, force: true });
});
test("INT-177: the alert rules are valid YAML, reference only declared metrics, every rule has a severity, and the dashboard covers them", () => {
  const y = spawnSync(
    "python3",
    [
      "-c",
      'import yaml,sys; d=yaml.safe_load(sys.stdin.read()); r=d["groups"][0]["rules"]; assert all(x["labels"]["severity"] and x["expr"] and "summary" in x["annotations"] for x in r); print(len(r))',
    ],
    { input: rulesYaml(), encoding: "utf8" },
  );
  if (y.status !== 0 && /No module named/.test(y.stderr))
    console.log("# PyYAML missing: YAML syntax NOT verified");
  else assert.equal(y.stdout.trim(), String(ALERTS.length), y.stderr);
  assert.equal(new Set(ALERTS.map((r) => r.alert)).size, ALERTS.length);
  const dash = JSON.stringify(dashboard());
  for (const m of referencedMetrics())
    assert.ok(dash.includes(m) || m === "mau_replay_nonces", `${m} not on the dashboard`);
  assert.equal(
    readFileSync(join(ROOT, "deployment/monitoring/prometheus-alerts.yml"), "utf8"),
    rulesYaml(),
    "the committed rules file is current",
  );
});
test("INT-180: worker supervision plans start only what is configured, say why the rest is skipped, and default to the old behaviour", () => {
  const plan = (E, prod = true) => planWorkers(E, { prod, root: "/r", data: "/d" });
  assert.deepEqual(
    plan({}).start.map((w) => w.name),
    ["vbl-webhooks"],
  );
  assert.deepEqual(plan({}, false), { start: [], skipped: [] });
  const all = plan({
    MAU_VBL_WORKERS: "webhooks,email,sync,sis,bogus",
    SMTP_HOST: "mail",
    PORTAL_WEBHOOK_URL: "http://p/hook",
    VBL_WEBHOOK_SECRET: "s".repeat(40),
    VBL_SIS_DROP_DIR: "/drop",
  });
  assert.deepEqual(
    all.start.map((w) => w.name),
    ["vbl-webhooks", "vbl-email", "vbl-sync", "vbl-sis"],
  );
  assert.match(all.skipped[0].reason, /unknown worker/);
  const none = plan({ MAU_VBL_WORKERS: "email,sync,sis" });
  assert.deepEqual(none.start, []);
  assert.deepEqual(
    none.skipped.map((s) => s.name),
    ["email", "sync", "sis"],
  );
  assert.ok(none.skipped.every((s) => /not set/.test(s.reason)));
  assert.match(plan({ MAU_VBL_WORKERS: "webhooks" }, false).skipped[0].reason, /in memory/);
  const t = tmp("wk-"),
    db = join(t, "vbl.db");
  spawnSync(
    "python3",
    [
      "-c",
      `import sys; sys.path.insert(0, ${JSON.stringify(join(ROOT, "vbl/backend"))}); from vbl.db import Database; Database(${JSON.stringify(db)})`,
    ],
    { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
  );
  for (const w of planWorkers(
    {
      MAU_VBL_WORKERS: "webhooks,sync,sis,email",
      MAU_VBL_SECRET: "x".repeat(40),
      VBL_DB: db,
      PORTAL_WEBHOOK_URL: "http://127.0.0.1:9/h",
      VBL_WEBHOOK_SECRET: "y".repeat(40),
      VBL_SIS_DROP_DIR: t,
      SMTP_HOST: "127.0.0.1",
    },
    { prod: true, root: ROOT, data: t },
  ).start) {
    const r = spawnSync(
      w.cmd,
      [
        ...w.args.filter((a, i, arr) => a !== "--interval" && arr[i - 1] !== "--interval"),
        "--once",
      ],
      { cwd: w.cwd, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(r.status, 0, `${w.name}: ${r.stderr.slice(-300)}`);
  }
  rmSync(t, { recursive: true, force: true });
});
test("INT-209: the sign-in gate runs at most N at once, serves the queue in order, and refuses only when the queue is full", async () => {
  const g = new Gate(2, 3);
  let active = 0,
    peak = 0;
  const order = [],
    work = (i) =>
      g.run(async () => {
        active++;
        peak = Math.max(peak, active);
        order.push(i);
        await new Promise((r) => setTimeout(r, 20));
        active--;
        return i;
      });
  assert.deepEqual(await Promise.all([0, 1, 2, 3, 4].map(work)), [0, 1, 2, 3, 4]);
  assert.equal(peak, 2);
  assert.deepEqual(order, [0, 1, 2, 3, 4], "first come, first served");
  const settled = await Promise.allSettled(Array.from({ length: 9 }, (_, i) => work(i)));
  const refused = settled.filter((s) => s.status === "rejected");
  assert.equal(refused.length, 4, "2 running + 3 queued, the other 4 refused");
  assert.equal(refused[0].reason.extra.code, "signin_busy");
  assert.equal(g.stats.rejected, 4);
  const failing = new Gate(1, 1);
  await assert.rejects(
    failing.run(async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(await failing.run(async () => 7), 7, "a failed call frees its place");
});
test("INT-199 / INT-181: the coverage parser reads Node's tree output; the load judge applies error, latency and throughput budgets", () => {
  const rows = parseCoverage(
    "# file | line % | branch % | funcs % | uncovered lines\n# integration |  |  |  | \n#  audit |  |  |  | \n#   audit.mjs | 91.50 | 70.00 | 100.00 | 3-4\n# shared |  |  |  | \n#  utilities |  |  |  | \n#   sig.mjs | 100.00 | 100.00 | 100.00 | \n",
  );
  assert.deepEqual(
    rows.map((r) => [r.file, r.line]),
    [
      ["integration/audit/audit.mjs", 91.5],
      ["shared/utilities/sig.mjs", 100],
    ],
  );
  assert.equal(pct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.deepEqual(
    judge(
      { error_rate: 0, p95_ms: 100, rps: 50 },
      { max_error_rate: 0.01, p95_ms: 200, min_rps: 10 },
    ),
    [],
  );
  assert.equal(
    judge(
      { error_rate: 0.5, p95_ms: 900, rps: 1 },
      { max_error_rate: 0.01, p95_ms: 200, min_rps: 10 },
    ).length,
    3,
  );
  assert.equal(
    judge(
      { error_rate: 0, p95_ms: 4000, rps: 20, concurrency: 60 },
      { p95_ms_per_concurrent_signin: 70 },
    ).length,
    0,
    "60 x 70 ms = 4.2 s",
  );
  assert.equal(
    judge(
      { error_rate: 0, p95_ms: 5000, rps: 20, concurrency: 60 },
      { p95_ms_per_concurrent_signin: 70 },
    ).length,
    1,
  );
});
test("INT-202: the measured attack-surface map: nothing outside the public-by-design list answers a stranger with data, and nothing answers with a server error", async () => {
  const { probe, verdict, PUBLIC_BY_DESIGN } = await import(
      "../../tools/quality/attack-surface.mjs"
    ),
    rows = await probe();
  assert.ok(rows.length >= 50);
  const bad = rows.filter((r) => ["SERVER ERROR", "CHECK"].includes(verdict(r)));
  assert.deepEqual(bad, [], JSON.stringify(bad));
  for (const name of [
    "me/dashboard",
    "sessions",
    "audit/export",
    "subjects/{id}/erase",
    "admin/reload",
    "staff/worklist",
    "search",
  ]) {
    const r = rows.find((x) => x.endpoint === name);
    assert.ok(
      r && [401, 403, 404, 405].includes(r.get) && [401, 403, 404, 405].includes(r.post),
      `${name}: ${JSON.stringify(r)}`,
    );
    assert.ok(!PUBLIC_BY_DESIGN.has(name));
  }
  assert.match(
    readFileSync(join(ROOT, "documentation/security/ATTACK_SURFACE_MAP.md"), "utf8"),
    /refuses a stranger/,
  );
  for (const f of ["PENTEST_CHECKLIST.md", "PENTEST_REPORT_TEMPLATE.md"])
    assert.ok(existsSync(join(ROOT, "documentation/security", f)));
});
test("INT-211: the timed disaster-recovery drill (release verify, three-store backup, destroy, restore, start, check) passes", async () => {
  const { drill } = await import("../../tools/ops/dr-drill.mjs"),
    r = await drill(30);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.steps.length, 7);
  assert.equal(r.events_after, r.events_before);
  assert.ok(r.total_seconds < 60);
});
test("INT-183: the capacity measurement seeds learners through the real bus, keeps the audit chain valid, and reports storage and read latency", async () => {
  const { measure } = await import("../../tools/load/capacity.mjs"),
    r = await measure(60);
  assert.equal(r.events, 60 * 22);
  assert.ok(r.audit_chain_ok);
  assert.ok(r.db_bytes_per_learner > 1000 && r.db_bytes_per_learner < 500000);
  assert.ok(r.events_per_second > 50);
  for (const v of Object.values(r.reads)) assert.ok(v.p95_ms < 500, JSON.stringify(r.reads));
});
test("INT-182: the soak harness samples memory, heap, descriptors and event-loop delay and fits a trend", async () => {
  const { soak, slope } = await import("../../tools/load/soak.mjs");
  assert.ok(Math.abs(slope([1, 2, 3, 4, 5]) - 1) < 1e-9);
  assert.equal(slope([5, 5, 5, 5]), 0);
  const r = await soak({ minutes: 0.12, concurrency: 4, sampleMs: 700 });
  assert.ok(
    r.samples >= 5 && r.requests > 100 && r.errors === 0,
    JSON.stringify({ s: r.samples, q: r.requests, e: r.errors }),
  );
  assert.ok(r.rss_end_mb > 20 && r.series.every((x) => x.fds > 0));
});
test("the originals are still byte-identical after every test in this file (nothing wrote through a symlink)", () => {
  assert.equal(node(["tools/quality/preservation-gate.mjs"]).status, 0);
});
