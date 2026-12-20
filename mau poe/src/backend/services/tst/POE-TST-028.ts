import { defineService, needRt } from "../../core/service";
import { buildTestReport, loadRegister, loadTap, testsByCode } from "../../core/testreport";
import { reportDigest, signDigest, type ProbeReport } from "../../core/probe";
import { C3 } from "../../runtime/collections";

type In =
  | { op: "runs" }
  | { op: "register"; tap?: string; registerCsv?: string }
  | { op: "tap"; tap?: string }
  | { op: "all"; tap?: string; registerCsv?: string };
/**
 * Never fabricate test results. Three independent checks, each reading evidence rather than trusting a claim:
 *  - `runs`: every stored probe report is re-hashed and its signature re-computed with this instance's key. An edited number, an
 *    added or removed check, or a report that was never produced by the runner shows up as a digest or signature mismatch; a report
 *    whose totals do not match its own list of checks, or which says "ok" with a failed check, is inconsistent.
 *  - `register`: every feature the register shows as built (green or black) must have at least one passing test named for it in the
 *    runner's output and none failing; the passing-test number in the register must equal the number in the output.
 *  - `tap`: the runner's summary must equal the lines it printed.
 */
export default defineService<
  In,
  { ok: boolean; checked: number; problems: string[] } & Record<string, unknown>
>(
  {
    code: "POE-TST-028",
    name: "Never fabricate test results",
    roles: ["system_admin", "institution_admin", "qa_officer", "auditor"],
  },
  (i, ctx) => {
    const runs = () => {
      const rt = needRt(ctx);
      const problems: string[] = [];
      let checked = 0;
      for (const { id, doc } of rt.store.list<{
        runId: string;
        reportSha256: string;
        report: ProbeReport;
      }>(C3.qaRuns)) {
        checked++;
        const r = doc.report;
        const d = reportDigest(r);
        if (d !== r.reportSha256 || d !== doc.reportSha256)
          problems.push(
            `${id}: the report content does not match its recorded hash (edited after the run)`,
          );
        else if (!r.signature || r.signature !== signDigest(rt, d))
          problems.push(
            `${id}: the signature does not verify with this system's key (not produced by this system)`,
          );
        const failed = r.checks.filter((c) => !c.ok).length;
        const skipped = r.checks.filter((c) => c.detail?.startsWith("SKIPPED:")).length;
        if (
          r.total !== r.checks.length ||
          r.failed !== failed ||
          r.skipped !== skipped ||
          r.passed !== r.total - failed - skipped
        )
          problems.push(`${id}: its totals do not match its own list of checks`);
        if (r.ok !== (failed === 0 && r.checks.length > 0))
          problems.push(`${id}: it says ${r.ok ? "ok" : "not ok"} but ${failed} check(s) failed`);
      }
      return { ok: problems.length === 0, checked, problems };
    };
    const register = (tap?: string, csv?: string) => {
      const text = loadTap(tap);
      const { passed, failed } = testsByCode(text);
      const problems: string[] = [];
      let checked = 0;
      const withoutService: string[] = [];
      for (const row of loadRegister(csv)) {
        if (row.status !== "BUILT" && row.status !== "BLACK") continue;
        if (!row.service) {
          withoutService.push(row.code);
          continue;
        }
        /* built by a documented override (existing files), not by a service: listed, not tested by name */ checked++;
        const p = passed[row.code] ?? 0;
        const f = failed[row.code] ?? 0;
        if (p === 0)
          problems.push(`${row.code} is shown as ${row.status} but no passing test names it`);
        if (f > 0)
          problems.push(
            `${row.code} is shown as ${row.status} but ${f} test(s) named for it failed`,
          );
        if (p > 0 && f === 0 && row.tests !== p)
          problems.push(
            `${row.code}: the register says ${row.tests} passing test(s) but the output has ${p}`,
          );
      }
      return { ok: problems.length === 0, checked, problems, builtWithoutService: withoutService };
    };
    const tap = (text?: string) => {
      const r = buildTestReport(loadTap(text));
      return { ok: r.summaryAgrees, checked: r.total, problems: r.summaryProblems };
    };
    if (i.op === "runs") return runs();
    if (i.op === "register") return register(i.tap, i.registerCsv);
    if (i.op === "tap") return tap(i.tap);
    const parts = { runs: runs(), register: register(i.tap, i.registerCsv), tap: tap(i.tap) };
    return {
      ok: Object.values(parts).every((x) => x.ok),
      checked: Object.values(parts).reduce((n, x) => n + x.checked, 0),
      problems: Object.entries(parts).flatMap(([k, v]) => v.problems.map((p) => `${k}: ${p}`)),
      parts,
    };
  },
);
