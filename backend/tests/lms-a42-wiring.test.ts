import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const lib = (f: string) => join(root, "src/lib", f),
  routes = (f: string) => join(root, "src/routes", f);
// code -> [service file, route file that imports it]
const MAP: Record<string, [string, string]> = {
  ACC001: ["keyboard-accessible-navigation-service", "acc"],
  ACC002: ["screen-reader-compatibility-service", "acc"],
  ACC003: ["semantic-page-structure-service", "acc"],
  ACC004: ["image-alt-text-service", "acc"],
  ACC005: ["accessible-form-labels-service", "acc"],
  ACC006: ["visible-focus-indicators-service", "acc"],
  ACC007: ["colour-contrast-service", "acc"],
  ACC008: ["video-captions-service", "acc"],
  ACC009: ["lesson-transcripts-service", "acc"],
  ACC010: ["audio-description-service", "acc"],
  ACC011: ["accessible-document-guidance-service", "acc"],
  ACC012: ["adjustable-text-presentation-service", "acc"],
  ACC013: ["reduced-motion-support-service", "acc"],
  ACC014: ["accessible-authentication-service", "acc"],
  ACC015: ["accessible-examination-workflow-service", "acc"],
  ACC017: ["alternative-assessment-format-service", "acc"],
  ACC019: ["accessibility-issue-reporting-service", "acc"],
  ACC020: ["accessibility-audit-reporting-service", "acc"],
  ACC021: ["accessibility-remediation-tracking-service", "acc"],
  ACC022: ["language-alternative-service", "acc"],
  ACC024: ["mobile-accessibility-service", "acc"],
  ACC025: ["assistive-technology-testing-service", "acc"],
  ACC026: ["wcag-conformance-testing-service", "acc"],
  ACC027: ["accessible-multimedia-playback-service", "acc"],
  ACC028: ["accessible-table-and-visualisation-service", "acc"],
  ACC029: ["accessible-notification-delivery-service", "acc"],
  ACC030: ["accommodation-confidentiality-service", "acc"],
  PATH002: ["prerequisite-based-progression-service", "path"],
  PATH003: ["sequential-lesson-progression-service", "path"],
  PATH004: ["optional-activities-service", "path"],
  PATH005: ["mandatory-activities-service", "path"],
  PATH006: ["conditional-content-release-service", "path"],
  PATH007: ["completion-based-unlocking-service", "path"],
  PATH008: ["score-based-unlocking-service", "path"],
  PATH009: ["competency-based-progression-service", "path"],
  PATH010: ["remedial-learning-path-service", "path"],
  PATH011: ["enrichment-learning-path-service", "path"],
  PATH012: ["personalised-revision-recommendation-service", "path"],
  PATH013: ["adaptive-practice-recommendation-service", "path"],
  PATH014: ["alternative-resource-recommendation-service", "path"],
  PATH015: ["learner-goal-selection-service", "path"],
  PATH017: ["path-completion-certificate-service", "path"],
  PATH018: ["path-revision-management-service", "path"],
  PATH019: ["trainer-assigned-path-service", "path"],
  PATH020: ["path-analytics-service", "path"],
  PATH021: ["prior-knowledge-diagnostic-service", "path"],
  PATH022: ["rpl-path-integration-service", "path"],
  PATH023: ["path-support-referral-service", "path"],
  PATH024: ["path-accessibility-options-service", "path"],
  PATH025: ["path-export-service", "path"],
  SKL001: ["interactive-learning-activity-service", "skl"],
  SKL002: ["digital-literacy-lessons-service", "skl"],
  SKL003: ["research-skills-lessons-service", "skl"],
  SKL004: ["information-evaluation-activity-service", "skl"],
  SKL005: ["referencing-exercise-service", "skl"],
  SKL006: ["spreadsheet-practice-service", "skl"],
  SKL007: ["word-processing-practice-service", "skl"],
  SKL008: ["presentation-practice-service", "skl"],
  SKL009: ["accounting-practice-service", "skl"],
  SKL010: ["business-planning-practice-service", "skl"],
  SKL011: ["data-analysis-practice-service", "skl"],
  SKL012: ["programming-exercise-service", "skl"],
  SKL013: ["coding-assessment-integration-service", "skl"],
  SKL016: ["practice-attempt-tracking-service", "skl"],
  SKL017: ["skill-mastery-service", "skl"],
  SKL018: ["practice-grading-service", "skl"],
  SKL019: ["practice-accessibility-service", "skl"],
  SKL020: ["practice-reporting-service", "skl"],
  ANA012: ["completion-prediction-service", "ana"],
  ANA039: ["model-monitoring-service", "ana"],
  ANA040: ["fairness-review-service", "ana"],
};
test("every A42 feature has its own service file, imported by its route file", () => {
  assert.equal(Object.keys(MAP).length, 71);
  const seen = new Set<string>();
  for (const [code, [svc, r]] of Object.entries(MAP)) {
    assert.ok(existsSync(lib(`${svc}.ts`)), `${code}: ${svc}.ts missing`);
    assert.ok(!seen.has(svc), `${code}: service shared with another code`);
    seen.add(svc);
    assert.ok(
      readFileSync(lib(`${svc}.ts`), "utf8")
        .split("\n")[0]
        .startsWith("// A42"),
      `${code}: ${svc}.ts has no A42 header comment`,
    );
    assert.ok(
      readFileSync(routes(`registry-${r}42.ts`), "utf8").includes(`/${svc}.js`),
      `${code}: ${svc} is not imported by registry-${r}42.ts`,
    );
  }
});
test("routers are mounted, the raw-body runner callback is registered before json parsing, and the sweep runs", () => {
  const idx = readFileSync(join(root, "src/index.ts"), "utf8");
  for (const r of ["acc", "path", "skl", "ana"])
    assert.ok(idx.includes(`/api/registry-${r}42`), `registry-${r}42 not mounted`);
  assert.ok(
    idx.indexOf("registry-skl42/runner/callback") < idx.indexOf("app.use(express.json("),
    "runner callback must be parsed raw before express.json",
  );
  assert.ok(idx.includes("startA42Sweep()"));
});
test("models and migrations exist and every model has an id and an index", () => {
  const schema = readFileSync(join(root, "prisma/schema.prisma"), "utf8");
  for (const m of [
    "A11yMediaAlternative",
    "A11yIssueReport",
    "A11yRemediationTask",
    "A11yConformanceRun",
    "A11yAtTestResult",
    "A11yDocumentCheck",
    "A11yTextPresentation",
    "A11yExamArrangement",
    "A11yAssessmentAlternative",
    "A11yAccommodationAccess",
    "PathStepRule",
    "PathMeta",
    "PathRevision",
    "PathAssignment",
    "PathGoal",
    "PathDiagnostic",
    "PathReferral",
    "PathRecommendation",
    "PathCertificateIssue",
    "PathDiagnosticSet",
    "PracticeActivity",
    "PracticeAttempt",
    "SkillMastery",
    "SkillLessonProgress",
    "PracticeRunnerProvider",
    "PredictionModelRun",
    "PredictionScore",
    "FairnessReview",
  ])
    assert.match(schema, new RegExp(`\\nmodel ${m} \\{[^}]*@id`), `${m} missing`);
  assert.doesNotMatch(
    schema,
    /\nmodel \w+ \{ \S/,
    "single-line model definitions are rejected by prisma generate",
  );
  const mig = readdirSync(join(root, "prisma/migrations"));
  assert.ok(mig.includes("a42_registry_ops") && mig.includes("a42b_diagnostic_and_runner"));
});
test("A42 services are behaviour modules: each exports functions and none is an empty re-export", () => {
  for (const [code, [svc]] of Object.entries(MAP)) {
    const s = readFileSync(lib(`${svc}.ts`), "utf8");
    const n = (s.match(/^export (async function|function|const)/gm) ?? []).length;
    assert.ok(n >= 1 || /export const \{/.test(s), `${code}: ${svc} exports nothing`);
  }
});
test("frontend pages for A42 exist and are routed", () => {
  const fe = join(root, "../frontend/src");
  for (const f of [
    "pages/student/StudentMyPaths.tsx",
    "pages/student/StudentPractice.tsx",
    "pages/admin/AdminAccessibilityOps.tsx",
    "pages/admin/AdminA42Console.tsx",
    "components/AccessibleVideo.tsx",
    "components/TextPresentationPanel.tsx",
    "components/ReportAccessibilityIssue.tsx",
    "lib/textPresentation.ts",
  ])
    assert.ok(existsSync(join(fe, f)), f);
  const app = readFileSync(join(fe, "App.tsx"), "utf8");
  for (const p of [
    "/student/my-paths",
    "/student/practice",
    "/admin/accessibility-ops",
    "/admin/a42-console",
  ])
    assert.ok(app.includes(`path="${p}"`), p);
});
