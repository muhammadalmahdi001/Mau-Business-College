// Reads the TAP output of `npm test` (file or stdin), prints the failed / skipped report and exits non-zero when anything failed, was skipped without being listed, or the runner's summary disagrees with its lines.
import { appendFileSync, readFileSync } from "node:fs";
import { buildTestReport, reportMarkdown } from "../src/backend/core/testreport";
const text = readFileSync(process.argv[2] && process.argv[2] !== "-" ? process.argv[2] : 0, "utf8");
const r = buildTestReport(text);
const md = reportMarkdown(r, "CI test report");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) {
  try {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  } catch {
    /* summary is optional */
  }
}
const bad = r.failed.length > 0 || r.skipped.length > 0 || r.todo.length > 0 || !r.summaryAgrees;
process.exit(bad ? 1 : 0);
