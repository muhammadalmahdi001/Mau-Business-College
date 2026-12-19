#!/usr/bin/env node
// INT-199 (PRD-QLT-04): line coverage of the integration and shared code measured by Node's built-in test coverage, with a floor that is
// ENFORCED (tools/quality/coverage-floor.json). It runs the fast suites that execute in this process (unit tests and the lite-gateway tests);
// code that is only exercised through separate lab processes (the proxy against real VBL/VTL) is covered by the integration suites but is not
// counted here, which is why the floor is stated per scope and not as one flattering number.
//   node tools/quality/coverage.mjs [--update-floor]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  FLOOR = join(ROOT, "tools/quality/coverage-floor.json");
export const SUITES = ["tests/unit/*.test.mjs", "tests/integration/batch2-protect.test.mjs"];
export function parse(text) {
  // Node prints a directory tree: indentation = depth, directories have empty number columns
  const rows = [],
    stack = [];
  for (const l of text.split("\n")) {
    const m = /^#(\s+)([^|]+?)\s*\|\s*([\d.]*)\s*\|\s*([\d.]*)\s*\|\s*([\d.]*)\s*\|/.exec(l);
    if (!m || m[2] === "file") continue;
    const depth = m[1].length - 1;
    if (m[3] === "") {
      stack[depth] = m[2];
      stack.length = depth + 1;
    } else
      rows.push({
        file: [...stack.slice(0, depth), m[2]].join("/"),
        line: +m[3],
        branch: +m[4],
        funcs: +m[5],
      });
  }
  return rows;
}
export function measure() {
  const files = SUITES.flatMap((g) =>
      g.includes("*")
        ? readdirSync(join(ROOT, dirname(g)))
            .filter((f) => f.endsWith(".test.mjs"))
            .map((f) => join(dirname(g), f))
        : [g],
    ),
    r = spawnSync(
      process.execPath,
      [
        "--experimental-test-coverage",
        "--test-coverage-include=integration/**",
        "--test-coverage-include=shared/**",
        "--test-coverage-exclude=**/gateway/public/**",
        "--test",
        ...files,
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        timeout: 600000,
        env: { ...process.env, NODE_NO_WARNINGS: "1" },
      },
    );
  const rows = parse(r.stdout + "\n" + r.stderr).filter((x) =>
      /^(integration|shared)\//.test(x.file),
    ),
    tested = /# fail (\d+)/.exec(r.stdout)?.[1];
  const avg = (xs) =>
    xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : 0;
  return {
    tests_failed: +tested || 0,
    files: rows.length,
    line_avg: avg(rows.map((x) => x.line)),
    lowest: rows
      .slice()
      .sort((a, b) => a.line - b.line)
      .slice(0, 8),
    rows,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = measure(),
    floor = JSON.parse(readFileSync(FLOOR, "utf8"));
  console.log(
    `coverage (integration + shared, ${m.files} files): average line coverage ${m.line_avg}%  (floor ${floor.line_avg_floor}%)`,
  );
  for (const x of m.lowest) console.log(`  lowest: ${x.file} ${x.line}%`);
  if (process.argv.includes("--update-floor")) {
    floor.line_avg_floor = Math.floor(m.line_avg - 3);
    floor.measured = m.line_avg;
    writeFileSync(FLOOR, JSON.stringify(floor, null, 2));
    console.log(`floor set to ${floor.line_avg_floor}%`);
    process.exit(0);
  }
  if (m.tests_failed) {
    console.log("FAIL: tests failed while measuring");
    process.exit(1);
  }
  if (m.line_avg < floor.line_avg_floor) {
    console.log("FAIL: below the floor");
    process.exit(1);
  }
  process.exit(0);
}
