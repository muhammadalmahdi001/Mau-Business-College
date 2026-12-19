import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-053",
  lab: "SDLAB",
  title: "Requirements-to-test traceability matrix",
  summary:
    "Builds the RTM from requirements and test cases; computes coverage (weighted by priority), uncovered requirements, orphan tests and requirements covered only by failing tests.",
  fields: [
    f("requirements", "json", [
      { id: "R1", text: "User can register", priority: "must" },
      { id: "R2", text: "User can reset password", priority: "must" },
      { id: "R3", text: "Export report as PDF", priority: "should" },
      { id: "R4", text: "Dark theme", priority: "could" },
    ]),
    f("tests", "json", [
      { id: "T1", covers: ["R1"], status: "pass" },
      { id: "T2", covers: ["R1", "R2"], status: "fail" },
      { id: "T3", covers: ["R9"], status: "pass" },
      { id: "T4", covers: [], status: "pass" },
    ]),
  ],
  run(i) {
    const W = { must: 3, should: 2, could: 1 },
      ids = new Set(i.requirements.map((r) => r.id)),
      rows = i.requirements.map((r) => {
        const t = i.tests.filter((x) => x.covers.includes(r.id)),
          pass = t.filter((x) => x.status === "pass");
        return {
          req: r.id,
          text: r.text,
          priority: r.priority,
          tests: t.map((x) => `${x.id}:${x.status}`),
          state: !t.length ? "UNCOVERED" : pass.length ? "VERIFIED" : "COVERED_BUT_FAILING",
        };
      }),
      w = (r) => W[r.priority] || 1;
    return {
      matrix: rows,
      coveragePct: round(
        (rows.filter((r) => r.state !== "UNCOVERED").length / rows.length) * 100,
        1,
      ),
      verifiedPct: round(
        (rows.filter((r) => r.state === "VERIFIED").length / rows.length) * 100,
        1,
      ),
      weightedVerifiedPct: round(
        (sum(rows.filter((r) => r.state === "VERIFIED").map((r) => w(r))) / sum(rows.map(w))) * 100,
        1,
      ),
      uncovered: rows.filter((r) => r.state === "UNCOVERED").map((r) => r.req),
      failingOnly: rows.filter((r) => r.state === "COVERED_BUT_FAILING").map((r) => r.req),
      orphanTests: i.tests
        .filter((t) => !t.covers.length || t.covers.some((c) => !ids.has(c)))
        .map((t) => ({
          test: t.id,
          problem: !t.covers.length
            ? "covers no requirement"
            : "references unknown requirement " + t.covers.filter((c) => !ids.has(c)).join(","),
        })),
    };
  },
});
