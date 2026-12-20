import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useInterval, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, pretty, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Modal,
  PageHead,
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
import { Verdict } from "../control/common";

const KINDS = ["portal", "lms", "library", "support", "notify"];
const SYNC_LABEL: Record<string, string> = { users: "People and accounts", roles: "Roles" };

/* ═════════════ Connectors and health ═════════════ */
function ConnectorForm({ initial, onClose, onDone }: { initial?: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: initial?.name || "", kind: initial?.kind || "portal", base_url: initial?.base_url || "https://", auth_type: initial?.auth_type || "bearer", secret: "", enabled: initial?.enabled ?? true });
  const toast = useToast();
  const save = useAction(
    async () => {
      await api.put(`/intg/connectors/${f.name}`, { kind: f.kind, base_url: f.base_url.trim(), auth_type: f.auth_type, secret: f.secret || undefined, enabled: f.enabled, endpoints: initial?.endpoints, options: initial?.options });
      toast.ok("Connection saved");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={initial ? `Edit ${initial.name}` : "Add a connection"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.busy} disabled={!f.name.trim() || !f.base_url.startsWith("http")} onClick={() => save.run()}>Save</Button>
        </>
      }
    >
      <div className="col gap">
        <div className="grid g2">
          <TextInput label="Name" disabled={!!initial} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value.trim().toLowerCase() })} />
          <Select label="What it connects to" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
        </div>
        <TextInput label="Address" hint="Must be reachable from the Spandrel server. Local addresses are refused." value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} />
        <Select label="How Spandrel signs in" value={f.auth_type} onChange={(v) => setF({ ...f, auth_type: v })} options={["bearer", "basic", "api_key", "hmac", "none"]} />
        <TextInput label="Secret" type="password" autoComplete="new-password" hint={initial?.has_secret ? "One is stored. Leave empty to keep it. It is never shown again." : "Stored encrypted. Never shown again."} value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} />
        <Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Switched on" />
      </div>
    </Modal>
  );
}

function Health() {
  const h = useAsync(() => api.get("/intg/health"), []);
  const list = useAsync(() => api.get("/intg/connectors"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<any | null | false>(false);
  const [hist, setHist] = useState<string | null>(null);
  const reload = () => {
    h.reload();
    list.reload();
  };
  const check = useAction(
    async () => {
      const r = await api.post("/intg/health/check");
      toast.ok(`Checked ${r.checked} connection(s)`);
      reload();
    },
    { onError: toast.fail },
  );
  const test = useAction(
    async (n: string) => {
      const r = await api.post(`/intg/connectors/${n}/test`);
      r.ok ? toast.ok(`${n} answered in ${Math.round(r.latency_ms)} ms`) : toast.fail(`${n}: ${r.error}`);
      reload();
    },
    { onError: toast.fail },
  );
  const remove = useAction(
    async (n: string) => {
      const ok = await confirm({ title: `Remove ${n}`, body: "Syncs and notifications that depend on it stop until another connection of the same kind is added.", confirm: "Remove", danger: true });
      if (!ok) return;
      await api.del(`/intg/connectors/${n}`);
      reload();
    },
    { onError: toast.fail },
  );
  const hist2 = useAsync(() => api.get(`/intg/health/${hist}/history`, { hours: 48 }), [hist], !!hist);
  const stateOf = (n: string) => (h.data?.connectors || []).find((c: any) => c.name === n);
  return (
    <div className="col gap-lg">
      <AsyncView state={h}>
        {(d) => (
          <>
            {d.degraded?.degraded && (
              <Alert kind="warn" title="Some connections are struggling">
                {d.degraded.connectors.map((c: any) => (
                  <div key={c.connector} className="small mt-sm"><b>{c.connector}</b>: {c.reasons.join(", ")}. {c.fallback}</div>
                ))}
              </Alert>
            )}
            <div className="grid g4">
              <Stat label="Overall" value={<Verdict value={d.overall} />} />
              <Stat label="Target uptime" value={`${d.slo?.uptime_pct}%`} />
              <Stat label="Target speed (95%)" value={`${fmtNum(d.slo?.p95_ms, 0)} ms`} />
              <Stat label="Connections" value={fmtNum(d.connectors.length, 0)} />
            </div>
          </>
        )}
      </AsyncView>
      <Card
        title="Connections"
        sub="The college portal, learning system, library, helpdesk and notification service"
        actions={
          <div className="row gap-sm">
            <Button size="sm" loading={check.busy} onClick={() => check.run()}>Check all now</Button>
            {can("intg.admin") && <Button size="sm" variant="primary" onClick={() => setEdit(null)}>Add</Button>}
          </div>
        }
      >
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.connectors}
              rowKey={(r: any) => r.name}
              empty="No connections yet. Spandrel works on its own, but needs the portal connection for people and timetable data."
              cols={[
                { key: "n", head: "Name", render: (r: any) => <div><b>{r.name}</b><div className="muted small">{titleCase(r.kind)} · {r.base_url}</div></div> },
                { key: "s", head: "State", render: (r: any) => (r.enabled ? <Verdict value={stateOf(r.name)?.state || r.status} /> : <Badge>Switched off</Badge>) },
                { key: "u", head: "Uptime, 24 h", num: true, render: (r: any) => { const u = stateOf(r.name)?.last24h?.uptime_pct; return u == null ? "—" : `${fmtNum(u, 1)}%`; } },
                { key: "p", head: "Speed (95%)", num: true, render: (r: any) => { const u = stateOf(r.name)?.last24h?.p95_ms; return u == null ? "—" : `${fmtNum(u, 0)} ms`; } },
                { key: "b", head: "Waiting to send", num: true, render: (r: any) => fmtNum(stateOf(r.name)?.outbox_backlog, 0) },
                { key: "c", head: "Circuit", render: (r: any) => (r.circuit === "closed" ? <span className="muted">Normal</span> : <Badge kind="bad" dot>{titleCase(r.circuit)}</Badge>) },
                { key: "e", head: "Last problem", render: (r: any) => <span className="small">{r.last_error || "—"}</span> },
                {
                  key: "a",
                  head: "",
                  render: (r: any) => (
                    <div className="row gap-sm">
                      <Button size="xs" onClick={() => setHist(r.name)}>History</Button>
                      {can("intg.admin") && (
                        <>
                          <Button size="xs" onClick={() => test.run(r.name)}>Test</Button>
                          <Button size="xs" variant="ghost" onClick={() => setEdit(r)}>Edit</Button>
                          <Button size="xs" variant="ghost" onClick={() => remove.run(r.name)}>Remove</Button>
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
      {edit !== false && <ConnectorForm initial={edit || undefined} onClose={() => setEdit(false)} onDone={() => { setEdit(false); reload(); }} />}
      {hist && (
        <Modal title={`${hist}: last 48 hours`} onClose={() => setHist(null)}>
          <AsyncView state={hist2}>
            {(d) => (
              <Table
                compact
                rows={d.history}
                empty="No checks recorded"
                cols={[
                  { key: "t", head: "When", render: (r: any) => fmtDateTime(r.checked_at) },
                  { key: "o", head: "Result", render: (r: any) => (r.ok ? <Badge kind="ok" dot>Answered</Badge> : <Badge kind="bad" dot>Failed</Badge>) },
                  { key: "l", head: "Speed", num: true, render: (r: any) => (r.latency_ms == null ? "—" : `${Math.round(r.latency_ms)} ms`) },
                  { key: "d", head: "Detail", render: (r: any) => <span className="small">{r.detail}</span> },
                ]}
              />
            )}
          </AsyncView>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Syncs ═════════════ */
function Syncs() {
  const st = useAsync(() => api.get("/intg/sync/status"), []);
  const runs = useAsync(() => api.get("/intg/sync/runs"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [result, setResult] = useState<any | null>(null);
  const [full, setFull] = useState(false);
  const reload = () => {
    st.reload();
    runs.reload();
  };
  const run = useAction(
    async (name: string, dry: boolean) => {
      if (!dry) {
        const ok = await confirm({ title: `Apply the ${name} sync`, body: "This changes records in Spandrel. A preview first is recommended. Large changes need a second confirmation.", confirm: "Apply" });
        if (!ok) return;
      }
      let r: any;
      try {
        r = await api.post(`/intg/sync/${name}/run`, { dry_run: dry, full });
      } catch (e: any) {
        if (e?.code === "conflict" && /large|confirm/i.test(e.message || "")) {
          const ok2 = await confirm({ title: "This is a large change", body: e.message, confirm: "Apply anyway", danger: true });
          if (!ok2) return;
          r = await api.post(`/intg/sync/${name}/run`, { dry_run: dry, full, confirm_large: true });
        } else throw e;
      }
      setResult({ name, dry, r });
      toast.ok(dry ? "Preview ready. Nothing was changed." : "Sync finished");
      reload();
    },
    { onError: toast.fail },
  );
  const reset = useAction(
    async (name: string) => {
      const ok = await confirm({ title: `Start ${name} again from the beginning`, body: "The next sync re-reads everything instead of only what changed since last time.", confirm: "Reset", danger: true });
      if (!ok) return;
      await api.post(`/intg/sync/${name}/reset-cursor`);
      reload();
    },
    { onError: toast.fail },
  );
  const lastOf = (n: string) => (st.data?.syncs || []).find((s: any) => s.sync === n);
  return (
    <div className="col gap-lg">
      <Card title="What Spandrel pulls from the portal" sub="Always preview first: it shows what would change without changing anything" actions={can("intg.sync") && <Check checked={full} onChange={setFull}>Read everything again</Check>}>
        <AsyncView state={st}>
          {(d) => (
            <Table
              compact
              rows={d.supported.map((n: string) => ({ n }))}
              rowKey={(r: any) => r.n}
              cols={[
                { key: "n", head: "Data", render: (r: any) => <b>{SYNC_LABEL[r.n] || titleCase(r.n.replace(/_/g, " "))}</b> },
                { key: "l", head: "Last applied", render: (r: any) => { const l = lastOf(r.n)?.last_apply; return l ? <span>{fmtRel(l.finished_at || l.started_at)} <StatusBadge status={l.status} /></span> : <span className="muted">Never</span>; } },
                { key: "s", head: "", render: (r: any) => (lastOf(r.n)?.stale ? <Badge kind="warn" dot>Out of date</Badge> : null) },
                {
                  key: "a",
                  head: "",
                  render: (r: any) =>
                    can("intg.sync") ? (
                      <div className="row gap-sm">
                        <Button size="xs" loading={run.busy} onClick={() => run.run(r.n, true)}>Preview</Button>
                        <Button size="xs" variant="primary" onClick={() => run.run(r.n, false)}>Apply</Button>
                        {can("intg.admin") && <Button size="xs" variant="ghost" onClick={() => reset.run(r.n)}>Reset</Button>}
                      </div>
                    ) : null,
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card title="Recent runs">
        <AsyncView state={runs}>
          {(d) => (
            <Table
              compact
              rows={d.runs}
              rowKey={(r: any) => r.id}
              empty="No syncs have run"
              cols={[
                { key: "t", head: "When", render: (r: any) => fmtRel(r.started_at) },
                { key: "k", head: "Data", render: (r: any) => titleCase(r.sync_kind) },
                { key: "m", head: "Mode", render: (r: any) => (r.mode === "dry" ? "Preview" : "Applied") },
                { key: "s", head: "Result", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "c", head: "Counts", render: (r: any) => <span className="small">{Object.entries(r.counts || {}).map(([k, v]) => `${v} ${k}`).join(", ") || "—"}</span> },
                { key: "e", head: "Problems", render: (r: any) => (r.errors?.length ? <span className="small">{r.errors[0].error}{r.errors.length > 1 ? ` (+${r.errors.length - 1})` : ""}</span> : <span className="muted">None</span>) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {result && (
        <Modal title={`${result.dry ? "Preview" : "Result"}: ${titleCase(result.name)}`} onClose={() => setResult(null)}>
          <pre className="small" style={{ whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto" }}>{pretty(result.r)}</pre>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Delivery: outbox, notifications, webhooks ═════════════ */
function Delivery() {
  const ob = useAsync(() => api.get("/intg/outbox"), []);
  const stats = useAsync(() => api.get("/intg/outbox/stats"), []);
  const nst = useAsync(() => api.get("/intg/notifications/stats"), []);
  const wh = useAsync(() => api.get("/intg/webhooks", { limit: 25 }), []);
  const whs = useAsync(() => api.get("/intg/webhooks/stats"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [live, setLive] = useState(false);
  const [bulk, setBulk] = useState(false);
  const reload = () => {
    ob.reload();
    stats.reload();
  };
  useInterval(reload, live ? 10000 : null);
  const act = useAction(
    async (kind: "retry" | "discard" | "process" | "retry-dead" | "recover", o?: any) => {
      if (kind === "discard") {
        const why = await confirm({ title: "Discard this message", body: "It will not be sent. The reason is kept.", input: { label: "Reason", required: true }, confirm: "Discard", danger: true });
        if (why === false) return;
        await api.post(`/intg/outbox/${o.id}/discard`, { reason: String(why) });
      } else if (kind === "retry") await api.post(`/intg/outbox/${o.id}/retry`);
      else if (kind === "process") await api.post("/intg/outbox/process");
      else if (kind === "retry-dead") {
        const ok = await confirm({ title: "Retry every failed message", body: "Messages that ran out of attempts are queued again.", confirm: "Retry all" });
        if (!ok) return;
        await api.post("/intg/outbox/retry-dead", {});
      } else await api.post("/intg/outbox/recover");
      toast.ok("Done");
      reload();
    },
    { onError: toast.fail },
  );
  const replay = useAction(
    async (id: string) => {
      await api.post(`/intg/webhooks/${id}/replay`);
      toast.ok("Replayed");
      wh.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Waiting to send" value={fmtNum(Object.values(s.by_connector || {}).reduce((a: number, b: any) => a + (Number(b.pending) || 0), 0), 0)} />
            <Stat label="Oldest waiting" value={s.oldest_pending_age_s ? `${Math.round(s.oldest_pending_age_s / 60)} min` : "—"} />
            <Stat label="Failed for good" value={fmtNum(s.dead, 0)} kind={s.dead ? "bad" : "ok"} />
            <Stat label="Notifications, 30 days" value={fmtNum((nst.data?.by_channel_status || []).reduce((a: number, b: any) => a + (b.n || b.count || 0), 0), 0)} />
          </div>
        )}
      </AsyncView>
      <Card
        title="Messages waiting to go out"
        sub="If a system is down, messages wait here and are sent when it is back"
        actions={
          <div className="row gap-sm">
            <Check checked={live} onChange={setLive}>Follow live</Check>
            {can("intg.sync") && <Button size="xs" onClick={() => act.run("process")}>Send now</Button>}
            {can("intg.admin") && <Button size="xs" onClick={() => act.run("retry-dead")}>Retry failed</Button>}
            {can("intg.sync") && <Button size="xs" variant="primary" onClick={() => setBulk(true)}>Send a notice</Button>}
          </div>
        }
      >
        <AsyncView state={ob}>
          {(d) => (
            <Table
              compact
              rows={d.items}
              rowKey={(r: any) => r.id}
              empty="Nothing is waiting"
              cols={[
                { key: "c", head: "To", render: (r: any) => <div><b>{r.connector}</b><div className="muted small">{titleCase(r.kind)}</div></div> },
                { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "a", head: "Tries", num: true, render: (r: any) => `${r.attempts}/${r.max_attempts}` },
                { key: "n", head: "Next try", render: (r: any) => (r.next_attempt_at ? fmtRel(r.next_attempt_at) : "—") },
                { key: "e", head: "Last problem", render: (r: any) => <span className="small">{r.last_error || "—"}</span> },
                { key: "x", head: "", render: (r: any) => (can("intg.admin") && r.status !== "sent" ? <div className="row gap-sm"><Button size="xs" onClick={() => act.run("retry", r)}>Retry</Button><Button size="xs" variant="ghost" onClick={() => act.run("discard", r)}>Discard</Button></div> : null) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card title="Messages received from other systems" sub="Webhooks from the portal and other services">
        <AsyncView state={whs}>
          {(s) => (
            s.unhandled_types?.length ? <Alert kind="warn" title="Some events have no handler">{s.unhandled_types.join(", ")}</Alert> : null
          )}
        </AsyncView>
        <AsyncView state={wh}>
          {(d) => (
            <Table
              compact
              rows={d.webhooks}
              rowKey={(r: any) => r.id}
              empty="Nothing received yet"
              cols={[
                { key: "t", head: "Received", render: (r: any) => fmtRel(r.received_at) },
                { key: "s", head: "From", render: (r: any) => r.source },
                { key: "e", head: "Event", render: (r: any) => r.event_type },
                { key: "g", head: "Signature", render: (r: any) => (r.signature_ok ? <Badge kind="ok" dot>Valid</Badge> : <Badge kind="bad" dot>Not valid</Badge>) },
                { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "x", head: "", render: (r: any) => (can("intg.admin") && r.signature_ok && r.status !== "processed" ? <Button size="xs" onClick={() => replay.run(r.id)}>Replay</Button> : null) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {bulk && <SendNotice onClose={() => setBulk(false)} templates={nst.data?.templates || []} />}
    </div>
  );
}

function SendNotice({ onClose, templates }: { onClose: () => void; templates: string[] }) {
  const [f, setF] = useState({ template: templates[0] || "announcement", title: "", summary: "", roles: "student" });
  const toast = useToast();
  const confirm = useConfirm();
  const send = useAction(
    async () => {
      const ok = await confirm({ title: "Send this to everyone in the group?", body: `Role: ${f.roles}. It cannot be recalled once sent.`, confirm: "Send" });
      if (!ok) return;
      const r = await api.post("/intg/notifications/bulk", { template: f.template, roles: [f.roles], data: { title: f.title, summary: f.summary } });
      toast.ok(`Queued for ${fmtNum(r.queued ?? r.sent ?? r.count ?? 0, 0)} people`);
      onClose();
    },
    { onError: toast.fail },
  );
  return (
    <Modal title="Send a notice" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={send.busy} disabled={!f.title.trim() || !f.summary.trim()} onClick={() => send.run()}>Send</Button></>}>
      <div className="col gap">
        <div className="grid g2">
          <Select label="Kind" value={f.template} onChange={(v) => setF({ ...f, template: v })} options={templates.length ? templates : ["announcement"]} />
          <Select label="To" value={f.roles} onChange={(v) => setF({ ...f, roles: v })} options={["student", "trainer", "staff", "registrar"]} />
        </div>
        <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <TextArea label="Message" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />
      </div>
    </Modal>
  );
}

/* ═════════════ Audit ═════════════ */
function AuditTab() {
  const a = useAsync(() => api.get("/intg/audit", { limit: 100 }), []);
  const v = useAsync(() => api.get("/intg/audit/verify"), []);
  return (
    <div className="col gap-lg">
      <AsyncView state={v}>{(d) => (d.ok ? <Alert kind="ok">The record of what crossed the boundary is intact ({fmtNum(d.checked, 0)} entries checked).</Alert> : <Alert kind="bad" title="Tamper check failed">Entries were changed or removed. Do not delete anything and tell the platform administrator.</Alert>)}</AsyncView>
      <Card title="Everything sent to or received from other systems">
        <AsyncView state={a}>
          {(d) => (
            <Table
              compact
              rows={d.entries}
              rowKey={(r: any) => String(r.id)}
              cols={[
                { key: "t", head: "When", render: (r: any) => fmtRel(r.created_at) },
                { key: "s", head: "System", render: (r: any) => r.system },
                { key: "o", head: "What", render: (r: any) => <span className="small">{r.operation}</span> },
                { key: "k", head: "Result", render: (r: any) => (r.ok ? <Badge kind="ok" dot>OK</Badge> : <Badge kind="bad" dot>Failed</Badge>) },
                { key: "m", head: "Summary", render: (r: any) => <span className="small">{r.summary}</span> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

export default function Connections() {
  useTitle("Connections");
  const [tab, setTab] = useState("health");
  return (
    <div className="page">
      <PageHead eyebrow="Integration" title="Connections" lead="How Spandrel talks to the college portal and other systems, and what to do when one of them is down." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "health", label: "Connections and health" }, { id: "sync", label: "Data syncs" }, { id: "delivery", label: "Sending and receiving" }, { id: "audit", label: "Record" }]} />
      <div className="mt">
        {tab === "health" && <Health />}
        {tab === "sync" && <Syncs />}
        {tab === "delivery" && <Delivery />}
        {tab === "audit" && <AuditTab />}
      </div>
    </div>
  );
}
