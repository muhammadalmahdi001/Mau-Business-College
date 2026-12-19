import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// A44 — every feature has its own service file, a route, a console form; the four routers are mounted. Rules are unit-tested in a44-*-rules.test.ts.
const src = path.resolve(import.meta.dirname, "../src");
const read = (p: string) => fs.readFileSync(path.join(src, p), "utf8");
const FEATURES: Record<string, string> = {
  COL002: "topic-discussion-spaces",
  COL003: "trainer-discussion-prompts",
  COL006: "discussion-attachments",
  COL008: "discussion-notifications",
  COL009: "searchable-discussions",
  COL010: "forum-moderation-queue",
  COL011: "post-reporting",
  COL012: "post-edit-history",
  COL013: "restricted-discussion-access",
  COL014: "anonymous-posting",
  COL015: "graded-discussions",
  COL016: "discussion-rubrics",
  COL017: "peer-interaction-analytics",
  COL018: "group-discussion-spaces",
  COL019: "study-groups-finder",
  COL020: "group-membership-management",
  COL021: "group-assignment-collaboration",
  COL022: "collaborative-document-integration",
  COL023: "shared-project-workspaces",
  COL025: "peer-feedback-rubrics",
  COL026: "group-contribution-records",
  COL027: "collaboration-activity-export",
  COL028: "discussion-conduct-guidelines",
  COL029: "moderation-escalation",
  COL030: "harassment-reporting",
  COL031: "community-guidelines-acknowledgement",
  COL032: "discussion-retention-policies",
  COL033: "team-based-learning",
  COL034: "collaborative-brainstorming",
  COL035: "group-workspace-archival",
  DEV003: "api-authentication-testing",
  DEV004: "api-authorization-testing",
  DEV005: "api-contract-tests",
  DEV010: "integration-sandbox",
  DEV011: "test-data-generation",
  DEV013: "feature-configuration-documentation",
  DEV016: "error-monitoring",
  DEV017: "dependency-inventory",
  DEV018: "software-bill-of-materials",
  DEV019: "dependency-license-review",
  DEV020: "build-and-deployment-automation",
  DEV022: "code-quality-checks",
  DEV023: "static-security-analysis",
  DEV024: "deployment-rollback-support",
  DEV025: "release-notes-generation",
  DEV027: "secret-scanning",
  DEV028: "migration-rollback-planning",
  DEV029: "api-usage-monitoring",
  DEV030: "technical-operations-runbooks",
  EXTN001: "plugin-architecture",
  EXTN002: "extension-permission-model",
  EXTN003: "extension-configuration-management",
  EXTN004: "extension-version-compatibility",
  EXTN005: "extension-security-review",
  EXTN006: "extension-installation-approval",
  EXTN007: "extension-removal-workflows",
  EXTN008: "integration-registry",
  EXTN009: "custom-learning-activity-types",
  EXTN010: "custom-report-definitions",
  EXTN011: "configurable-course-templates",
  EXTN012: "configurable-assessment-templates",
  EXTN013: "configurable-grading-scales",
  EXTN014: "configurable-learning-policies",
  EXTN015: "custom-metadata-fields",
  EXTN017: "custom-notification-templates",
  EXTN019: "future-language-expansion",
  EXTN020: "extension-audit-history",
  MOB025: "mobile-security-controls",
  MOB026: "local-data-protection",
  MOB027: "offline-content-expiry",
  MOB028: "offline-assessment-restrictions",
  MOB029: "supported-device-compatibility",
  MOB030: "mobile-usage-analytics",
};
const router = (c: string) =>
  c.startsWith("COL")
    ? "registry-col44"
    : c.startsWith("DEV")
      ? "registry-dev44"
      : c.startsWith("EXTN")
        ? "registry-extn44"
        : "registry-mob44";
test("A44: 73 service features, each with its own file and header", () => {
  assert.equal(Object.keys(FEATURES).length, 73);
  assert.equal(new Set(Object.values(FEATURES)).size, 73, "one service per feature");
  for (const [code, slug] of Object.entries(FEATURES)) {
    const f = `lib/${slug}-service.ts`;
    assert.ok(fs.existsSync(path.join(src, f)), `${code}: ${f} missing`);
    const t = read(f);
    assert.ok(t.split("\n")[0].includes(`A44 ${code}`), `${code}: header comment`);
    assert.ok(/^export (async )?function|^export const/m.test(t), `${code}: exports`);
  }
});
test("A44: each service is imported by its router and called by at least one endpoint", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const r = read(`routes/${router(code)}.ts`);
    assert.ok(r.includes(`lib/${slug}-service.js`), `${code}: ${slug} not imported`);
    const alias = new RegExp(`import \\* as (\\w+) from "\\.\\./lib/${slug}-service\\.js"`).exec(
      r,
    )?.[1];
    assert.ok(
      alias && new RegExp(`\\b${alias}\\.`).test(r.replace(/^import.*$/gm, "")),
      `${code}: ${slug} is never called by a route`,
    );
  }
});
test("A44: routers are mounted, errors and usage hooks are installed, sweeps start, and the console lists every code", () => {
  const idx = read("index.ts");
  for (const m of ["col44", "dev44", "extn44", "mob44"])
    assert.ok(idx.includes(`/api/registry-${m}`), m);
  assert.ok(
    idx.includes("apiUsageMiddleware()") &&
      idx.includes("errorMonitorHook()") &&
      idx.includes("startA44Sweep()"),
  );
  assert.ok(
    idx.indexOf("errorMonitorHook()") < idx.indexOf("app.use(errorHandler)"),
    "error monitor must run before the error handler",
  );
  const consoleSrc = fs.readFileSync(
    path.resolve(src, "../../frontend/src/pages/admin/AdminA44Console.tsx"),
    "utf8",
  );
  for (const code of Object.keys(FEATURES))
    assert.ok(consoleSrc.includes(`"code": "${code}"`), `${code} has no console form`);
  const app = fs.readFileSync(path.resolve(src, "../../frontend/src/App.tsx"), "utf8");
  assert.ok(app.includes("/admin/a44-console") && app.includes("/live/:sessionId/whiteboard"));
});
test("A44: no service is a bare CRUD wrapper (each carries rules or checks)", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const t = read(`lib/${slug}-service.ts`);
    assert.ok(
      /fail\(|must[A-Z]\w+\(|a44-(col|dev|extn|mob)-rules|from "\.\/[\w-]+-service\.js"/.test(t),
      `${code}: ${slug} has no rule or guard`,
    );
  }
});
test("A44: migration creates every model the schema declares", () => {
  const schema = fs.readFileSync(path.resolve(src, "../prisma/schema.prisma"), "utf8");
  const mig = fs.readFileSync(
    path.resolve(src, "../prisma/migrations/20261110090000_a44_registry_ops/migration.sql"),
    "utf8",
  );
  const models = [...schema.matchAll(/^model (A44\w+) \{/gm)].map((m) => m[1]);
  assert.equal(models.length, 40);
  for (const m of models) assert.ok(mig.includes(`"${m}"`), `${m} not in migration`);
});
test("A44: raw (unauthenticated) routes are limited to the privacy-safe probes and the sandbox key route", () => {
  const allowed: Record<string, RegExp> = {
    "routes/registry-mob44.ts": /^\/compatibility\/(requirements|probe)$|^\/analytics\/track$/,
    "routes/registry-dev44.ts": /^\/sandbox\/data$/,
  };
  for (const [f, re] of Object.entries(allowed))
    for (const m of read(f).matchAll(/^R\.(get|post|put|delete)\("([^"]+)"/gm))
      assert.ok(re.test(m[2]), `unexpected raw route ${m[2]} in ${f}`);
  for (const f of ["routes/registry-col44.ts", "routes/registry-extn44.ts"])
    assert.equal(
      [...read(f).matchAll(/^R\.(get|post|put|delete)\(/gm)].length,
      0,
      `${f} must use ep()`,
    );
});
test("A44: the sweep calls only services that exist, and every ep() route in the four routers has a role argument", () => {
  const sw = read("lib/a44-sweep.ts");
  for (const m of sw.matchAll(/import\("\.\/([\w-]+)\.js"\)/g))
    assert.ok(fs.existsSync(path.join(src, "lib", m[1] + ".ts")), `${m[1]} missing`);
  for (const f of ["col44", "dev44", "extn44", "mob44"]) {
    const r = read(`routes/registry-${f}.ts`);
    const calls = [
      ...r.matchAll(/^ep\(R, "(get|post|put|delete)", "([^"]+)", (\[[^\]]*\]|\w+),/gm),
    ];
    assert.ok(calls.length > 20);
    for (const c of calls)
      assert.ok(
        /^(\[\]|T|D|ADM|STAFF|\["[A-Z_"', ]+\])$/.test(c[3].trim()),
        `${f} ${c[2]}: odd role argument ${c[3]}`,
      );
  }
});
test("A44: LIVE015 whiteboard canvas, geometry helpers and the phone-side module exist", () => {
  const fe = path.resolve(src, "../../frontend/src");
  for (const f of [
    "components/live/WhiteboardCanvas.tsx",
    "lib/whiteboard-geometry.ts",
    "pages/LiveWhiteboardPage.tsx",
    "lib/a44-client.ts",
  ])
    assert.ok(fs.existsSync(path.join(fe, f)), f);
  const c = fs.readFileSync(path.join(fe, "components/live/WhiteboardCanvas.tsx"), "utf8");
  assert.ok(
    c.includes("/sessions/${sessionId}/whiteboard") &&
      c.includes("replay(") &&
      c.includes('send("undo"'),
  );
});
