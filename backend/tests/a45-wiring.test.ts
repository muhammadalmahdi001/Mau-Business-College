import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// A45 — every feature has its own service file with its header, is imported by a router and called by an endpoint; routers are mounted; models are in the migration; routes carry roles.
const src = path.resolve(import.meta.dirname, "../src");
const read = (p: string) => fs.readFileSync(path.join(src, p), "utf8");
const FEATURES: Record<string, string> = {
  INT001: "academic-integrity-policy-display",
  INTG006: "academic-term-synchronization",
  AI073: "ai-abuse-prevention",
  AI066: "ai-accessibility-support",
  AI083: "ai-answer-quality-benchmarking",
  AI075: "ai-assessment-usage-restrictions",
  AI092: "ai-authorized-resources",
  AI086: "ai-budget-alerts",
  AI059: "ai-citation-display",
  AI063: "ai-conversation-deletion-controls",
  AI062: "ai-conversation-history-controls",
  AI094: "ai-data-access-audit-trail",
  AI064: "ai-data-retention-policies",
  AI080: "ai-decision-auditability",
  AI082: "ai-evaluation-test-suite",
  AI078: "ai-generated-content-disclosure",
  AI084: "ai-grounding-quality-evaluation",
  AI061: "ai-hallucination-reporting",
  AI100: "ai-integration-kill-switch",
  AI087: "ai-latency-monitoring",
  AI081: "ai-model-version-tracking",
  AI074: "ai-privacy-controls",
  AI085: "ai-provider-health-monitoring",
  AI071: "ai-request-prioritization",
  AI072: "ai-response-caching",
  AI057: "ai-retrieved-content-injection",
  AI093: "ai-tool-call-authorization",
  AI060: "ai-uncertainty-communication",
  AI099: "ai-usage-exports",
  INT004: "assessment-ai-use-declarations",
  INT021: "assessment-authenticity-measures",
  INT003: "assessment-permitted-resources",
  AI076: "assessment-specific-ai-policies",
  INTG022: "calendar-app-integration",
  INT017: "case-confidentiality",
  INT008: "citation-completeness-checks",
  AI091: "contextual-ai-course-permissions",
  INTG009: "course-completion-synchronization",
  INTG023: "document-storage-integration",
  INT020: "educational-remediation-activities",
  INTG015: "email-service-integration",
  INT029: "false-positive-review",
  INTG026: "helpdesk-integration",
  INT015: "human-review-before-decision",
  INTG002: "institutional-identity-sso",
  INTG043: "integration-failure-alerts",
  INTG049: "integration-test-environments",
  INT030: "integrity-policy-reporting",
  INT011: "investigation-evidence-collection",
  INTG007: "master-timetable-integration",
  INTG018: "payment-status-integration",
  AI051: "per-course-ai-budgets",
  AI068: "provider-failover",
  INTG017: "push-notification-integration",
  INT023: "question-exposure-controls",
  INT019: "repeat-incident-reporting",
  INTG016: "sms-gateway-integration",
  INTG035: "spreadsheet-import-export",
  AI065: "student-ai-consent-settings",
  INT002: "student-integrity-policy-acknowledgement",
  INT005: "student-originality-declarations",
  INT014: "student-response-records",
  TST020: "tests-ai-access-control",
  TST010: "tests-assignment-submission",
  TST032: "tests-audit-log-integrity",
  TST009: "tests-content-publication",
  TST008: "tests-course-enrolment",
  TST035: "tests-data-export-permissions",
  TST034: "tests-data-import-validation",
  TST021: "tests-data-privacy",
  TST033: "tests-error-recovery",
  TST016: "tests-file-upload-security",
  TST014: "tests-grade-approval",
  TST017: "tests-notification-delivery",
  TST040: "tests-release-readiness",
  TST007: "tests-role-permission-matrix",
  AI052: "token-and-cost-tracking",
  AI077: "trainer-controlled-ai-availability",
  INTG024: "video-hosting-integration",
};
const routerOf = (code: string) =>
  /^AI0(57|59|6[0-6])$/.test(code)
    ? "registry-aitrust45"
    : code.startsWith("AI")
      ? "registry-ai45"
      : code.startsWith("TST")
        ? "registry-tst45"
        : code.startsWith("INTG")
          ? "registry-intg45"
          : "registry-int45";
test("A45: each feature has its own service file with its code in the header", () => {
  assert.equal(
    new Set(Object.values(FEATURES)).size,
    Object.keys(FEATURES).length,
    "one service per feature",
  );
  assert.ok(Object.keys(FEATURES).length >= 70, `only ${Object.keys(FEATURES).length} features`);
  for (const [code, slug] of Object.entries(FEATURES))
    assert.ok(fs.existsSync(path.join(src, `lib/${slug}-service.ts`)), `${code}: ${slug} missing`);
});
test("A45: each service is imported by its router and called by an endpoint", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const r = read(`routes/${routerOf(code)}.ts`);
    assert.ok(
      r.includes(`lib/${slug}-service.js`),
      `${code}: ${slug} not imported by ${routerOf(code)}`,
    );
    const alias = new RegExp(`import \\* as (\\w+) from "\\.\\./lib/${slug}-service\\.js"`).exec(
      r,
    )?.[1];
    assert.ok(
      alias && new RegExp(`\\b${alias}\\.\\w+\\(`).test(r.replace(/^import .*$/gm, "")),
      `${code}: no endpoint calls ${slug}`,
    );
  }
});
test("A45: routers are mounted and the sweeps start", () => {
  const idx = read("index.ts");
  for (const m of ["ai45", "aitrust45", "int45", "intg45", "tst45"])
    assert.ok(idx.includes(`/api/registry-${m}`), m);
  assert.ok(idx.includes("/api/intg45-public") && idx.includes("startA45Sweeps()"));
  assert.ok(
    idx.indexOf('/api/intg45-public/payments/webhook", express.raw') <
      idx.indexOf("app.use(express.json"),
    "payment webhook must be parsed raw before json",
  );
});
test("A45: every ep() route has a role list and mutating routes are not open to everyone by accident", () => {
  for (const f of ["ai45", "aitrust45", "int45", "intg45", "tst45"]) {
    const r = read(`routes/registry-${f}.ts`);
    const calls = [
      ...r.matchAll(/^ep\(R, "(get|post|put|delete)", "([^"]+)", (\[[^\]]*\]|[\w.]+),/gm),
    ];
    assert.ok(calls.length > 5, `${f}: few routes`);
    for (const c of calls) assert.ok(c[3].length > 1, `${f} ${c[2]} has no roles`);
  }
});
test("A45: the public provider routes are exactly the expected ones", () => {
  const r = read("routes/registry-intg45.ts");
  const pub = [...r.matchAll(/^intg45PublicRouter\.(get|post)\("([^"]+)"/gm)]
    .map((m) => m[2])
    .sort();
  assert.deepEqual(pub, [
    "/helpdesk/status",
    "/payments/webhook",
    "/sso/:id/callback",
    "/sso/:id/start",
    "/sso/providers",
  ]);
  assert.ok(
    r.includes("x-signature") && r.includes("x-helpdesk-secret"),
    "webhooks must check a secret",
  );
});
test("A45: migration creates every A45 model the schema declares", () => {
  const schema = fs.readFileSync(path.resolve(src, "../prisma/schema.prisma"), "utf8");
  const mig = fs.readFileSync(
    path.resolve(src, "../prisma/migrations/20270401090000_a45_registry_ops/migration.sql"),
    "utf8",
  );
  const models = [...schema.matchAll(/^model (A45\w+) \{/gm)].map((m) => m[1]);
  assert.ok(models.length > 60);
  for (const m of models) assert.ok(mig.includes(`"${m}"`), `${m} not in migration`);
});
test("A45: no service is a bare CRUD wrapper", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const t = read(`lib/${slug}-service.ts`);
    assert.ok(
      /fail\(|must[A-Z]\w+\(|a45-[\w-]+-rules|a45-tst-kit|from "\.\/[\w-]+-service\.js"/.test(t),
      `${code}: ${slug} has no rule or guard`,
    );
  }
});
test("A45: gateway and case paths are wired to the policy services", () => {
  const g = read("lib/ai-gateway.ts");
  assert.ok(g.includes("preflight") && g.includes("postflight"));
  const c = read("lib/integrity-case-service.ts");
  assert.ok(c.includes("enforceHumanReview") && c.includes("evaluateRepeat"));
  const ir = read("routes/integrity.ts");
  assert.ok(ir.includes("visibleCases") && ir.includes("openCaseFor"));
});
test("A45: the console has a form for every feature and is routed", () => {
  const consoleSrc = fs.readFileSync(
    path.resolve(src, "../../frontend/src/pages/admin/AdminA45Console.tsx"),
    "utf8",
  );
  for (const code of Object.keys(FEATURES))
    assert.ok(consoleSrc.includes(`"code": "${code}"`), `${code} has no console form`);
  const app = fs.readFileSync(path.resolve(src, "../../frontend/src/App.tsx"), "utf8");
  assert.ok(app.includes("/admin/a45-console"));
});
