// A63 PERF — load-test results as the server has them, and the report that says whether the system passes.
// Real routes (under /registry-perf39): GET /test-runs, POST /test-runs, POST /test-runs/report.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import {
  Banner,
  ColumnChart,
  Sparkline,
  asArr,
  label as words,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { P } from "./perfRoutes";

const SCENARIOS = [
  { id: "normal-day", label: "A normal day" },
  { id: "exam-peak", label: "Exam sitting (everyone at once)" },
  { id: "registration", label: "Registration rush" },
  { id: "live-class", label: "Big live class" },
  { id: "stress", label: "Push until it breaks" },
  { id: "endurance", label: "Hours of steady use" },
];

export function TestRunsPanel() {
  const [n, setN] = useState(0);
  const [filter, setFilter] = useState("");
  const q = useGet<unknown>(
    filter ? `${P.testRuns}?name=${encodeURIComponent(filter)}` : P.testRuns,
    [n],
  );
  const rows = asArr<Rec>(rec(q.data).runs ?? rec(q.data).history ?? q.data);
  const names = useMemo(
    () => Array.from(new Set(rows.map((r) => str(r.name)).filter(Boolean))),
    [rows],
  );
  const act = useAction(() => setN((x) => x + 1));
  const report = useResult<unknown>();
  const [name, setName] = useState("");
  const [scenario, setScenario] = useState("normal-day");
  const [dur, setDur] = useState("");
  const [conc, setConc] = useState("");
  const [reqs, setReqs] = useState("");
  const [errs, setErrs] = useState("0");
  const [p50, setP50] = useState("");
  const [p95, setP95] = useState("");
  const [p99, setP99] = useState("");
  const [maxErr, setMaxErr] = useState("1");
  const [maxP95, setMaxP95] = useState("1000");
  const nums = {
    dur: whole(dur),
    conc: whole(conc),
    reqs: whole(reqs),
    errs: whole(errs),
    p50: whole(p50),
    p95: whole(p95),
    p99: whole(p99),
  };
  const problem = !name.trim()
    ? "Name the test."
    : Object.values(nums).some((v) => v === null || v < 0)
      ? "Fill every number, zero or more."
      : nums.p50! > nums.p95! || nums.p95! > nums.p99!
        ? "The answer times must rise: 50% ≤ 95% ≤ 99%."
        : nums.errs! > nums.reqs!
          ? "There cannot be more errors than requests."
          : "";
  const trend = rows
    .filter((r) => !filter || str(r.name) === filter)
    .slice()
    .reverse()
    .map((r) => num(r.p95));
  const failed = rows.filter((r) => r.passed === false || r.pass === false).length;
  return (
    <div className="space-y-4">
      <Banner>
        Run a load test with your tool of choice (k6, JMeter, Locust), then record the numbers here.
        The server keeps the history and tells you if the system still meets its limits.
      </Banner>
      <Stats>
        <Stat label="Runs recorded" value={rows.length} />
        <Stat label="Failed their limits" value={failed} tone={failed ? "danger" : "ok"} />
        <Stat label="Latest p95" value={rows.length ? `${num(rows[0].p95)} ms` : "—"} />
        <Stat label="Tests named" value={names.length} />
      </Stats>
      <Section title="History" note="Newest first. p95 is the time 95 of every 100 requests beat.">
        <Select
          label="Show only"
          value={filter}
          onChange={setFilter}
          none="All tests"
          options={names.map((x) => ({ id: x, label: x }))}
        />
        {trend.length > 1 && (
          <div>
            <p className="text-xs text-ink/60">
              How the 95% answer time moved, oldest to newest (ms)
            </p>
            <Sparkline values={trend} label="95% answer time over the runs" />
          </div>
        )}
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No runs recorded yet."
              title={(r) => `${str(r.name)}${r.scenario ? ` — ${words(str(r.scenario))}` : ""}`}
              status={(r) =>
                r.passed === true || r.pass === true
                  ? "passed"
                  : r.passed === false || r.pass === false
                    ? "failed"
                    : ""
              }
              tone={(r) => (r.passed === false || r.pass === false ? "danger" : undefined)}
              meta={(r) => [
                { k: "When", v: when(str(r.at ?? r.createdAt)) },
                { k: "Requests", v: String(num(r.requests)) },
                { k: "Users at once", v: String(num(r.concurrency)) },
                { k: "Errors", v: `${num(r.errors)}` },
                { k: "50 / 95 / 99%", v: `${num(r.p50)} / ${num(r.p95)} / ${num(r.p99)} ms` },
                { k: "Lasted", v: r.durationSec ? `${num(r.durationSec)} s` : "" },
              ]}
            />
          )}
        </Loaded>
        {rows.length > 1 && (
          <ColumnChart
            label="Errors in each run"
            items={rows
              .slice(0, 12)
              .map((r, i) => ({ label: String(i + 1), value: num(r.errors) }))}
          />
        )}
      </Section>
      <FormCard
        title="Record a run"
        note="Use the same name each time you repeat a test so the history lines up."
        submit="Record the run"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            P.recordRun,
            "POST",
            {
              name: name.trim(),
              scenario,
              durationSec: nums.dur,
              concurrency: nums.conc,
              requests: nums.reqs,
              errors: nums.errs,
              p50: nums.p50,
              p95: nums.p95,
              p99: nums.p99,
              maxErrorPct: real(maxErr) ?? 1,
              maxP95Ms: real(maxP95) ?? 1000,
            },
            "Run recorded.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Field
          label="Test name"
          value={name}
          onChange={setName}
          max={80}
          required
          placeholder="Exam peak, term 2"
        />
        <Select
          label="What it pretends"
          value={scenario}
          onChange={setScenario}
          options={SCENARIOS}
        />
        <div className="flex flex-wrap gap-3">
          <NumBox label="Lasted" value={dur} onChange={setDur} min={0} suffix="seconds" />
          <NumBox label="Users at once" value={conc} onChange={setConc} min={0} />
          <NumBox label="Requests sent" value={reqs} onChange={setReqs} min={0} />
          <NumBox label="Requests that failed" value={errs} onChange={setErrs} min={0} />
        </div>
        <div className="flex flex-wrap gap-3">
          <NumBox label="Typical answer (50%)" value={p50} onChange={setP50} min={0} suffix="ms" />
          <NumBox label="Slow answer (95%)" value={p95} onChange={setP95} min={0} suffix="ms" />
          <NumBox label="Slowest answer (99%)" value={p99} onChange={setP99} min={0} suffix="ms" />
        </div>
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Pass if errors stay under"
            value={maxErr}
            onChange={setMaxErr}
            min={0}
            suffix="%"
          />
          <NumBox
            label="Pass if the 95% time stays under"
            value={maxP95}
            onChange={setMaxP95}
            min={1}
            suffix="ms"
          />
        </div>
      </FormCard>
      <Section
        title="Summary report for one test"
        note="Pass rate, best and worst runs and the trend, ready to show a committee."
      >
        <Select
          label="Test"
          value={filter}
          onChange={setFilter}
          none="Choose…"
          options={names.map((x) => ({ id: x, label: x }))}
        />
        <Go
          busy={report.busy}
          disabled={!filter}
          onClick={() => void report.run(P.runReport, "POST", { name: filter })}
        >
          Make the report
        </Go>
        {!filter && <span className="ml-2 text-xs text-ink/60">Choose a test above first.</span>}
        {report.err && (
          <p role="alert" className="text-sm text-red-700">
            {report.err}
          </p>
        )}
        {report.data !== null && <ResultView data={report.data} />}
      </Section>
    </div>
  );
}
