import test from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/lib/a44-dev-rules.js";
const d = (s: string) => new Date(s);
const lock = {
  packages: {
    "": { version: "1.0.0" },
    "node_modules/express": {
      version: "4.19.0",
      license: "MIT",
      integrity: "sha512-AAAA",
      resolved: "https://r/x",
    },
    "node_modules/@scope/pkg": { version: "1.2.3", dev: true, license: "Apache-2.0" },
    "node_modules/express/node_modules/qs": {
      version: "6.0.0",
      license: "BSD-3-Clause",
      resolved: "https://r/q",
    },
    "node_modules/qs": { version: "6.1.0" },
  },
};
test("DEV017 inventory", () => {
  const p = V.parseLock(lock as never, new Set(["express"]));
  assert.equal(p.length, 4);
  assert.equal(p.find((x) => x.name === "express")?.direct, true);
  assert.equal(p.find((x) => x.name === "qs" && x.version === "6.0.0")?.direct, false);
  const s = V.inventorySummary(p);
  assert.equal(s.total, 4);
  assert.equal(s.unique, 3);
  assert.equal(s.development, 1);
  assert.equal(s.duplicatedVersions[0].name, "qs");
  assert.equal(s.withoutIntegrity, 1);
  assert.equal(s.withoutLicence, 1);
});
test("DEV018 SBOM", () => {
  const p = V.parseLock(lock as never, new Set(["express"]));
  const bom = V.cycloneDx(p, { name: "api", version: "1.0.0", at: d("2026-01-01") });
  assert.equal(bom.bomFormat, "CycloneDX");
  assert.equal(bom.components.length, 4);
  assert.equal(V.purl("@scope/pkg", "1.2.3"), "pkg:npm/%40scope/pkg@1.2.3");
  assert.equal(bom.components.find((c) => c.name === "@scope/pkg")?.scope, "excluded");
  assert.match(bom.serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.deepEqual(V.sbomProblems(bom), []);
  assert.ok(V.sbomProblems({ ...bom, components: [bom.components[0], bom.components[0]] }).length);
  const same = V.cycloneDx(p, { name: "api", version: "1.0.0", at: d("2026-01-01") });
  assert.equal(same.serialNumber, bom.serialNumber);
});
test("DEV019 licences", () => {
  assert.equal(V.licenceVerdict("MIT"), "allowed");
  assert.equal(V.licenceVerdict("(MIT OR GPL-3.0)"), "allowed");
  assert.equal(V.licenceVerdict("MIT AND GPL-3.0"), "denied");
  assert.equal(V.licenceVerdict("AGPL-3.0-only"), "denied");
  assert.equal(V.licenceVerdict("MPL-2.0"), "review");
  assert.equal(V.licenceVerdict(null), "unknown");
  assert.equal(V.licenceVerdict("SomethingNew-1.0"), "unknown");
  const r = V.licenceReview([
    {
      name: "a",
      version: "1",
      dev: false,
      direct: true,
      license: "MIT",
      resolved: null,
      integrity: null,
      optional: false,
    },
    {
      name: "b",
      version: "1",
      dev: false,
      direct: true,
      license: "GPL-3.0",
      resolved: null,
      integrity: null,
      optional: false,
    },
    {
      name: "c",
      version: "1",
      dev: true,
      direct: true,
      license: "GPL-3.0",
      resolved: null,
      integrity: null,
      optional: false,
    },
  ]);
  assert.equal(r.checked, 2);
  assert.equal(r.denied, 1);
  assert.equal(r.passes, false);
});
test("DEV027 secrets", () => {
  const key = "AKIA" + "ABCDEFGHIJKLMNOP";
  assert.equal(V.scanSecrets("a.ts", `const k = "${key}";`)[0].rule, "aws-access-key");
  assert.equal(V.scanSecrets("a.ts", "-----BEGIN RSA PRIVATE KEY-----")[0].severity, "high");
  assert.equal(
    V.scanSecrets("a.ts", 'const url = "postgres://user:Sup3rSecret@db.internal/app";')[0].rule,
    "db-url-with-password",
  );
  assert.equal(V.scanSecrets("a.ts", 'password = "changeme-please-now"').length, 0);
  assert.equal(V.scanSecrets("a.ts", "const s = process.env.JWT_SECRET;").length, 0);
  assert.equal(
    V.scanSecrets("a.ts", 'const apiKey = "k8f3Jd92LmQp7Zx1Vb";')[0].rule,
    "hardcoded-secret",
  );
  assert.equal(V.redact("AKIAABCDEFGHIJKLMNOP"), "AKIA…****");
  assert.ok(!V.scanSecrets("a.ts", `const k = "${key}";`)[0].preview.includes("ABCDEFGH"));
  assert.equal(V.secretFileSkipped("node_modules/x/a.ts"), true);
  assert.equal(V.secretFileSkipped("package-lock.json"), true);
  assert.equal(V.secretFileSkipped("src/a.ts"), false);
});
test("DEV023 static security", () => {
  const f = V.staticSecurity(
    "src/a.ts",
    'eval(x);\nconst r = { rejectUnauthorized: false };\nawait prisma.$queryRawUnsafe(q);\nexec(`ls ${dir}`);\nconst t = "token" + Math.random();\n// eval(commented)',
  );
  assert.deepEqual(f.map((x) => x.rule).sort(), [
    "eval",
    "exec-template",
    "random-token",
    "raw-sql-unsafe",
    "tls-off",
  ]);
  assert.equal(V.staticSecurity("tests/a.test.ts", "eval(x)").length, 0);
  assert.equal(V.staticSecurity("src/b.ts", 'fetch("http://localhost:3000")').length, 0);
  assert.equal(
    V.staticSecurity("src/b.ts", 'fetch("http://api.vendor.com/x")')[0].rule,
    "http-url",
  );
  assert.equal(
    V.staticSecurity("src/b.ts", 'const q = "SELECT * FROM t WHERE id=" + id;')[0].rule,
    "sql-concat",
  );
});
test("DEV022 quality", () => {
  const q = V.codeQuality(
    "a.ts",
    "// TODO a\n// FIXME b\nconst x: any = 1; const y = z as any;\ntry {} catch {}\nconsole.log(1);\n// @ts-ignore\n",
  );
  assert.equal(q.todo, 2);
  assert.equal(q.anyCount, 2);
  assert.equal(q.emptyCatch, 1);
  assert.equal(q.consoleLogs, 1);
  assert.equal(q.tsIgnore, 1);
  assert.equal(V.qualityFindings(q).length, 0);
  const bad = { ...q, anyCount: 99, emptyCatch: 9, lines: 5000 };
  assert.deepEqual(
    V.qualityFindings(bad)
      .map((x) => x.rule)
      .sort(),
    ["any-types", "empty-catch", "file-size"],
  );
  assert.ok(V.qualityScore([q]) > V.qualityScore([bad]));
  assert.equal(V.qualityScore([]), 100);
});
test("DEV028 rollback SQL", () => {
  const up = `CREATE TABLE "A" ("id" TEXT);\nCREATE UNIQUE INDEX "A_id_key" ON "A"("id");\nALTER TABLE "B" ADD COLUMN "c" TEXT;\nALTER TABLE "B" ADD CONSTRAINT "B_fk" FOREIGN KEY ("c") REFERENCES "A"("id");\nCREATE TYPE "Kind" AS ENUM ('x');\nALTER TYPE "Kind" ADD VALUE 'y';\nDROP TABLE "Old";\nUPDATE "B" SET "c"='1';`;
  const r = V.downSql(up);
  const lines = r.sql.split("\n");
  assert.equal(lines[0], 'DROP TYPE IF EXISTS "Kind";');
  assert.ok(lines.includes('DROP TABLE IF EXISTS "A" CASCADE;'));
  assert.ok(lines.includes('ALTER TABLE "B" DROP COLUMN IF EXISTS "c";'));
  assert.ok(lines.includes('ALTER TABLE "B" DROP CONSTRAINT IF EXISTS "B_fk";'));
  assert.ok(
    lines.indexOf('ALTER TABLE "B" DROP COLUMN IF EXISTS "c";') <
      lines.indexOf('DROP TABLE IF EXISTS "A" CASCADE;'),
  );
  assert.equal(r.irreversible.length, 3);
  assert.equal(V.downSql("-- only a comment\n").sql, "");
  assert.deepEqual(V.migrationOrderProblems(["20260101000000_a", "20260102000000_b"]), []);
  assert.ok(V.migrationOrderProblems(["20260102000000_b", "20260101000000_a"]).length);
  assert.ok(V.migrationOrderProblems(["init"]).length);
});
const spec = {
  paths: {
    "/api/auth/login": {
      post: {
        security: [],
        "x-guard": "signed/token",
        responses: { "200": {}, "400": { $ref: "#/components/responses/Error" } },
        requestBody: {},
      },
    },
    "/api/secret": { get: { security: [], responses: { "200": {} } } },
    "/api/admin/users/{id}": {
      delete: {
        security: [{ bearer: [] }],
        "x-guard": "auth",
        parameters: [],
        responses: { "200": {}, "401": {} },
      },
    },
    "/api/finance/fees": {
      get: {
        security: [{ bearer: [] }],
        "x-guard": "role",
        responses: { "200": {}, "401": {}, "403": {} },
      },
    },
    "/api/other": {
      get: { security: [{ bearer: [] }], "x-guard": "NONE", responses: { "200": {} } },
    },
  },
};
test("DEV003-005 API audits", () => {
  const ops = V.opsOf(spec as never);
  assert.equal(ops.length, 5);
  const a = V.authFindings(ops);
  assert.ok(a.some((f) => f.rule === "no-auth" && f.file === "/api/secret"));
  assert.ok(!a.some((f) => f.file === "/api/auth/login"));
  assert.ok(a.some((f) => f.rule === "guard-unknown" && f.file === "/api/other"));
  assert.ok(a.some((f) => f.rule === "no-401"));
  const z = V.authorizationFindings(ops);
  assert.ok(
    z.some(
      (f) =>
        f.rule === "sensitive-no-role" &&
        f.file === "/api/admin/users/{id}" &&
        f.severity === "high",
    ),
  );
  assert.ok(!z.some((f) => f.file === "/api/finance/fees" && f.rule === "sensitive-no-role"));
  assert.equal(V.authzMatrix(ops)[0].count >= 1, true);
  const c = V.contractFindings(ops, {});
  assert.ok(c.some((f) => f.rule === "missing-path-param"));
  assert.ok(c.some((f) => f.rule === "no-error-schema"));
  assert.equal(V.pathToUrl("/a/{id}/b/{x}"), "/a/sample-id/b/sample-x");
  assert.equal(V.judgeProbe("op", [401], 401).ok, true);
  assert.equal(V.judgeProbe("op", [401], 200).ok, false);
  assert.equal(V.judgeProbe("op", [401], null).ok, false);
  const schema = {
    type: "object",
    required: ["message"],
    properties: {
      message: { type: "string" },
      n: { type: "integer" },
      tags: { type: "array", items: { type: "string" } },
      kind: { enum: ["a", "b"] },
    },
  };
  assert.deepEqual(V.validateJson({ message: "x", n: 1, tags: ["a"], kind: "a" }, schema), []);
  assert.equal(V.validateJson({ n: 1.5 }, schema).length, 2);
  assert.ok(V.validateJson({ message: "x", tags: [1] }, schema)[0].includes("tags[0]"));
  assert.ok(V.validateJson({ message: "x", kind: "z" }, schema)[0].includes("not one of"));
  assert.ok(V.validateJson("x", schema)[0].includes("expected object"));
});
test("DEV016 error grouping", () => {
  const a = V.fingerprint("User 123 not found", "Error\n    at find (src/a.ts:10:5)"),
    b = V.fingerprint("User 987 not found", "Error\n    at find (src/a.ts:99:1)"),
    c = V.fingerprint("Other thing", "Error\n    at find (src/a.ts:10:5)");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.length, 16);
  const s = V.scrubError("Bearer abc.def.ghi failed for jo@x.com password=hunter2");
  assert.ok(!s.includes("abc.def") && !s.includes("jo@x.com") && !s.includes("hunter2"));
  assert.equal(V.errorStatusNext("open", "resolved"), true);
  assert.equal(V.errorStatusNext("resolved", "ignored"), false);
  assert.equal(V.isRegression("resolved"), true);
});
test("DEV029 API usage", () => {
  assert.equal(V.hourKey(d("2026-03-04T05:06:07Z")), "2026-03-04T05");
  assert.equal(
    V.routeKey("/api/courses/cabcdefghijklmnopqrstuvwx/lessons/42?x=1"),
    "/api/courses/:id/lessons/:n",
  );
  assert.equal(V.routeKey("/api/students/0123456789abcdef"), "/api/students/:id");
  const rows = [
    { route: "/a", method: "GET", hour: "h1", calls: 100, errors: 0, slow: 0, totalMs: 5000 },
    { route: "/a", method: "GET", hour: "h2", calls: 100, errors: 0, slow: 0, totalMs: 5000 },
    { route: "/b", method: "POST", hour: "h2", calls: 10, errors: 5, slow: 3, totalMs: 40_000 },
  ];
  const r = V.usageReport(rows);
  assert.equal(r.totalCalls, 210);
  assert.equal(r.busiest[0].route, "/a");
  assert.equal(r.busiest[0].avgMs, 50);
  assert.equal(r.slowest[0].route, "/b");
  assert.equal(r.failing[0].errorRate, 50);
  const an = V.usageAnomalies(
    [
      { route: "/a", method: "GET", hour: "h1", calls: 10, errors: 0, slow: 0, totalMs: 0 },
      { route: "/a", method: "GET", hour: "h2", calls: 500, errors: 200, slow: 0, totalMs: 0 },
    ],
    "h2",
  );
  assert.deepEqual(an.map((x) => x.kind).sort(), ["error-spike", "traffic-spike"]);
});
test("DEV011/010 test data", () => {
  const a = V.generateTestData("seed1", { students: 5, courses: 2 }),
    b = V.generateTestData("seed1", { students: 5, courses: 2 }),
    c = V.generateTestData("seed2", { students: 5, courses: 2 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.students, c.students);
  assert.equal(a.scores.length, 10);
  assert.ok(
    a.students.every((s) => s.email.endsWith("@sandbox.invalid") && s.regNo.startsWith("TEST/")),
  );
  assert.ok(a.scores.every((s) => s.cat <= 30 && s.exam <= 70));
  assert.equal(V.generateTestData("s", { students: 99999 }).students.length, 2000);
  assert.ok(V.testDataProblems({ students: 3000 }).length);
  assert.equal(V.hashKey("a"), V.hashKey("a"));
  assert.equal(V.sandboxKeyShape("sbx_" + "a".repeat(40)), true);
  assert.equal(V.sandboxKeyShape("sbx_short"), false);
});
test("DEV013/030 docs and runbooks", () => {
  const u = V.envUsage([
    { file: "a.ts", text: "process.env.A ?? 1; process.env.B; process.env.A" },
    { file: "b.ts", text: "process.env.B || 'x'" },
  ]);
  assert.deepEqual(
    u.map((x) => [x.name, x.hasDefault]),
    [
      ["A", true],
      ["B", true],
    ],
  );
  assert.deepEqual([...V.envExampleNames("# comment\nA=1\n#B=2\nlower=3")].sort(), ["A", "B"]);
  const rb = [
    {
      id: "R1",
      title: "t",
      severity: "sev1" as const,
      when: "w",
      steps: ["a", "b"],
      verify: "v",
      owner: "o",
    },
  ];
  assert.ok(V.runbookProblems(rb).some((p) => /rollback/.test(p)));
  assert.equal(V.runbookProblems([{ ...rb[0], rollback: "r" }]).length, 0);
  assert.ok(V.runbookProblems([{ ...rb[0], rollback: "r", steps: ["a"] }]).length);
  assert.match(V.runbookMarkdown([{ ...rb[0], rollback: "r" }]), /## R1: t \(sev1\)/);
});
test("DEV020/024/025 release", () => {
  const ok = V.releaseReadiness(
    { scripts: { build: "x", start: "y", test: "z" } },
    {
      dockerfile: true,
      compose: true,
      workflow: true,
      preflight: true,
      entrypoint: true,
      envExample: true,
      migrations: 3,
    },
  );
  assert.equal(ok.ready, true);
  assert.equal(ok.score, 100);
  const bad = V.releaseReadiness(
    {},
    {
      dockerfile: false,
      compose: true,
      workflow: true,
      preflight: true,
      entrypoint: true,
      envExample: true,
      migrations: 0,
    },
  );
  assert.equal(bad.ready, false);
  assert.equal(bad.checks.filter((c) => !c.ok).length, 5);
  assert.equal(
    V.deployPlan("1.0.0", true).some((s) => /migrate deploy/.test(s.cmd)),
    true,
  );
  assert.equal(
    V.deployPlan("1.0.0", false).some((s) => /migrate deploy/.test(s.cmd)),
    false,
  );
  assert.equal(V.semverOk("1.2.3"), true);
  assert.equal(V.semverOk("1.2"), false);
  const live = [
    { version: "1.3.0", migrations: ["m3"] },
    { version: "1.2.0", migrations: ["m2", "m2b"] },
    { version: "1.1.0", migrations: ["m1"] },
  ];
  assert.deepEqual(V.rollbackPlan(live, "1.1.0"), {
    ok: true,
    reason: "",
    undo: ["m3", "m2", "m2b"],
    releases: ["1.3.0", "1.2.0"],
  });
  assert.equal(V.rollbackPlan(live, "9.9.9").ok, false);
  const notes = V.releaseNotes(
    "1.4.0",
    [
      { code: "COL002", feature: "Topics", module: "Collaboration" },
      { code: "DEV003", feature: "Auth tests", module: "Developer" },
    ],
    ["Fixed a bug"],
    d("2026-11-11"),
  );
  assert.match(notes, /# Release 1.4.0 \(2026-11-11\)/);
  assert.match(notes, /## Collaboration\n- COL002: Topics/);
  assert.match(notes, /## Fixes\n- Fixed a bug/);
  assert.deepEqual(V.parseCsv('a,b\n1,"x, y"\n2,"q ""z"""\n'), [
    ["a", "b"],
    ["1", "x, y"],
    ["2", 'q "z"'],
  ]);
});
