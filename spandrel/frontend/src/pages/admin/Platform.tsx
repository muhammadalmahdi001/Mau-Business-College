import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useInterval, useTitle, usePersisted } from "../../lib/hooks";
import { fmtBytes, fmtDateTime, fmtDuration, fmtNum, fmtRel, pretty, titleCase, toUnix } from "../../lib/format";
import { flagLabel, moduleName, moduleOfFlag } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Details,
  Empty,
  KV,
  Modal,
  NumberInput,
  PageHead,
  Progress,
  Select,
  Stat,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { BarChart } from "../../ui/viz";

/* ───────── Overview ───────── */
function Overview() {
  const health = useAsync(() => api.get("/admin/health"), []);
  const life = useAsync(() => api.get("/admin/lifecycle"), []);
  const svc = useAsync(() => api.get<any[]>("/admin/services"), []);
  const deps = useAsync(() => api.get("/admin/dependencies"), []);
  const toast = useToast();
  const { can } = useSession();
  const confirm = useConfirm();
  useInterval(() => {
    health.reload();
    life.reload();
  }, 20000);
  const recover = useAction(
    async () => {
      const r = await api.post("/admin/lifecycle/recover");
      toast.ok("Recovery cycle finished");
      life.reload();
      return r;
    },
    { onError: toast.fail },
  );
  const checks = Object.entries<any>(health.data?.checks || {});
  const missing = Object.entries<string[]>(deps.data?.missing_packages || {}).filter(([, v]) => v.length);
  return (
    <div className="col gap-lg">
      <div className="grid g4">
        <Stat
          label="Overall"
          value={<StatusBadge status={health.data?.status} />}
          detail="Checked every 20 seconds"
          kind={health.data?.status === "healthy" ? "ok" : "warn"}
        />
        <Stat
          label="Platform state"
          value={titleCase(life.data?.state || "…")}
          detail={`${Object.keys(life.data?.components || {}).length} core components`}
        />
        <Stat
          label="Services"
          value={svc.data ? `${svc.data.filter((s) => s.status === "healthy").length}/${svc.data.length}` : "…"}
          detail="reporting healthy"
        />
        <Stat
          label="Optional packages missing"
          value={missing.reduce((n, [, v]) => n + v.length, 0)}
          detail="Features needing them fall back gracefully"
          kind={missing.length ? "warn" : "ok"}
        />
      </div>
      <div className="grid g2">
        <Card title="Component health" sub="Live check of every area of the workspace">
          <AsyncView state={health}>
            {() => (
              <Table
                compact
                rows={checks}
                rowKey={([k]) => k}
                cols={[
                  {
                    key: "n",
                    head: "Area",
                    render: ([k]) => (
                      <b>{moduleName(k) === titleCase(k) && k === "database" ? "Database" : moduleName(k)}</b>
                    ),
                  },
                  { key: "s", head: "Status", render: ([, v]) => <StatusBadge status={v.status} /> },
                  {
                    key: "l",
                    head: "Response",
                    num: true,
                    render: ([, v]) => (v.latency_ms != null ? `${fmtNum(v.latency_ms, 1)} ms` : "—"),
                  },
                  { key: "c", head: "Checked", render: ([, v]) => fmtRel(v.checked_at) },
                ]}
              />
            )}
          </AsyncView>
        </Card>
        <Card
          title="Core components"
          sub="Database, workers, scheduler and the health monitor"
          actions={
            can("platform.admin") && (
              <Button
                size="sm"
                loading={recover.busy}
                onClick={async () => {
                  if (
                    await confirm({
                      title: "Run a recovery cycle?",
                      body: "Any stopped component will be restarted. Running work is not interrupted.",
                      confirm: "Run recovery",
                    })
                  )
                    recover.run();
                }}
              >
                Run recovery
              </Button>
            )
          }
        >
          <AsyncView state={life}>
            {(d) => (
              <Table
                compact
                rows={Object.entries<any>(d.components || {})}
                rowKey={([k]) => k}
                cols={[
                  {
                    key: "n",
                    head: "Component",
                    render: ([k, v]) => (
                      <>
                        <b>{titleCase(k)}</b>
                        {v.optional && <span className="muted small"> · optional</span>}
                      </>
                    ),
                  },
                  { key: "s", head: "State", render: ([, v]) => <StatusBadge status={v.status} /> },
                  { key: "r", head: "Restarts", num: true, render: ([, v]) => v.restarts },
                  { key: "e", head: "Last problem", render: ([, v]) => v.error || <span className="muted">None</span> },
                ]}
              />
            )}
          </AsyncView>
        </Card>
      </div>
      <Card title="Registered services" sub="Each area of Spandrel announces itself and sends a heartbeat">
        <AsyncView state={svc}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r) => r.name}
              cols={[
                { key: "n", head: "Service", render: (r) => <b>{moduleName(r.name)}</b> },
                { key: "v", head: "Version", render: (r) => r.version },
                { key: "s", head: "Status", render: (r) => <StatusBadge status={r.stale ? "stale" : r.status} /> },
                {
                  key: "d",
                  head: "Depends on",
                  render: (r) => (r.depends_on || []).map((d: string) => moduleName(d)).join(", ") || "—",
                },
                { key: "h", head: "Last heartbeat", render: (r) => fmtRel(r.last_heartbeat) },
                {
                  key: "c",
                  head: "Capabilities",
                  render: (r) => <span className="muted small">{(r.capabilities || []).length} capabilities</span>,
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {!!missing.length && (
        <Card
          title="Optional software not installed"
          sub="These are not errors. The platform uses simpler built-in methods until they are added."
        >
          <div className="grid g3">
            {missing.map(([k, v]) => (
              <div key={k} className="cite-card">
                <b>{moduleName(k)}</b>
                <div className="muted small mt-sm">{v.join(", ")}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card
        title="Start-up order"
        sub="The sequence in which areas are brought up, so that each finds what it depends on"
      >
        <AsyncView state={deps}>
          {(d) => (
            <div className="row wrap gap-sm">
              {(d.start_order || []).map((s: string, i: number) => (
                <span key={s} className="node-pill">
                  <span className="step-no" style={{ width: 20, height: 20 }}>
                    {i + 1}
                  </span>
                  {moduleName(s)}
                </span>
              ))}
            </div>
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───────── Jobs & schedule ───────── */
function Jobs() {
  const jobs = useAsync(() => api.get("/admin/jobs"), []);
  const sch = useAsync(() => api.get<any[]>("/admin/scheduler"), []);
  const toast = useToast();
  const { can } = useSession();
  useInterval(() => jobs.reload(), 10000);
  const toggle = useAction(
    async (name: string, enabled: boolean) => {
      await api.put(`/admin/scheduler/${encodeURIComponent(name)}`, { enabled });
      toast.ok(enabled ? "Task switched on" : "Task paused");
      sch.reload();
    },
    { onError: toast.fail },
  );
  const j = jobs.data;
  return (
    <div className="col gap-lg">
      <AsyncView state={jobs}>
        {() => (
          <div className="grid g4">
            <Stat
              label="Workers running"
              value={j?.workers_alive ?? 0}
              kind={j?.workers_alive ? "ok" : "bad"}
              detail={j?.backend === "database" ? "Durable queue" : j?.backend}
            />
            <Stat label="Jobs completed" value={fmtNum(j?.processed, 0)} />
            <Stat label="Jobs failed" value={fmtNum(j?.failed, 0)} kind={j?.failed ? "warn" : "ok"} />
            <Stat
              label="Queues"
              value={Object.keys(j?.queues || {}).length}
              detail={Object.entries<any>(j?.queues || {})
                .map(
                  ([q, s]) =>
                    `${titleCase(q)}: ${Object.entries(s)
                      .map(([k, n]) => `${n} ${k}`)
                      .join(", ")}`,
                )
                .join(" · ")}
            />
          </div>
        )}
      </AsyncView>
      <Card title="Scheduled tasks" sub="Recurring housekeeping. Pause a task if it should not run for now.">
        <AsyncView state={sch}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              cols={[
                { key: "n", head: "Task", render: (r) => <b>{titleCase(String(r.name).replace(/[._]/g, " "))}</b> },
                { key: "i", head: "Runs every", render: (r) => fmtDuration(r.interval_s) },
                {
                  key: "l",
                  head: "Last run",
                  render: (r) =>
                    r.last_run ? (
                      <>
                        {fmtRel(r.last_run)} <StatusBadge status={r.last_status} />
                      </>
                    ) : (
                      <span className="muted">Not yet</span>
                    ),
                },
                {
                  key: "x",
                  head: "Next run",
                  render: (r) => (r.enabled ? fmtRel(r.next_run) : <span className="muted">Paused</span>),
                },
                {
                  key: "e",
                  head: "Active",
                  render: (r) => (
                    <Switch
                      checked={!!r.enabled}
                      disabled={!can("platform.admin")}
                      onChange={(v) => toggle.run(r.name, v)}
                    />
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───────── Configuration ───────── */
function Config() {
  const cfg = useAsync(() => api.get<Record<string, any>>("/admin/config"), []);
  const [edit, setEdit] = useState<{ key: string; value: any; isNew?: boolean } | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const entries = Object.entries(cfg.data || {})
    .filter(([k]) => k.toLowerCase().includes(q.toLowerCase()))
    .sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <Card
        title="Settings"
        sub="Operational settings for the whole college. Every change is versioned and can be rolled back."
        actions={
          <Button size="sm" variant="primary" onClick={() => setEdit({ key: "", value: "", isNew: true })}>
            Add a setting
          </Button>
        }
      >
        <div className="row mb">
          <TextInput
            placeholder="Find a setting"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 320 }}
          />
        </div>
        <AsyncView state={cfg}>
          {() =>
            entries.length === 0 ? (
              <Empty title="No settings have been changed yet">
                The platform is using its built-in defaults. Add a setting to override one.
              </Empty>
            ) : (
              <Table
                rows={entries}
                rowKey={([k]) => k}
                cols={[
                  { key: "k", head: "Setting", render: ([k]) => <span className="mono">{k}</span> },
                  {
                    key: "v",
                    head: "Value",
                    render: ([, v]) => (
                      <span className="mono">{typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
                    ),
                  },
                  {
                    key: "a",
                    head: "",
                    render: ([k, v]) => (
                      <div className="row gap-sm">
                        <Button size="xs" onClick={() => setEdit({ key: k, value: v })}>
                          Change
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setHist(k)}>
                          History
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            )
          }
        </AsyncView>
      </Card>
      {edit && (
        <ConfigEdit
          init={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            cfg.reload();
          }}
        />
      )}
      {hist && <ConfigHistory k={hist} onClose={() => setHist(null)} onChanged={() => cfg.reload()} />}
    </>
  );
}
function parseValue(s: string): any {
  const t = s.trim();
  if (t === "") return "";
  try {
    return JSON.parse(t);
  } catch {
    return s;
  }
}
function ConfigEdit({
  init,
  onClose,
  onSaved,
}: {
  init: { key: string; value: any; isNew?: boolean };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [key, setKey] = useState(init.key);
  const [val, setVal] = useState(typeof init.value === "string" ? init.value : JSON.stringify(init.value));
  const [reason, setReason] = useState("");
  const toast = useToast();
  const save = useAction(
    async () => {
      await api.put(`/admin/config/${encodeURIComponent(key.trim())}`, {
        value: parseValue(val),
        reason: reason || undefined,
      });
      toast.ok("Setting saved");
      onSaved();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={init.isNew ? "Add a setting" : "Change setting"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={!key.trim()} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput
          label="Setting name"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          disabled={!init.isNew}
          placeholder="for example retrieval.top_k"
        />
        <TextArea
          label="Value"
          hint="Numbers, true/false, text, or a list or object written as JSON."
          value={val}
          onChange={(e) => setVal(e.target.value)}
          mono
        />
        <TextInput
          label="Reason for the change"
          hint="Kept with the version history."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Alert kind="info">Passwords, tokens and API keys are not settings. Add provider keys under Models.</Alert>
      </div>
    </Modal>
  );
}
function ConfigHistory({ k, onClose, onChanged }: { k: string; onClose: () => void; onChanged: () => void }) {
  const h = useAsync(() => api.get<any[]>(`/admin/config/${encodeURIComponent(k)}/history`), [k]);
  const toast = useToast();
  const confirm = useConfirm();
  const rb = useAction(
    async (v: number) => {
      if (
        !(await confirm({
          title: `Restore version ${v}?`,
          body: "A new version is created holding the old value.",
          confirm: "Restore",
        }))
      )
        return;
      await api.post(`/admin/config/${encodeURIComponent(k)}/rollback`, { version: v });
      toast.ok("Previous value restored");
      h.reload();
      onChanged();
    },
    { onError: toast.fail },
  );
  return (
    <Modal title="Version history" sub={<span className="mono">{k}</span>} onClose={onClose} size="wide">
      <AsyncView state={h}>
        {(rows) => (
          <Table
            compact
            rows={rows}
            cols={[
              { key: "v", head: "Version", num: true, render: (r) => `v${r.version}` },
              {
                key: "val",
                head: "Value",
                render: (r) => (
                  <span className="mono">
                    {typeof r.value === "object" ? JSON.stringify(r.value) : String(r.value)}
                  </span>
                ),
              },
              { key: "by", head: "Changed by", render: (r) => r.actor || r.changed_by || "—" },
              { key: "at", head: "When", render: (r) => fmtDateTime(r.created_at) },
              { key: "why", head: "Reason", render: (r) => r.reason || "—" },
              {
                key: "a",
                head: "",
                render: (r, i) =>
                  i > 0 ? (
                    <Button size="xs" onClick={() => rb.run(r.version)}>
                      Restore
                    </Button>
                  ) : (
                    <Badge kind="ok">Current</Badge>
                  ),
              },
            ]}
          />
        )}
      </AsyncView>
    </Modal>
  );
}

/* ───────── Features ───────── */
function Features() {
  const f = useAsync(() => api.get<Record<string, boolean>>("/features"), []);
  const session = useSession();
  const toast = useToast();
  const set = useAction(
    async (name: string, enabled: boolean) => {
      await api.put(`/admin/features/${encodeURIComponent(name)}`, { enabled });
      toast.ok(`${flagLabel(name)} ${enabled ? "switched on" : "switched off"}`);
      await f.reload();
      session.refresh();
    },
    { onError: toast.fail },
  );
  const [q, setQ] = useState("");
  const groups: Record<string, [string, boolean][]> = {};
  Object.entries(f.data || {})
    .filter(([k]) => flagLabel(k).toLowerCase().includes(q.toLowerCase()))
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([k, v]) => {
      (groups[moduleOfFlag(k)] ||= []).push([k, v]);
    });
  return (
    <div className="col gap-lg">
      <div className="row">
        <TextInput
          placeholder="Find a capability"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <span className="muted small">
          Switching a capability off hides it for everyone in the college straight away.
        </span>
      </div>
      <AsyncView state={f}>
        {() => (
          <div className="grid g2">
            {Object.entries(groups).map(([g, items]) => (
              <Card key={g} title={g} sub={`${items.filter(([, v]) => v).length} of ${items.length} on`}>
                <div className="col gap-sm">
                  {items.map(([k, v]) => (
                    <div key={k} className="row between">
                      <span>{flagLabel(k).replace(/^[^·]+· /, "")}</span>
                      <Switch checked={v} onChange={(x) => set.run(k, x)} />
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </AsyncView>
    </div>
  );
}

/* ───────── Audit ───────── */
function Audit() {
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [limit, setLimit] = useState(100);
  const log = useAsync(
    () => api.get<any[]>("/admin/audit", { actor: actor || undefined, action: action || undefined, limit }),
    [actor, action, limit],
  );
  const [verify, setVerify] = useState<any>(null);
  const v = useAction(async () => setVerify(await api.get("/admin/audit/verify")), {
    onError: (m) => setVerify({ error: m }),
  });
  const [open, setOpen] = useState<any>(null);
  return (
    <Card
      title="Audit trail"
      sub="A tamper-evident record of sensitive actions. Each entry is chained to the one before it."
      actions={
        <Button size="sm" loading={v.busy} onClick={() => v.run()}>
          Verify integrity
        </Button>
      }
    >
      {verify &&
        (verify.error ? (
          <Alert kind="bad">{verify.error}</Alert>
        ) : verify.ok ? (
          <Alert kind="ok" title="The trail is intact">
            {verify.checked} entries were checked and none has been altered.
          </Alert>
        ) : (
          <Alert kind="bad" title="The trail has been altered">
            The chain breaks at entry {verify.broken_at ?? verify.first_bad ?? "unknown"}. Escalate to the security
            team.
          </Alert>
        ))}
      <div className="row mt mb wrap">
        <TextInput
          placeholder="Filter by action, e.g. config.set"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          style={{ maxWidth: 260 }}
        />
        <TextInput
          placeholder="Filter by user id"
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          style={{ maxWidth: 220 }}
        />
        <Select
          value={String(limit)}
          onChange={(x) => setLimit(Number(x))}
          options={[
            { value: "50", label: "Latest 50" },
            { value: "100", label: "Latest 100" },
            { value: "500", label: "Latest 500" },
          ]}
        />
      </div>
      <AsyncView state={log}>
        {(rows) => (
          <Table
            compact
            rows={rows}
            rowKey={(r) => String(r.id)}
            onRow={setOpen}
            cols={[
              { key: "t", head: "When", render: (r) => fmtDateTime(r.created_at) },
              { key: "a", head: "Action", render: (r) => <span className="mono">{r.action}</span> },
              { key: "u", head: "By", render: (r) => <span className="mono small">{r.actor}</span> },
              { key: "g", head: "Subject", render: (r) => <span className="mono small">{r.target || "—"}</span> },
              { key: "o", head: "Outcome", render: (r) => <StatusBadge status={r.outcome} /> },
            ]}
          />
        )}
      </AsyncView>
      {open && (
        <Modal title="Audit entry" onClose={() => setOpen(null)}>
          <KV
            items={[
              ["Action", open.action],
              ["When", fmtDateTime(open.created_at)],
              ["By", open.actor],
              ["Subject", open.target],
              ["Outcome", open.outcome],
              ["Entry fingerprint", <span className="hash">{open.hash}</span>],
              ["Previous entry", <span className="hash">{open.prev_hash}</span>],
            ]}
          />
          <Details summary="Recorded detail">
            <pre className="code">{pretty(open.detail)}</pre>
          </Details>
        </Modal>
      )}
    </Card>
  );
}

/* ───────── Activity: events and exceptions ───────── */
function Activity() {
  const [topic, setTopic] = useState("");
  const ev = useAsync(() => api.get<any[]>("/admin/events", { topic: topic || undefined, limit: 60 }), [topic]);
  const ex = useAsync(() => api.get<any[]>("/admin/exceptions", { limit: 100 }), []);
  const toast = useToast();
  const { can } = useSession();
  const setStatus = useAction(
    async (fp: string, status: string) => {
      await api.patch(`/admin/exceptions/${fp}`, { status });
      toast.ok("Marked " + status);
      ex.reload();
    },
    { onError: toast.fail },
  );
  const [open, setOpen] = useState<any>(null);
  return (
    <div className="col gap-lg">
      <Card
        title="Problems recorded"
        sub="Unexpected errors are grouped so repeated failures show up as one line with a count"
      >
        <AsyncView state={ex}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r) => r.fingerprint}
              cols={[
                {
                  key: "t",
                  head: "Problem",
                  render: (r) => (
                    <button className="linklike" onClick={() => setOpen(r)}>
                      <b>{r.type}</b>
                      <div className="muted small">{r.message}</div>
                    </button>
                  ),
                },
                {
                  key: "w",
                  head: "Where",
                  render: (r) => (
                    <span className="mono small">
                      {r.context?.method} {r.context?.path}
                    </span>
                  ),
                },
                { key: "c", head: "Times", num: true, render: (r) => r.count },
                { key: "l", head: "Last seen", render: (r) => fmtRel(r.last_seen) },
                { key: "s", head: "Status", render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: "a",
                  head: "",
                  render: (r) =>
                    can("platform.admin") && (
                      <Select
                        size="sm"
                        value={r.status}
                        onChange={(v) => setStatus.run(r.fingerprint, v)}
                        options={["open", "acknowledged", "resolved", "ignored"].map((s) => ({
                          value: s,
                          label: titleCase(s),
                        }))}
                      />
                    ),
                },
              ]}
              empty="No problems recorded. That is what we like to see."
            />
          )}
        </AsyncView>
      </Card>
      <Card title="Platform events" sub="What the platform has been doing behind the scenes">
        <div className="row mb">
          <TextInput
            placeholder="Filter by topic, e.g. lifecycle"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            style={{ maxWidth: 280 }}
          />
        </div>
        <AsyncView state={ev}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r) => String(r.id)}
              cols={[
                { key: "t", head: "When", render: (r) => fmtDateTime(r.created_at) },
                { key: "p", head: "Topic", render: (r) => <span className="mono">{r.topic}</span> },
                {
                  key: "d",
                  head: "Detail",
                  render: (r) => <span className="mono small">{JSON.stringify(r.payload)}</span>,
                },
                { key: "s", head: "Handled", render: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {open && (
        <Modal title={open.type} sub={open.message} onClose={() => setOpen(null)} size="wide">
          <KV
            items={[
              ["First seen", fmtDateTime(open.first_seen)],
              ["Last seen", fmtDateTime(open.last_seen)],
              ["Occurrences", open.count],
              ["Request", `${open.context?.method} ${open.context?.path}`],
            ]}
          />
          <Details summary="Technical trace for engineers">
            <pre className="code">{open.stack}</pre>
          </Details>
        </Modal>
      )}
    </div>
  );
}

/* ───────── Usage ───────── */
const METRIC: Record<string, string> = {
  "tokens.in": "Words read by the models",
  "tokens.out": "Words written by the models",
  "model.calls": "Model requests",
  "api.requests": "Requests to the platform",
};
function Usage() {
  const [days, setDays] = usePersisted("usage.days", "7");
  const u = useAsync(
    () => api.get("/admin/usage", { since: Math.floor(Date.now() / 1000) - Number(days) * 86400 }),
    [days],
  );
  return (
    <div className="col gap-lg">
      <div className="row between">
        <span className="muted">How much the college has used Spandrel</span>
        <Select
          value={days}
          onChange={setDays}
          options={[
            { value: "1", label: "Last 24 hours" },
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
            { value: "90", label: "Last 90 days" },
          ]}
        />
      </div>
      <AsyncView state={u}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Model requests" value={fmtNum(d.tokens?.calls, 0)} />
              <Stat label="Tokens read" value={fmtNum(d.tokens?.tokens_in, 0)} detail="Prompts sent to models" />
              <Stat label="Tokens written" value={fmtNum(d.tokens?.tokens_out, 0)} detail="Replies produced" />
              <Stat label="Total tokens" value={fmtNum(d.tokens?.total, 0)} />
            </div>
            <Card title="Everything measured" sub="Counted by the metering service">
              {(d.summary || []).length ? (
                <BarChart
                  horizontal
                  labels={d.summary.map((s: any) => METRIC[s.k] || titleCase(String(s.k).replace(/[._]/g, " ")))}
                  values={d.summary.map((s: any) => s.total)}
                  height={Math.max(160, d.summary.length * 34)}
                  format={(n) => fmtNum(n, 0)}
                />
              ) : (
                <Empty title="Nothing recorded in this period" />
              )}
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}

/* ───────── Maintenance ───────── */
function Maintenance() {
  const m = useAsync(() => api.get("/admin/maintenance"), []);
  const session = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [message, setMessage] = useState("Spandrel is being updated. Please try again shortly.");
  const [ends, setEnds] = useState("");
  const on = useAction(
    async () => {
      await api.put("/admin/maintenance", { message, ends_at: ends ? toUnix(ends) : undefined });
      toast.warn("Maintenance mode is on");
      await m.reload();
      session.refresh();
    },
    { onError: toast.fail },
  );
  const off = useAction(
    async () => {
      await api.del("/admin/maintenance");
      toast.ok("Maintenance mode is off");
      await m.reload();
      session.refresh();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Maintenance mode" sub="Pause the workspace for everyone except administrators while you make changes">
      <AsyncView state={m}>
        {(d) =>
          d.active ? (
            <div className="col gap">
              <Alert kind="warn" title="Maintenance mode is on">
                {d.message || "Users see a notice and can only read."}
                {d.ends_at ? ` Planned to end ${fmtDateTime(d.ends_at)}.` : ""}
              </Alert>
              <div>
                <Button variant="primary" loading={off.busy} onClick={() => off.run()}>
                  Open the workspace again
                </Button>
              </div>
            </div>
          ) : (
            <div className="col gap" style={{ maxWidth: 560 }}>
              <TextArea label="Message shown to people" value={message} onChange={(e) => setMessage(e.target.value)} />
              <TextInput
                label="Expected to finish (optional)"
                type="datetime-local"
                value={ends}
                onChange={(e) => setEnds(e.target.value)}
              />
              <div>
                <Button
                  variant="danger"
                  loading={on.busy}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: "Switch on maintenance mode?",
                        body: "People will be told the workspace is paused. Administrators can keep working.",
                        confirm: "Switch on",
                      })
                    )
                      on.run();
                  }}
                >
                  Switch on maintenance mode
                </Button>
              </div>
            </div>
          )
        }
      </AsyncView>
    </Card>
  );
}

/* ───────── Diagnostics ───────── */
function Diagnostics() {
  const d = useAsync(() => api.get("/admin/diagnostics"), []);
  const routes = useAsync(() => api.get<any>("/admin/routes"), []);
  return (
    <AsyncView state={d}>
      {(x) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Running for" value={fmtDuration(x.system?.uptime_s)} />
            <Stat label="Memory in use" value={`${fmtNum(x.system?.max_rss_mb, 0)} MB`} />
            <Stat
              label="Database"
              value={<StatusBadge status={x.database?.ok ? "healthy" : "failed"} />}
              detail={`${x.database?.dialect} · ${fmtNum(x.database?.ping_ms, 1)} ms`}
            />
            <Stat
              label="Pending database upgrades"
              value={x.database?.migrations_pending ?? 0}
              kind={x.database?.migrations_pending ? "warn" : "ok"}
            />
          </div>
          <div className="grid g2">
            <Card title="Server">
              <KV
                items={[
                  ["Python", x.system?.python],
                  ["Operating system", x.system?.platform],
                  ["Processors", x.system?.cpu_count],
                  ["Active threads", x.system?.threads],
                  ["Load average", (x.system?.load_avg || []).map((n: number) => fmtNum(n, 2)).join(" · ")],
                  ["Database tables", x.database?.tables],
                ]}
              />
            </Card>
            <Card title="Storage">
              <div className="col gap">
                {Object.entries<any>(x.disk || {}).map(([k, v]) => (
                  <div key={k}>
                    <div className="row between">
                      <b>{titleCase(k)}</b>
                      <span className="muted small">{fmtNum(v.free_gb, 1)} GB free</span>
                    </div>
                    <Progress value={v.used_pct} kind={v.used_pct > 90 ? "bad" : v.used_pct > 75 ? "warn" : "ok"} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
          <Details summary="Everything the diagnostics collected">
            <pre className="code">{pretty(x)}</pre>
          </Details>
          <Card title="Programming interface" sub="Every operation the platform exposes, for integrators">
            <AsyncView state={routes}>
              {(r) => {
                const list: any[] = Array.isArray(r) ? r : r?.routes || [];
                return (
                  <>
                    <div className="muted small mb">{list.length} operations</div>
                    <Details summary="Show the full list">
                      <div className="mono small" style={{ columnCount: 2 }}>
                        {list.map((x, i) => (
                          <div key={i}>{typeof x === "string" ? x : `${x.method} ${x.path}`}</div>
                        ))}
                      </div>
                    </Details>
                  </>
                );
              }}
            </AsyncView>
          </Card>
        </div>
      )}
    </AsyncView>
  );
}

export default function Platform() {
  useTitle("Platform");
  const { can } = useSession();
  const [tab, setTab] = usePersisted("platform.tab", "overview");
  const tabs = [
    { id: "overview", label: "Status" },
    { id: "jobs", label: "Jobs & schedule" },
    { id: "features", label: "Capabilities", hidden: !can("platform.admin") },
    { id: "config", label: "Settings", hidden: !can("platform.admin") },
    { id: "audit", label: "Audit trail", hidden: !can("audit.read") },
    { id: "activity", label: "Problems & events" },
    { id: "usage", label: "Usage" },
    { id: "maintenance", label: "Maintenance" },
    { id: "diag", label: "Diagnostics", hidden: !can("platform.admin") },
  ].filter((t) => !t.hidden);
  const cur = tabs.find((t) => t.id === tab) ? tab : "overview";
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Platform"
        lead="The health, schedule, settings and safeguards of the whole Spandrel workspace."
      />
      <Tabs tabs={tabs} value={cur} onChange={setTab} />
      <div className="mt">
        {cur === "overview" && <Overview />}
        {cur === "jobs" && <Jobs />}
        {cur === "features" && <Features />}
        {cur === "config" && <Config />}
        {cur === "audit" && <Audit />}
        {cur === "activity" && <Activity />}
        {cur === "usage" && <Usage />}
        {cur === "maintenance" && <Maintenance />}
        {cur === "diag" && <Diagnostics />}
      </div>
    </div>
  );
}
