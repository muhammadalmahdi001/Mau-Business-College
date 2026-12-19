// A62 PERF — planning, running and recording load tests: normal load, stress, endurance, exam peak and live-class peak.
// Real routes (under /registry-perf40): GET /{load,stress,endurance,exam-peak,live-class}/plan, GET …/script, POST …/result, GET /exam-peak/requirements, GET /live-class/requirements,
// POST /load/k6-summary, POST /stress/analyse, POST /endurance/memory (see perfRoutes.ts for the full paths).
import { useState } from "react";
import { apiFetchBlob, openOrDownloadBlob } from "../../../lib/api";
import { Loaded, useGet } from "../ui51";
import { Field } from "../ui56";
import { Banner, asArr, num, rec, str } from "../ui57";
import { Go } from "../ui59";
import { FormCard, RowGrid } from "../ui60";
import { TextFile } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { KINDS, PERF, type LoadKind } from "./perfRoutes";

const TITLES: Record<LoadKind, { title: string; what: string; size?: string }> = {
  load: {
    title: "Normal load",
    what: "Many people using the system at once, at a steady, expected level.",
  },
  stress: {
    title: "Stress",
    what: "More and more people until something gives, to find the breaking point.",
  },
  endurance: { title: "Endurance", what: "A steady load for hours, to catch slow memory leaks." },
  exam: {
    title: "Exam peak",
    what: "Everyone starting and saving an exam in the same few minutes.",
    size: "Candidates",
  },
  live: {
    title: "Live class peak",
    what: "A big class joining and answering polls together.",
    size: "Attendees",
  },
};
const urlOk = (u: string) => /^https?:\/\/[^\s/]+(:\d+)?(\/\S*)?$/.test(u.trim());

function Script({ kind, extra }: { kind: LoadKind; extra: string }) {
  const [base, setBase] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const get = async () => {
    setBusy(true);
    setErr("");
    try {
      const f = await apiFetchBlob(
        `${KINDS[kind].script}?baseUrl=${encodeURIComponent(base.trim())}${extra}`,
      );
      openOrDownloadBlob(f.blob, f.filename ?? `${kind}-test.js`);
    } catch (e) {
      setErr((e as Error).message || "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="Get the test script"
      note="A ready-made k6 script for this test. Run it from your own machine against a test server."
    >
      <Field
        label="Server to test"
        value={base}
        onChange={setBase}
        max={200}
        hint="For example http://localhost:4000. Never the live site."
      />
      {base && !urlOk(base) && (
        <p className="text-xs text-red-700">The address should start with http:// or https://.</p>
      )}
      <Go busy={busy} disabled={!urlOk(base)} onClick={() => void get()}>
        Download the script
      </Go>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </Section>
  );
}

function ResultForm({ kind, size }: { kind: LoadKind; size: string }) {
  const [f, setF] = useState({
    requests: "",
    errors: "0",
    p50: "",
    p95: "",
    p99: "",
    durationSec: "",
    concurrency: "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const r = useResult<unknown>();
  const need = ["requests", "errors", "p50", "p95", "p99"] as const;
  const miss = need.filter((k) => whole(f[k]) === null);
  const req = whole(f.requests) ?? 0,
    err = whole(f.errors) ?? 0;
  const p50 = whole(f.p50) ?? 0,
    p95 = whole(f.p95) ?? 0,
    p99 = whole(f.p99) ?? 0;
  const sz = whole(size);
  const sizeNeeded = kind === "exam" || kind === "live";
  const problem = miss.length
    ? "Fill in requests, failures and the three response times."
    : err > req
      ? "Failures cannot be more than requests."
      : p50 > p95 || p95 > p99
        ? "Times should rise: median ≤ 95th ≤ 99th."
        : sizeNeeded && (sz === null || sz < 1)
          ? `Set the number of ${TITLES[kind].size?.toLowerCase()} above.`
          : "";
  const d = rec(r.data);
  const body = {
    requests: req,
    errors: err,
    p50,
    p95,
    p99,
    ...(whole(f.durationSec) !== null ? { durationSec: whole(f.durationSec) } : {}),
    ...(whole(f.concurrency) !== null ? { concurrency: whole(f.concurrency) } : {}),
    ...(kind === "exam" ? { candidates: sz } : kind === "live" ? { attendees: sz } : {}),
  };
  return (
    <FormCard
      title="Record a result"
      note="Run the script, then enter the numbers from the k6 report. The server judges them against the targets and keeps the run."
      submit="Record and judge"
      busy={r.busy}
      err={r.err}
      disabled={!!problem}
      onSubmit={() => void r.run(KINDS[kind].result, "POST", body)}
    >
      <div className="flex flex-wrap gap-3">
        <NumBox label="Requests made" value={f.requests} onChange={set("requests")} min={0} />
        <NumBox label="Requests that failed" value={f.errors} onChange={set("errors")} min={0} />
        <NumBox
          label="Run length (optional)"
          value={f.durationSec}
          onChange={set("durationSec")}
          min={1}
          suffix="s"
        />
        <NumBox
          label="Users at once (optional)"
          value={f.concurrency}
          onChange={set("concurrency")}
          min={1}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <NumBox label="Median response" value={f.p50} onChange={set("p50")} min={0} suffix="ms" />
        <NumBox label="95th percentile" value={f.p95} onChange={set("p95")} min={0} suffix="ms" />
        <NumBox label="99th percentile" value={f.p99} onChange={set("p99")} min={0} suffix="ms" />
      </div>
      <p className="text-xs text-ink/60">
        {problem || `${req ? Math.round((err / req) * 1000) / 10 : 0}% of requests failed.`}
      </p>
      {r.data !== null && (
        <>
          <Banner
            tone={d.pass === true || d.passed === true ? "ok" : "danger"}
            title={
              d.pass === true || d.passed === true
                ? "This run met the targets"
                : "This run missed the targets"
            }
          >
            {asArr<string>(d.problems ?? d.reasons)
              .map((x) => str(x))
              .join(" ")}
          </Banner>
          {str(d.id ?? d.runId) && (
            <p className="text-xs text-ink/60">
              Run reference (use it at the release gate):{" "}
              <span className="font-mono">{str(d.id ?? d.runId)}</span>
            </p>
          )}
          <ResultView data={r.data} skip={["problems", "reasons"]} />
        </>
      )}
    </FormCard>
  );
}

function K6Upload() {
  const [text, setText] = useState("");
  const r = useResult<unknown>();
  let bad = "";
  let parsed: unknown;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      bad = (e as Error).message;
    }
  }
  return (
    <FormCard
      title="Or upload the k6 summary file"
      note="If you ran k6 with --summary-export, choose that file and the numbers are read from it."
      submit="Read and record"
      busy={r.busy}
      err={r.err}
      disabled={!text.trim() || !!bad}
      onSubmit={() => void r.run(PERF.k6Summary, "POST", parsed)}
    >
      <TextFile label="Summary file" accept=".json" onText={(t) => setText(t)} />
      {bad && <p className="text-xs text-red-700">That is not valid JSON: {bad}</p>}
      {r.data !== null && <ResultView data={r.data} />}
    </FormCard>
  );
}

function StressAnalyse() {
  const [rows, setRows] = useState<Record<string, string>[]>([
    { users: "50", p95: "", errorPct: "" },
    { users: "100", p95: "", errorPct: "" },
    { users: "200", p95: "", errorPct: "" },
  ]);
  const r = useResult<unknown>();
  const steps = rows
    .filter((x) => x.users && x.p95 && x.errorPct)
    .map((x) => ({
      users: whole(x.users) ?? 0,
      p95: real(x.p95) ?? 0,
      errorPct: real(x.errorPct) ?? 0,
    }));
  const d = rec(r.data);
  return (
    <FormCard
      title="Find the breaking point"
      note="Enter what happened at each step of a stress run. The server finds the last step that was still healthy."
      submit="Analyse"
      busy={r.busy}
      err={r.err}
      disabled={steps.length < 2}
      onSubmit={() => void r.run(PERF.stressAnalyse, "POST", { steps })}
    >
      <RowGrid
        label="Steps"
        columns={[
          { key: "users", head: "Users", type: "number" },
          { key: "p95", head: "95th percentile (ms)", type: "number" },
          { key: "errorPct", head: "Failed %", type: "number" },
        ]}
        rows={rows}
        onChange={setRows}
        blank={{ users: "", p95: "", errorPct: "" }}
        max={30}
        addLabel="Add a step"
      />
      {r.data !== null && (
        <>
          <Stats>
            <Stat
              label="Last healthy step"
              value={d.maxHealthyUsers !== undefined ? `${num(d.maxHealthyUsers)} users` : "—"}
              tone="ok"
            />
            <Stat
              label="First failing step"
              value={d.breakingUsers !== undefined ? `${num(d.breakingUsers)} users` : "none"}
              tone={d.breakingUsers !== undefined ? "danger" : "ok"}
            />
          </Stats>
          <ResultView data={r.data} skip={["maxHealthyUsers", "breakingUsers"]} />
        </>
      )}
    </FormCard>
  );
}

function MemoryAnalyse() {
  const [rows, setRows] = useState<Record<string, string>[]>([
    { minute: "0", rssMb: "" },
    { minute: "30", rssMb: "" },
    { minute: "60", rssMb: "" },
  ]);
  const r = useResult<unknown>();
  const samples = rows
    .filter((x) => x.minute !== "" && x.rssMb !== "")
    .map((x) => ({ minute: real(x.minute) ?? 0, rssMb: real(x.rssMb) ?? 0 }));
  const top = Math.max(1, ...samples.map((s) => s.rssMb));
  const d = rec(r.data);
  return (
    <FormCard
      title="Is memory leaking?"
      note="Enter how much memory the server used at several moments during an endurance run. A steady climb that never levels off is a leak."
      submit="Analyse memory"
      busy={r.busy}
      err={r.err}
      disabled={samples.length < 3}
      onSubmit={() => void r.run(PERF.enduranceMemory, "POST", { samples })}
    >
      <RowGrid
        label="Readings"
        columns={[
          { key: "minute", head: "Minute", type: "number" },
          { key: "rssMb", head: "Memory (MB)", type: "number" },
        ]}
        rows={rows}
        onChange={setRows}
        blank={{ minute: "", rssMb: "" }}
        max={500}
        addLabel="Add a reading"
      />
      {samples.length > 1 && (
        <div
          role="img"
          aria-label="Memory over time"
          className="flex h-24 items-end gap-1 border border-line bg-white p-2"
        >
          {samples.map((s, i) => (
            <div
              key={i}
              className="flex-1 bg-navy/70"
              style={{ height: `${(s.rssMb / top) * 100}%` }}
              title={`${s.minute} min: ${s.rssMb} MB`}
            />
          ))}
        </div>
      )}
      {r.data !== null && (
        <>
          <Banner
            tone={d.leak === true || d.leaking === true ? "danger" : "ok"}
            title={
              d.leak === true || d.leaking === true
                ? "Memory keeps climbing: likely a leak"
                : "Memory looks stable"
            }
          >
            {str(d.message ?? d.summary)}
          </Banner>
          <ResultView data={r.data} skip={["leak", "leaking", "message", "summary"]} />
        </>
      )}
    </FormCard>
  );
}

export function LoadPanel({ kind }: { kind: LoadKind }) {
  const t = TITLES[kind];
  const [size, setSize] = useState(kind === "exam" ? "500" : "300");
  const [every, setEvery] = useState(kind === "exam" ? "30" : "15");
  const n = whole(size);
  const sizeNeeded = kind === "exam" || kind === "live";
  const planUrl = `${KINDS[kind].plan}${sizeNeeded ? `?${kind === "exam" ? "candidates" : "attendees"}=${n ?? 1}` : ""}`;
  const plan = useGet<unknown>(planUrl, [planUrl]);
  const reqUrl = KINDS[kind].requirements
    ? `${KINDS[kind].requirements}?${kind === "exam" ? `candidates=${n ?? 1}&saveEverySec=${whole(every) ?? 30}` : `attendees=${n ?? 1}&pollSec=${whole(every) ?? 15}`}`
    : null;
  const req = useGet<unknown>(reqUrl, [reqUrl]);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title={t.title}>
        {t.what}
      </Banner>
      {sizeNeeded && (
        <Section title="How big">
          <div className="flex flex-wrap gap-3">
            <NumBox label={t.size ?? ""} value={size} onChange={setSize} min={1} max={20000} />
            <NumBox
              label={kind === "exam" ? "Autosave every" : "Poll every"}
              value={every}
              onChange={setEvery}
              min={1}
              max={600}
              suffix="seconds"
            />
          </div>
        </Section>
      )}
      <Section title="The plan">
        <Loaded q={plan}>{(d) => <ResultView data={d} caption="Plan" max={6} />}</Loaded>
      </Section>
      {reqUrl && (
        <Section title="What the server must handle" note="Worked out from the numbers above.">
          <Loaded q={req}>{(d) => <ResultView data={d} caption="Requirements" />}</Loaded>
        </Section>
      )}
      <Script
        kind={kind}
        extra={sizeNeeded ? `&${kind === "exam" ? "candidates" : "attendees"}=${n ?? 1}` : ""}
      />
      <ResultForm kind={kind} size={sizeNeeded ? size : ""} />
      {kind === "load" && <K6Upload />}
      {kind === "stress" && <StressAnalyse />}
      {kind === "endurance" && <MemoryAnalyse />}
    </div>
  );
}
