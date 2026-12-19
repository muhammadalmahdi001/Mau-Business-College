import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// A46 — every feature has its own service file with its header, is imported by a router and called by an endpoint; routers are mounted; models are in the migration; callbacks are signed; the console has a form for each.
const src = path.resolve(import.meta.dirname, "../src");
const read = (p: string) => fs.readFileSync(path.join(src, p), "utf8");
const FEATURES: Record<string, string> = {
  AI002: "ai-powered-course-content-search",
  AI008: "ai-generated-flashcards",
  AI009: "ai-generated-revision-summaries",
  AI011: "ai-generated-glossary-explanations",
  AI012: "ai-generated-concept-comparisons",
  AI013: "ai-generated-worked-examples",
  AI016: "adaptive-learning-recommendations",
  AI018: "learning-resource-recommendations",
  AI019: "question-difficulty-adaptation",
  AI020: "language-simplification",
  AI021: "ai-assisted-translation",
  AI022: "ai-assisted-transcription",
  AI023: "ai-assisted-captions",
  AI024: "ai-assisted-note-generation",
  AI026: "ai-assisted-lesson-drafting",
  AI027: "learning-outcome-mapping",
  AI029: "distractor-generation",
  AI030: "rubric-drafting",
  AI033: "competency-evidence-organization",
  AI034: "student-progress-summaries",
  AI036: "curriculum-coverage-analysis",
  AI037: "resource-metadata-extraction",
  AI038: "content-tagging",
  AI039: "duplicate-content-detection",
  AI040: "content-accessibility-review",
  AI041: "content-quality-checks",
  AI042: "student-support-responses",
  AI043: "question-bank-classification",
  AI044: "examination-blueprinting",
  AI045: "learning-analytics-explanations",
  AI088: "ai-fairness-evaluation",
  AI089: "alternative-explanations",
  AI095: "learning-plan-approval",
  AI096: "assessment-content-approval",
  AI097: "student-faq-search",
  AI098: "multilingual-ai-support",
  INT024: "authorised-examination-browser-integration",
  INT026: "privacy-aware-proctoring-integration",
  INT027: "proctoring-consent-and-disclosure",
  INT028: "accessibility-alternatives-to-proctoring",
  INTG012: "virtual-ict-laboratory-integration",
  INTG027: "external-assessment-system-integration",
  INTG028: "standards-based-learning-tool-integration",
  INTG031: "lti-integration",
  INTG032: "qti-assessment-import-export",
  INTG033: "ims-common-cartridge-support",
  TST004: "tests-end-to-end",
  TST012: "tests-examination-workflow",
  TST015: "tests-competency-workflow",
  TST019: "tests-ai-provider-failure",
  TST022: "tests-backup-restoration",
  TST023: "tests-accessibility",
  TST024: "tests-mobile-responsiveness",
  TST025: "tests-cross-browser",
  TST026: "tests-low-bandwidth",
  TST027: "tests-concurrent-user-load",
  TST028: "tests-examination-peak-load",
  TST036: "tests-security-vulnerability",
  TST037: "tests-disaster-recovery",
  TST038: "tests-performance-regression",
  TST039: "tests-user-acceptance",
};
const routerOf = (code: string) =>
  code.startsWith("AI")
    ? "registry-ai46"
    : code.startsWith("TST")
      ? "registry-tst46"
      : code.startsWith("INTG")
        ? "registry-intg46"
        : "registry-int46";
test("A46: each feature has its own service file with its code in the header", () => {
  assert.equal(
    new Set(Object.values(FEATURES)).size,
    Object.keys(FEATURES).length,
    "one service per feature",
  );
  assert.equal(Object.keys(FEATURES).length, 61);
  for (const [code, slug] of Object.entries(FEATURES))
    assert.ok(read(`lib/${slug}-service.ts`).startsWith(`// A46 ${code} `), `${code} header`);
});
test("A46: each service is imported by its router and called by an endpoint", () => {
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
      alias &&
        new RegExp(`=> (?:await )?${alias}\\.|\\b${alias}\\.\\w+\\(`).test(
          r.replace(/^import .*$/gm, ""),
        ),
      `${code}: no endpoint calls ${slug}`,
    );
  }
});
test("A46: routers are mounted", () => {
  const idx = read("index.ts");
  for (const m of ["ai46", "int46", "intg46", "tst46"])
    assert.ok(idx.includes(`/api/registry-${m}`), m);
  assert.ok(idx.includes("/api/registry-intg46-public"));
});
test("A46: callbacks are read raw before express.json", () => {
  const idx = read("index.ts");
  const raw = idx.indexOf("registry-intg46-public/${p}");
  assert.ok(raw > 0 && raw < idx.indexOf("app.use(express.json"));
  for (const p of ["ext-assess/results", "labs/callback", "proctor/callback"])
    assert.ok(idx.includes(p), p);
});
test("A46: every ep() route has a role list", () => {
  for (const f of ["ai46", "int46", "intg46", "tst46"]) {
    const r = read(`routes/registry-${f}.ts`);
    const calls = [
      ...r.matchAll(
        /^ep\(R, "(get|post|put|delete)", "([^"]+)", (\[[^\]]*\]|[\w.()]+(?: as const)?|\.\.\.[^,]+),/gm,
      ),
    ];
    assert.ok(calls.length > 5, `${f}: few routes`);
    for (const c of calls) assert.ok(c[3] && c[3] !== "[]", `${f} ${c[2]}: no roles`);
  }
});
test("A46: the public routes are exactly the expected ones and the signed ones check a signature", () => {
  const r = read("routes/registry-intg46.ts");
  const pub = [...r.matchAll(/\bP\.(get|post)\("([^"]+)"/g)].map((m) => m[2]).sort();
  assert.deepEqual(
    pub,
    [
      "/ext-assess/results",
      "/labs/callback",
      "/lti/auth",
      "/lti/auth",
      "/lti/jwks",
      "/proctor/callback",
    ].sort(),
  );
  assert.ok(r.includes("x-signature") && r.includes("x-timestamp"));
  assert.ok(
    /verifyExt\(/.test(read("lib/external-assessment-system-integration-service.ts")) &&
      /verifyLab\(|signLab\(|hmac|Hmac/i.test(
        read("lib/virtual-ict-laboratory-integration-service.ts"),
      ),
  );
});
test("A46: migration creates every A46 model the schema declares", () => {
  const schema = fs.readFileSync(path.resolve(src, "../prisma/schema.prisma"), "utf8");
  const mig = fs.readFileSync(
    path.resolve(src, "../prisma/migrations/20270501090000_a46_registry_ops/migration.sql"),
    "utf8",
  );
  const models = [...schema.matchAll(/^model (A46\w+)/gm)].map((m) => m[1]);
  assert.ok(models.length >= 37, String(models.length));
  for (const m of models) assert.ok(mig.includes(`"${m}"`), `${m} missing from the migration`);
});
test("A46: no service is a bare CRUD wrapper", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const t = read(`lib/${slug}-service.ts`);
    assert.ok(
      /fail\(|must[A-Z]\w+\(|a46-[\w-]+-rules|a45-tst-kit|a46-ai-kit/.test(t),
      `${code}: ${slug} has no rule or guard`,
    );
  }
});
test("A46: the proctoring gate sits in the exam attempt path and the sweep is scheduled", () => {
  assert.ok(read("lib/exam-service.ts").includes("proctoringGate("));
  assert.ok(read("lib/a45-sweeps.ts").includes("proctorRetention"));
});
test("A46: the console has a form for every feature and is routed", () => {
  const consoleSrc = fs.readFileSync(
    path.resolve(src, "../../frontend/src/pages/admin/AdminA46Console.tsx"),
    "utf8",
  );
  for (const code of Object.keys(FEATURES))
    assert.ok(consoleSrc.includes(`"code": "${code}"`), `${code} has no console form`);
  assert.ok(
    fs
      .readFileSync(path.resolve(src, "../../frontend/src/App.tsx"), "utf8")
      .includes("/admin/a46-console"),
  );
});
