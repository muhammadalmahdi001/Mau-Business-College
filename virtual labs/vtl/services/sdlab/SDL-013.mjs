import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-013",
  lab: "SDLAB",
  title: "Unit-test runner with visible results",
  summary:
    "Executes the student's function against test cases (inputs, expected output) in the sandbox and shows pass/fail with actual vs expected, per-test errors and a coverage-of-cases summary.",
  fields: [
    f(
      "code",
      "area",
      "function isLeapYear(y) {\n  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;\n}",
    ),
    f("tests", "json", [
      { name: "regular leap", fn: "isLeapYear", args: [2024], expect: true },
      { name: "century not leap", fn: "isLeapYear", args: [1900], expect: false },
      { name: "400 rule", fn: "isLeapYear", args: [2000], expect: true },
      { name: "ordinary", fn: "isLeapYear", args: [2023], expect: false },
    ]),
  ],
  async run(i) {
    need(Array.isArray(i.tests) && i.tests.length && i.tests.length <= 100, "tests: 1-100 cases");
    const r = await runJs({
      code: i.code,
      calls: i.tests.map((t) => ({ fn: t.fn, args: t.args })),
      timeoutMs: 1500,
    });
    if (r.status !== "ok" && !r.results.length)
      return { status: r.status, error: r.error, passed: 0, total: i.tests.length, results: [] };
    const results = i.tests.map((t, k) => {
      const x = r.results[k];
      return {
        test: t.name || `case ${k + 1}`,
        pass: !!x?.ok && deepEq(x.value, t.expect),
        expected: t.expect,
        actual: x?.ok ? x.value : undefined,
        error: x?.error,
      };
    });
    const p = results.filter((x) => x.pass).length;
    return {
      status: "completed",
      passed: p,
      total: results.length,
      scorePct: round((p / results.length) * 100, 0),
      results,
      stdout: r.stdout,
    };
  },
});
