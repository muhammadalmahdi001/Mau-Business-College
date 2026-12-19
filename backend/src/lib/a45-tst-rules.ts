// A45 TST — pure rules for the test-pack status services: which packs exist, how a test file is scanned, how a recorded run is judged, how the role-permission matrix is read out of route source, and how release readiness is scored. No Prisma here so the test packs can import it.
import { opsOf, authzMatrix, SENSITIVE_PATH, type Op } from "./a44-dev-rules.js";

export const TST_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"] as const;
export const ALL_ROLES = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "STUDENT",
  "APPLICANT",
  "ALUMNUS",
  "EXTERNAL_EXAMINER",
  "EMPLOYER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "OBSERVER",
] as const;
export const LEARNER_ROLES = ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"] as const;

export type PackDef = {
  code: string;
  slug: string;
  title: string;
  file: string;
  dbFile?: string;
  roles: string[];
};
/** The fourteen A45 test packs. `slug` names the status service (`tests-<slug>-service.ts`); `roles` lists the roles the pack must exercise. */
export const PACKS: PackDef[] = [
  {
    code: "TST007",
    slug: "role-permission-matrix",
    title: "Role-permission matrix tests",
    file: "tests/tst007-role-permission-matrix.test.ts",
    roles: ["STUDENT", "TRAINER", "REGISTRAR", "SUPER_ADMIN"],
  },
  {
    code: "TST008",
    slug: "course-enrolment",
    title: "Course enrolment tests",
    file: "tests/tst008-course-enrolment.test.ts",
    dbFile: "tests/db/tst008-course-enrolment.test.ts",
    roles: ["STUDENT", "REGISTRAR", "PROGRAMME_COORDINATOR"],
  },
  {
    code: "TST009",
    slug: "content-publication",
    title: "Content publication tests",
    file: "tests/tst009-content-publication.test.ts",
    roles: ["TRAINER", "STUDENT", "QA_OFFICER"],
  },
  {
    code: "TST010",
    slug: "assignment-submission",
    title: "Assignment submission tests",
    file: "tests/tst010-assignment-submission.test.ts",
    dbFile: "tests/db/tst010-assignment-submission.test.ts",
    roles: ["STUDENT", "TRAINER", "REGISTRAR"],
  },
  {
    code: "TST014",
    slug: "grade-approval",
    title: "Grade approval tests",
    file: "tests/tst014-grade-approval.test.ts",
    roles: ["TRAINER", "EXAMINATION_OFFICER", "STUDENT"],
  },
  {
    code: "TST016",
    slug: "file-upload-security",
    title: "File-upload security tests",
    file: "tests/tst016-file-upload-security.test.ts",
    roles: ["STUDENT", "TRAINER"],
  },
  {
    code: "TST017",
    slug: "notification-delivery",
    title: "Notification delivery tests",
    file: "tests/tst017-notification-delivery.test.ts",
    dbFile: "tests/db/tst017-notification-delivery.test.ts",
    roles: ["STUDENT", "REGISTRAR"],
  },
  {
    code: "TST020",
    slug: "ai-access-control",
    title: "AI access-control tests",
    file: "tests/tst020-ai-access-control.test.ts",
    roles: ["STUDENT", "TRAINER", "SUPER_ADMIN"],
  },
  {
    code: "TST021",
    slug: "data-privacy",
    title: "Data privacy tests",
    file: "tests/tst021-data-privacy.test.ts",
    roles: ["STUDENT", "AUDITOR", "SUPER_ADMIN"],
  },
  {
    code: "TST032",
    slug: "audit-log-integrity",
    title: "Audit-log integrity tests",
    file: "tests/tst032-audit-log-integrity.test.ts",
    dbFile: "tests/db/tst032-audit-log-integrity.test.ts",
    roles: ["AUDITOR", "SUPER_ADMIN", "ICT_ADMIN"],
  },
  {
    code: "TST033",
    slug: "error-recovery",
    title: "Error-recovery tests",
    file: "tests/tst033-error-recovery.test.ts",
    roles: ["ICT_ADMIN"],
  },
  {
    code: "TST034",
    slug: "data-import-validation",
    title: "Data import validation tests",
    file: "tests/tst034-data-import-validation.test.ts",
    roles: ["REGISTRAR", "STUDENT"],
  },
  {
    code: "TST035",
    slug: "data-export-permissions",
    title: "Data export permission tests",
    file: "tests/tst035-data-export-permissions.test.ts",
    roles: ["REGISTRAR", "STUDENT", "AUDITOR"],
  },
  {
    code: "TST040",
    slug: "release-readiness",
    title: "Release readiness verification",
    file: "tests/tst040-release-readiness.test.ts",
    roles: ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"],
  },
  // A46 packs
  {
    code: "TST004",
    slug: "end-to-end",
    title: "End-to-end tests",
    file: "tests/tst004-end-to-end.test.ts",
    roles: ["STUDENT", "TRAINER", "REGISTRAR"],
  },
  {
    code: "TST012",
    slug: "examination-workflow",
    title: "Examination workflow tests",
    file: "tests/tst012-examination-workflow.test.ts",
    roles: ["STUDENT", "EXAMINATION_OFFICER", "TRAINER"],
  },
  {
    code: "TST015",
    slug: "competency-workflow",
    title: "Competency workflow tests",
    file: "tests/tst015-competency-workflow.test.ts",
    roles: ["STUDENT", "TRAINER", "EXAMINATION_OFFICER"],
  },
  {
    code: "TST019",
    slug: "ai-provider-failure",
    title: "AI provider failure tests",
    file: "tests/tst019-ai-provider-failure.test.ts",
    roles: ["STUDENT", "ICT_ADMIN", "SUPER_ADMIN"],
  },
  {
    code: "TST022",
    slug: "backup-restoration",
    title: "Backup restoration tests",
    file: "tests/tst022-backup-restoration.test.ts",
    roles: ["ICT_ADMIN", "SUPER_ADMIN"],
  },
  {
    code: "TST023",
    slug: "accessibility",
    title: "Accessibility tests",
    file: "tests/tst023-accessibility.test.ts",
    roles: ["STUDENT", "TRAINER"],
  },
  {
    code: "TST024",
    slug: "mobile-responsiveness",
    title: "Mobile responsiveness tests",
    file: "tests/tst024-mobile-responsiveness.test.ts",
    roles: ["STUDENT", "TRAINER"],
  },
  {
    code: "TST025",
    slug: "cross-browser",
    title: "Cross-browser tests",
    file: "tests/tst025-cross-browser.test.ts",
    roles: ["STUDENT", "TRAINER"],
  },
  {
    code: "TST026",
    slug: "low-bandwidth",
    title: "Low-bandwidth tests",
    file: "tests/tst026-low-bandwidth.test.ts",
    roles: ["STUDENT"],
  },
  {
    code: "TST027",
    slug: "concurrent-user-load",
    title: "Concurrent-user load tests",
    file: "tests/tst027-concurrent-user-load.test.ts",
    roles: ["STUDENT", "TRAINER"],
  },
  {
    code: "TST028",
    slug: "examination-peak-load",
    title: "Examination peak-load tests",
    file: "tests/tst028-examination-peak-load.test.ts",
    roles: ["STUDENT", "EXAMINATION_OFFICER"],
  },
  {
    code: "TST036",
    slug: "security-vulnerability",
    title: "Security vulnerability tests",
    file: "tests/tst036-security-vulnerability.test.ts",
    roles: ["STUDENT", "SUPER_ADMIN", "AUDITOR"],
  },
  {
    code: "TST037",
    slug: "disaster-recovery",
    title: "Disaster recovery tests",
    file: "tests/tst037-disaster-recovery.test.ts",
    roles: ["ICT_ADMIN", "SUPER_ADMIN"],
  },
  {
    code: "TST038",
    slug: "performance-regression",
    title: "Performance regression tests",
    file: "tests/tst038-performance-regression.test.ts",
    roles: ["TRAINER", "STUDENT"],
  },
  {
    code: "TST039",
    slug: "user-acceptance",
    title: "User acceptance tests",
    file: "tests/tst039-user-acceptance.test.ts",
    roles: ["STUDENT", "TRAINER", "REGISTRAR", "EXAMINATION_OFFICER"],
  },
];
export const packOf = (code: string) => PACKS.find((p) => p.code === code.toUpperCase()) ?? null;
export const packBySlug = (slug: string) => PACKS.find((p) => p.slug === slug) ?? null;

/* ---- checks: small named assertions a pack can run at request time ---- */
export type Check = { name: string; run: () => string | null };
export type CheckResult = { name: string; ok: boolean; detail: string | null };
export function runChecks(checks: Check[]): CheckResult[] {
  return checks.map((c) => {
    try {
      const r = c.run();
      return { name: c.name, ok: r === null, detail: r };
    } catch (e) {
      return { name: c.name, ok: false, detail: `Threw: ${(e as Error).message}`.slice(0, 300) };
    }
  });
}
export const checkSummary = (r: CheckResult[]) => ({
  total: r.length,
  passed: r.filter((x) => x.ok).length,
  failed: r.filter((x) => !x.ok).length,
  failures: r.filter((x) => !x.ok).slice(0, 50),
});
export const expect = (cond: boolean, msg: string): string | null => (cond ? null : msg);
export const eq = (got: unknown, want: unknown, msg: string): string | null =>
  JSON.stringify(got) === JSON.stringify(want)
    ? null
    : `${msg} (got ${JSON.stringify(got)?.slice(0, 120)}, wanted ${JSON.stringify(want)?.slice(0, 120)})`;
export const all = (...r: (string | null)[]): string | null => r.find((x) => x !== null) ?? null;

/* ---- scanning a test file ---- */
export type TestScan = {
  tests: number;
  skipped: number;
  names: string[];
  usesDb: boolean;
  rolesSeen: string[];
  registersChecks: boolean;
};
export function scanTestSource(src: string): TestScan {
  const names: string[] = [];
  let skipped = 0;
  for (const m of src.matchAll(
    /^\s*(?:test|it)(\.skip|\.todo)?\(\s*(["'`])((?:\\.|(?!\2).)*)\2/gm,
  )) {
    names.push(m[3]);
    if (m[1]) skipped++;
  }
  const rolesSeen = (ALL_ROLES as readonly string[]).filter((r) =>
    new RegExp(`["'\`]${r}["'\`]`).test(src),
  );
  return {
    tests: names.length,
    skipped,
    names,
    usesDb: /\bprisma\b|DATABASE_URL/.test(src),
    rolesSeen,
    registersChecks: /registerChecks\(/.test(src),
  };
}
export const testsIn = (scan: TestScan, registered: number) =>
  scan.tests + (scan.registersChecks ? registered : 0);

/* ---- recorded runs ---- */
export type RunInput = {
  tests: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  source: string;
  failures?: { name: string; message: string }[];
};
export const RUN_SOURCES = ["ci", "manual", "self-check"] as const;
export function runProblem(r: RunInput): string | null {
  for (const k of ["tests", "passed", "failed", "skipped", "durationMs"] as const)
    if (!Number.isInteger(r[k]) || r[k] < 0) return `${k} must be a whole number, zero or more.`;
  if (r.tests < 1) return "A run has to include at least one test.";
  if (r.passed + r.failed + r.skipped !== r.tests)
    return "Passed, failed and skipped must add up to the number of tests.";
  if (!(RUN_SOURCES as readonly string[]).includes(r.source))
    return `Source must be one of ${RUN_SOURCES.join(", ")}.`;
  if (r.failed > 0 && !r.failures?.length)
    return "A run with failures must say which tests failed.";
  if (r.failed === 0 && r.failures?.length)
    return "Failures were listed but the failed count is zero.";
  if (r.durationMs > 6 * 3_600_000)
    return "A run longer than six hours is not believable; check the duration.";
  return null;
}
export type PackState = "missing" | "not_run" | "failing" | "stale" | "passing" | "untested_here";
export function packVerdict(i: {
  fileExists: boolean;
  tests: number;
  lastRun: { failed: number; passed: number; at: Date; source: string } | null;
  now: Date;
  staleDays?: number;
  black?: boolean;
}): { state: PackState; reason: string } {
  if (!i.fileExists) return { state: "missing", reason: "The test file is not in the repository." };
  if (i.tests < 1) return { state: "missing", reason: "The test file has no tests." };
  if (!i.lastRun)
    return i.black
      ? {
          state: "untested_here",
          reason:
            "Built, but it needs something this environment lacks (see the black note); no run recorded.",
        }
      : { state: "not_run", reason: "No run has been recorded yet." };
  if (i.lastRun.failed > 0)
    return { state: "failing", reason: `${i.lastRun.failed} test(s) failed in the last run.` };
  const days = (i.now.getTime() - i.lastRun.at.getTime()) / 86_400_000;
  if (days > (i.staleDays ?? 14))
    return { state: "stale", reason: `The last passing run was ${Math.floor(days)} days ago.` };
  return {
    state: "passing",
    reason: `${i.lastRun.passed} passed in the last ${i.lastRun.source} run.`,
  };
}
export const rolesMissing = (needed: string[], seen: string[]) =>
  needed.filter((r) => !seen.includes(r));

/* ---- TST007: reading the role matrix out of route source ---- */
export type RouteRole = {
  file: string;
  method: string;
  path: string;
  roles: string[];
  via: "requireRole" | "ep";
};
const VERB = "(get|post|put|patch|delete)";
const strings = (s: string) => [...s.matchAll(/["']([A-Z_]{3,40})["']/g)].map((m) => m[1]);
export function roleMatrixFromSource(files: { file: string; text: string }[]): RouteRole[] {
  const out: RouteRole[] = [];
  for (const f of files) {
    for (const m of f.text.matchAll(
      new RegExp(
        `\\b\\w+\\.${VERB}\\(\\s*["'\`]([^"'\`]+)["'\`]\\s*,((?:(?!\\n\\s*\\n)[\\s\\S]){0,500}?)requireRole\\(([^)]*)\\)`,
        "g",
      ),
    ))
      out.push({
        file: f.file,
        method: m[1].toUpperCase(),
        path: m[2],
        roles: strings(m[4]),
        via: "requireRole",
      });
    for (const m of f.text.matchAll(
      new RegExp(`\\bep\\(\\s*\\w+,\\s*"${VERB}",\\s*"([^"]+)",\\s*\\[([^\\]]*)\\]`, "g"),
    )) {
      const roles = strings(m[3]);
      if (roles.length)
        out.push({ file: f.file, method: m[1].toUpperCase(), path: m[2], roles, via: "ep" });
    }
  }
  return out;
}
export const unknownRoles = (rows: RouteRole[], known: readonly string[] = ALL_ROLES) =>
  [...new Set(rows.flatMap((r) => r.roles.filter((x) => !known.includes(x))))].sort();
export function roleCounts(rows: RouteRole[]) {
  const c = new Map<string, number>();
  for (const r of rows) for (const x of r.roles) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()]
    .map(([role, routes]) => ({ role, routes }))
    .sort((a, b) => b.routes - a.routes);
}
export type MatrixFinding = {
  file: string;
  method: string;
  path: string;
  rule: string;
  detail: string;
};
const ADMIN_ONLY_PATH =
  /\/(impersonat|api-keys?|secrets?|backup|roles?\/(assign|grant)|users?\/[^/]*\/(role|password))/i;
/** Learners must never reach sensitive or admin-only routes through a role guard that names them. */
export function matrixFindings(rows: RouteRole[]): MatrixFinding[] {
  const out: MatrixFinding[] = [];
  for (const r of rows) {
    const learner = r.roles.filter((x) => (LEARNER_ROLES as readonly string[]).includes(x));
    if (
      learner.length &&
      (ADMIN_ONLY_PATH.test(r.path) ||
        (SENSITIVE_PATH.test(r.path) &&
          r.method !== "GET" &&
          /\/(admin|finance|audit|security|secrets?|backup|settings)\b/i.test(r.path)))
    )
      out.push({
        file: r.file,
        method: r.method,
        path: r.path,
        rule: "learner-on-sensitive",
        detail: `${learner.join(", ")} can call a sensitive route.`,
      });
    if (r.roles.length > 14)
      out.push({
        file: r.file,
        method: r.method,
        path: r.path,
        rule: "too-broad",
        detail: `${r.roles.length} roles share one route; this is nearly open to everyone.`,
      });
    if (new Set(r.roles).size !== r.roles.length)
      out.push({
        file: r.file,
        method: r.method,
        path: r.path,
        rule: "duplicate-role",
        detail: "A role is listed twice.",
      });
  }
  return out;
}
export const guardCoverage = (ops: Op[]) => {
  const m = authzMatrix(ops);
  const total = ops.length;
  const open = ops.filter((o) => o.security.length === 0).length;
  return { total, open, guarded: total - open, byGuard: m };
};
export const opsFromSpec = opsOf;

/* ---- TST040: release readiness ---- */
export type ReadinessItem = {
  key: string;
  label: string;
  state: "pass" | "fail" | "black" | "unknown";
  detail: string;
  blocking: boolean;
};
export function readiness(items: ReadinessItem[]) {
  const failed = items.filter((i) => i.state === "fail");
  const blocking = failed.filter((i) => i.blocking);
  const black = items.filter((i) => i.state === "black");
  const unknown = items.filter((i) => i.state === "unknown" && i.blocking);
  const scored = items.filter((i) => i.state !== "black");
  const score = scored.length
    ? Math.round((100 * scored.filter((i) => i.state === "pass").length) / scored.length)
    : 0;
  const verdict =
    blocking.length || unknown.length
      ? "blocked"
      : failed.length
        ? "ready_with_warnings"
        : black.length
          ? "ready_with_untested"
          : "ready";
  return {
    verdict,
    score,
    blocking: blocking.map((i) => i.key),
    unknown: unknown.map((i) => i.key),
    warnings: failed.filter((i) => !i.blocking).map((i) => i.key),
    untested: black.map((i) => i.key),
  };
}
export const mayDeclareReady = (r: ReturnType<typeof readiness>) =>
  r.verdict === "ready" ||
  r.verdict === "ready_with_untested" ||
  r.verdict === "ready_with_warnings";
