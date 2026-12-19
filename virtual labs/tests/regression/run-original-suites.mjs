// Runs the two ORIGINAL test suites, unmodified, inside the integrated tree, with each project's documented command.
//   VBL: sh vbl/backend/run_tests.sh   (305 unittest cases + route sweep)      VTL: node --test vtl/tests/*.test.mjs
// Results are written to tests/results/original-vbl.json / original-vtl.json (+ raw logs). Nothing here edits either suite.
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  OUT = join(ROOT, "tests", "results");
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
const run = (cmd, args, cwd, env = {}) => {
  const t0 = Date.now(),
    r = spawnSync(cmd, args, {
      cwd,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...env },
      encoding: "utf8",
      maxBuffer: 1 << 28,
      timeout: 900000,
    });
  return {
    code: r.status,
    out: (r.stdout || "") + (r.stderr || ""),
    secs: Math.round((Date.now() - t0) / 1000),
    signal: r.signal,
  };
};
const results = {};
if (!only || only === "vbl") {
  const r = run("sh", ["run_tests.sh"], join(ROOT, "vbl", "backend"));
  writeFileSync(join(OUT, "original-vbl.log"), r.out);
  const ran = /Ran (\d+) tests?/.exec(r.out),
    ok = /\nOK\b/.test(r.out),
    sweep = /routes (\d+), driven (\d+), skipped (\d+).*problems (\d+)/.exec(r.out),
    skippedTests = /skipped=(\d+)/.exec(r.out);
  results.vbl = {
    suite: "VBL original (sh backend/run_tests.sh)",
    executed: true,
    exit_code: r.code,
    tests_run: ran ? +ran[1] : null,
    status: r.code === 0 && ok ? "passed" : "failed",
    skipped_tests: skippedTests ? +skippedTests[1] : 0,
    route_sweep: sweep
      ? { routes: +sweep[1], driven: +sweep[2], skipped_on_purpose: +sweep[3], problems: +sweep[4] }
      : null,
    seconds: r.secs,
    not_executed: ["--browser Chromium/playwright screens (needs playwright + a browser)"],
  };
}
if (!only || only === "vtl") {
  const files = readdirSync(join(ROOT, "vtl", "tests"))
      .filter((f) => f.endsWith(".test.mjs"))
      .map((f) => join("tests", f)),
    r = run(process.execPath, ["--test", ...files], join(ROOT, "vtl"));
  writeFileSync(join(OUT, "original-vtl.log"), r.out);
  const g = (k) => +(new RegExp(`# ${k} (\\d+)`).exec(r.out)?.[1] ?? NaN);
  results.vtl = {
    suite: "VTL original (node --test tests/*.test.mjs)",
    executed: true,
    exit_code: r.code,
    tests_run: g("tests"),
    passed: g("pass"),
    failed: g("fail"),
    skipped: g("skipped"),
    cancelled: g("cancelled"),
    status: r.code === 0 && g("fail") === 0 ? "passed" : "failed",
    seconds: r.secs,
  };
}
for (const [k, v] of Object.entries(results)) {
  writeFileSync(
    join(OUT, `original-${k}.json`),
    JSON.stringify({ ...v, finished_at: new Date().toISOString() }, null, 2),
  );
  console.log(`${k.toUpperCase()}: ${v.status} (${v.tests_run} tests, ${v.seconds}s)`);
}
process.exit(Object.values(results).every((v) => v.status === "passed") ? 0 : 1);
