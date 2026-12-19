// A60 LMS016, LMS022, LMS024, LMS025 — how fast the system answers, the response cache, whether backups are recent enough, and the disaster recovery plan
// with its restore tests. Plans are written step by step, never as raw data.
// Real routes (under /registry-lms38): GET /performance?minutes=, GET /cache, POST /cache/clear, GET|POST /backups, GET /dr, GET|POST /dr/plans, POST /dr/plans/:id/approve, POST /dr/restore-tests.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  DataTable,
  NumberField,
  Toggle,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, Panel, Tally, idOf, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, LineList, Select, State, lengthOf, listIn, sizeOf } from "../ui60";

const B = "/registry-lms38";

/* ---------- performance ---------- */
function PerformancePanel() {
  const [mins, setMins] = useState("60");
  const q = useGet<Rec>(`${B}/performance?minutes=${encodeURIComponent(mins)}`);
  const d = q.data ?? {};
  const slow = asArr<Rec>(d, "slowRoutes");
  const busy = asArr<Rec>(d, "busiest");
  const noisy = asArr<Rec>(d, "noisiest");
  const cols = (kind: "p95" | "reqs" | "err") => [
    {
      key: "r",
      head: "Route",
      cell: (r: Rec) => <code className="text-xs">{pick(r, "route")}</code>,
      sort: (r: Rec) => pick(r, "route"),
    },
    {
      key: "n",
      head: "Requests",
      cell: (r: Rec) => num(r.requests),
      sort: (r: Rec) => num(r.requests),
      align: "right" as const,
    },
    {
      key: "a",
      head: "Average",
      cell: (r: Rec) => `${num(r.avgMs)} ms`,
      sort: (r: Rec) => num(r.avgMs),
      align: "right" as const,
    },
    {
      key: "p",
      head: "Slowest 5%",
      cell: (r: Rec) => (
        <span className={num(r.p95Ms) > 1500 ? "font-medium text-red-700" : ""}>
          {num(r.p95Ms)} ms
        </span>
      ),
      sort: (r: Rec) => num(r.p95Ms),
      align: "right" as const,
    },
    ...(kind === "err"
      ? [
          {
            key: "e",
            head: "Errors",
            cell: (r: Rec) => `${num(r.errorRatePercent)}%`,
            sort: (r: Rec) => num(r.errorRatePercent),
            align: "right" as const,
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Look at the last"
          value={mins}
          onChange={setMins}
          options={[
            { id: "15", label: "15 minutes" },
            { id: "60", label: "Hour" },
            { id: "360", label: "6 hours" },
            { id: "1440", label: "Day" },
            { id: "10080", label: "Week" },
          ]}
        />
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      </div>
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Requests" value={num(d.totalRequests).toLocaleString()} />
              <Figure label="Slow routes" value={slow.length} tone={slow.length ? "warn" : "ok"} />
              <Figure
                label="Routes with errors"
                value={noisy.length}
                tone={noisy.length ? "danger" : "ok"}
              />
              <Figure label="Window" value={lengthOf(num(d.windowMinutes, Number(mins)))} />
            </FigureRow>
            {num(d.totalRequests) === 0 && (
              <Aside>
                Nothing has been measured in this window yet. Timings are saved once a minute.
              </Aside>
            )}
            <Block
              title="Slowest routes"
              hint="Sorted by the time the slowest 5% of requests take."
            >
              <DataTable
                caption="Slow routes"
                rows={slow}
                rowKey={(r, i) => pick(r, "route") || String(i)}
                columns={cols("p95")}
                empty="No route is slow."
                pageSize={8}
              />
            </Block>
            <Block title="Busiest routes">
              <DataTable
                caption="Busiest routes"
                rows={busy}
                rowKey={(r, i) => pick(r, "route") || String(i)}
                columns={cols("reqs")}
                empty="No traffic yet."
                pageSize={8}
              />
            </Block>
            <Block title="Routes with errors">
              <DataTable
                caption="Routes with errors"
                rows={noisy}
                rowKey={(r, i) => pick(r, "route") || String(i)}
                columns={cols("err")}
                empty="No errors in this window."
                pageSize={8}
              />
            </Block>
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- cache ---------- */
function CachePanel() {
  const q = useGet<Rec>(`${B}/cache`);
  const act = useAction(q.reload);
  const d = q.data ?? {};
  const tags = Object.entries(rec(d.tags))
    .map(([tag, n]) => ({ tag, n: num(n) }))
    .sort((a, b) => b.n - a.n);
  const hit = num(d.hitRatePercent);
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Saved answers" value={num(d.entries)} />
              <Figure
                label="Answered from the cache"
                value={`${hit}%`}
                tone={hit >= 60 ? "ok" : hit >= 30 ? "warn" : undefined}
              />
              <Figure label="Hits" value={num(d.hits).toLocaleString()} />
              <Figure label="Misses" value={num(d.misses).toLocaleString()} />
            </FigureRow>
            <Meter
              value={hit}
              max={100}
              label={`${hit} percent of requests were answered from the cache`}
            />
          </>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="By topic"
          note="Clear one topic after a change that people are not seeing yet."
        >
          {tags.length === 0 ? (
            <p className="text-sm text-ink/60">Nothing is cached.</p>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white">
              {tags.map((t) => (
                <li key={t.tag} className="flex items-center justify-between gap-2 p-2 text-sm">
                  <span>
                    {t.tag} <span className="text-ink/50">({t.n})</span>
                  </span>
                  <TwoStep
                    label="Clear"
                    sure="Yes, clear"
                    onYes={() =>
                      act.run(`${B}/cache/clear`, "POST", { tag: t.tag }, `Cleared ${t.tag}.`)
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Clear everything"
          note="The system will be a little slower for a few minutes while it fills up again."
        >
          <TwoStep
            label="Clear the whole cache"
            danger
            sure="Yes, clear all"
            onYes={() => act.run(`${B}/cache/clear`, "POST", {}, "The cache was cleared.")}
          />
          <Notice msg={act.msg} err={act.err} />
        </Panel>
      </div>
    </div>
  );
}

/* ---------- backups ---------- */
const RUN_STATUS = [
  { id: "success", label: "Worked" },
  { id: "failed", label: "Failed" },
  { id: "partial", label: "Partly worked" },
];

function BackupsPanel() {
  const q = useGet<Rec>(`${B}/backups`);
  const act = useAction(q.reload);
  const [provider, setProvider] = useState("");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("success");
  const [size, setSize] = useState("");
  const [sum, setSum] = useState("");
  const d = q.data ?? {};
  const age = d.ageMinutes === null || d.ageMinutes === undefined ? null : num(d.ageMinutes);
  const within = bool(d.withinRpo);
  const recent = asArr<Rec>(d, "recent");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            {age === null ? (
              <Banner tone="danger" title="No successful backup was found in the last 14 days" />
            ) : within ? (
              <Banner tone="ok" title="Backups are recent enough">
                The last good backup finished {lengthOf(age)} ago, inside the{" "}
                {lengthOf(num(d.rpoMinutes))} the recovery plan allows.
              </Banner>
            ) : (
              <Banner tone="danger" title="The last good backup is too old">
                It finished {lengthOf(age)} ago but the recovery plan allows{" "}
                {lengthOf(num(d.rpoMinutes))}.
              </Banner>
            )}
            <FigureRow>
              <Figure label="Last good backup" value={stampOf(d.lastSuccessAt)} />
              <Figure label="Allowed gap" value={lengthOf(num(d.rpoMinutes))} />
              <Figure
                label="Failed in 7 days"
                value={num(d.failedLast7d)}
                tone={num(d.failedLast7d) ? "warn" : "ok"}
              />
              <Figure
                label="Automatic reports"
                value={bool(d.hookConfigured) ? "Connected" : "Not set up"}
                tone={bool(d.hookConfigured) ? "ok" : "warn"}
              />
            </FigureRow>
          </>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Block title="Recent backups" hint="The last 15 runs.">
          <ItemList
            rows={recent}
            empty="No backups have been reported."
            title={(r) => `${pick(r, "provider") || "Backup"} · ${stampOf(r.startedAt)}`}
            status={(r) => pick(r, "status")}
            meta={(r) => [
              { k: "Finished", v: stampOf(r.finishedAt) },
              { k: "Size", v: num(r.sizeBytes) ? sizeOf(num(r.sizeBytes)) : "—" },
              { k: "Where", v: pick(r, "location") || "—" },
            ]}
          />
        </Block>
        <FormCard
          title="Record a backup by hand"
          note="Use this when a backup was taken outside the automatic job."
          submit="Record backup"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!provider.trim() || !location.trim()}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/backups`,
              "POST",
              {
                provider: provider.trim(),
                location: location.trim(),
                status,
                ...(size.trim() ? { sizeBytes: Math.round(Number(size) * 1048576) } : {}),
                ...(sum.trim() ? { checksum: sum.trim() } : {}),
              },
              "Backup recorded.",
            );
            if (ok) {
              setProvider("");
              setLocation("");
              setSize("");
              setSum("");
            }
          }}
        >
          <Field
            label="Who or what took it"
            value={provider}
            onChange={setProvider}
            required
            max={80}
          />
          <Field
            label="Where it is kept"
            value={location}
            onChange={setLocation}
            required
            max={300}
          />
          <Select label="Result" value={status} onChange={setStatus} options={RUN_STATUS} />
          <NumberField label="Size" value={size} onChange={setSize} min={0} suffix="MB" />
          <Field
            label="Checksum"
            value={sum}
            onChange={setSum}
            max={128}
            hint="Optional. Lets someone confirm the copy is intact."
          />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- disaster recovery ---------- */
const STEP_WORDS: Record<string, string> = {
  declare: "Declare the incident",
  assess: "Assess the damage",
  restore_database: "Restore the database",
  restore_files: "Restore the files",
  verify: "Check that it works",
  switch_traffic: "Send people back",
  notify: "Tell people",
  review: "Review afterwards",
};
const stepWord = (k: string) => STEP_WORDS[k] ?? k.replace(/_/g, " ");

function PlanDrafter({
  required,
  from,
  onDone,
}: {
  required: string[];
  from: Rec | null;
  onDone: () => void;
}) {
  const act = useAction(onDone);
  const [rto, setRto] = useState(String(num(from?.rtoMinutes, 240)));
  const [rpo, setRpo] = useState(String(num(from?.rpoMinutes, 1440)));
  const steps0 = asArr<Rec>(from, "steps");
  const [rows, setRows] = useState<Record<string, string>[]>(
    required.map((k) => {
      const s = steps0.find((x) => str(x.key) === k);
      return { key: k, owner: str(s?.owner), instruction: str(s?.instruction) };
    }),
  );
  const problems: string[] = [];
  if (!(Number(rto) > 0)) problems.push("The time allowed to recover must be above zero.");
  if (!(Number(rpo) >= 0)) problems.push("The data that may be lost cannot be negative.");
  for (const r of rows) {
    if ((r.owner ?? "").trim().length < 2) problems.push(`“${stepWord(r.key)}” needs an owner.`);
    if ((r.instruction ?? "").trim().length < 10)
      problems.push(`“${stepWord(r.key)}” needs a written instruction of at least 10 characters.`);
  }
  return (
    <FormCard
      title="Draft a new version of the plan"
      note="A plan needs every step below, with an owner and a clear instruction. A new draft must be approved before it counts."
      submit="Save draft"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={problems.length > 0}
      onSubmit={() =>
        act.run(
          `${B}/dr/plans`,
          "POST",
          {
            rtoMinutes: Number(rto),
            rpoMinutes: Number(rpo),
            steps: rows.map((r) => ({
              key: r.key,
              owner: r.owner.trim(),
              instruction: r.instruction.trim(),
            })),
          },
          "Draft saved.",
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberField
          label="Back in service within"
          value={rto}
          onChange={setRto}
          min={1}
          suffix="minutes"
          hint="Recovery time: how long people may be without the system."
        />
        <NumberField
          label="Most data we may lose"
          value={rpo}
          onChange={setRpo}
          min={0}
          suffix="minutes"
          hint="Recovery point: how old the newest backup may be."
        />
      </div>
      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.key} className="border border-line bg-white p-3">
            <p className="text-sm font-medium">
              {i + 1}. {stepWord(r.key)}
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_2fr]">
              <Field
                label="Owner"
                value={r.owner}
                onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, owner: v } : x)))}
                max={80}
              />
              <Field
                label="What to do"
                value={r.instruction}
                onChange={(v) =>
                  setRows(rows.map((x, k) => (k === i ? { ...x, instruction: v } : x)))
                }
                area
                rows={2}
                max={500}
              />
            </div>
          </li>
        ))}
      </ol>
      {problems.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-ink/70">
          {problems.slice(0, 5).map((p, i) => (
            <li key={i}>{p}</li>
          ))}
          {problems.length > 5 && <li>…and {problems.length - 5} more.</li>}
        </ul>
      )}
    </FormCard>
  );
}

function DrPanel() {
  const st = useGet<Rec>(`${B}/dr`);
  const plans = useGet<unknown>(`${B}/dr/plans`);
  const reload = () => {
    st.reload();
    plans.reload();
  };
  const act = useAction(reload);
  const test = useAction(reload);
  const [who, setWho] = useState("");
  const [passed, setPassed] = useState(true);
  const [took, setTook] = useState("");
  const [ref, setRef] = useState("");
  const [area, setArea] = useState("");
  const [finds, setFinds] = useState<string[]>([]);
  const [draft, setDraft] = useState(false);
  const d = st.data ?? {};
  const plan = d.plan ? rec(d.plan) : null;
  const required = asArr<string>(d, "requiredSteps").map(String);
  const history = asArr<Rec>(d, "history");
  const overdue = bool(d.restoreTestOverdue);
  const list = listIn(plans.data);
  return (
    <div className="space-y-4">
      <Loaded q={st}>
        {() => (
          <>
            {!plan ? (
              <Banner tone="danger" title="There is no approved recovery plan">
                Draft one below and have it approved.
              </Banner>
            ) : overdue ? (
              <Banner tone="warn" title="A restore test is overdue">
                The last passed test was {stampOf(d.lastPassedAt)}. Practise restoring from a backup
                and record the result.
              </Banner>
            ) : (
              <Banner tone="ok" title="A recovery plan is approved and tested" />
            )}
            <FigureRow>
              <Figure label="Plan version" value={plan ? `v${num(plan.version)}` : "None"} />
              <Figure
                label="Back in service within"
                value={plan ? lengthOf(num(plan.rtoMinutes)) : "—"}
              />
              <Figure label="Most data lost" value={plan ? lengthOf(num(plan.rpoMinutes)) : "—"} />
              <Figure
                label="Last passed test"
                value={d.lastPassedAt ? stampOf(d.lastPassedAt) : "Never"}
                tone={overdue || !d.lastPassedAt ? "warn" : "ok"}
              />
            </FigureRow>
          </>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block
          title="Plans"
          action={
            <Go quiet onClick={() => setDraft(!draft)}>
              {draft ? "Close drafting" : "Draft a new version"}
            </Go>
          }
        >
          <ItemList
            rows={list}
            empty="No plans have been written."
            title={(r) => `Version ${num(r.version)}`}
            status={(r) => pick(r, "status")}
            meta={(r) => [
              { k: "Recovery time", v: lengthOf(num(r.rtoMinutes)) },
              { k: "Data loss", v: lengthOf(num(r.rpoMinutes)) },
              { k: "Steps", v: asArr(r, "steps").length },
              { k: "Written", v: stampOf(r.createdAt) },
            ]}
            actions={(r) =>
              pick(r, "status") !== "approved" ? (
                <TwoStep
                  label="Approve"
                  sure="Yes, approve"
                  onYes={() =>
                    act.run(
                      `${B}/dr/plans/${encodeURIComponent(idOf(r))}/approve`,
                      "POST",
                      undefined,
                      "Plan approved.",
                    )
                  }
                />
              ) : null
            }
          />
          <Notice msg={act.msg} err={act.err} />
        </Block>
        {plan && (
          <Block title="Steps in the approved plan">
            <ol className="space-y-1">
              {asArr<Rec>(plan, "steps").map((s, i) => (
                <li key={i} className="border border-line bg-white p-2 text-sm">
                  <p className="font-medium">
                    {i + 1}. {stepWord(str(s.key))}{" "}
                    <span className="font-normal text-ink/60">· {str(s.owner)}</span>
                  </p>
                  <p className="text-ink/80">{str(s.instruction)}</p>
                </li>
              ))}
            </ol>
          </Block>
        )}
      </div>
      {draft && required.length > 0 && (
        <PlanDrafter
          required={required}
          from={plan}
          onDone={() => {
            reload();
            setDraft(false);
          }}
        />
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Record a restore test"
          note="A test means someone really restored a backup somewhere safe and checked the result."
          submit="Record test"
          busy={test.busy}
          msg={test.msg}
          err={test.err}
          disabled={!who.trim() || !ref.trim() || !(Number(took) >= 0) || took.trim() === ""}
          onSubmit={async () => {
            const ok = await test.run(
              `${B}/dr/restore-tests`,
              "POST",
              {
                performedBy: who.trim(),
                passed,
                minutesTaken: Number(took),
                findings: finds.map((f) => f.trim()).filter(Boolean),
                reportRef: ref.trim(),
                ...(area.trim() ? { area: area.trim() } : {}),
              },
              "Restore test recorded.",
            );
            if (ok) {
              setWho("");
              setTook("");
              setRef("");
              setFinds([]);
            }
          }}
        >
          <Field label="Done by" value={who} onChange={setWho} required max={80} />
          <Toggle
            label="It worked"
            on={passed}
            onChange={setPassed}
            hint="Switch off if the restore failed or the data was wrong."
          />
          <NumberField
            label="How long it took"
            value={took}
            onChange={setTook}
            min={0}
            suffix="minutes"
          />
          <Field
            label="Where the report is"
            value={ref}
            onChange={setRef}
            required
            max={200}
            hint="A document name, link or reference number."
          />
          <Field
            label="What was restored"
            value={area}
            onChange={setArea}
            max={80}
            placeholder="Database, files, whole site…"
          />
          <LineList
            label="What you found"
            items={finds}
            onChange={setFinds}
            addLabel="Add a finding"
            max={10}
          />
        </FormCard>
        <Block title="Test history">
          <ItemList
            rows={history}
            empty="No restore tests have been recorded."
            title={(r) =>
              `${stampOf(r.performedAt)}${pick(r, "area") ? ` · ${pick(r, "area")}` : ""}`
            }
            status={(r) => (bool(r.passed) ? "passed" : "failed")}
            meta={(r) => [
              { k: "By", v: pick(r, "performedBy") || "—" },
              { k: "Report", v: pick(r, "reportRef") || "—" },
            ]}
          />
        </Block>
      </div>
      <Tally
        items={[
          { k: "Required steps", v: required.length },
          { k: "Tests recorded", v: history.length },
        ]}
      />
      <State tone="neutral">Practise a restore at least once a quarter.</State>
    </div>
  );
}

const PARTS = [
  { id: "perf", label: "Speed" },
  { id: "cache", label: "Cache" },
  { id: "backup", label: "Backups" },
  { id: "dr", label: "Recovery plan" },
];
export default function PlatformResilience() {
  const [part, setPart] = useState("perf");
  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Speed, cache, backups and recovery"
      >
        {PARTS.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "perf" && <PerformancePanel />}
      {part === "cache" && <CachePanel />}
      {part === "backup" && <BackupsPanel />}
      {part === "dr" && <DrPanel />}
    </div>
  );
}
