// A62 TST — the tools that belong to one pack only.
// Real routes: POST /registry-tst46/end-to-end/check-routes, POST /registry-tst46/accessibility/scan, POST /registry-tst46/security-vulnerability/scan,
// POST /registry-tst46/concurrent-user-load/judge, POST /registry-tst46/disaster-recovery/judge-drill, GET /registry-tst46/performance-regression/timings,
// GET /registry-tst45/role-permission-matrix/matrix, GET /registry-tst45/role-permission-matrix/coverage, GET /registry-tst45/audit-log-integrity/verify-stored.
// (User-acceptance scenarios and results are in AcceptancePanel.tsx.)
import { useMemo, useState } from "react";
import { useGet } from "../ui51";
import { Field, Meter } from "../ui56";
import { Banner, DateTimeField, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, TextFile, lines } from "../ui61";
import {
  FilesPick,
  NumBox,
  ResultView,
  Section,
  Stat,
  Stats,
  nowLocal,
  real,
  useResult,
  whole,
} from "../ui62";
import { TOOL } from "./packRoutes";

const verdictOf = (d: Rec): boolean | null =>
  typeof d.pass === "boolean"
    ? d.pass
    : typeof d.ok === "boolean"
      ? d.ok
      : typeof d.passed === "boolean"
        ? d.passed
        : null;

/* ---------- end to end: check journeys against the route map ---------- */

export function JourneyCheck() {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const r = useResult<unknown>();
  const rows = useMemo(() => lines(text).filter((l) => l.trim()), [text]);
  const long = rows.filter((l) => l.length > 300).length;
  const problem = !rows.length
    ? "Choose the route map file or paste its lines."
    : rows.length > 5000
      ? "Only 5,000 route lines can be checked at once."
      : long
        ? `${long} line(s) are longer than 300 characters.`
        : "";
  const problems = asArr<string>(rec(r.data).problems).map((x) => str(x));
  return (
    <FormCard
      title="Check the journeys against the route map"
      note="Every step of every user journey in e2e/journeys.json must name a route that exists. Choose docs/ROUTE_MAP.md (one route per line, for example “GET /api/courses”)."
      submit="Check the journeys"
      busy={r.busy}
      err={r.err}
      disabled={!!problem}
      onSubmit={() =>
        void r.run(TOOL.checkRoutes, "POST", { routeLines: rows.map((l) => l.slice(0, 300)) })
      }
    >
      <TextFile
        label="Route map file"
        accept=".md,.txt"
        hint="Read on your device; only the lines are sent."
        onText={(t, n) => {
          setText(t);
          setName(n);
        }}
      />
      <Field
        label="Or paste route lines"
        area
        rows={4}
        value={text}
        onChange={(v) => {
          setText(v);
          setName("");
        }}
      />
      <p className="text-xs text-ink/60">
        {rows.length ? `${rows.length} route lines${name ? ` from ${name}` : ""}.` : problem}
      </p>
      {r.data !== null &&
        (problems.length ? (
          <div role="alert" className="border border-red-300 bg-red-50/40 p-3 text-sm">
            <p className="font-medium">
              {problems.length} problem{problems.length === 1 ? "" : "s"} found
            </p>
            <ul className="mt-1 list-disc pl-5">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <Banner tone="ok" title="Every journey step names a real route">
            Nothing needs changing in e2e/journeys.json.
          </Banner>
        ))}
    </FormCard>
  );
}

/* ---------- source scans ---------- */

export function SourceScan({ kind }: { kind: "accessibility" | "security" }) {
  const [files, setFiles] = useState<{ file: string; src: string }[]>([]);
  const r = useResult<unknown>();
  const a11y = kind === "accessibility";
  const d = rec(r.data);
  const found = asArr<Rec>(d.findings ?? d.issues ?? d.problems);
  const total = files.reduce((n, f) => n + f.src.length, 0);
  const problem = !files.length
    ? "Choose the source files to scan."
    : files.length > 200
      ? "At most 200 files can be scanned at once."
      : "";
  return (
    <FormCard
      title={
        a11y ? "Scan screens for accessibility problems" : "Scan source for security weaknesses"
      }
      note={
        a11y
          ? "Choose .tsx or .html files. The scan looks for missing labels, images without text alternatives, small touch targets and keyboard traps. Files stay on this device until you press Scan."
          : "Choose .ts or .tsx files. The scan looks for risky patterns such as built queries, unsafe HTML and secrets in code. Files are read on this device, then the text is sent for the scan."
      }
      submit="Scan these files"
      busy={r.busy}
      err={r.err}
      disabled={!!problem}
      onSubmit={() =>
        void r.run(a11y ? TOOL.scanAccessibility : TOOL.scanSecurity, "POST", { files })
      }
    >
      <FilesPick
        label="Files to scan"
        accept={a11y ? ".tsx,.jsx,.html,.css" : ".ts,.tsx,.js,.mjs,.json,.env"}
        onFiles={setFiles}
        hint="Hold Ctrl or Shift to choose several. Files over 400 KB are skipped."
      />
      {files.length > 0 && (
        <p className="text-xs text-ink/60">
          {files.length} files, about {Math.round(total / 1000)} KB of text.
        </p>
      )}
      {r.data !== null && (
        <div className="space-y-3">
          <Stats>
            <Stat label="Files scanned" value={num(d.files ?? d.scanned, files.length)} />
            <Stat
              label="Findings"
              value={found.length || num(d.total ?? d.count)}
              tone={found.length ? "danger" : "ok"}
            />
            <Stat
              label="Serious"
              value={found.filter((f) => /high|serious|critical/i.test(str(f.severity))).length}
              tone="danger"
            />
            <Stat
              label="Clean files"
              value={Math.max(0, files.length - new Set(found.map((f) => str(f.file))).size)}
              tone="ok"
            />
          </Stats>
          {found.length ? (
            <AutoTable
              caption="Scan findings"
              rows={found}
              only={["severity", "file", "line", "rule", "detail"]}
              max={5}
            />
          ) : (
            <ResultView data={r.data} />
          )}
        </div>
      )}
    </FormCard>
  );
}

/* ---------- load verdict ---------- */

export function LoadJudge() {
  const [f, setF] = useState({
    users: "",
    durationSec: "",
    requests: "",
    errors: "0",
    p50: "",
    p95: "",
    p99: "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const r = useResult<unknown>();
  const dur = real(f.durationSec),
    req = whole(f.requests);
  const rps = dur && req !== null && dur > 0 ? Math.round((req / dur) * 10) / 10 : null;
  const miss = (
    ["users", "durationSec", "requests", "errors", "p50", "p95", "p99"] as const
  ).filter((k) => real(f[k]) === null);
  const p50 = real(f.p50) ?? 0,
    p95 = real(f.p95) ?? 0,
    p99 = real(f.p99) ?? 0;
  const problem = miss.length
    ? "Fill in every figure from your load tool's report."
    : (dur ?? 0) <= 0
      ? "Duration must be more than zero."
      : p50 > p95 || p95 > p99
        ? "Percentiles should rise: 50th ≤ 95th ≤ 99th."
        : (whole(f.errors) ?? 0) > (req ?? 0)
          ? "Errors cannot be more than requests."
          : "";
  const d = rec(r.data);
  const verdict = verdictOf(d);
  const errRate = req ? Math.round(((whole(f.errors) ?? 0) / req) * 1000) / 10 : 0;
  return (
    <FormCard
      title="Judge a load run"
      note="Run your load tool against a test server, then enter its report here. The server compares it with the agreed budget for response times and errors."
      submit="Judge this run"
      busy={r.busy}
      err={r.err}
      disabled={!!problem}
      onSubmit={() =>
        void r.run(TOOL.judgeLoad, "POST", {
          users: whole(f.users),
          durationSec: dur,
          requests: req,
          errors: whole(f.errors),
          p50,
          p95,
          p99,
          rps: rps ?? 0,
        })
      }
    >
      <div className="flex flex-wrap gap-3">
        <NumBox label="Users at once" value={f.users} onChange={set("users")} min={1} />
        <NumBox
          label="Run length"
          value={f.durationSec}
          onChange={set("durationSec")}
          min={1}
          suffix="seconds"
        />
        <NumBox label="Requests made" value={f.requests} onChange={set("requests")} min={0} />
        <NumBox label="Requests that failed" value={f.errors} onChange={set("errors")} min={0} />
      </div>
      <div className="flex flex-wrap gap-3">
        <NumBox
          label="Median response (50th)"
          value={f.p50}
          onChange={set("p50")}
          min={0}
          suffix="ms"
        />
        <NumBox label="95th percentile" value={f.p95} onChange={set("p95")} min={0} suffix="ms" />
        <NumBox label="99th percentile" value={f.p99} onChange={set("p99")} min={0} suffix="ms" />
      </div>
      <p className="text-xs text-ink/60">
        {rps !== null ? `That is ${rps} requests per second and ${errRate}% failed.` : problem}
      </p>
      {r.data !== null && (
        <div className="space-y-2">
          {verdict !== null && (
            <Banner
              tone={verdict ? "ok" : "danger"}
              title={verdict ? "Within the agreed budget" : "Over the agreed budget"}
            >
              {asArr<string>(d.problems ?? d.reasons)
                .map((x) => str(x))
                .join(" ") ||
                (verdict ? "Response times and errors are acceptable." : "See the figures below.")}
            </Banner>
          )}
          <ResultView data={r.data} skip={["pass", "ok", "passed"]} />
        </div>
      )}
    </FormCard>
  );
}

/* ---------- disaster recovery drill ---------- */

export function DrillJudge() {
  const [start, setStart] = useState(nowLocal());
  const [back, setBack] = useState(nowLocal());
  const [loss, setLoss] = useState("0");
  const r = useResult<unknown>();
  const s = start ? new Date(start).getTime() : NaN,
    b = back ? new Date(back).getTime() : NaN;
  const mins = Number.isFinite(s) && Number.isFinite(b) ? Math.round((b - s) / 60000) : null;
  const problem =
    mins === null
      ? "Enter when the drill started and when service came back."
      : mins < 0
        ? "Service cannot come back before the drill started."
        : real(loss) === null || (real(loss) as number) < 0
          ? "Enter how many minutes of data were lost (0 if none)."
          : "";
  const d = rec(r.data);
  const problems = asArr<string>(d.problems).map((x) => str(x));
  return (
    <FormCard
      title="Judge a recovery drill"
      note="After a restore drill, enter when it started, when the service was back, and how many minutes of recent data were lost. The server checks these against the recovery targets."
      submit="Judge this drill"
      busy={r.busy}
      err={r.err}
      disabled={!!problem}
      onSubmit={() =>
        void r.run(TOOL.judgeDrill, "POST", {
          startedAt: new Date(start).toISOString(),
          restoredAt: new Date(back).toISOString(),
          dataLossMinutes: real(loss),
        })
      }
    >
      <div className="flex flex-wrap gap-3">
        <DateTimeField label="Drill started" value={start} onChange={setStart} />
        <DateTimeField label="Service restored" value={back} onChange={setBack} />
        <NumBox label="Data lost" value={loss} onChange={setLoss} min={0} suffix="minutes" />
      </div>
      <p className="text-xs text-ink/60">
        {mins !== null && mins >= 0 ? `Down for ${mins} minute${mins === 1 ? "" : "s"}.` : problem}
      </p>
      {r.data !== null && typeof d.pass === "boolean" && (
        <Banner
          tone={d.pass ? "ok" : "danger"}
          title={
            d.pass ? "The drill met the recovery targets" : "The drill missed the recovery targets"
          }
        >
          {problems.length ? (
            <ul className="list-disc pl-5">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          ) : (
            "Time to recover and data loss are both inside the limits."
          )}
        </Banner>
      )}
    </FormCard>
  );
}

/* ---------- performance timings ---------- */

export function Timings() {
  const r = useResult<unknown>();
  const rows = asArr<Rec>(r.data);
  const top = Math.max(1, ...rows.map((x) => num(x.ms)));
  return (
    <Section
      title="Time the key checks"
      note="Runs the first checks of this pack on the server and reports how long each took. Compare today's numbers with earlier ones to catch slowdowns."
      action={
        <Go busy={r.busy} onClick={() => void r.run(TOOL.timings)}>
          Time them now
        </Go>
      }
    >
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((x, i) => (
            <li key={i} className="text-sm">
              <div className="flex justify-between gap-2">
                <span>{str(x.name)}</span>
                <span>
                  {num(x.ms)} ms {x.ok === false ? "· failed" : ""}
                </span>
              </div>
              <Meter
                label={`${str(x.name)} took ${num(x.ms)} milliseconds`}
                value={num(x.ms)}
                max={top}
                tone={x.ok === false ? "danger" : "ok"}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------- role and permission matrix ---------- */

export function RoleMatrix() {
  const m = useResult<unknown>();
  const c = useResult<unknown>();
  const d = rec(m.data);
  const by = rec(d.byRole);
  const entries = Object.entries(by)
    .map(([k, v]) => ({ role: k, n: num(v) }))
    .sort((a, b) => b.n - a.n);
  const top = Math.max(1, ...entries.map((e) => e.n));
  const found = asArr<Rec>(d.findings);
  return (
    <div className="space-y-4">
      <Section
        title="Who can reach how many routes"
        note="Read from the route files: how many routes each role is allowed on, and any route whose guard looks wrong."
        action={
          <Go busy={m.busy} onClick={() => void m.run(TOOL.matrix)}>
            Read the matrix
          </Go>
        }
      >
        {m.err && (
          <p role="alert" className="text-sm text-red-700">
            {m.err}
          </p>
        )}
        {m.data !== null && (
          <div className="space-y-3">
            <Stats>
              <Stat label="Routes read" value={num(d.routes)} />
              <Stat label="Roles" value={entries.length} />
              <Stat
                label="Guard problems"
                value={found.length}
                tone={found.length ? "danger" : "ok"}
              />
            </Stats>
            <ul className="space-y-1" aria-label="Routes by role">
              {entries.map((e) => (
                <li key={e.role}>
                  <div className="flex justify-between text-xs">
                    <span>{words(e.role)}</span>
                    <span>{e.n}</span>
                  </div>
                  <Meter label={`${words(e.role)}: ${e.n} routes`} value={e.n} max={top} />
                </li>
              ))}
            </ul>
            {found.length > 0 ? (
              <AutoTable
                caption="Guard problems"
                rows={found.map((f) => (typeof f === "string" ? { problem: f } : f))}
                max={6}
              />
            ) : (
              <p className="text-sm text-forest">No route has a suspicious guard.</p>
            )}
          </div>
        )}
      </Section>
      <Section
        title="Which routes are covered by the contract"
        note="Compares the guarded routes with the published API contract (contracts/openapi.json)."
        action={
          <Go quiet busy={c.busy} onClick={() => void c.run(TOOL.coverage)}>
            Check coverage
          </Go>
        }
      >
        {c.err && (
          <p role="alert" className="text-sm text-red-700">
            {c.err}
          </p>
        )}
        {c.at !== null &&
          (c.data === null ? (
            <Banner tone="warn" title="The contract file is not in this deployment">
              Coverage can only be read where contracts/openapi.json is shipped.
            </Banner>
          ) : (
            <ResultView data={c.data} />
          ))}
      </Section>
    </div>
  );
}

/* ---------- audit chain ---------- */

export function AuditVerify() {
  const [last, setLast] = useState("500");
  const [n, setN] = useState(500);
  const q = useGet<unknown>(`/registry-tst45/audit-log-integrity/verify-stored?last=${n}`, [n]);
  const bad =
    whole(last) === null || (whole(last) as number) < 1 || (whole(last) as number) > 100000;
  const d = rec(q.data);
  const ok =
    typeof d.ok === "boolean"
      ? d.ok
      : typeof d.intact === "boolean"
        ? d.intact
        : typeof d.valid === "boolean"
          ? d.valid
          : null;
  return (
    <Section
      title="Check the stored audit chain"
      note="Each audit entry carries a hash of the one before. This walks the most recent entries and reports the first place the chain breaks."
    >
      <div className="flex flex-wrap items-end gap-3">
        <NumBox
          label="How many recent entries"
          value={last}
          onChange={setLast}
          min={1}
          max={100000}
        />
        <Go disabled={bad} onClick={() => setN(whole(last) as number)}>
          Verify
        </Go>
      </div>
      {bad && <p className="text-xs text-red-700">Enter a number from 1 to 100,000.</p>}
      {q.busy && <p className="text-sm text-ink/60">Walking the chain…</p>}
      {q.err && (
        <p role="alert" className="text-sm text-red-700">
          {q.err}
        </p>
      )}
      {q.data !== null && !q.busy && (
        <div className="space-y-2">
          {ok !== null && (
            <Banner
              tone={ok ? "ok" : "danger"}
              title={ok ? "The chain is intact" : "The chain is broken"}
            >
              {ok
                ? "No entry in this range has been changed or removed."
                : "An entry was altered, removed or inserted. Investigate before relying on the audit trail."}
            </Banner>
          )}
          <ResultView data={q.data} />
        </div>
      )}
    </Section>
  );
}
