import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useInterval, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtMoney, fmtNum, fmtRel, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  BarList,
  Button,
  Card,
  Empty,
  PageHead,
  Segmented,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  useConfirm,
} from "../../ui/kit";
import { BarChart, Donut, LineChart } from "../../ui/viz";
import { dayLabels, Findings, num, pct, Verdict, WINDOWS } from "./common";

/* ───────── Today: what needs a person right now ───────── */
function Today() {
  const ov = useAsync(() => api.get("/adm/overview"), []);
  useInterval(() => ov.reload(), 30000);
  const d = ov.data;
  const waiting: [string, number, string][] = d
    ? [
        ["Records waiting for a decision", d.awaiting_decision?.records, "/control/content"],
        ["Documents waiting for approval", d.awaiting_decision?.documents, "/control/content"],
        ["Changes waiting for a second person", d.awaiting_decision?.oversight, "/control/content"],
        ["Erasure requests", d.awaiting_decision?.erasure_requests, "/control/content"],
        ["Reported conversations", d.awaiting_decision?.moderation, "/control/content"],
      ]
    : [];
  return (
    <AsyncView state={ov}>
      {(o) => (
        <div className="col gap-lg">
          {o.maintenance && (
            <Alert kind="warn" title="Maintenance is in effect">
              {o.maintenance.title || "A maintenance window is active."}
            </Alert>
          )}
          <div className="grid g4">
            <Stat label="People" value={num(o.people?.total)} detail={`${num(o.people?.active_last_24h)} active in the last day`} />
            <Stat
              label="AI answers, last 24 hours"
              value={num(o.ai_last_24h?.calls)}
              detail={`${o.ai_last_24h?.success_rate == null ? "No calls yet" : pct(o.ai_last_24h.success_rate) + " succeeded"} · ${fmtMoney(o.ai_last_24h?.cost)}`}
              kind={o.ai_last_24h?.success_rate !== null && o.ai_last_24h?.success_rate < 0.9 ? "warn" : ""}
            />
            <Stat
              label="Modules switched on"
              value={`${o.modules?.on}/${o.modules?.total}`}
              detail={o.modules?.partial?.length ? `${o.modules.partial.length} partly on` : "All as configured"}
            />
            <Stat
              label="Waiting on a person"
              value={num(o.awaiting_total)}
              detail="Across approvals, reports and requests"
              kind={o.awaiting_total ? "warn" : "ok"}
            />
          </div>
          <div className="grid g2">
            <Card title="Needs attention" sub="Written by Spandrel from what it can see right now">
              {o.attention?.length ? (
                <Findings items={o.attention.map((t: string) => ({ severity: "warning", title: t }))} />
              ) : (
                <Alert kind="ok">Nothing needs attention at the moment.</Alert>
              )}
            </Card>
            <Card title="Waiting for a decision" sub="Each opens the screen where it is decided">
              <Table
                compact
                rows={waiting}
                rowKey={([l]) => l}
                cols={[
                  { key: "l", head: "What", render: ([l, , to]) => <Link to={to}>{l}</Link> },
                  { key: "n", head: "Count", num: true, render: ([, n]) => (n ? <Badge kind="warn">{n}</Badge> : <span className="muted">0</span>) },
                ]}
              />
            </Card>
          </div>
          <div className="grid g3">
            <Card title="Platform health">
              <div className="row between">
                <Verdict value={o.health?.overall} />
                <Link to="/control?tab=health" className="small">Details</Link>
              </div>
              {o.health?.unhealthy?.length > 0 && (
                <div className="muted small mt-sm">Not healthy: {o.health.unhealthy.join(", ")}</div>
              )}
            </Card>
            <Card title="Security posture">
              <div className="row between">
                <Verdict value={o.security?.posture} />
                <span className="muted small">{o.security?.open_alerts || 0} open alerts</span>
              </div>
            </Card>
            <Card title="People by role">
              <BarList items={Object.entries<number>(o.people?.by_role || {}).map(([name, value]) => ({ name: titleCase(name), value }))} />
            </Card>
          </div>
          <div className="muted small">Updated {fmtRel(o.generated_at)} · refreshes every 30 seconds</div>
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Use ───────── */
function Use({ days }: { days: number }) {
  const u = useAsync(() => api.get("/adm/usage", { days }), [days]);
  return (
    <AsyncView state={u}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Requests" value={num(d.requests)} detail={`last ${d.days} days`} />
            <Stat label="People who used it" value={num(d.active_people)} detail={`${fmtNum(d.average_requests_per_active_person, 1)} requests each, on average`} />
            <Stat label="Conversations started" value={num(d.conversations_started)} />
            <Stat label="Words processed" value={`${fmtNum((d.tokens?.in + d.tokens?.out) / 1000, 1)}k`} detail={`${num(d.tokens?.model_calls)} model calls`} />
          </div>
          <Card title="Requests per day">
            {d.daily?.length ? (
              <LineChart labels={dayLabels(d.daily)} series={[{ name: "Requests", values: d.daily.map((r: any) => r.value) }]} height={220} />
            ) : (
              <Empty title="No activity in this window" />
            )}
          </Card>
          <div className="grid g3">
            <Card title="By area">
              {Object.keys(d.by_module || {}).length ? (
                <BarList items={Object.entries<number>(d.by_module).map(([name, value]) => ({ name: titleCase(name), value }))} />
              ) : (
                <span className="muted">Nothing recorded yet.</span>
              )}
            </Card>
            <Card title="By role">
              {Object.keys(d.by_role || {}).length ? (
                <BarList items={Object.entries<number>(d.by_role).map(([name, value]) => ({ name: titleCase(name), value }))} />
              ) : (
                <span className="muted">Nothing recorded yet.</span>
              )}
            </Card>
            <Card title="Busiest hours" sub="Local time, all days together">
              {Object.keys(d.busiest_hours || {}).length ? (
                <BarChart
                  labels={Object.keys(d.busiest_hours)}
                  values={Object.values<number>(d.busiest_hours)}
                  height={150}
                  format={(n) => fmtNum(n, 0)}
                />
              ) : (
                <span className="muted">Nothing recorded yet.</span>
              )}
            </Card>
          </div>
          {d.heaviest_users_share !== null && d.heaviest_users_share !== undefined && (
            <Alert kind="info">The heaviest 10% of users account for {pct(d.heaviest_users_share)} of requests.</Alert>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Cost ───────── */
function Cost({ days }: { days: number }) {
  const c = useAsync(() => api.get("/adm/cost", { days }), [days]);
  return (
    <AsyncView state={c}>
      {(d) => {
        const b = d.budget || {};
        return (
          <div className="col gap-lg">
            <div className="grid g4">
              <Stat label={`Spent, ${d.days} days`} value={fmtMoney(d.total_cost)} detail={`${num(d.calls)} calls (${num(d.free_calls)} free)`} />
              <Stat label="Per call" value={fmtMoney(d.cost_per_call)} />
              <Stat label="Burning per day" value={fmtMoney(b.daily_burn)} detail="Average over the last 30 days" />
              <Stat
                label="Projected this month"
                value={fmtMoney(b.projected_month)}
                detail={b.budget ? `Budget ${fmtMoney(b.budget)}` : "No monthly budget has been set"}
                kind={b.budget && b.projected_month > b.budget ? "bad" : ""}
              />
            </div>
            {b.budget ? (
              b.projected_month > b.budget ? (
                <Alert kind="warn" title="On course to go over budget">
                  At today’s pace the month ends at {fmtMoney(b.projected_month)} against a budget of {fmtMoney(b.budget)}.
                </Alert>
              ) : null
            ) : (
              <Alert kind="info">
                No monthly AI budget is set. Set one under <Link to="/control/settings">Settings</Link> to get a warning before spend runs away.
              </Alert>
            )}
            <Card title="Cost per day">
              <LineChart labels={dayLabels(d.daily)} series={[{ name: "Cost", values: (d.daily || []).map((r: any) => r.value) }]} height={220} />
            </Card>
            <div className="grid g3">
              {(
                [
                  ["By model", d.by_model],
                  ["By provider", d.by_provider],
                  ["By kind of work", d.by_task],
                ] as [string, Record<string, number>][]
              ).map(([t, m]) => (
                <Card key={t} title={t}>
                  {Object.keys(m || {}).length ? (
                    <BarList items={Object.entries(m).map(([name, value]) => ({ name, value }))} format={(n) => fmtMoney(n)} />
                  ) : (
                    <span className="muted">No paid calls in this window.</span>
                  )}
                </Card>
              ))}
            </div>
          </div>
        );
      }}
    </AsyncView>
  );
}

/* ───────── Speed ───────── */
function Speed() {
  const [hours, setHours] = useState("24");
  const p = useAsync(() => api.get("/adm/performance", { hours: Number(hours) }), [hours]);
  return (
    <div className="col gap-lg">
      <div className="row between">
        <span className="muted small">How quickly the language models answer</span>
        <Segmented value={hours} onChange={setHours} options={[{ value: "6", label: "6 h" }, { value: "24", label: "24 h" }, { value: "72", label: "3 days" }]} />
      </div>
      <AsyncView state={p}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Typical (median)" value={d.overall?.p50_ms ? `${fmtNum(d.overall.p50_ms, 0)} ms` : "—"} />
              <Stat label="Slow end (95th)" value={d.overall?.p95_ms ? `${fmtNum(d.overall.p95_ms, 0)} ms` : "—"} detail={`Target ${fmtNum(d.overall?.slo_p95_ms, 0)} ms`} kind={d.overall?.slo_met === false ? "bad" : d.overall?.p95_ms ? "ok" : ""} />
              <Stat label="Worst (99th)" value={d.overall?.p99_ms ? `${fmtNum(d.overall.p99_ms, 0)} ms` : "—"} />
              <Stat label="Calls measured" value={num(d.calls)} />
            </div>
            {!d.calls && <Alert kind="info">No model calls were made in this window, so there is nothing to time yet.</Alert>}
            {d.hourly_p95?.length > 0 && (
              <Card title="Slow-end speed by hour">
                <LineChart
                  labels={d.hourly_p95.map((r: any) => String(r.hour ?? r.label ?? "").slice(-5))}
                  series={[{ name: "95th percentile (ms)", values: d.hourly_p95.map((r: any) => r.p95_ms ?? r.value) }]}
                  height={200}
                />
              </Card>
            )}
            {d.models?.length > 0 && (
              <Card title="By model">
                <Table
                  compact
                  rows={d.models}
                  cols={[
                    { key: "m", head: "Model", render: (m: any) => <b>{m.model || m.name || m.model_id}</b> },
                    { key: "n", head: "Calls", num: true, render: (m: any) => num(m.calls ?? m.n) },
                    { key: "p50", head: "Median", num: true, render: (m: any) => (m.p50_ms ? `${fmtNum(m.p50_ms, 0)} ms` : "—") },
                    { key: "p95", head: "95th", num: true, render: (m: any) => (m.p95_ms ? `${fmtNum(m.p95_ms, 0)} ms` : "—") },
                  ]}
                />
              </Card>
            )}
            {d.slowest?.length > 0 && (
              <Card title="Slowest calls">
                <Table
                  compact
                  rows={d.slowest}
                  cols={[
                    { key: "t", head: "When", render: (r: any) => fmtDateTime(r.created_at ?? r.at) },
                    { key: "m", head: "Model", render: (r: any) => r.model || r.model_id || "—" },
                    { key: "ms", head: "Time", num: true, render: (r: any) => `${fmtNum(r.latency_ms ?? r.ms, 0)} ms` },
                  ]}
                />
              </Card>
            )}
          </>
        )}
      </AsyncView>
    </div>
  );
}

/* ───────── Problems ───────── */
function Problems() {
  const e = useAsync(() => api.get("/adm/errors", { hours: 24 }), []);
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useSession();
  const mark = useAction(
    async (id: string, status: string) => {
      const note = await confirm({
        title: status === "resolved" ? "Mark as resolved" : titleCase(status) + " this exception",
        body: "Say in a sentence why, so the next administrator understands.",
        input: { label: "Note", required: false },
        confirm: "Save",
      });
      if (note === false) return;
      await api.patch(`/adm/errors/exceptions/${id}`, { status, note: typeof note === "string" ? note : "" });
      toast.ok("Saved");
      e.reload();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={e}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Model calls, 24 h" value={num(d.model_calls)} />
            <Stat label="Failed calls" value={num(d.model_errors)} detail={d.model_error_rate !== null ? `${pct(d.model_error_rate)} of calls` : undefined} kind={d.model_errors ? "warn" : "ok"} />
            <Stat label="Open exceptions" value={num(d.open_exceptions)} kind={d.open_exceptions ? "warn" : "ok"} />
            <Stat label="Requests refused" value={num(d.denied_requests)} detail="Role or permission did not allow them" />
          </div>
          <div className="grid g2">
            <Card title="Why model calls failed">
              {Object.keys(d.top_model_errors || {}).length ? (
                <BarList items={Object.entries<number>(d.top_model_errors).map(([name, value]) => ({ name, value }))} />
              ) : (
                <Alert kind="ok">No failed model calls in this window.</Alert>
              )}
            </Card>
            <Card title="Failures by model">
              {Object.keys(d.errors_by_model || {}).length ? (
                <BarList items={Object.entries<number>(d.errors_by_model).map(([name, value]) => ({ name, value }))} />
              ) : (
                <span className="muted">None.</span>
              )}
            </Card>
          </div>
          <Card title="Exceptions" sub="Unexpected errors the platform caught and logged">
            {d.exceptions?.length ? (
              <Table
                compact
                rows={d.exceptions}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "t", head: "Last seen", render: (r: any) => fmtRel(r.last_seen ?? r.created_at) },
                  { key: "k", head: "What happened", render: (r: any) => <span>{r.message || r.summary || r.kind}</span> },
                  { key: "c", head: "Times", num: true, render: (r: any) => num(r.count ?? 1) },
                  { key: "s", head: "State", render: (r: any) => <StatusBadge status={r.status} /> },
                  {
                    key: "a",
                    head: "",
                    render: (r: any) =>
                      can("adm.admin") && r.status !== "resolved" ? (
                        <div className="row gap-sm">
                          <Button size="xs" onClick={() => mark.run(r.id, "acknowledged")}>Acknowledge</Button>
                          <Button size="xs" onClick={() => mark.run(r.id, "resolved")}>Resolve</Button>
                          <Button size="xs" variant="ghost" onClick={() => mark.run(r.id, "ignored")}>Ignore</Button>
                        </div>
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Alert kind="ok">No exceptions recorded.</Alert>
            )}
          </Card>
          {d.failed_jobs?.length > 0 && (
            <Card title="Background jobs that failed">
              <Table
                compact
                rows={d.failed_jobs}
                cols={[
                  { key: "k", head: "Job", render: (r: any) => r.kind || r.name },
                  { key: "t", head: "When", render: (r: any) => fmtRel(r.finished_at ?? r.created_at) },
                  { key: "e", head: "Why", render: (r: any) => r.error || "—" },
                ]}
              />
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Health ───────── */
function Health() {
  const h = useAsync(() => api.get("/adm/health"), []);
  useInterval(() => h.reload(), 20000);
  return (
    <AsyncView state={h}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Overall" value={<Verdict value={d.overall} />} detail="Checked every 20 seconds" />
            <Stat label="Scheduled tasks" value={num(d.scheduled_tasks)} detail={d.late_tasks?.length ? `${d.late_tasks.length} running late` : "All on time"} kind={d.late_tasks?.length ? "warn" : "ok"} />
            <Stat label="Jobs done" value={num(d.queue?.done)} detail={Object.entries<number>(d.queue || {}).filter(([k]) => k !== "done").map(([k, v]) => `${v} ${k}`).join(" · ") || undefined} />
            <Stat label="Last-run failures" value={num(d.failed_last_run?.length)} kind={d.failed_last_run?.length ? "bad" : "ok"} />
          </div>
          {d.note && <Alert kind="info">{d.note}</Alert>}
          <Card title="Services">
            {d.services?.length ? (
              <Table
                compact
                rows={d.services}
                rowKey={(r: any) => r.service}
                cols={[
                  { key: "s", head: "Service", render: (r: any) => <b>{titleCase(r.service)}</b> },
                  { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                  { key: "l", head: "Response", num: true, render: (r: any) => (r.latency_ms != null ? `${fmtNum(r.latency_ms, 1)} ms` : "—") },
                  { key: "u", head: "Up, last 24 h", num: true, render: (r: any) => (r.uptime_24h != null ? pct(r.uptime_24h) : "—") },
                  { key: "c", head: "Checked", render: (r: any) => `${fmtNum(r.checked_ago_s, 0)} s ago` },
                ]}
              />
            ) : (
              <Empty title="No service has reported in yet">Services announce themselves when they start. Run them under the service runner to see them here.</Empty>
            )}
          </Card>
          {d.late_tasks?.length > 0 && (
            <Card title="Late scheduled tasks">
              <Table compact rows={d.late_tasks} cols={[{ key: "n", head: "Task", render: (r: any) => r.name || r.task }, { key: "d", head: "Due", render: (r: any) => fmtRel(r.next_run ?? r.due_at) }]} />
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Audit ───────── */
function Audit({ days }: { days: number }) {
  const a = useAsync(() => api.get("/adm/audit", { days }), [days]);
  return (
    <AsyncView state={a}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Events recorded" value={num(d.events)} detail={`last ${d.days} days`} />
            <Stat label="Privileged actions" value={num(d.privileged_actions)} detail="Changes made with an administrator’s powers" />
            <Stat label="Refused" value={pct(d.denied_share)} detail="Share of actions the system said no to" kind={d.denied_share > 0.2 ? "warn" : ""} />
            <Stat label="Record is unbroken" value={d.chain?.ok ? "Yes" : "No"} detail={`${num(d.chain?.checked)} entries checked`} kind={d.chain?.ok ? "ok" : "bad"} />
          </div>
          {!d.chain?.ok && (
            <Alert kind="bad" title="The audit chain does not verify">
              Someone may have altered or removed audit entries. Treat this as a security incident and contact the security officer.
            </Alert>
          )}
          <Card title="Events per day">
            <BarChart labels={dayLabels(d.daily)} values={(d.daily || []).map((r: any) => r.value)} height={180} format={(n) => fmtNum(n, 0)} />
          </Card>
          <div className="grid g3">
            <Card title="By area">
              <BarList items={Object.entries<number>(d.by_area || {}).map(([name, value]) => ({ name: titleCase(name), value }))} />
            </Card>
            <Card title="Outcomes">
              <BarList items={Object.entries<number>(d.by_outcome || {}).map(([name, value]) => ({ name: titleCase(name), value }))} />
            </Card>
            <Card title="Most active people">
              {d.most_active_actors?.length ? (
                <BarList items={d.most_active_actors.map((r: any) => ({ name: r.actor || r.name, value: r.n ?? r.events }))} />
              ) : (
                <span className="muted">No one yet.</span>
              )}
            </Card>
          </div>
          {d.sensitive_access?.length > 0 && (
            <Card title="Sensitive reads" sub="Times someone opened a conversation or record that belongs to another person">
              <Table
                compact
                rows={d.sensitive_access}
                cols={[
                  { key: "t", head: "When", render: (r: any) => fmtDateTime(r.created_at ?? r.at) },
                  { key: "a", head: "Who", render: (r: any) => r.actor },
                  { key: "x", head: "What", render: (r: any) => r.action || r.event },
                  { key: "g", head: "About", render: (r: any) => r.target || "—" },
                ]}
              />
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

export default function ControlRoom() {
  useTitle("Control room");
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get("tab") || "today");
  const [win, setWin] = useState("30");
  const days = Number(win);
  const needsWindow = ["use", "cost", "audit"].includes(tab);
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Control room"
        lead="How Spandrel is being used, what it costs, how it is behaving, and what needs a person’s attention."
        actions={needsWindow ? <Segmented value={win} onChange={setWin} options={WINDOWS.map((w) => ({ value: w.value, label: w.label }))} /> : undefined}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "today", label: "Today" },
          { id: "use", label: "Use" },
          { id: "cost", label: "Cost" },
          { id: "speed", label: "Speed" },
          { id: "problems", label: "Problems" },
          { id: "health", label: "Health" },
          { id: "audit", label: "Audit trail" },
        ]}
      />
      <div className="mt">
        {tab === "today" && <Today />}
        {tab === "use" && <Use days={days} />}
        {tab === "cost" && <Cost days={days} />}
        {tab === "speed" && <Speed />}
        {tab === "problems" && <Problems />}
        {tab === "health" && <Health />}
        {tab === "audit" && <Audit days={days} />}
      </div>
    </div>
  );
}
