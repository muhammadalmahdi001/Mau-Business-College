import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-040",
  lab: "SDLAB",
  title: "CI pipeline simulator",
  summary:
    "Simulates a CI pipeline DAG: topological waves, parallelism, critical path duration, failure propagation (dependents skipped) and allow-failure semantics; rejects cycles.",
  fields: [
    f("jobs", "json", [
      { name: "install", needs: [], sec: 40 },
      { name: "lint", needs: ["install"], sec: 20 },
      { name: "unit", needs: ["install"], sec: 90, fails: true },
      { name: "e2e", needs: ["unit"], sec: 180 },
      { name: "audit", needs: ["install"], sec: 30, fails: true, allowFailure: true },
      { name: "build", needs: ["lint", "unit"], sec: 60 },
      { name: "deploy", needs: ["build", "e2e"], sec: 30 },
    ]),
  ],
  run(i) {
    const J = Object.fromEntries(i.jobs.map((j) => [j.name, j]));
    for (const j of i.jobs)
      for (const n of j.needs || []) need(J[n], `${j.name} needs unknown job ${n}`);
    const order = [],
      mark = {},
      visit = (n, path) => {
        if (mark[n] === 2) return;
        need(mark[n] !== 1, `Dependency cycle: ${[...path, n].join(" → ")}`);
        mark[n] = 1;
        (J[n].needs || []).forEach((d) => visit(d, [...path, n]));
        mark[n] = 2;
        order.push(n);
      };
    i.jobs.forEach((j) => visit(j.name, []));
    const st = {},
      start = {},
      end = {};
    for (const n of order) {
      const j = J[n],
        deps = j.needs || [];
      const blocked = deps.find((d) => st[d] === "failed" || st[d] === "skipped");
      start[n] = Math.max(0, ...deps.filter((d) => end[d] !== undefined).map((d) => end[d]));
      if (blocked) {
        st[n] = "skipped";
        end[n] = start[n];
        continue;
      }
      end[n] = start[n] + j.sec;
      st[n] = j.fails ? (j.allowFailure ? "failed (allowed)" : "failed") : "passed";
      if (st[n] === "failed (allowed)") st[n] = "passed-with-warning";
    }
    const waves = {};
    order.forEach((n) => {
      const d = (J[n].needs || []).length ? 1 + Math.max(...J[n].needs.map((x) => waves[x])) : 0;
      waves[n] = d;
    });
    const ran = order.filter((n) => st[n] !== "skipped"),
      crit = Math.max(0, ...ran.map((n) => end[n]));
    return {
      executionOrder: order,
      stages: Object.entries(waves).map(([n, w]) => ({
        job: n,
        wave: w,
        status: st[n],
        startSec: start[n],
        endSec: end[n],
      })),
      pipelineStatus: order.some((n) => st[n] === "failed")
        ? "FAILED"
        : order.some((n) => st[n] === "passed-with-warning")
          ? "PASSED WITH WARNINGS"
          : "PASSED",
      wallClockSec: crit,
      sequentialSec: sum(ran.map((n) => J[n].sec)),
      parallelSpeedup: round(sum(ran.map((n) => J[n].sec)) / Math.max(1, crit), 2),
      skipped: order.filter((n) => st[n] === "skipped"),
    };
  },
});
