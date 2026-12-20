import { useRef, useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtRel, pretty, safeJson, saveBlob, saveText, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Drawer,
  Empty,
  Modal,
  NumberInput,
  PageHead,
  Select,
  Stat,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { Findings, num } from "./common";

/* ───────── One setting ───────── */
function SettingDrawer({ s, onClose, onChanged }: { s: any; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const { can } = useSession();
  const detail = useAsync(() => api.get(`/adm/config/settings/${s.key}`), [s.key]);
  const [val, setVal] = useState<any>(s.value);
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const admin = can("adm.admin");
  const changed = JSON.stringify(val) !== JSON.stringify(s.value);
  const check = useAction(async () => setPreview(await api.post("/adm/config/settings/preview", { key: s.key, value: val })), { onError: toast.fail });
  const apply = useAction(
    async () => {
      await api.put(`/adm/config/settings/${s.key}`, { value: val, reason, confirm: true });
      toast.ok(s.restart_required ? "Saved. It takes effect the next time Spandrel restarts." : "Saved and in effect");
      onChanged();
    },
    { onError: toast.fail },
  );
  const reset = useAction(
    async () => {
      await api.post(`/adm/config/settings/${s.key}/reset`, { reason, confirm: true });
      toast.ok("Back to the default");
      onChanged();
    },
    { onError: toast.fail },
  );
  const rollback = useAction(
    async (v: number) => {
      await api.post(`/adm/config/settings/${s.key}/rollback`, { to_version: v, reason, confirm: true });
      toast.ok(`Restored version ${v}`);
      onChanged();
    },
    { onError: toast.fail },
  );
  const input =
    s.type === "bool" || typeof s.default === "boolean" ? (
      <Switch checked={!!val} onChange={(v) => { setVal(v); setPreview(null); }} label={val ? "On" : "Off"} disabled={!admin} />
    ) : s.choices?.length ? (
      <Select value={String(val ?? "")} onChange={(v) => { setVal(v); setPreview(null); }} options={s.choices.map((c: any) => ({ value: String(c), label: String(c) }))} disabled={!admin} />
    ) : s.type === "int" || s.type === "float" || typeof s.default === "number" ? (
      <NumberInput value={val} onChange={(v) => { setVal(v); setPreview(null); }} min={s.min ?? undefined} max={s.max ?? undefined} disabled={!admin} />
    ) : (
      <TextInput value={val ?? ""} onChange={(e) => { setVal(e.target.value); setPreview(null); }} disabled={!admin} />
    );
  const history: any[] = detail.data?.history || detail.data?.versions || [];
  return (
    <Drawer title={s.key} onClose={onClose}>
      <div className="col gap-lg">
        <div className="soft">{s.description}</div>
        <div className="row wrap gap-sm">
          <Badge kind="mute">{titleCase(s.area)}</Badge>
          {!s.is_default && <Badge kind="warn">changed from default</Badge>}
          {s.restart_required && <Badge kind="warn">needs a restart</Badge>}
          {s.sensitive && <Badge kind="bad">sensitive</Badge>}
        </div>
        <Card title="Value" sub={`Default: ${s.sensitive ? "hidden" : JSON.stringify(s.default)}`}>
          {s.sensitive && !admin ? <span className="muted">Hidden</span> : input}
          {admin && (
            <div className="col gap mt">
              <TextArea label="Reason for any change (kept in the audit trail)" value={reason} onChange={(e) => setReason(e.target.value)} hint="At least 8 characters" />
              <div className="row gap-sm wrap">
                <Button loading={check.busy} disabled={!changed} onClick={() => check.run()}>See what this would do</Button>
                <Button variant="primary" loading={apply.busy} disabled={!changed || !preview || reason.trim().length < 8} onClick={() => apply.run()}>Apply</Button>
                {!s.is_default && <Button variant="ghost" loading={reset.busy} disabled={reason.trim().length < 8} onClick={() => reset.run()}>Return to default</Button>}
              </div>
              {preview && (
                <Alert kind={preview.problems?.length || preview.warnings?.length ? "warn" : "ok"} title="Checked">
                  {[...(preview.problems || []), ...(preview.warnings || [])].length ? (
                    <ul className="small">{[...(preview.problems || []), ...(preview.warnings || [])].map((p: any, i: number) => <li key={i}>{typeof p === "string" ? p : p.problem || p.message || pretty(p)}</li>)}</ul>
                  ) : (
                    <span className="small">{preview.effect || preview.message || "Nothing conflicts with this change."}</span>
                  )}
                </Alert>
              )}
            </div>
          )}
        </Card>
        <Card title="History">
          <AsyncView state={detail}>
            {() =>
              history.length ? (
                <Table
                  compact
                  rows={history}
                  rowKey={(h: any) => String(h.version)}
                  cols={[
                    { key: "v", head: "Version", render: (h: any) => `v${h.version}` },
                    { key: "t", head: "When", render: (h: any) => fmtRel(h.changed_at ?? h.created_at) },
                    { key: "w", head: "By", render: (h: any) => h.changed_by },
                    { key: "r", head: "Reason", render: (h: any) => <span className="muted small">{h.reason}</span> },
                    { key: "a", head: "", render: (h: any) => admin && reason.trim().length >= 8 && <Button size="xs" onClick={() => rollback.run(h.version)}>Restore</Button> },
                  ]}
                />
              ) : (
                <span className="muted small">Never changed.</span>
              )
            }
          </AsyncView>
        </Card>
      </div>
    </Drawer>
  );
}

function Settings() {
  const [area, setArea] = useState("");
  const [q, setQ] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get("/adm/config/settings", { area, q: dq, changed_only: changedOnly }), [area, dq, changedOnly]);
  const problems = useAsync(() => api.get("/adm/config/settings/problems"), []);
  const recent = useAsync(() => api.get("/adm/config/settings/recent"), []);
  const [open, setOpen] = useState<any>(null);
  return (
    <div className="col gap-lg">
      <AsyncView state={problems}>
        {(p) =>
          p.findings.length ? (
            <Card title={`${p.total} thing${p.total === 1 ? "" : "s"} wrong with the current settings`} sub={`${p.serious} serious · ${p.checked_keys} settings checked`}>
              <Findings items={p.findings.map((f: any) => ({ severity: f.severity, title: f.key || f.setting, body: f.problem || f.message }))} />
            </Card>
          ) : (
            <Alert kind="ok">All {p.checked_keys} settings are consistent with each other.</Alert>
          )
        }
      </AsyncView>
      <Card title="Settings">
        <div className="row gap-sm wrap mb">
          <div style={{ flex: 1, minWidth: 220 }}><TextInput placeholder="Search settings" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <AsyncView state={list}>{(d) => <Select value={area} onChange={setArea} placeholder="Every area" options={Object.entries<number>(d.areas).map(([k, n]) => ({ value: k, label: `${titleCase(k)} (${n})` }))} />}</AsyncView>
          <Check checked={changedOnly} onChange={setChangedOnly}>Only those I changed</Check>
        </div>
        <AsyncView state={list}>
          {(d) =>
            d.settings.length ? (
              <Table
                compact
                rows={d.settings}
                rowKey={(r: any) => r.key}
                onRow={setOpen}
                cols={[
                  { key: "k", head: "Setting", render: (r: any) => <div><b>{r.key}</b><div className="muted small">{r.description}</div></div> },
                  { key: "v", head: "Now", render: (r: any) => (r.sensitive ? <span className="muted">hidden</span> : <code>{String(r.value)}</code>) },
                  { key: "s", head: "", render: (r: any) => (r.is_default ? null : <Badge kind="warn">changed</Badge>) },
                ]}
              />
            ) : (
              <Empty title="No settings match" />
            )
          }
        </AsyncView>
      </Card>
      <Card title="Latest changes">
        <AsyncView state={recent}>
          {(d) => (d.changes.length ? <Table compact rows={d.changes} rowKey={(r: any, i) => String(i)} cols={[{ key: "t", head: "When", render: (r: any) => fmtRel(r.changed_at ?? r.created_at) }, { key: "k", head: "Setting", render: (r: any) => <b>{r.key}</b> }, { key: "w", head: "By", render: (r: any) => r.changed_by }, { key: "r", head: "Reason", render: (r: any) => <span className="muted">{r.reason}</span> }]} /> : <Empty title="Nothing has been changed yet" />)}
        </AsyncView>
      </Card>
      {open && <SettingDrawer s={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.reload(); problems.reload(); recent.reload(); }} />}
    </div>
  );
}

/* ───────── Move configuration between installations ───────── */
function Transfer() {
  const toast = useToast();
  const exports = useAsync(() => api.get("/adm/config/exports"), []);
  const file = useRef<HTMLInputElement>(null);
  const [bundle, setBundle] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);
  const [reason, setReason] = useState("");
  const exp = useAction(
    async () => {
      const r = await api.post("/adm/config/export", {});
      saveText(JSON.stringify(r.bundle, null, 2), `spandrel-configuration-${new Date().toISOString().slice(0, 10)}.json`, "application/json");
      toast.ok("Downloaded. Secret values are never included.");
      exports.reload();
    },
    { onError: toast.fail },
  );
  const load = async (f: File | undefined) => {
    if (!f) return;
    const j = safeJson(await f.text());
    if (!j.ok) return toast.fail("That file is not valid JSON");
    setBundle(j.value);
    setPlan(null);
  };
  const check = useAction(
    async () => {
      const c = await api.post("/adm/config/check", { bundle });
      if (c.ok === false || c.problems?.length) toast.warn("The file has problems; see below");
      setPlan({ check: c, diff: await api.post("/adm/config/diff", { bundle }), steps: await api.post("/adm/config/import/plan", { bundle }) });
    },
    { onError: toast.fail },
  );
  const apply = useAction(
    async () => {
      await api.post("/adm/config/import/apply", { bundle, expected_checksum: bundle.checksum, reason });
      toast.ok("Configuration applied");
      setBundle(null); setPlan(null); setReason("");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="grid g2">
        <Card title="Save this configuration" sub="Models, roles, prompts, schedules and switches, ready to load into another installation. Keys and passwords are never included.">
          <Button variant="primary" loading={exp.busy} onClick={() => exp.run()}>Download configuration</Button>
          <AsyncView state={exports}>{(d) => d.exports.length > 0 && <div className="muted small mt">{d.exports.length} earlier downloads, the latest {fmtRel(d.exports[0].created_at)}</div>}</AsyncView>
        </Card>
        <Card title="Load a configuration" sub="You will see exactly what would change before anything does.">
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => load(e.target.files?.[0])} />
          <Button onClick={() => file.current?.click()}>Choose a file</Button>
          {bundle && <div className="small mt">Loaded a file made {fmtDateTime(bundle.created_at)} for <b>{bundle.tenant}</b>.</div>}
          {bundle && <div className="mt-sm"><Button loading={check.busy} onClick={() => check.run()}>Check it</Button></div>}
        </Card>
      </div>
      {plan && (
        <Card title="What loading this file would do">
          <div className="col gap">
            {plan.check?.problems?.length > 0 && <Alert kind="bad" title="Problems with the file">{plan.check.problems.join(" · ")}</Alert>}
            <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 10, maxHeight: 280, overflow: "auto" }}>{pretty(plan.diff)}</pre>
            <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 10, maxHeight: 200, overflow: "auto" }}>{pretty(plan.steps)}</pre>
            <TextArea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div><Button variant="danger" loading={apply.busy} disabled={reason.trim().length < 10 || !!plan.check?.problems?.length} onClick={() => apply.run()}>Apply this configuration</Button></div>
          </div>
        </Card>
      )}
    </div>
  );
}

/* ───────── Reports ───────── */
function ReportView({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useAsync(() => api.get(`/adm/reports/${id}`), [id]);
  const toast = useToast();
  const dl = useAction(async () => { const f = await api.blob("GET", `/adm/reports/${id}/download`, undefined, { format: "md" }); saveBlob(f.blob, f.filename.replace(/^silas-/, "spandrel-")); }, { onError: toast.fail });
  return (
    <Modal title={r.data ? `${titleCase(r.data.kind)} report` : "Report"} sub={r.data && `${fmtDateTime(r.data.period?.start)} to ${fmtDateTime(r.data.period?.end)}`} size="wide" onClose={onClose} footer={<Button loading={dl.busy} onClick={() => dl.run()}>Download</Button>}>
      <AsyncView state={r}>
        {(d) => (
          <div className="col gap-lg">
            <Alert kind={d.headline.state === "good" ? "ok" : d.headline.counts?.high ? "bad" : "warn"} title={d.headline.text}>
              {d.headline.first_actions?.length > 0 && <ol className="small mt-sm">{d.headline.first_actions.map((a: string, i: number) => <li key={i}>{a}</li>)}</ol>}
            </Alert>
            <div className="grid g4">
              <Stat label="Requests" value={num(d.metrics.requests)} />
              <Stat label="Active people" value={num(d.metrics.active_people)} />
              <Stat label="AI calls" value={num(d.metrics.ai_calls)} />
              <Stat label="Cost" value={d.metrics.cost?.toFixed?.(2) ?? "—"} />
            </div>
            <Findings items={d.findings.map((f: any) => ({ severity: f.severity, title: `${titleCase(f.area)}: ${f.finding}`, body: f.evidence, action: f.action }))} empty="No findings this period." />
          </div>
        )}
      </AsyncView>
    </Modal>
  );
}

function Reports() {
  const list = useAsync(() => api.get("/adm/reports"), []);
  const toast = useToast();
  const [kind, setKind] = useState("weekly");
  const [open, setOpen] = useState<string | null>(null);
  const make = useAction(
    async () => {
      const r = await api.post("/adm/reports", { kind });
      toast.ok("Report written");
      list.reload();
      setOpen(r.id);
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Write a report" sub="A plain-language summary of use, cost, reliability, quality and security for the period, with the findings worth acting on.">
        <div className="row gap-sm">
          <Select value={kind} onChange={setKind} options={[["weekly", "Weekly"], ["monthly", "Monthly"], ["quarterly", "Quarterly"], ["security", "Security"], ["cost", "Cost"]].map(([value, label]) => ({ value, label }))} />
          <Button variant="primary" loading={make.busy} onClick={() => make.run()}>Write it now</Button>
        </div>
      </Card>
      <Card title="Earlier reports">
        <AsyncView state={list}>
          {(d) =>
            d.reports.length ? (
              <Table
                rows={d.reports}
                rowKey={(r: any) => r.id}
                onRow={(r: any) => setOpen(r.id)}
                cols={[
                  { key: "k", head: "Kind", render: (r: any) => <b>{titleCase(r.kind)}</b> },
                  { key: "p", head: "Period", render: (r: any) => `${fmtDateTime(r.period_start).split(",")[0]} to ${fmtDateTime(r.period_end).split(",")[0]}` },
                  { key: "h", head: "Headline", render: (r: any) => <span className="muted">{r.headline?.text}</span> },
                  { key: "f", head: "Findings", num: true, render: (r: any) => r.findings },
                  { key: "s", head: "State", render: (r: any) => <StatusBadge status={r.headline?.state} /> },
                ]}
              />
            ) : (
              <Empty title="No reports yet" />
            )
          }
        </AsyncView>
      </Card>
      {open && <ReportView id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export default function SettingsPage() {
  useTitle("Settings and reports");
  const [tab, setTab] = useState("settings");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Settings and reports"
        lead="Change how Spandrel behaves with a check before and a reason after, move a configuration between installations, and read the periodic reports."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "settings", label: "Settings" }, { id: "transfer", label: "Save and load" }, { id: "reports", label: "Reports" }]} />
      <div className="mt">
        {tab === "settings" && <Settings />}
        {tab === "transfer" && <Transfer />}
        {tab === "reports" && <Reports />}
      </div>
    </div>
  );
}
