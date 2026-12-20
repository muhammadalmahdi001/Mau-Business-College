import { defineService, ensure } from "../../core/service";
import { PoeError } from "../../core/service";
import { buildTestReport, loadTap, reportMarkdown, type TestReport } from "../../core/testreport";
import { readPkgFile } from "../../core/pkgfiles";

type In =
  | { op: "report"; tap?: string; title?: string }
  | { op: "ci_check"; workflow?: string; script?: string };
/**
 * Reports every failed or skipped test, and checks that the continuous-integration workflow makes that report impossible to ignore.
 *  - `report` reads the runner's own output (TAP) and lists each failed, skipped and todo test by name with its reason; it also
 *    says whether the runner's summary agrees with the lines it printed, because a summary that disagrees is itself a defect.
 *  - `ci_check` reads .github/workflows/ci.yml and fails when the workflow does not run the typecheck and the tests, does not run
 *    the report step after a failure, hides failures (continue-on-error, `|| true`), or does not keep the raw output.
 */
export default defineService<
  In,
  | (TestReport & { ok: boolean; markdown: string })
  | { ok: boolean; problems: string[]; steps: string[] }
>(
  {
    code: "POE-TST-027",
    name: "Report every failed or skipped test",
    roles: ["system_admin", "institution_admin", "qa_officer", "programme_coordinator"],
  },
  (i) => {
    if (i.op === "ci_check") {
      const wf = i.workflow ?? readPkgFile(".github/workflows/ci.yml");
      if (!wf)
        throw new PoeError(
          "PKG_NOT_FOUND",
          "no workflow supplied and .github/workflows/ci.yml was not found",
          424,
        );
      const problems: string[] = [];
      const steps = [...wf.matchAll(/^\s*-\s*(?:name:\s*(.+)|run:\s*(.+)|uses:\s*(.+))$/gm)].map(
        (m) => (m[1] ?? m[2] ?? m[3]).trim(),
      );
      const has = (re: RegExp) => re.test(wf);
      if (!has(/\bon:\s*\[?[^\n]*push/)) problems.push("the workflow does not run on push");
      if (!has(/run:\s*npm run typecheck/)) problems.push("the typecheck is not run");
      if (!has(/--test[^\n]*tests\//)) problems.push("the tests are not run");
      if (!has(/tee\s+test-results\.txt/))
        problems.push("the raw test output is not kept (tee test-results.txt)");
      if (!has(/pipefail/))
        problems.push("a failing test would not fail the pipeline (set -o pipefail is missing)");
      if (!has(/ci-report\.ts/)) problems.push("the failed/skipped report step is missing");
      if (!/if:\s*always\(\)[\s\S]{0,120}ci-report/.test(wf))
        problems.push("the report step does not run after a failure (if: always())");
      if (has(/continue-on-error:\s*true/))
        problems.push("a step is allowed to fail silently (continue-on-error: true)");
      if (has(/\|\|\s*(true|:)\b/)) problems.push("a command hides its failure with `|| true`");
      if (!has(/upload-artifact/)) problems.push("the test output is not attached to the run");
      return { ok: problems.length === 0, problems, steps };
    }
    const r = buildTestReport(loadTap(i.tap));
    ensure(true, "");
    return {
      ...r,
      ok: r.failed.length === 0 && r.skipped.length === 0 && r.todo.length === 0 && r.summaryAgrees,
      markdown: reportMarkdown(r, i.title ?? "Test report"),
    };
  },
);
