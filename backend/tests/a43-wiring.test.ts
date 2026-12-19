import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// A43 — every feature has its own service, a route, a console form, and the three routers are mounted. Rules for each area are unit-tested in a43-*-rules.test.ts.
const src = path.resolve(import.meta.dirname, "../src");
const read = (p: string) => fs.readFileSync(path.join(src, p), "utf8");
const FEATURES: Record<string, string> = {
  CNT008: "lesson-archive",
  CNT009: "rich-text-content-editor",
  CNT011: "tables-and-formatted-text",
  CNT015: "document-embedding",
  CNT016: "presentation-embedding",
  CNT018: "interactive-content-embedding",
  CNT019: "mathematical-notation",
  CNT023: "lesson-prerequisites",
  CNT025: "lesson-time-estimate",
  CNT030: "trainer-annotations",
  CNT032: "content-version-comparison",
  CNT034: "collaborative-content-editing",
  CNT037: "lesson-conditional-release",
  CNT038: "content-visibility-rules",
  CNT039: "content-access-expiry",
  CNT040: "content-reuse-across-courses",
  CNT042: "content-ownership-metadata",
  CNT043: "content-licensing-metadata",
  CNT044: "source-attribution",
  CNT045: "citation-management",
  CNT046: "content-accessibility-checks",
  CNT048: "content-quality-review-checklist",
  CNT050: "content-export",
  CNT051: "print-friendly-lesson",
  CNT052: "lesson-translation",
  CNT053: "content-localization",
  CNT054: "interactive-diagrams-and-activities",
  CNT055: "embedded-self-check-questions",
  CNT056: "glossary-and-key-terms",
  CNT057: "lesson-summaries",
  CNT058: "further-reading-sections",
  CNT059: "learning-objective-display",
  CNT060: "content-change-notifications",
  LIVE007: "video-conferencing-integration",
  LIVE008: "audio-conferencing-integration",
  LIVE009: "screen-sharing-integration",
  LIVE010: "live-chat-integration",
  LIVE013: "breakout-room-support",
  LIVE014: "live-polls-and-quizzes",
  LIVE015: "whiteboard-integration",
  LIVE016: "live-file-sharing",
  LIVE020: "recording-expiry-policies",
  LIVE022: "session-participation-analytics",
  LIVE023: "late-join-tracking",
  LIVE024: "session-cancellation-notifications",
  LIVE028: "recurring-live-classes",
  LIVE029: "live-class-calendar-integration",
  LIVE030: "live-class-accessibility-options",
  LIVE031: "captions-integration",
  LIVE032: "recording-transcript-integration",
  LIVE033: "low-bandwidth-participation",
  LIVE034: "live-class-feedback-forms",
  LIVE035: "session-incident-reporting",
  LIVE037: "meeting-access-security",
  LIVE038: "recording-download-restrictions",
  MOB002: "mobile-dashboard",
  MOB003: "mobile-course-navigation",
  MOB005: "mobile-resource-access",
  MOB006: "mobile-assignment-submission",
  MOB007: "mobile-quiz-access",
  MOB008: "mobile-notification",
  MOB009: "mobile-calendar",
  MOB010: "mobile-progress-view",
  MOB011: "chunked-file-upload",
  MOB012: "camera-evidence-capture",
  MOB014: "offline-content-download",
  MOB015: "offline-progress-tracking",
  MOB016: "mobile-offline-sync",
  MOB017: "sync-conflict-resolution",
  MOB018: "interrupted-upload-recovery",
  MOB019: "interrupted-assessment-recovery",
  MOB021: "mobile-image-optimization",
  MOB022: "deferred-media-loading",
  MOB023: "installable-pwa",
  MOB024: "app-update-notification",
};
const router = (c: string) =>
  c.startsWith("CNT")
    ? "registry-cnt43"
    : c.startsWith("LIVE")
      ? "registry-live43"
      : "registry-mob43";
test("A43: 75 features, each with its own service file and header", () => {
  assert.equal(Object.keys(FEATURES).length, 75);
  const slugs = new Set(Object.values(FEATURES));
  assert.equal(slugs.size, 75, "one service per feature");
  for (const [code, slug] of Object.entries(FEATURES)) {
    const f = `lib/${slug}-service.ts`;
    assert.ok(fs.existsSync(path.join(src, f)), `${code}: ${f} missing`);
    const t = read(f);
    assert.ok(t.split("\n")[0].includes(`A43 ${code}`), `${code}: header comment`);
    assert.ok(/^export (async )?function|^export const/m.test(t), `${code}: exports`);
  }
});
test("A43: each service is imported by its router and called by at least one endpoint", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const r = read(`routes/${router(code)}.ts`);
    assert.ok(r.includes(`lib/${slug}-service.js`), `${code}: ${slug} not imported`);
    const alias = new RegExp(`import \\* as (\\w+) from "\\.\\./lib/${slug}-service\\.js"`).exec(
      r,
    )?.[1];
    assert.ok(
      alias && new RegExp(`\\b${alias}\\b`).test(r.replace(/^import.*$/gm, "")),
      `${code}: ${slug} is never called by a route`,
    );
  }
});
test("A43: the three routers are mounted and the console lists every code", () => {
  const idx = read("index.ts");
  for (const m of ["cnt43", "live43", "mob43"]) {
    assert.ok(idx.includes(`/api/registry-${m}`));
  }
  const consoleSrc = fs.readFileSync(
    path.resolve(src, "../../frontend/src/pages/admin/AdminA43Console.tsx"),
    "utf8",
  );
  for (const code of Object.keys(FEATURES))
    assert.ok(consoleSrc.includes(`"code": "${code}"`), `${code} has no console form`);
  assert.ok(
    fs
      .readFileSync(path.resolve(src, "../../frontend/src/App.tsx"), "utf8")
      .includes("/admin/a43-console"),
  );
});
test("A43: no service is a bare CRUD wrapper (each carries rules or checks)", () => {
  for (const [code, slug] of Object.entries(FEATURES)) {
    const t = read(`lib/${slug}-service.ts`);
    assert.ok(
      /fail\(|Rules|rules\.js|a43-(cnt|live|mob)-rules|a43-mob-core|a43-live-support|from "\.\/[\w-]+-service\.js"/.test(
        t,
      ),
      `${code}: ${slug} has no rule or guard`,
    );
  }
});
test("A43: migration creates every model the schema declares", () => {
  const schema = fs.readFileSync(path.resolve(src, "../prisma/schema.prisma"), "utf8");
  const mig = fs.readFileSync(
    path.resolve(src, "../prisma/migrations/20261109090000_a43_registry_ops/migration.sql"),
    "utf8",
  );
  const models = [...schema.matchAll(/^model (A43\w+) \{/gm)].map((m) => m[1]);
  assert.ok(models.length >= 37);
  for (const m of models) assert.ok(mig.includes(`"${m}"`), `${m} not in migration`);
});
test("A43: router files with their own handlers keep public routes limited to signed or public-by-design ones", () => {
  const raw = [...read("routes/registry-mob43.ts").matchAll(/^R\.(get|post|put)\("([^"]+)"/gm)].map(
    (m) => m[2],
  );
  for (const p of raw)
    assert.ok(/^\/pwa\/|^\/app\/version$|\/chunks\//.test(p), `unexpected raw route ${p}`);
  const live = [
    ...read("routes/registry-live43.ts").matchAll(/^R\.(get|post|put)\("([^"]+)"/gm),
  ].map((m) => m[2]);
  for (const p of live)
    assert.ok(/calendar\/feed\/|captions\/webhook/.test(p), `unexpected raw route ${p}`);
});
