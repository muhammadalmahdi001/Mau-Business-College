// A63 PERF — one-page health, the database and capacity.
// Real routes (under /registry-perf39): GET /connection-pool, GET /resources, GET /latency, GET /error-rate, GET /availability, GET /backlog, GET /degradation, GET /circuits, GET /slo,
// GET /query-advice, GET /slow-queries, POST /slow-queries/threshold, GET /database-capacity, POST /database-capacity/snapshot,
// GET /storage-capacity, POST /storage-capacity/snapshot, POST /capacity-reports, GET /capacity-reports, GET /capacity-reports/:id.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Banner, asArr, bytes, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { MONITORS, P } from "./perfRoutes";

const level = (s: string): "ok" | "warn" | "danger" =>
  /crit|down|open|essential|fail|bad/i.test(s)
    ? "danger"
    : /warn|degrad|half|slow/i.test(s)
      ? "warn"
      : "ok";

/* ---------- one-page health ---------- */

function Tile({
  title,
  path,
  pick,
  tab,
  go,
}: {
  title: string;
  path: string;
  pick: (d: unknown) => { value: string; tone: "ok" | "warn" | "danger"; hint?: string };
  tab: string;
  go: (t: string) => void;
}) {
  const q = useGet<unknown>(path);
  const view = q.data ? pick(q.data) : null;
  return (
    <div className="border border-line bg-white p-3 text-sm">
      <p className="text-xs uppercase tracking-wide text-ink/55">{title}</p>
      {q.busy && !q.data ? (
        <p className="mt-1 text-ink/60">Checking…</p>
      ) : q.err ? (
        <p className="mt-1 text-red-700">Could not read: {q.err}</p>
      ) : view ? (
        <>
          <p
            className={`mt-0.5 font-display text-xl ${view.tone === "danger" ? "text-red-700" : view.tone === "warn" ? "text-gold-dark" : "text-forest"}`}
          >
            {view.value}
          </p>
          {view.hint && <p className="text-xs text-ink/60">{view.hint}</p>}
        </>
      ) : null}
      <button type="button" className="mt-2 text-xs underline" onClick={() => go(tab)}>
        Open the details
      </button>
    </div>
  );
}

const worst = (rows: Rec[], ...keys: string[]) =>
  Math.max(0, ...rows.map((r) => num(keys.map((k) => r[k]).find((v) => v !== undefined))));

export function OverviewPanel({ go }: { go: (tab: string) => void }) {
  return (
    <div className="space-y-4">
      <Banner>
        Everything the server watches about itself, on one page. Green is fine, amber needs a look,
        red needs action today.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tile
          title="Database connections"
          path={P.pool}
          tab="database"
          go={go}
          pick={(d) => {
            const o = rec(d);
            const problems = asArr<string>(o.problems);
            return {
              value: o.safe === false ? "Needs a change" : "Safe",
              tone: o.safe === false ? "danger" : "ok",
              hint: problems.length
                ? problems[0]
                : `${num(o.connectionsInUse)} of ${num(o.maxConnections)} in use`,
            };
          }}
        />
        <Tile
          title="Slowest page (p95)"
          path={`${MONITORS.latency.current}?minutes=15`}
          tab="latency"
          go={go}
          pick={(d) => {
            const rows = asArr<Rec>(d);
            const ms = worst(rows, "p95", "p95Ms");
            return {
              value: rows.length ? `${Math.round(ms)} ms` : "No traffic",
              tone: ms > 2000 ? "danger" : ms > 800 ? "warn" : "ok",
              hint: "Last 15 minutes",
            };
          }}
        />
        <Tile
          title="Failing requests"
          path={`${MONITORS.errors.current}?minutes=15`}
          tab="errors"
          go={go}
          pick={(d) => {
            const rows = asArr<Rec>(d);
            const r = worst(rows, "ratePct", "errorPct", "rate");
            return {
              value: rows.length ? `${Math.round(r * 10) / 10}%` : "No traffic",
              tone: r > 5 ? "danger" : r > 1 ? "warn" : "ok",
              hint: "Worst address, last 15 minutes",
            };
          }}
        />
        <Tile
          title="Waiting jobs"
          path={MONITORS.backlog.current}
          tab="backlog"
          go={go}
          pick={(d) => {
            const o = rec(d);
            const lvl = str(o.level ?? o.status);
            const rows = asArr<Rec>(o.queues ?? o.rows ?? d);
            const total = rows.length
              ? rows.reduce((a, r) => a + num(r.depth ?? r.waiting ?? r.value), 0)
              : num(o.total ?? o.depth);
            return {
              value: `${total} waiting`,
              tone: lvl ? level(lvl) : total > 500 ? "warn" : "ok",
              hint: lvl ? words(lvl) : undefined,
            };
          }}
        />
        <Tile
          title="Server strain"
          path={MONITORS.resources.current}
          tab="resources"
          go={go}
          pick={(d) => {
            const o = rec(d);
            const heap = num(o.heapPct ?? o.memoryPct);
            const lag = num(o.eventLoopLagMs ?? o.lagMs);
            return {
              value: `${Math.round(heap)}% memory`,
              tone: heap > 90 || lag > 200 ? "danger" : heap > 75 || lag > 80 ? "warn" : "ok",
              hint: lag ? `Busy-ness lag ${Math.round(lag)} ms` : undefined,
            };
          }}
        />
        <Tile
          title="Uptime, last day"
          path={`${P.availability}?hours=24`}
          tab="uptime"
          go={go}
          pick={(d) => {
            const rows = asArr<Rec>(d);
            const pcts = rows
              .map((r) => r.uptimePct)
              .filter((v) => typeof v === "number") as number[];
            const low = pcts.length ? Math.min(...pcts) : null;
            return {
              value: low === null ? "No checks yet" : `${Math.round(low * 100) / 100}%`,
              tone: low === null ? "warn" : low < 99 ? "danger" : low < 99.9 ? "warn" : "ok",
              hint: `${rows.length} address${rows.length === 1 ? "" : "es"} watched`,
            };
          }}
        />
        <Tile
          title="Degraded mode"
          path={P.degradation}
          tab="resilience"
          go={go}
          pick={(d) => {
            const o = rec(d);
            const eff = str(o.effective ?? o.level ?? o.auto, "normal");
            return {
              value: words(eff),
              tone: level(eff),
              hint: o.manual ? "Set by hand" : "Chosen by the server",
            };
          }}
        />
        <Tile
          title="Protective breakers"
          path={P.circuits}
          tab="resilience"
          go={go}
          pick={(d) => {
            const rows = asArr<Rec>(rec(d).circuits ?? d);
            const open = rows.filter((r) => /open/i.test(str(r.state ?? r.status))).length;
            return {
              value: open ? `${open} tripped` : "All closed",
              tone: open ? "danger" : "ok",
              hint: `${rows.length} breaker${rows.length === 1 ? "" : "s"}`,
            };
          }}
        />
        <Tile
          title="Promises (SLOs)"
          path={P.slo}
          tab="slo"
          go={go}
          pick={(d) => {
            const rows = asArr<Rec>(rec(d).targets ?? d);
            const missed = rows.filter((r) => r.met === false).length;
            return {
              value: rows.length ? (missed ? `${missed} missed` : "All met") : "None set",
              tone: missed ? "danger" : rows.length ? "ok" : "warn",
              hint: `${rows.length} promise${rows.length === 1 ? "" : "s"} tracked`,
            };
          }}
        />
      </div>
    </div>
  );
}

/* ---------- database ---------- */

function PoolBlock() {
  const q = useGet<unknown>(P.pool);
  return (
    <Section
      title="Database connections"
      note="The pool is how many conversations the app may hold with the database at once."
    >
      <Loaded q={q}>
        {(d) => {
          const o = rec(d);
          const problems = asArr<string>(o.problems);
          return (
            <div className="space-y-3">
              <Stats>
                <Stat label="Allowed per server" value={num(o.connectionLimit)} />
                <Stat label="Servers running" value={num(o.instances)} />
                <Stat label="Most the database takes" value={num(o.maxConnections)} />
                <Stat
                  label="In use now"
                  value={num(o.connectionsInUse)}
                  tone={num(o.connectionsInUse) > num(o.maxConnections) * 0.8 ? "warn" : "ok"}
                />
              </Stats>
              {o.safe === false ? (
                <Banner tone="danger" title="This setting can run the database out of connections">
                  <ul className="list-disc pl-5">
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </Banner>
              ) : (
                <Banner tone="ok">The pool fits inside what the database allows.</Banner>
              )}
              <FactList
                data={o}
                skip={[
                  "problems",
                  "safe",
                  "connectionLimit",
                  "instances",
                  "maxConnections",
                  "connectionsInUse",
                ]}
              />
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}

function AdviceBlock() {
  const [days, setDays] = useState("14");
  const r = useResult<unknown>();
  const d = whole(days) ?? 14;
  return (
    <Section
      title="Where to make the database faster"
      note="Looks at the slowest and most repeated queries and suggests what to add or change."
    >
      <div className="flex flex-wrap items-end gap-3">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={90} suffix="days" />
        <Go busy={r.busy} onClick={() => void r.run(`${P.queryAdvice}?days=${d}`)}>
          Get advice
        </Go>
      </div>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <>
          {asArr<Rec>(rec(r.data).advice ?? rec(r.data).suggestions ?? r.data).length > 0 ? (
            <ItemList
              rows={asArr<Rec>(rec(r.data).advice ?? rec(r.data).suggestions ?? r.data)}
              title={(x) => str(x.table ?? x.query ?? x.title ?? x.name)}
              status={(x) => str(x.severity ?? x.priority)}
              body={(x) => <p>{str(x.advice ?? x.suggestion ?? x.message ?? x.fix)}</p>}
              meta={(x) => [
                { k: "Runs", v: x.calls ? String(num(x.calls)) : "" },
                { k: "Average", v: x.avgMs ? `${Math.round(num(x.avgMs))} ms` : "" },
              ]}
            />
          ) : (
            <ResultView data={r.data} />
          )}
        </>
      )}
    </Section>
  );
}

function SlowBlock() {
  const [days, setDays] = useState("7");
  const [ms, setMs] = useState("");
  const [n, setN] = useState(0);
  const d = whole(days) ?? 7;
  const q = useGet<unknown>(`${P.slowQueries}?days=${d}`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).queries ?? rec(q.data).rows ?? rec(q.data).slow ?? q.data);
  const t = whole(ms);
  return (
    <div className="space-y-4">
      <Section
        title="Slow queries"
        note="Database questions that took longer than the limit below."
      >
        <div className="flex flex-wrap items-end gap-3">
          <NumBox
            label="Look back"
            value={days}
            onChange={setDays}
            min={1}
            max={90}
            suffix="days"
          />
          <Go quiet onClick={q.reload}>
            Refresh
          </Go>
        </div>
        <Loaded q={q}>
          {(d0) => (
            <div className="space-y-2">
              <FactList data={rec(d0)} skip={["queries", "rows", "slow"]} />
              {rows.length ? (
                <AutoTable rows={rows} caption="Slow queries" max={20} />
              ) : (
                <p className="text-sm text-ink/60">No slow queries in this window.</p>
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Change what counts as slow"
        note="Queries slower than this are recorded. Lower numbers record more and use more storage."
        submit="Save the limit"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={t === null || t < 10}
        onSubmit={async () => {
          if (await act.run(P.slowThreshold, "POST", { ms: t }, "Limit saved.")) setMs("");
        }}
      >
        {(t === null || t < 10) && (
          <p className="text-xs text-ink/60">Save is off until you enter at least 10.</p>
        )}
        <NumBox label="Slower than" value={ms} onChange={setMs} min={10} suffix="milliseconds" />
      </FormCard>
    </div>
  );
}

export function DatabasePanel() {
  return (
    <div className="space-y-4">
      <PoolBlock />
      <AdviceBlock />
      <SlowBlock />
    </div>
  );
}

/* ---------- capacity ---------- */

function CapacityBlock({ kind }: { kind: "db" | "storage" }) {
  const [n, setN] = useState(0);
  const path = kind === "db" ? P.dbCapacity : P.storageCapacity;
  const q = useGet<unknown>(path, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(q.data);
  const history = asArr<Rec>(o.history ?? o.snapshots);
  const used = num(o.usedBytes ?? o.sizeBytes ?? o.bytes);
  const limit = num(o.limitBytes ?? o.capacityBytes ?? o.quotaBytes);
  const days = o.daysToFull ?? o.daysRemaining;
  return (
    <Section
      title={kind === "db" ? "Database size" : "File storage size"}
      note="A snapshot is a recorded size. The server takes them on a schedule; take one now to see the latest."
      action={
        <Go
          busy={act.busy}
          onClick={() =>
            void act.run(
              kind === "db" ? P.dbSnapshot : P.storageSnapshot,
              "POST",
              undefined,
              "Snapshot taken.",
            )
          }
        >
          Take a snapshot now
        </Go>
      }
    >
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Stats>
              <Stat label="Used" value={used ? bytes(used) : "—"} />
              <Stat label="Limit" value={limit ? bytes(limit) : "Not set"} />
              <Stat
                label="Full in"
                value={days === undefined || days === null ? "—" : `${Math.round(num(days))} days`}
                tone={
                  days !== undefined && num(days) < 30
                    ? "danger"
                    : days !== undefined && num(days) < 90
                      ? "warn"
                      : "ok"
                }
              />
              <Stat label="Snapshots" value={history.length} />
            </Stats>
            <FactList
              data={o}
              skip={[
                "history",
                "snapshots",
                "usedBytes",
                "sizeBytes",
                "bytes",
                "limitBytes",
                "capacityBytes",
                "quotaBytes",
              ]}
            />
            {history.length > 0 && <AutoTable rows={history} caption="Snapshots" max={12} />}
          </div>
        )}
      </Loaded>
    </Section>
  );
}

function ReportsBlock() {
  const [n, setN] = useState(0);
  const [openId, setOpenId] = useState("");
  const list = useGet<unknown>(P.reports, [n]);
  const one = useGet<unknown>(openId ? P.report(openId) : null, [openId]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(list.data).reports ?? list.data);
  return (
    <Section
      title="Capacity planning reports"
      note="A report puts today's size, growth and traffic together and says what to buy or clean up and by when."
      action={
        <Go
          busy={act.busy}
          onClick={() => void act.run(P.makeReport, "POST", undefined, "Report written.")}
        >
          Write a new report
        </Go>
      }
    >
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      <Loaded q={list}>
        {() => (
          <ItemList
            rows={rows}
            empty="No reports yet."
            title={(r) => str(r.title) || `Report of ${when(str(r.createdAt ?? r.generatedAt))}`}
            meta={(r) => [{ k: "Written", v: when(str(r.createdAt ?? r.generatedAt)) }]}
            actions={(r) => (
              <Go quiet onClick={() => setOpenId(openId === str(r.id) ? "" : str(r.id))}>
                {openId === str(r.id) ? "Close" : "Read it"}
              </Go>
            )}
          />
        )}
      </Loaded>
      {openId && (
        <Loaded q={one}>
          {(d) => (
            <div className="border border-line bg-white p-3">
              <ResultView data={rec(d).report ?? d} />
            </div>
          )}
        </Loaded>
      )}
    </Section>
  );
}

export function CapacityPanel() {
  const [which, setWhich] = useState("db");
  return (
    <div className="space-y-4">
      <Select
        label="Show"
        value={which}
        onChange={setWhich}
        options={[
          { id: "db", label: "Database" },
          { id: "storage", label: "File storage" },
          { id: "reports", label: "Planning reports" },
        ]}
      />
      {which === "db" && <CapacityBlock kind="db" />}
      {which === "storage" && <CapacityBlock kind="storage" />}
      {which === "reports" && <ReportsBlock />}
    </div>
  );
}
