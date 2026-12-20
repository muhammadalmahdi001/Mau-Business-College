import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useInterval, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, pretty, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import Builder from "./Builder";
import Workflows from "./Workflows";
import { Teams, Tests } from "./TeamsTests";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Drawer,
  KV,
  Modal,
  PageHead,
  Select,
  Stat,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TextArea,
  useConfirm,
} from "../../ui/kit";

const TERMINAL = ["succeeded", "failed", "cancelled", "timed_out", "limit_exceeded"];
const RUN_STATUS = ["queued", "running", "awaiting_approval", "succeeded", "failed", "cancelled", "timed_out", "limit_exceeded"];
const STATUS_WORDS: Record<string, string> = {
  awaiting_approval: "Waiting for approval",
  limit_exceeded: "Stopped at its limit",
  timed_out: "Ran out of time",
};
const RunStatus = ({ s }: { s: string }) => (
  <Badge kind={s === "succeeded" ? "ok" : s === "failed" || s === "limit_exceeded" || s === "timed_out" ? "bad" : s === "awaiting_approval" ? "warn" : ""} dot>
    {STATUS_WORDS[s] || titleCase(s)}
  </Badge>
);

/* ═════════════ Run drawer ═════════════ */
function RunDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const run = useAsync(() => api.get(`/agt/runs/${id}`), [id]);
  const steps = useAsync(() => api.get(`/agt/runs/${id}/steps`), [id]);
  const toast = useToast();
  const confirm = useConfirm();
  const live = run.data && !TERMINAL.includes(run.data.status);
  useInterval(() => {
    run.reload();
    steps.reload();
  }, live ? 3000 : null);
  const act = useAction(
    async (kind: "cancel" | "resume" | "retry") => {
      if (kind === "cancel") {
        const ok = await confirm({ title: "Stop this run", body: "Work already done is kept. Nothing further will happen.", confirm: "Stop run", danger: true });
        if (!ok) return;
      }
      await api.post(`/agt/runs/${id}/${kind}`, {});
      toast.ok(kind === "cancel" ? "Stopped" : "Started again");
      run.reload();
      steps.reload();
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Drawer title="Agent run" onClose={onClose}>
      <AsyncView state={run}>
        {(r) => (
          <div className="col gap">
            <div className="row gap-sm"><RunStatus s={r.status} /><span className="muted small">{fmtDateTime(r.created_at)}</span></div>
            <div><b>Goal</b><div className="soft">{r.goal}</div></div>
            {r.error && <Alert kind="bad" title="It did not finish">{typeof r.error === "string" ? r.error : r.error.message || pretty(r.error)}</Alert>}
            {r.output && <Card title="Result" tight><pre className="small" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{typeof r.output === "string" ? r.output : r.output.text || pretty(r.output)}</pre></Card>}
            <KV items={[["Steps", fmtNum(r.usage?.steps, 0)], ["Tool calls", fmtNum(r.usage?.tool_calls, 0)], ["Tokens", fmtNum(r.usage?.tokens, 0)], ["Time", r.finished_at && r.started_at ? `${(r.finished_at - r.started_at).toFixed(1)} s` : undefined]]} />
            <div className="row gap-sm">
              {!TERMINAL.includes(r.status) && <Button size="sm" variant="danger" onClick={() => act.run("cancel")}>Stop</Button>}
              {["limit_exceeded", "timed_out"].includes(r.status) && <Button size="sm" onClick={() => act.run("resume")}>Carry on</Button>}
              {["failed", "cancelled"].includes(r.status) && <Button size="sm" onClick={() => act.run("retry")}>Try again</Button>}
            </div>
            <Card title="What it did, step by step" tight>
              <AsyncView state={steps}>
                {(d) => (
                  <div className="col gap-sm">
                    {(d.items || d.steps || []).map((s: any) => (
                      <div key={s.seq} className="small">
                        <div className="row between"><span><b>{s.seq}.</b> {titleCase(s.kind)}{s.name ? `: ${s.name}` : ""}</span><StatusBadge status={s.status} /></div>
                        {s.error && <div className="muted">{typeof s.error === "string" ? s.error : s.error.message}</div>}
                      </div>
                    ))}
                    {!(d.items || d.steps || []).length && <div className="muted small">No steps yet.</div>}
                  </div>
                )}
              </AsyncView>
            </Card>
          </div>
        )}
      </AsyncView>
    </Drawer>
  );
}

/* ═════════════ Agents ═════════════ */
function RunModal({ agent, onClose, onStarted }: { agent: any; onClose: () => void; onStarted: (id: string) => void }) {
  const [goal, setGoal] = useState("");
  const toast = useToast();
  const go = useAction(
    async () => {
      const r = await api.post(`/agt/agents/${agent.id}/run`, { goal: goal.trim(), wait: false });
      toast.ok("Started");
      onStarted(r.id || r.run_id);
    },
    { onError: toast.fail },
  );
  return (
    <Modal title={`Ask ${agent.name}`} sub={agent.description} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={goal.trim().length < 3} loading={go.busy} onClick={() => go.run()}>Start</Button></>}>
      <TextArea label="What should it do?" hint="Say what you want done and what a good result looks like." value={goal} onChange={(e) => setGoal(e.target.value)} />
      <Alert kind="info">Anything that changes records or contacts people stops and asks a person to approve first.</Alert>
    </Modal>
  );
}

function AgentList({ openRun }: { openRun: (id: string) => void }) {
  const list = useAsync(() => api.get("/agt/agents"), []);
  const { can } = useSession();
  const toast = useToast();
  const [asking, setAsking] = useState<any | null>(null);
  const setStatus = useAction(
    async (a: any, status: string) => {
      await api.post(`/agt/agents/${a.id}/status`, { status });
      toast.ok("Updated");
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Agents" sub="Each agent has a fixed set of tools and limits. It cannot do more than the person running it is allowed to do.">
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.items}
            rowKey={(r: any) => r.id}
            empty="No agents have been set up yet."
            cols={[
              { key: "n", head: "Agent", render: (r: any) => <div><b>{r.name}</b><div className="muted small">{r.description}</div></div> },
              { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
              { key: "v", head: "Version", num: true, render: (r: any) => `v${r.current_version}` },
              { key: "u", head: "Updated", render: (r: any) => fmtRel(r.updated_at) },
              {
                key: "a",
                head: "",
                render: (r: any) => (
                  <div className="row gap-sm">
                    <Button size="xs" variant="primary" disabled={r.status !== "active"} onClick={() => setAsking(r)}>Run</Button>
                    {can("agt.build") && (r.status === "active" ? <Button size="xs" variant="ghost" onClick={() => setStatus.run(r, "disabled")}>Switch off</Button> : r.status !== "archived" && <Button size="xs" variant="ghost" onClick={() => setStatus.run(r, "active")}>Switch on</Button>)}
                  </div>
                ),
              },
            ]}
          />
        )}
      </AsyncView>
      {asking && <RunModal agent={asking} onClose={() => setAsking(null)} onStarted={(id) => { setAsking(null); openRun(id); }} />}
    </Card>
  );
}

/* ═════════════ Runs ═════════════ */
function Runs({ openRun }: { openRun: (id: string) => void }) {
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(true);
  const list = useAsync(() => api.get("/agt/runs", { status, mine: mine ? 1 : 0, limit: 50 }), [status, mine]);
  useInterval(list.reload, 8000);
  return (
    <Card
      title="Runs"
      actions={
        <div className="row gap-sm">
          <Switch checked={mine} onChange={setMine} label="Only mine" />
          <Select size="sm" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...RUN_STATUS.map((s) => ({ value: s, label: STATUS_WORDS[s] || titleCase(s) }))]} />
        </div>
      }
    >
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.items}
            rowKey={(r: any) => r.id}
            onRow={(r: any) => openRun(r.id)}
            empty="No runs match"
            cols={[
              { key: "g", head: "Goal", render: (r: any) => <span className="clamp-2">{r.goal}</span> },
              { key: "s", head: "Status", render: (r: any) => <RunStatus s={r.status} /> },
              { key: "t", head: "Started by", render: (r: any) => titleCase(r.trigger) },
              { key: "k", head: "Tokens", num: true, render: (r: any) => fmtNum(r.usage?.tokens, 0) },
              { key: "w", head: "When", render: (r: any) => fmtRel(r.created_at) },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ Approvals ═════════════ */
function Approvals({ openRun }: { openRun: (id: string) => void }) {
  const [status, setStatus] = useState("pending");
  const list = useAsync(() => api.get("/agt/approvals", { status }), [status]);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const decide = useAction(
    async (a: any, approve: boolean) => {
      const reason = await confirm({
        title: approve ? "Approve this action" : "Decline this action",
        body: `${a.summary || a.tool}\n\nThe agent will ${approve ? "go ahead and carry on" : "be told no and choose another way"}.`,
        input: { label: approve ? "Note (optional)" : "Reason", required: !approve },
        confirm: approve ? "Approve" : "Decline",
        danger: !approve,
      });
      if (reason === false) return;
      await api.post(`/agt/approvals/${a.id}/${approve ? "approve" : "reject"}`, { reason: typeof reason === "string" ? reason : "", resume: true });
      toast.ok(approve ? "Approved" : "Declined");
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Approvals" sub="Actions an agent wants to take that a person has to agree to first" actions={<Select size="sm" value={status} onChange={setStatus} options={[{ value: "pending", label: "Waiting" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Declined" }, { value: "", label: "All" }]} />}>
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.items || d.approvals || []}
            rowKey={(r: any) => r.id}
            empty={status === "pending" ? "Nothing is waiting for you." : "Nothing here"}
            cols={[
              { key: "s", head: "What it wants to do", render: (r: any) => <div><b>{r.summary || titleCase(r.tool)}</b><div className="muted small">Tool: {r.tool}</div></div> },
              { key: "p", head: "Details", render: (r: any) => <span className="small">{r.payload ? pretty(r.payload).slice(0, 120) : "—"}</span> },
              { key: "e", head: "Expires", render: (r: any) => (r.status === "pending" && r.expires_at ? fmtRel(r.expires_at) : "—") },
              { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
              {
                key: "a",
                head: "",
                render: (r: any) => (
                  <div className="row gap-sm">
                    <Button size="xs" onClick={() => openRun(r.run_id)}>See run</Button>
                    {r.status === "pending" && can("agt.approve") && (
                      <>
                        <Button size="xs" variant="primary" onClick={() => decide.run(r, true)}>Approve</Button>
                        <Button size="xs" variant="ghost" onClick={() => decide.run(r, false)}>Decline</Button>
                      </>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ Schedules ═════════════ */
function Schedules({ openRun }: { openRun: (id: string) => void }) {
  const list = useAsync(() => api.get("/agt/schedules"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const act = useAction(
    async (s: any, kind: "enable" | "disable" | "run" | "delete") => {
      if (kind === "delete") {
        const ok = await confirm({ title: "Delete this schedule", body: "Runs already made are kept.", confirm: "Delete", danger: true });
        if (!ok) return;
        await api.del(`/agt/schedules/${s.id}`);
      } else {
        const r = await api.post(`/agt/schedules/${s.id}/${kind}`);
        if (kind === "run" && r?.run_id) openRun(r.run_id);
      }
      toast.ok("Done");
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Schedules" sub="Runs that start on their own. A schedule switches itself off after repeated failures.">
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.schedules}
            rowKey={(r: any) => r.id}
            empty="Nothing is scheduled"
            cols={[
              { key: "n", head: "Name", render: (r: any) => <div><b>{r.name || r.target_id}</b><div className="muted small">{titleCase(r.target_kind)} · {pretty(r.spec).replace(/\s+/g, " ").slice(0, 60)}</div></div> },
              { key: "e", head: "On", render: (r: any) => <Switch checked={!!r.enabled} onChange={(v) => act.run(r, v ? "enable" : "disable")} /> },
              { key: "nx", head: "Next", render: (r: any) => (r.enabled && r.next_run_at ? fmtDateTime(r.next_run_at) : "—") },
              { key: "l", head: "Last", render: (r: any) => (r.last_run_at ? <span>{fmtRel(r.last_run_at)} {r.last_status && <StatusBadge status={r.last_status} />}</span> : <span className="muted">Never</span>) },
              { key: "f", head: "Failures in a row", num: true, render: (r: any) => (r.consecutive_failures ? <Badge kind="warn">{`${r.consecutive_failures}/${r.max_failures}`}</Badge> : 0) },
              { key: "x", head: "", render: (r: any) => <div className="row gap-sm"><Button size="xs" onClick={() => act.run(r, "run")}>Run now</Button><Button size="xs" variant="ghost" onClick={() => act.run(r, "delete")}>Delete</Button></div> },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ Usage ═════════════ */
function Usage() {
  const [days, setDays] = useState("30");
  const a = useAsync(() => api.get("/agt/analytics", { days }), [days]);
  return (
    <div className="col gap-lg">
      <div className="row"><Select size="sm" value={days} onChange={setDays} options={[{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }]} /></div>
      <AsyncView state={a}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Runs" value={fmtNum(d.runs, 0)} />
              <Stat label="Succeeded" value={d.success_rate == null ? "—" : `${fmtNum(d.success_rate * (d.success_rate <= 1 ? 100 : 1), 0)}%`} />
              <Stat label="Typical time (95%)" value={d.latency_s?.p95 == null ? "—" : `${fmtNum(d.latency_s.p95, 1)} s`} />
              <Stat label="Tokens used" value={fmtNum(d.totals?.tokens, 0)} />
            </div>
            <div className="grid g2">
              <Card title="Tools used" tight>
                <Table compact rows={d.tools || []} empty="No tools used" cols={[{ key: "n", head: "Tool", render: (r: any) => r.tool || r.name }, { key: "c", head: "Calls", num: true, render: (r: any) => fmtNum(r.calls ?? r.n, 0) }]} />
              </Card>
              <Card title="Why runs failed" tight>
                <Table compact rows={d.failure_reasons || []} empty="No failures" cols={[{ key: "n", head: "Reason", render: (r: any) => titleCase(String(r.reason || r.name)) }, { key: "c", head: "Times", num: true, render: (r: any) => fmtNum(r.n ?? r.count, 0) }]} />
              </Card>
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}

export default function Agents() {
  useTitle("Agents");
  const [tab, setTab] = useState("agents");
  const [run, setRun] = useState<string | null>(null);
  const { can } = useSession();
  const [tick, setTick] = useState(0);
  const pending = useAsync(() => api.get("/agt/approvals", { status: "pending" }), [tick]);
  const n = (pending.data?.items || pending.data?.approvals || []).length;
  return (
    <div className="page">
      <PageHead eyebrow="Automation" title="Agents" lead="Assistants that carry out multi-step tasks. They stop and ask a person before anything that changes records or contacts someone." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "agents", label: "Agents" }, { id: "workflows", label: "Workflows" }, { id: "teams", label: "Teams" }, { id: "tests", label: "Tests", hidden: !can("agt.build") }, { id: "runs", label: "Runs" }, { id: "approvals", label: n ? `Approvals (${n})` : "Approvals" }, { id: "schedules", label: "Schedules" }, { id: "build", label: "Build", hidden: !can("agt.build") }, { id: "usage", label: "Usage" }]} />
      <div className="mt">
        {tab === "agents" && <AgentList openRun={setRun} />}
        {tab === "workflows" && <Workflows openRun={setRun} />}
        {tab === "teams" && <Teams openRun={setRun} />}
        {tab === "tests" && <Tests />}
        {tab === "runs" && <Runs openRun={setRun} />}
        {tab === "approvals" && <Approvals openRun={setRun} />}
        {tab === "schedules" && <Schedules openRun={setRun} />}
        {tab === "build" && <Builder />}
        {tab === "usage" && <Usage />}
      </div>
      {run && <RunDrawer id={run} onClose={() => setRun(null)} onChange={() => setTick(tick + 1)} />}
    </div>
  );
}
