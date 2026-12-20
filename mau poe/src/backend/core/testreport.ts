import { PoeError } from "./service";
import { codesIn, parseTap, type TapTest } from "./tap";
import { sha256Hex } from "./hash";
import { parseRegisterCsv, readPkgFile, type RegisterRow } from "./pkgfiles";

/** Everything the three test-report services need, computed only from what a test runner printed. */
export interface TestReport {
  total: number;
  passed: number;
  failed: Array<{ n: number; name: string; error?: string }>;
  skipped: Array<{ n: number; name: string; reason: string }>;
  todo: Array<{ n: number; name: string; reason: string }>;
  summaryAgrees: boolean;
  summaryProblems: string[];
  tapSha256: string;
  durationMs?: number;
}
const top = (tests: TapTest[]) => tests.filter((t) => t.depth === 0);
export function buildTestReport(tapText: string): TestReport {
  const tap = parseTap(tapText);
  if (tap.problems.length)
    throw new PoeError(
      "TAP_UNREADABLE",
      `the test output could not be read: ${tap.problems.join("; ")}`,
      422,
    );
  const ts = top(tap.tests);
  const failed = ts.filter((t) => !t.ok).map((t) => ({ n: t.n, name: t.name, error: t.error }));
  const skipped = ts
    .filter((t) => t.skip !== undefined)
    .map((t) => ({ n: t.n, name: t.name, reason: t.skip! }));
  const todo = ts
    .filter((t) => t.todo !== undefined)
    .map((t) => ({ n: t.n, name: t.name, reason: t.todo! }));
  const s = tap.summary;
  const problems: string[] = [];
  const okCount = ts.filter((t) => t.ok && t.skip === undefined && t.todo === undefined).length;
  if (s.tests !== undefined && s.tests !== ts.length)
    problems.push(`the runner says ${s.tests} tests but ${ts.length} test lines were printed`);
  if (s.fail !== undefined && s.fail !== failed.length)
    problems.push(
      `the runner says ${s.fail} failed but ${failed.length} failure lines were printed`,
    );
  if (s.pass !== undefined && s.pass !== okCount)
    problems.push(`the runner says ${s.pass} passed but ${okCount} passing lines were printed`);
  if (s.skipped !== undefined && s.skipped !== skipped.length)
    problems.push(
      `the runner says ${s.skipped} skipped but ${skipped.length} skipped lines were printed`,
    );
  if (s.tests === undefined)
    problems.push("the output has no summary lines (# tests / # pass / # fail)");
  return {
    total: ts.length,
    passed: okCount,
    failed,
    skipped,
    todo,
    summaryAgrees: problems.length === 0,
    summaryProblems: problems,
    tapSha256: sha256Hex(tapText),
    durationMs: s.durationMs,
  };
}
export function reportMarkdown(r: TestReport, title = "Test report"): string {
  const L = [
    `# ${title}`,
    "",
    `Tests: ${r.total}; passed: ${r.passed}; failed: ${r.failed.length}; skipped: ${r.skipped.length}; todo: ${r.todo.length}.`,
    `Output SHA-256: ${r.tapSha256}`,
    "",
  ];
  const sec = (h: string, rows: Array<{ n: number; name: string; extra?: string }>) => {
    L.push(`## ${h} (${rows.length})`, "");
    if (!rows.length) L.push("None.", "");
    else {
      for (const x of rows) L.push(`- #${x.n} ${x.name}${x.extra ? ` — ${x.extra}` : ""}`);
      L.push("");
    }
  };
  sec(
    "Failed",
    r.failed.map((x) => ({ n: x.n, name: x.name, extra: x.error })),
  );
  sec(
    "Skipped",
    r.skipped.map((x) => ({ n: x.n, name: x.name, extra: x.reason })),
  );
  sec(
    "Todo",
    r.todo.map((x) => ({ n: x.n, name: x.name, extra: x.reason })),
  );
  if (!r.summaryAgrees) {
    L.push("## The runner summary does not match the lines it printed", "");
    for (const p of r.summaryProblems) L.push(`- ${p}`);
    L.push("");
  }
  return L.join("\n");
}
/** Pass/fail counts per feature code, the way tools/build_register.py counts them. */
export function testsByCode(tapText: string): {
  passed: Record<string, number>;
  failed: Record<string, number>;
} {
  const passed: Record<string, number> = {};
  const failed: Record<string, number> = {};
  for (const t of top(parseTap(tapText).tests))
    for (const c of codesIn(t.name)) {
      const m = t.ok && t.skip === undefined && t.todo === undefined ? passed : failed;
      m[c] = (m[c] ?? 0) + 1;
    }
  return { passed, failed };
}
export function loadTap(input?: string): string {
  const t = input ?? readPkgFile("registry/test-results.txt");
  if (!t)
    throw new PoeError(
      "PKG_NOT_FOUND",
      "no test output was supplied and registry/test-results.txt is not next to the running code; pass the TAP text as `tap`",
      424,
    );
  return t;
}
export function loadRegister(input?: string): RegisterRow[] {
  const t = input ?? readPkgFile("registry/feature-register.csv");
  if (!t)
    throw new PoeError(
      "PKG_NOT_FOUND",
      "no register was supplied and registry/feature-register.csv is not next to the running code; pass the CSV text as `registerCsv`",
      424,
    );
  return parseRegisterCsv(t);
}
