import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useInterval, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDateTime, fmtNum, fmtRel, saveBlob, titleCase, toUnix } from "../../lib/format";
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
  Modal,
  NumberInput,
  PageHead,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Findings, num, pct, Verdict } from "./common";

/* ═════════════ Logs ═════════════ */
function Logs() {
  const [level, setLevel] = useState("warning");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [live, setLive] = useState(false);
  const [mode, setMode] = useState("entries");
  const dq = useDebounced(q);
  const entries = useAsync(() => api.get("/adm/logs", { level, q: dq, sources: source, limit: 150 }), [level, dq, source]);
  const stats = useAsync(() => api.get("/adm/logs/stats", { hours: 24 }), []);
  const burst = useAsync(() => api.get("/adm/logs/burst"), []);
  const sigs = useAsync(() => api.get("/adm/logs/signatures", { hours: 24, level: "warning" }), []);
  const [ref, setRef] = useState("");
  const [traced, setTraced] = useState<any>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useSession();
  useInterval(() => entries.reload(), live ? 8000 : null);
  const trace = useAction(async () => setTraced(await api.get("/adm/logs/trace", { ref: ref.trim() })), { onError: toast.fail });
  const mark = useAction(
    async (signature: string, status: string) => {
      const note = await confirm({ title: `${titleCase(status)} this kind of problem`, body: "Future occurrences are grouped under your decision so they stop looking new.", input: { label: "Note", required: false }, confirm: "Save" });
      if (note === false) return;
      await api.put("/adm/logs/signatures", { signature, status, note: typeof note === "string" ? note : "" });
      toast.ok("Saved");
      sigs.reload();
    },
    { onError: toast.fail },
  );
  const exportCsv = useAction(
    async () => {
      const r = await api.blob("GET", "/adm/logs/export", undefined, { level, q: dq, sources: source });
      saveBlob(r.blob, r.filename.replace(/^silas-/, "spandrel-"));
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={burst}>
        {(b) =>
          b.burst ? (
            <Alert kind="bad" title="A burst of problems is happening now">
              {b.recent} problems in the last {b.window_min} minutes, about {fmtNum(b.factor, 1)} times the usual rate.
              {b.top_signatures?.length > 0 && <div className="small mt-sm">Mostly: {b.top_signatures.map((s: any) => s.signature || s).slice(0, 3).join(" · ")}</div>}
            </Alert>
          ) : null
        }
      </AsyncView>
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Lines, 24 h" value={num(s.entries)} />
            <Stat label="Problems" value={num(s.problems)} detail={`${pct(s.problem_share)} of lines`} kind={s.problems ? "warn" : "ok"} />
            <Stat label="Errors" value={num(s.by_level?.error)} kind={s.by_level?.error ? "bad" : "ok"} />
            <Stat label="Critical" value={num(s.by_level?.critical)} kind={s.by_level?.critical ? "bad" : "ok"} />
          </div>
        )}
      </AsyncView>
      <Segmented value={mode} onChange={setMode} options={[{ value: "entries", label: "Log lines" }, { value: "signatures", label: "Kinds of problem" }, { value: "trace", label: "Follow one thing" }]} />
      {mode === "entries" && (
        <Card
          title="Log lines"
          actions={
            <div className="row gap-sm">
              <Check checked={live} onChange={setLive}>Follow live</Check>
              {can("adm.admin") && <Button size="xs" loading={exportCsv.busy} onClick={() => exportCsv.run()}>Download as CSV</Button>}
            </div>
          }
        >
          <div className="row gap-sm wrap mb">
            <div style={{ flex: 1, minWidth: 220 }}><TextInput placeholder="Search the text" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <Select value={level} onChange={setLevel} options={["debug", "info", "warning", "error", "critical"].map((l) => ({ value: l, label: `${titleCase(l)} and above` }))} />
            <AsyncView state={entries}>
              {(d) => <Select value={source} onChange={setSource} placeholder="All sources" options={d.sources.map((s: string) => ({ value: s, label: titleCase(s) }))} />}
            </AsyncView>
          </div>
          <AsyncView state={entries}>
            {(d) =>
              d.entries.length ? (
                <Table
                  compact
                  rows={d.entries}
                  rowKey={(r: any) => r.id}
                  cols={[
                    { key: "t", head: "When", render: (r: any) => <span title={fmtDateTime(r.time)}>{fmtRel(r.time)}</span> },
                    { key: "l", head: "Level", render: (r: any) => <StatusBadge status={r.level} /> },
                    { key: "s", head: "From", render: (r: any) => <span className="muted">{titleCase(r.source)}</span> },
                    { key: "x", head: "What happened", render: (r: any) => r.summary },
                    { key: "a", head: "Who", render: (r: any) => <span className="muted small">{r.actor || ""}</span> },
                  ]}
                />
              ) : (
                <Empty title="No lines at this level" />
              )
            }
          </AsyncView>
        </Card>
      )}
      {mode === "signatures" && (
        <Card title="Kinds of problem" sub="The same problem repeated many times is shown once, with a count">
          <AsyncView state={sigs}>
            {(d) =>
              d.signatures.length ? (
                <Table
                  compact
                  rows={d.signatures}
                  rowKey={(r: any) => r.signature}
                  cols={[
                    { key: "s", head: "Problem", render: (r: any) => <div><b>{r.signature}</b>{r.example && <div className="muted small">{r.example}</div>}</div> },
                    { key: "n", head: "Times", num: true, render: (r: any) => num(r.count ?? r.n) },
                    { key: "l", head: "Last", render: (r: any) => fmtRel(r.last_seen ?? r.last) },
                    { key: "st", head: "State", render: (r: any) => (r.status ? <StatusBadge status={r.status} /> : <Badge kind="warn">new</Badge>) },
                    {
                      key: "a",
                      head: "",
                      render: (r: any) =>
                        can("adm.admin") && (
                          <div className="row gap-sm">
                            <Button size="xs" onClick={() => mark.run(r.signature, "acknowledged")}>Acknowledge</Button>
                            <Button size="xs" onClick={() => mark.run(r.signature, "resolved")}>Resolved</Button>
                            <Button size="xs" variant="ghost" onClick={() => mark.run(r.signature, "ignored")}>Ignore</Button>
                          </div>
                        ),
                    },
                  ]}
                />
              ) : (
                <Alert kind="ok">No warnings or errors in the last 24 hours.</Alert>
              )
            }
          </AsyncView>
        </Card>
      )}
      {mode === "trace" && (
        <Card title="Follow one thing through the logs" sub="Enter a person’s id, a conversation id, a document id or a request id">
          <div className="row gap-sm">
            <div style={{ flex: 1 }}><TextInput value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. usr_… or conv_…" /></div>
            <Button variant="primary" loading={trace.busy} disabled={!ref.trim()} onClick={() => trace.run()}>Trace</Button>
          </div>
          {traced && (
            <div className="mt">
              {traced.entries.length ? (
                <>
                  <div className="muted small mb">{traced.entries.length} lines from {traced.sources.join(", ")}, between {fmtDateTime(traced.first)} and {fmtDateTime(traced.last)}</div>
                  <Table compact rows={traced.entries} rowKey={(r: any, i) => String(r.id ?? i)} cols={[{ key: "t", head: "When", render: (r: any) => fmtDateTime(r.time) }, { key: "l", head: "Level", render: (r: any) => <StatusBadge status={r.level} /> }, { key: "s", head: "What", render: (r: any) => r.summary }]} />
                </>
              ) : (
                <Empty title="Nothing found for that reference" />
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ═════════════ Backups ═════════════ */
function Runbook({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useAsync(() => api.get(`/adm/backups/${id}/runbook`), [id]);
  return (
    <Modal title="How to restore this backup" size="wide" onClose={onClose}>
      <AsyncView state={r}>
        {(d) => (
          <div className="col gap-lg">
            <Alert kind="warn" title={`Restoring loses everything saved in the last ${fmtNum(d.data_loss_window_hours, 1)} hours`}>
              The backup was taken {fmtRel(d.backup.created_at)}. Its fingerprint is <code>{d.backup.sha256?.slice(0, 16)}…</code>
            </Alert>
            {d.steps.map((s: any) => (
              <div key={s.step} className="row top gap">
                <span className="step-no">{s.step}</span>
                <div><b>{s.title}</b><div className="soft small mt-sm">{s.detail}</div></div>
              </div>
            ))}
          </div>
        )}
      </AsyncView>
    </Modal>
  );
}

function Backups() {
  const status = useAsync(() => api.get("/adm/backups/status"), []);
  const inv = useAsync(() => api.get("/adm/backups"), []);
  const runs = useAsync(() => api.get("/adm/backups/runs"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [book, setBook] = useState<string | null>(null);
  const [drill, setDrill] = useState<any>(null);
  const [keep, setKeep] = useState<{ daily?: number; weekly?: number; monthly?: number }>({ daily: 7, weekly: 4, monthly: 6 });
  const [plan, setPlan] = useState<any>(null);
  const admin = can("adm.admin");
  const refresh = () => { status.reload(); inv.reload(); runs.reload(); };
  const run = useAction(
    async () => {
      const r = await api.post("/adm/backups/run", { verify: true });
      const bad = Object.entries<any>(r.results).filter(([, v]) => !v.ok);
      bad.length ? toast.warn(`${bad.map(([k]) => titleCase(k)).join(" and ")} backup did not complete`) : toast.ok("Backups taken and checked");
      refresh();
    },
    { onError: toast.fail },
  );
  const verify = useAction(
    async (id: string) => {
      const r = await api.post(`/adm/backups/${id}/verify`);
      r.ok ? toast.ok("The backup file is intact") : toast.fail(r.problem || "The backup failed its check");
      refresh();
    },
    { onError: toast.fail },
  );
  const rehearse = useAction(async (id: string) => setDrill(await api.post(`/adm/backups/${id}/drill`)), { onError: toast.fail });
  const retention = useAction(
    async (apply: boolean) => {
      if (apply) {
        const ok = await confirm({ title: "Delete older backups", body: "Backups outside this schedule are removed for good.", confirm: "Delete them", danger: true });
        if (!ok) return;
      }
      const r = await api.post("/adm/backups/retention", { kind: "database", ...keep, apply });
      setPlan(r);
      if (apply) { toast.ok("Old backups removed"); refresh(); }
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={status}>
        {(s) => (
          <>
            <div className="grid g4">
              <Stat label="Overall" value={<Verdict value={s.verdict} />} detail={`Goal: a copy no older than ${s.objective_hours} h`} />
              {Object.entries<any>(s.kinds).map(([k, v]) => (
                <Stat key={k} label={`${titleCase(k)} backup`} value={v.latest ? `${fmtNum(v.age_hours, 1)} h old` : "None"} kind={v.within_objective ? "ok" : "bad"} detail={v.within_objective ? "Within the goal" : "Older than the goal"} />
              ))}
              <Stat label="Disk" value={`${fmtNum(s.disk.free_gb, 1)} GB free`} detail={`${fmtNum(s.disk.used_pct, 0)}% used`} kind={s.disk.used_pct > 90 ? "bad" : s.disk.used_pct > 80 ? "warn" : ""} />
            </div>
            <Findings items={s.findings.map((f: any) => ({ severity: f.severity, title: f.problem, body: titleCase(f.kind) }))} empty="Backups look healthy." />
            <div className="row gap-sm">
              {admin && <Button variant="primary" loading={run.busy} onClick={() => run.run()}>Take backups now</Button>}
              <span className="muted small">{s.last_run ? `Last run ${fmtRel(s.last_run.created_at ?? s.last_run)}` : "No run recorded yet"}{s.last_restore_drill ? ` · last restore rehearsal ${fmtRel(s.last_restore_drill.created_at ?? s.last_restore_drill)}` : " · no restore rehearsal yet"}</span>
            </div>
          </>
        )}
      </AsyncView>
      <Card title="Copies on hand" sub="A backup you have never tried to restore is a hope, not a backup. Rehearse one regularly.">
        <AsyncView state={inv}>
          {(d) =>
            d.backups.length ? (
              <Table
                compact
                rows={d.backups}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "k", head: "Kind", render: (r: any) => <b>{titleCase(r.kind)}</b> },
                  { key: "c", head: "Taken", render: (r: any) => fmtDateTime(r.created_at) },
                  { key: "s", head: "Size", num: true, render: (r: any) => fmtBytes(r.size) },
                  { key: "e", head: "", render: (r: any) => (r.encrypted ? <Badge kind="ok">encrypted</Badge> : <Badge kind="warn">not encrypted</Badge>) },
                  { key: "v", head: "Checked", render: (r: any) => (r.verified_at ? fmtRel(r.verified_at) : <Badge kind="warn">never</Badge>) },
                  { key: "x", head: "File", render: (r: any) => (r.exists ? <Badge kind="ok">present</Badge> : <Badge kind="bad">missing</Badge>) },
                  {
                    key: "a",
                    head: "",
                    render: (r: any) =>
                      admin && (
                        <div className="row gap-sm">
                          <Button size="xs" onClick={() => verify.run(r.id)}>Check</Button>
                          <Button size="xs" onClick={() => rehearse.run(r.id)}>Rehearse restore</Button>
                          <Button size="xs" variant="ghost" onClick={() => setBook(r.id)}>Restore steps</Button>
                        </div>
                      ),
                  },
                ]}
              />
            ) : (
              <Empty title="No backups yet">Take one now, then rehearse restoring it.</Empty>
            )
          }
        </AsyncView>
      </Card>
      {admin && (
        <Card title="Keep fewer old copies" sub="Preview first. Nothing is deleted until you apply.">
          <div className="grid g4">
            <NumberInput label="Daily copies" value={keep.daily} onChange={(v) => setKeep({ ...keep, daily: v })} min={1} max={60} />
            <NumberInput label="Weekly copies" value={keep.weekly} onChange={(v) => setKeep({ ...keep, weekly: v })} min={0} max={52} />
            <NumberInput label="Monthly copies" value={keep.monthly} onChange={(v) => setKeep({ ...keep, monthly: v })} min={0} max={120} />
          </div>
          <div className="row gap-sm mt">
            <Button loading={retention.busy} onClick={() => retention.run(false)}>Preview</Button>
            {plan && !plan.applied && <Button variant="danger" onClick={() => retention.run(true)}>Apply</Button>}
          </div>
          {plan && <pre className="code mt" style={{ whiteSpace: "pre-wrap", padding: 10 }}>{plan.summary || JSON.stringify(plan, null, 2)}</pre>}
        </Card>
      )}
      <Card title="Recent runs">
        <AsyncView state={runs}>
          {(d) => (d.runs.length ? <Table compact rows={d.runs} rowKey={(r: any) => r.id ?? r.run_id} cols={[{ key: "t", head: "When", render: (r: any) => fmtRel(r.created_at ?? r.started_at) }, { key: "s", head: "Result", render: (r: any) => <StatusBadge status={r.status} /> }, { key: "w", head: "Started by", render: (r: any) => r.trigger || r.actor || "schedule" }]} /> : <Empty title="No runs yet" />)}
        </AsyncView>
      </Card>
      {book && <Runbook id={book} onClose={() => setBook(null)} />}
      {drill && (
        <Modal title={drill.ok ? "Rehearsal passed" : "Rehearsal found problems"} sub={drill.note} onClose={() => setDrill(null)}>
          <Table compact rows={drill.checks} cols={[{ key: "c", head: "Check", render: (c: any) => c.check || c.name }, { key: "o", head: "Result", render: (c: any) => <StatusBadge status={c.ok ? "pass" : "fail"} /> }, { key: "d", head: "Detail", render: (c: any) => <span className="muted small">{c.detail}</span> }]} />
          <div className="muted small mt">Took {fmtNum(drill.seconds, 1)} seconds.</div>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Maintenance ═════════════ */
function Schedule({ slot, onClose, onDone }: { slot?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [start, setStart] = useState(slot ? new Date(slot.starts_at * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
  const [mins, setMins] = useState<number | undefined>(slot ? Math.round((slot.ends_at - slot.starts_at) / 60) : 60);
  const [mode, setMode] = useState("full");
  const [override, setOverride] = useState("");
  const startTs = start ? new Date(start).getTime() / 1000 : 0;
  const pre = useAsync(() => api.get("/adm/maintenance/preflight"), []);
  const save = useAction(
    async () => {
      await api.post("/adm/maintenance", { title, message, starts_at: startTs, ends_at: startTs + (mins || 60) * 60, mode, override_reason: override || undefined });
      toast.ok("Scheduled. People will see a notice beforehand.");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Schedule maintenance"
      sub="People are warned before it starts."
      onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.busy} disabled={title.trim().length < 3 || message.trim().length < 10 || !startTs} onClick={() => save.run()}>Schedule</Button></>}
    >
      <div className="col gap">
        <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Upgrade to the new release" />
        <TextArea label="What people will read" value={message} onChange={(e) => setMessage(e.target.value)} hint="Say what is happening and when they can come back" />
        <div className="grid g2">
          <TextInput label="Starts" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
          <NumberInput label="Lasts (minutes)" value={mins} onChange={setMins} min={5} max={720} />
        </div>
        <Select label="While it runs" value={mode} onChange={setMode} options={[{ value: "full", label: "Spandrel is closed for everyone except administrators" }, { value: "notice", label: "Show a banner only; keep working" }]} />
        <AsyncView state={pre}>{(p) => (p.ready ? <Alert kind="ok">Pre-flight checks pass.</Alert> : <Alert kind="warn" title="Pre-flight checks found problems">{p.blockers.join(" · ")}</Alert>)}</AsyncView>
        <TextInput label="If the time clashes with a busy period, say why it cannot wait (optional)" value={override} onChange={(e) => setOverride(e.target.value)} />
      </div>
    </Modal>
  );
}

function Emergency({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [message, setMessage] = useState("");
  const [mins, setMins] = useState<number | undefined>(30);
  const [reason, setReason] = useState("");
  const go = useAction(
    async () => {
      await api.post("/adm/maintenance/emergency", { message, expected_minutes: mins, reason });
      toast.warn("Emergency maintenance is on. Everyone except administrators is locked out.");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Close Spandrel now"
      sub="Use this when data is at risk. People are locked out immediately."
      onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={go.busy} disabled={message.trim().length < 10 || reason.trim().length < 10 || !mins} onClick={() => go.run()}>Close Spandrel</Button></>}
    >
      <div className="col gap">
        <TextArea label="What people will read" value={message} onChange={(e) => setMessage(e.target.value)} />
        <NumberInput label="Expected to take (minutes)" value={mins} onChange={setMins} min={5} max={720} />
        <TextArea label="Why this cannot wait (audit trail)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  );
}

function Maintenance() {
  const list = useAsync(() => api.get("/adm/maintenance"), []);
  const stats = useAsync(() => api.get("/adm/maintenance/stats"), []);
  const slots = useAsync(() => api.get("/adm/maintenance/slots", { minutes: 60 }), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [sched, setSched] = useState<{ slot?: any } | null>(null);
  const [emerg, setEmerg] = useState(false);
  const admin = can("adm.admin");
  const refresh = () => { list.reload(); stats.reload(); slots.reload(); };
  const act = useAction(
    async (w: any, what: "start" | "complete" | "cancel" | "extend") => {
      let body: any = {};
      if (what === "cancel") {
        const reason = await confirm({ title: "Cancel this window", input: { label: "Reason", required: true }, confirm: "Cancel window", danger: true });
        if (!reason) return;
        body = { reason };
      } else if (what === "extend") {
        const reason = await confirm({ title: "Extend by 30 minutes", input: { label: "Reason", required: true }, confirm: "Extend" });
        if (!reason) return;
        body = { minutes: 30, reason };
      } else if (what === "start") {
        const ok = await confirm({ title: "Start now", body: w.mode === "full" ? "Everyone except administrators is locked out until you complete it." : "A notice banner appears for everyone.", confirm: "Start" });
        if (!ok) return;
      }
      await api.post(`/adm/maintenance/${w.id}/${what}`, body);
      toast.ok({ start: "Started", complete: "Finished. Spandrel is open again.", cancel: "Cancelled", extend: "Extended" }[what]);
      refresh();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Windows, 90 days" value={num(s.windows)} detail={`${s.planned} planned · ${s.emergency} emergency`} />
            <Stat label="Time closed" value={`${fmtNum(s.minutes_in_maintenance, 0)} min`} detail={`${pct(s.availability, true)} available`} />
            <Stat label="Ran over" value={s.average_overrun_min != null ? `${fmtNum(s.average_overrun_min, 0)} min` : "—"} detail={`${s.extended} extended`} />
            <Stat label="Missed" value={num(s.missed)} kind={s.missed ? "warn" : "ok"} />
          </div>
        )}
      </AsyncView>
      <div className="row gap-sm">
        {admin && <Button variant="primary" onClick={() => setSched({})}>Schedule maintenance</Button>}
        {admin && <Button variant="danger" onClick={() => setEmerg(true)}>Close Spandrel now</Button>}
      </div>
      <Card title="Quietest times for the next three weeks" sub="Based on when people actually use Spandrel">
        <AsyncView state={slots}>
          {(s) => (
            <>
              {!s.reliable && <Alert kind="info">{s.note}</Alert>}
              <Table
                compact
                rows={s.slots}
                rowKey={(r: any) => String(r.starts_at)}
                cols={[
                  { key: "w", head: "When", render: (r: any) => <b>{r.local}</b> },
                  { key: "e", head: "Typical requests", num: true, render: (r: any) => fmtNum(r.expected_requests, 0) },
                  { key: "s", head: "Share of a week", num: true, render: (r: any) => pct(r.share_of_week, true) },
                  { key: "a", head: "", render: (r: any) => admin && <Button size="xs" onClick={() => setSched({ slot: r })}>Use this time</Button> },
                ]}
              />
            </>
          )}
        </AsyncView>
      </Card>
      <Card title="Windows">
        <AsyncView state={list}>
          {(d) =>
            d.windows.length ? (
              <Table
                compact
                rows={d.windows}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "t", head: "Title", render: (r: any) => <b>{r.title}</b> },
                  { key: "k", head: "Kind", render: (r: any) => titleCase(r.kind) },
                  { key: "s", head: "Starts", render: (r: any) => fmtDateTime(r.starts_at) },
                  { key: "e", head: "Ends", render: (r: any) => fmtDateTime(r.ends_at) },
                  { key: "st", head: "State", render: (r: any) => <StatusBadge status={r.status} /> },
                  {
                    key: "a",
                    head: "",
                    render: (r: any) =>
                      admin && (
                        <div className="row gap-sm">
                          {r.status === "scheduled" && <Button size="xs" onClick={() => act.run(r, "start")}>Start now</Button>}
                          {r.status === "active" && <Button size="xs" variant="primary" onClick={() => act.run(r, "complete")}>Finish</Button>}
                          {r.status === "active" && <Button size="xs" onClick={() => act.run(r, "extend")}>Extend</Button>}
                          {(r.status === "scheduled" || r.status === "active") && <Button size="xs" variant="ghost" onClick={() => act.run(r, "cancel")}>Cancel</Button>}
                        </div>
                      ),
                  },
                ]}
              />
            ) : (
              <Empty title="No maintenance has been scheduled" />
            )
          }
        </AsyncView>
      </Card>
      {sched && <Schedule slot={sched.slot} onClose={() => setSched(null)} onDone={() => { setSched(null); refresh(); }} />}
      {emerg && <Emergency onClose={() => setEmerg(false)} onDone={() => { setEmerg(false); refresh(); }} />}
    </div>
  );
}

export default function Safeguards() {
  useTitle("Logs, backups and maintenance");
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get("tab") || "logs");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Logs, backups and maintenance"
        lead="What has been happening, whether the college’s data is safe, and when Spandrel may be closed for work."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "logs", label: "Logs" }, { id: "backups", label: "Backups" }, { id: "maintenance", label: "Maintenance" }]} />
      <div className="mt">
        {tab === "logs" && <Logs />}
        {tab === "backups" && <Backups />}
        {tab === "maintenance" && <Maintenance />}
      </div>
    </div>
  );
}
