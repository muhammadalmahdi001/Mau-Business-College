// A15 — security, privacy and file-handling (SEC/PRV/FIL). Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import { objectsToCsv, csvFileName, cellValue } from "../src/lib/csv-export.js";
import { scrubMetadata } from "../src/lib/audit-scrub.js";
import {
  CONSENT_PURPOSES,
  consentState,
  isGranted,
  parseConsentChange,
} from "../src/lib/consent-rules.js";
import {
  canTransition,
  validateCorrection,
  canApplyCorrection,
} from "../src/lib/data-subject-rules.js";
import { parseProfilePatch, profileReply } from "../src/lib/student-profile-rules.js";
import { evaluateSecurityConfig } from "../src/lib/security-config.js";
import { retentionSchedule, describeSchedule } from "../src/lib/retention-schedule.js";
import {
  groupLargeEnough,
  suppressSmallGroups,
  MIN_GROUP_SIZE,
} from "../src/lib/anonymity-rules.js";
import { enrolmentInCourse } from "../src/lib/analytics-access-rules.js";
import { buildResultsSlipHtml, buildResultsCsv } from "../src/lib/exam-reports.js";

test("CSV neutralises spreadsheet formulas but keeps numbers and dates intact", () => {
  const csv = objectsToCsv([
    {
      name: '=HYPERLINK("http://x")',
      n: 5,
      d: new Date("2026-01-02T00:00:00Z"),
      ok: true,
      none: null,
    },
  ]);
  const [head, row] = csv.trim().split(/\r?\n/);
  assert.equal(head, "name,n,d,ok,none");
  assert.ok(!row.startsWith("="), "cell must not start with =");
  assert.match(row, /'=HYPERLINK/);
  assert.match(row, /,5,2026-01-02T00:00:00.000Z,true,/);
  assert.equal(cellValue(new Date("nope")), null);
  assert.equal(objectsToCsv([]), "");
  assert.equal(objectsToCsv([], ["a", "b"]).trim(), "a,b");
});

test("CSV file names are header-safe whatever the title contains", () => {
  assert.equal(csvFileName("results Café – Mathématiques"), "results-cafe-mathematiques.csv");
  assert.equal(csvFileName("日本語"), "export.csv");
  assert.equal(csvFileName('a"\r\nSet-Cookie: x'), "a-set-cookie-x.csv");
  assert.ok(csvFileName("x".repeat(500)).length <= 64);
});

test("audit metadata never carries secrets and is length-capped", () => {
  const m = scrubMetadata({
    label: "ok",
    rawKey: "abc",
    password: "p",
    apiKeyHash: "h",
    note: "n".repeat(600),
  })!;
  assert.deepEqual(Object.keys(m).sort(), ["label", "note"]);
  assert.ok((m.note as string).length <= 501);
  assert.equal(scrubMetadata(undefined), undefined);
});

test("consent: defaults, latest event wins, unknown purposes ignored", () => {
  const d = (s: string) => new Date(s);
  let st = consentState([]);
  assert.equal(isGranted(st, "research_use"), true);
  assert.equal(isGranted(st, "marketing_messages"), false);
  st = consentState([
    { action: "CONSENT_WITHDRAWN", purpose: "research_use", createdAt: d("2026-01-01") },
    { action: "CONSENT_GRANTED", purpose: "marketing_messages", createdAt: d("2026-01-02") },
    { action: "CONSENT_GRANTED", purpose: "bogus", createdAt: d("2026-01-03") },
    { action: "LOGIN", purpose: "alumni_contact", createdAt: d("2026-01-04") },
  ]);
  assert.equal(isGranted(st, "research_use"), false);
  assert.equal(isGranted(st, "marketing_messages"), true);
  assert.equal(isGranted(st, "alumni_contact"), false);
  assert.equal(st.length, CONSENT_PURPOSES.length);
  // out-of-order input: replayed by date, not array order
  st = consentState([
    { action: "CONSENT_GRANTED", purpose: "research_use", createdAt: d("2026-02-02") },
    { action: "CONSENT_WITHDRAWN", purpose: "research_use", createdAt: d("2026-02-01") },
  ]);
  assert.equal(isGranted(st, "research_use"), true);
});

test("consent change body is validated", () => {
  assert.equal(parseConsentChange({ purpose: "nope", granted: true }).ok, false);
  assert.equal(parseConsentChange({ purpose: "research_use", granted: "yes" }).ok, false);
  assert.deepEqual(parseConsentChange({ purpose: "research_use", granted: false }), {
    ok: true,
    purpose: "research_use",
    granted: false,
  });
});

test("data requests: only forward transitions; closed is final", () => {
  assert.ok(
    canTransition("received", "in_progress") &&
      canTransition("in_progress", "completed") &&
      canTransition("received", "rejected"),
  );
  assert.ok(
    !canTransition("completed", "in_progress") &&
      !canTransition("rejected", "completed") &&
      !canTransition("in_progress", "received") &&
      !canTransition("received", "received"),
  );
  assert.ok(
    canApplyCorrection("correction", "received") &&
      !canApplyCorrection("access", "received") &&
      !canApplyCorrection("correction", "completed"),
  );
});

test("corrections: allow-listed fields only, trimmed and bounded", () => {
  assert.equal(validateCorrection("role", "SUPER_ADMIN").ok, false);
  assert.equal(validateCorrection("email", "a@b.c").ok, false);
  const ok = validateCorrection("fullName", "  Jane   Wanjiru  ");
  assert.ok(ok.ok && ok.value === "Jane Wanjiru");
  assert.equal(validateCorrection("fullName", "x".repeat(121)).ok, false);
  assert.equal(validateCorrection("phone", "call me").ok, false);
  assert.ok(validateCorrection("phone", "+254 712 345 678").ok);
  assert.equal(validateCorrection("fullName", 42).ok, false);
});

test("profile patch: bounded text, phone shape, raster photos only, minimal reply", () => {
  assert.equal(parseProfilePatch({}).ok, false);
  assert.equal(parseProfilePatch({ emergencyContactName: "x".repeat(500) }).ok, false);
  assert.equal(parseProfilePatch({ emergencyContactPhone: "abc" }).ok, false);
  assert.ok(parseProfilePatch({ emergencyContactPhone: "" }).ok);
  assert.equal(parseProfilePatch({ photoDataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }).ok, false);
  assert.equal(parseProfilePatch({ photoDataUrl: "data:text/html;base64,PGI+" }).ok, false);
  assert.ok(parseProfilePatch({ photoDataUrl: "data:image/png;base64,iVBORw0KGgo=" }).ok);
  assert.equal(
    parseProfilePatch({ photoDataUrl: "data:image/png;base64," + "A".repeat(300_001) }).ok,
    false,
  );
  const r = profileReply({
    emergencyContactName: "A",
    photoDataUrl: "data:image/png;base64,xx",
    ...({ admissionNumber: "secret" } as object),
  });
  assert.deepEqual(Object.keys(r).sort(), [
    "emergencyContactName",
    "emergencyContactPhone",
    "hasPhoto",
  ]);
  assert.equal(r.hasPhoto, true);
});

test("security config: production placeholders fail, healthy production passes, no secret echoed", () => {
  const good = {
    NODE_ENV: "production",
    JWT_SECRET: "k".repeat(40) + "Zq9",
    ANALYTICS_PSEUDONYM_SECRET: "p".repeat(40),
    FRONTEND_ORIGIN: "https://lms.example.org",
    TRUST_PROXY: "1",
    SUPABASE_URL: "u",
    SUPABASE_SERVICE_ROLE_KEY: "k",
    SUPABASE_STORAGE_BUCKET: "b",
  } as NodeJS.ProcessEnv;
  const ok = evaluateSecurityConfig(good);
  assert.equal(ok.checks.filter((c) => c.level === "fail").length, 0);
  assert.ok(ok.checks.some((c) => c.key === "MFA" && c.level === "warn"));
  const bad = evaluateSecurityConfig({
    ...good,
    JWT_SECRET: "change-me-please-change-me-please-xx",
    FRONTEND_ORIGIN: "*",
    BCRYPT_ROUNDS: "4",
    AUTH_REVALIDATE_ACCOUNT: "false",
  });
  const failed = bad.checks.filter((c) => c.level === "fail").map((c) => c.key);
  for (const k of ["JWT_SECRET", "FRONTEND_ORIGIN", "BCRYPT_ROUNDS", "AUTH_REVALIDATE_ACCOUNT"])
    assert.ok(failed.includes(k), k);
  assert.equal(bad.overall, "fail");
  assert.ok(!JSON.stringify(ok).includes(good.JWT_SECRET!));
  assert.equal(
    evaluateSecurityConfig({ NODE_ENV: "development" } as NodeJS.ProcessEnv).checks.filter(
      (c) => c.level === "fail",
    ).length,
    0,
  );
});

test("retention schedule: env overrides, invalid values fall back, kept categories explained", () => {
  const r = retentionSchedule({
    RETENTION_FAILED_LOGIN_DAYS: "30",
    RETENTION_RESET_TOKEN_DAYS: "-5",
  } as NodeJS.ProcessEnv);
  assert.equal(r.find((x) => x.key === "failed_logins")!.days, 30);
  assert.equal(r.find((x) => x.key === "reset_tokens")!.days, 30);
  assert.ok(
    r.filter((x) => x.action === "kept").every((x) => x.days === null && x.reason.length > 10),
  );
  assert.ok(describeSchedule(r).some((l) => l.startsWith("Audit log: kept")));
});

test("small groups are suppressed before pseudonymised or aggregate output", () => {
  assert.ok(
    !groupLargeEnough(MIN_GROUP_SIZE - 1) &&
      groupLargeEnough(MIN_GROUP_SIZE) &&
      !groupLargeEnough(NaN),
  );
  const { shown, suppressed } = suppressSmallGroups([{ count: 2 }, { count: 9 }, { count: 5 }]);
  assert.equal(shown.length, 2);
  assert.equal(suppressed, 1);
});

test("enrolment belongs to a course when it names it or is a legacy unit row; withdrawn never", () => {
  assert.ok(enrolmentInCourse({ courseId: "c1" }, "c1"));
  assert.ok(enrolmentInCourse({ courseId: null }, "c1"));
  assert.ok(!enrolmentInCourse({ courseId: "c2" }, "c1"));
  assert.ok(!enrolmentInCourse({ courseId: "c1", status: "withdrawn" }, "c1"));
});

test("results slip and CSV honour the assessment's pass mark", () => {
  const rows = [{ studentUserId: "u1", score: 55, totalMarks: 100 }];
  assert.match(buildResultsCsv(rows), /pass/);
  assert.match(buildResultsCsv(rows, 60), /fail/);
  const base = {
    studentUserId: "u1",
    assessmentTitle: "T <b>",
    unitTitle: "U",
    score: 55,
    totalMarks: 100,
    feedback: null,
    gradedAt: null,
  };
  assert.match(buildResultsSlipHtml({ ...base, passMarkPercent: 60 }), /FAIL/);
  assert.match(buildResultsSlipHtml({ ...base, passMarkPercent: 50 }), /PASS/);
  assert.ok(!buildResultsSlipHtml(base).includes("T <b>"), "title must be HTML-escaped");
});
