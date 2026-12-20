import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useInterval, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtDuration, fmtNum, fmtRel, saveBlob, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Empty,
  PageHead,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { BarChart, LineChart } from "../../ui/viz";
import { Findings, num, pct, Verdict } from "../control/common";

const ms = (n?: number | null) => (n === null || n === undefined ? "—" : `${fmtNum(n, 0)} ms`);

/* ───────── Now ───────── */
function Now() {
  const o = useAsync(() => api.get("/ops/overview"), []);
  const perf = useAsync(() => api.get("/ops/performance", { hours: 6 }), []);
  const api_ = useAsync(() => api.get("/ops/api", { minutes: 60 }), []);
  useInterval(() => { o.reload(); api_.reload(); }, 15000);
  return (
    <div className="col gap-lg">
      <AsyncView state={o}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="This server" value={<Verdict value={d.status} />} detail={`${d.node} · up ${fmtDuration(d.uptime_s)} · v${d.version}`} />
              <Stat label="Last 5 minutes" value={`${fmtNum(d.last_5_min.rps, 2)}/s`} detail={`${num(d.last_5_min.requests)} requests · ${num(d.last_5_min.inflight)} in progress`} />
              <Stat label="Failing requests" value={pct(d.last_5_min.error_rate)} detail={`${d.last_5_min.errors_5xx} server errors, ${d.last_5_min.errors_4xx} refused`} kind={d.last_5_min.error_rate > 0.01 ? "bad" : "ok"} />
              <Stat label="Slow end (95th)" value={ms(d.last_5_min.p95_ms)} detail={`Median ${ms(d.last_5_min.p50_ms)}`} />
            </div>
            {d.platform_health !== "healthy" && (
              <Alert kind="warn" title={`Platform is ${d.platform_health}`}>
                {d.unhealthy_services?.length ? `Not healthy: ${d.unhealthy_services.join(", ")}` : "See the Control room for details."}
              </Alert>
            )}
            <Card title="Promise to users" sub={`Aim: ${pct(d.slo_availability, true)} of requests succeed`}>
              <div className="small soft">{d.error_budget_burn?.meaning}</div>
              <div className="row gap mt small">
                <span>Burn, last 5 min: <b>{d.error_budget_burn?.last_5_min ?? "—"}</b></span>
                <span>Burn, last hour: <b>{d.error_budget_burn?.last_hour ?? "—"}</b></span>
              </div>
            </Card>
          </>
        )}
      </AsyncView>
      <AsyncView state={perf}>
        {(p) => (
          <div className="grid g2">
            <Card title="How long requests take" sub="Last 6 hours">
              <BarChart labels={p.histogram.map((h: any) => `${h.up_to_ms >= 1000 ? h.up_to_ms / 1000 + "s" : h.up_to_ms + "ms"}`)} values={p.histogram.map((h: any) => h.requests)} height={180} format={(n) => fmtNum(n, 0)} />
              <div className="muted small mt-sm">Database round trip: median {ms(p.database?.probe_ms_median)}, worst {ms(p.database?.probe_ms_max)} ({p.database?.dialect})</div>
            </Card>
            <Card title="Speed by hour">
              {p.hourly.length > 1 ? <LineChart labels={p.hourly.map((h: any) => new Date(h.hour_start * 1000).getHours() + ":00")} series={[{ name: "95th percentile (ms)", values: p.hourly.map((h: any) => h.p95_ms) }, { name: "Median (ms)", values: p.hourly.map((h: any) => h.p50_ms) }]} height={180} /> : <span className="muted small">Needs a couple of hours of traffic to draw.</span>}
              {p.p95_drift != null && <div className="small mt-sm">Slow end has drifted {fmtNum(p.p95_drift, 1)}× against yesterday.</div>}
            </Card>
          </div>
        )}
      </AsyncView>
      <Card title="Busiest and slowest screens (last hour)" sub={api_.data ? `Aim: slow end under ${ms(api_.data.slo.p95_ms)}, failures under ${pct(api_.data.slo.error_rate, true)}` : undefined}>
        <AsyncView state={api_}>
          {(d) =>
            d.routes.length ? (
              <>
                {d.with_issues.length > 0 && <Alert kind="warn" title={`${d.with_issues.length} routes break the aim`} />}
                <Table
                  compact
                  rows={d.routes}
                  rowKey={(r: any) => r.method + r.route}
                  cols={[
                    { key: "r", head: "Route", render: (r: any) => <span><Badge kind="mute">{r.method}</Badge> <code>{r.route}</code> {r.new_route && <Badge kind="warn">new</Badge>}</span> },
                    { key: "n", head: "Requests", num: true, render: (r: any) => num(r.requests) },
                    { key: "p", head: "95th", num: true, render: (r: any) => ms(r.p95_ms) },
                    { key: "e", head: "Failing", num: true, render: (r: any) => (r.error_rate ? <Badge kind={r.error_rate > 0.01 ? "bad" : "warn"}>{pct(r.error_rate)}</Badge> : "0%") },
                    { key: "i", head: "", render: (r: any) => <span className="muted small">{r.issues.join(", ")}</span> },
                  ]}
                />
              </>
            ) : (
              <Empty title="No traffic in the last hour" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───────── Resources ───────── */
function Resources() {
  const [hours, setHours] = useState("24");
  const r = useAsync(() => api.get("/ops/resources", { hours: Number(hours) }), [hours]);
  const h = useAsync(() => api.get("/ops/resources/history", { hours: Number(hours), limit: 300 }), [hours]);
  const { can } = useSession();
  const toast = useToast();
  const sample = useAction(async () => { await api.post("/ops/resources/sample"); toast.ok("Sampled"); r.reload(); h.reload(); }, { onError: toast.fail });
  const series = (k: string) => (h.data?.samples || []).map((s: any) => s[k]);
  const labels = (h.data?.samples || []).map((s: any) => new Date(s.ts * 1000).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" }));
  return (
    <div className="col gap-lg">
      <div className="row between">
        <Segmented value={hours} onChange={setHours} options={[{ value: "6", label: "6 h" }, { value: "24", label: "24 h" }, { value: "168", label: "7 days" }]} />
        {can("ops.admin") && <Button size="sm" loading={sample.busy} onClick={() => sample.run()}>Take a reading now</Button>}
      </div>
      <AsyncView state={r}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Memory" value={`${fmtNum(d.now.rss_mb, 0)} MB`} detail={`${d.now.threads} threads · ${d.now.fds} open files`} />
              <Stat label="Processor" value={`${fmtNum(d.now.cpu_pct, 0)}%`} detail={`Load ${fmtNum(d.now.load1, 2)}`} />
              <Stat label="Disk free" value={`${fmtNum(d.now.disk_free_gb, 1)} GB`} detail={`Database ${fmtNum(d.now.db_mb, 0)} MB`} kind={d.now.disk_free_gb < 5 ? "bad" : d.now.disk_free_gb < 20 ? "warn" : ""} />
              <Stat label="Readings" value={num(d.samples)} detail={`over ${d.hours} hours`} />
            </div>
            <Findings items={d.findings.map((f: any) => ({ severity: f.severity, title: f.problem || f.finding || String(f), body: f.detail }))} empty="No resource is under strain." />
          </>
        )}
      </AsyncView>
      {(h.data?.samples?.length || 0) > 1 ? (
        <div className="grid g2">
          <Card title="Memory (MB)"><LineChart labels={labels} series={[{ name: "Memory", values: series("rss_mb") }]} height={170} /></Card>
          <Card title="Processor (%)"><LineChart labels={labels} series={[{ name: "CPU", values: series("cpu_pct") }]} height={170} /></Card>
          <Card title="Database size (MB)"><LineChart labels={labels} series={[{ name: "Database", values: series("db_mb") }]} height={170} /></Card>
          <Card title="Requests in progress"><LineChart labels={labels} series={[{ name: "In progress", values: series("inflight") }]} height={170} /></Card>
        </div>
      ) : (
        <Alert kind="info">Readings are taken automatically; trends appear after a few have been collected.</Alert>
      )}
    </div>
  );
}

/* ───────── Alerts ───────── */
function Alerts() {
  const a = useAsync(() => api.get("/ops/alerts"), []);
  const s = useAsync(() => api.get("/ops/alerts/summary"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const refresh = () => { a.reload(); s.reload(); };
  const evaluate = useAction(async () => {
    const r = await api.post("/ops/alerts/evaluate");
    toast.ok(r.opened.length ? `${r.opened.length} new alert${r.opened.length === 1 ? "" : "s"}` : "No new alerts");
    refresh();
  }, { onError: toast.fail });
  const ack = useAction(async (id: string) => {
    const note = await confirm({ title: "Acknowledge this alert", body: "Tell colleagues you are looking into it.", input: { label: "Note", required: false }, confirm: "Acknowledge" });
    if (note === false) return;
    await api.post(`/ops/alerts/${id}/acknowledge`, { note: typeof note === "string" ? note : "" });
    toast.ok("Acknowledged");
    refresh();
  }, { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <AsyncView state={s}>
        {(d) => (
          <div className="grid g4">
            <Stat label="Open" value={num(d.open)} kind={d.open ? "warn" : "ok"} detail={d.oldest_open_min ? `Oldest ${fmtDuration(d.oldest_open_min * 60)}` : undefined} />
            <Stat label="Nobody has looked yet" value={num(d.unacknowledged)} kind={d.unacknowledged ? "bad" : "ok"} />
            <Stat label="Critical or high" value={num((d.by_severity.critical || 0) + (d.by_severity.high || 0))} kind={(d.by_severity.critical || 0) + (d.by_severity.high || 0) ? "bad" : "ok"} />
            <Stat label="Rules watching" value={d.rules.length} />
          </div>
        )}
      </AsyncView>
      <Card title="Alerts" actions={can("ops.admin") && <Button size="sm" loading={evaluate.busy} onClick={() => evaluate.run()}>Check the rules now</Button>}>
        <AsyncView state={a}>
          {(d) =>
            d.alerts.length ? (
              <Table
                compact
                rows={d.alerts}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "s", head: "Severity", render: (r: any) => <StatusBadge status={r.severity} /> },
                  { key: "n", head: "What", render: (r: any) => <div><b>{r.title || r.rule}</b><div className="muted small">{r.detail || r.message}</div></div> },
                  { key: "t", head: "Opened", render: (r: any) => fmtRel(r.opened_at ?? r.created_at) },
                  { key: "st", head: "State", render: (r: any) => <StatusBadge status={r.status} /> },
                  { key: "a", head: "", render: (r: any) => can("ops.admin") && r.status === "open" && !r.acknowledged_at && <Button size="xs" onClick={() => ack.run(r.id)}>I’m on it</Button> },
                ]}
              />
            ) : (
              <Alert kind="ok">No alerts are open.</Alert>
            )
          }
        </AsyncView>
      </Card>
      <Card title="What is being watched">
        <AsyncView state={s}>{(d) => <Table compact rows={d.rules} rowKey={(r: any) => r.name} cols={[{ key: "n", head: "Rule", render: (r: any) => <b>{titleCase(r.name)}</b> }, { key: "d", head: "Fires when", render: (r: any) => <span className="muted">{r.description}</span> }]} />}</AsyncView>
      </Card>
    </div>
  );
}

/* ───────── Logs ───────── */
function Logs() {
  const [level, setLevel] = useState("WARNING");
  const [q, setQ] = useState("");
  const [rid, setRid] = useState("");
  const [live, setLive] = useState(false);
  const dq = useDebounced(q);
  const lg = useAsync(() => api.get("/ops/logs", { level, q: dq, request_id: rid, limit: 200 }), [level, dq, rid]);
  const st = useAsync(() => api.get("/ops/logs/stats", { hours: 24 }), []);
  const lv = useAsync(() => api.get("/ops/logs/levels"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  useInterval(() => lg.reload(), live ? 6000 : null);
  const setLevelFor = useAction(async (logger: string, to: string) => { await api.put("/ops/logs/levels", { logger, level: to }); toast.ok(`${logger} now records ${to.toLowerCase()} and above`); lv.reload(); }, { onError: toast.fail });
  const prune = useAction(async () => {
    const ok = await confirm({ title: "Delete old log lines", body: "Lines older than 30 days are removed for good.", confirm: "Delete", danger: true });
    if (!ok) return;
    const r = await api.post("/ops/logs/prune", { days: 30 });
    toast.ok(`${r.deleted ?? r.removed ?? 0} lines removed`);
    st.reload(); lg.reload();
  }, { onError: toast.fail });
  const exp = useAction(async () => { const f = await api.blob("GET", "/ops/logs/export"); saveBlob(f.blob, f.filename.replace(/^silas-/, "spandrel-")); }, { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <AsyncView state={st}>
        {(d) => (
          <div className="grid g4">
            <Stat label="Errors, 24 h" value={num(d.by_level.ERROR)} kind={d.by_level.ERROR ? "bad" : "ok"} />
            <Stat label="Warnings" value={num(d.by_level.WARNING)} kind={d.by_level.WARNING ? "warn" : "ok"} />
            <Stat label="Lines" value={num(Object.values<number>(d.by_level).reduce((a, b) => a + b, 0))} />
            <Stat label="Logging buffer" value={d.buffer.dropped ? `${d.buffer.dropped} dropped` : "Healthy"} detail={`${d.buffer.pending} waiting to be saved`} kind={d.buffer.dropped ? "warn" : "ok"} />
          </div>
        )}
      </AsyncView>
      <AsyncView state={st}>{(d) => d.top_errors?.length > 0 && <Card title="Most repeated errors"><Table compact rows={d.top_errors} cols={[{ key: "m", head: "Message", render: (r: any) => r.message || r.error }, { key: "n", head: "Times", num: true, render: (r: any) => r.count ?? r.n }]} /></Card>}</AsyncView>
      <Card title="Log lines" actions={<div className="row gap-sm"><Check checked={live} onChange={setLive}>Follow live</Check>{can("ops.admin") && <Button size="xs" loading={exp.busy} onClick={() => exp.run()}>Download</Button>}</div>}>
        <div className="row gap-sm wrap mb">
          <div style={{ flex: 1, minWidth: 200 }}><TextInput placeholder="Search the text" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div style={{ width: 220 }}><TextInput placeholder="Request id" value={rid} onChange={(e) => setRid(e.target.value)} /></div>
          <Select value={level} onChange={setLevel} options={["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"].map((l) => ({ value: l, label: `${titleCase(l)} and above` }))} />
        </div>
        <AsyncView state={lg}>
          {(d) =>
            d.entries.length ? (
              <Table
                compact
                rows={d.entries}
                rowKey={(r: any) => String(r.id)}
                cols={[
                  { key: "t", head: "When", render: (r: any) => <span title={fmtDateTime(r.ts)}>{fmtRel(r.ts)}</span> },
                  { key: "l", head: "Level", render: (r: any) => <StatusBadge status={r.level} /> },
                  { key: "g", head: "From", render: (r: any) => <span className="muted small">{r.logger}</span> },
                  { key: "m", head: "Message", render: (r: any) => r.message },
                  { key: "q", head: "", render: (r: any) => (r.request_id ? <button className="linklike" onClick={() => setRid(r.request_id)}>follow</button> : null) },
                ]}
              />
            ) : (
              <Empty title="No lines at this level" />
            )
          }
        </AsyncView>
      </Card>
      {can("ops.admin") && (
        <Card title="How much each part records" sub="Turn a noisy part down, or a quiet part up while you chase a problem">
          <AsyncView state={lv}>
            {(d) => (
              <Table
                compact
                rows={d.loggers}
                rowKey={(r: any) => r.logger}
                cols={[
                  { key: "l", head: "Part", render: (r: any) => <code>{r.logger}</code> },
                  { key: "v", head: "Records", render: (r: any) => <Select value={r.level} onChange={(v) => setLevelFor.run(r.logger, v)} options={["DEBUG", "INFO", "WARNING", "ERROR"].map((l) => ({ value: l, label: titleCase(l) }))} /> },
                ]}
              />
            )}
          </AsyncView>
          <div className="mt"><Button size="sm" variant="ghost" loading={prune.busy} onClick={() => prune.run()}>Delete lines older than 30 days</Button></div>
        </Card>
      )}
    </div>
  );
}

export default function Operations() {
  useTitle("Operations");
  const [tab, setTab] = useState("now");
  return (
    <div className="page">
      <PageHead eyebrow="Operations" title="Operations" lead="How this installation is performing right now, what it is consuming, and what is raising alarms." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "now", label: "Right now" }, { id: "resources", label: "Machine" }, { id: "alerts", label: "Alerts" }, { id: "logs", label: "Logs" }]} />
      <div className="mt">
        {tab === "now" && <Now />}
        {tab === "resources" && <Resources />}
        {tab === "alerts" && <Alerts />}
        {tab === "logs" && <Logs />}
      </div>
    </div>
  );
}
