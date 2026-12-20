import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDate, fmtMoney, fmtNum, fmtRel, titleCase, toUnix } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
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
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Evaluations, Prompts } from "./AiQuality";
import { num, pct } from "./common";

const POLICIES = [
  { value: "local_only", label: "Stays on our own servers" },
  { value: "no_training", label: "Provider may not train on it" },
  { value: "standard", label: "Provider’s standard terms" },
];

/* ───────── Providers ───────── */
function Providers() {
  const p = useAsync(() => api.get("/adm/providers"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [tune, setTune] = useState<any>(null);
  const [policy, setPolicy] = useState("");
  const [prio, setPrio] = useState<number | undefined>();
  const admin = can("adm.admin");
  const toggle = useAction(
    async (r: any) => {
      if (r.enabled) {
        const ok = await confirm({ title: `Switch off ${r.name}`, body: "Models from this provider stop being offered. If it is the only one for a task, that task stops working.", confirm: "Switch off", danger: true });
        if (!ok) return;
      }
      await api.patch(`/adm/providers/${r.id}`, { enabled: !r.enabled });
      toast.ok(r.enabled ? `${r.name} switched off` : `${r.name} switched on`);
      p.reload();
    },
    { onError: toast.fail },
  );
  const discover = useAction(
    async (r: any) => {
      const res = await api.post(`/adm/providers/${r.id}/discover`);
      const n = res.found ?? res.added ?? res.models?.length ?? 0;
      toast.ok(n ? `Found ${n} model${n === 1 ? "" : "s"} at ${r.name}` : `Reached ${r.name}; no new models`);
      p.reload();
    },
    { onError: toast.fail },
  );
  const saveTune = useAction(
    async () => {
      await api.patch(`/adm/providers/${tune.id}`, { data_policy: policy || undefined, priority: prio });
      toast.ok("Saved");
      setTune(null);
      p.reload();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={p}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g3">
            <Stat label="Providers" value={d.totals.providers} />
            <Stat label="Switched on" value={d.totals.enabled} kind={d.totals.enabled ? "ok" : "warn"} />
            <Stat label="With warnings" value={d.totals.with_warnings} kind={d.totals.with_warnings ? "warn" : "ok"} />
          </div>
          {d.providers.length === 0 ? (
            <Empty title="No language model provider is set up">Spandrel cannot answer questions until one is. Providers are registered by the platform operator; local models can be downloaded with the Hugging Face tools.</Empty>
          ) : (
            d.providers.map((r: any) => (
              <Card
                key={r.id}
                title={
                  <span>
                    {r.name} <Badge kind="mute">{titleCase(r.kind)}</Badge>
                  </span>
                }
                sub={r.base_url}
                actions={
                  admin && (
                    <div className="row gap-sm">
                      <Button size="xs" loading={discover.busy} onClick={() => discover.run(r)}>Find models</Button>
                      <Button size="xs" onClick={() => { setTune(r); setPolicy(r.data_policy); setPrio(r.priority); }}>Settings</Button>
                      <Switch checked={r.enabled} onChange={() => toggle.run(r)} label={r.enabled ? "On" : "Off"} />
                    </div>
                  )
                }
              >
                {r.warnings.length > 0 && (
                  <div className="col gap-sm mb">
                    {r.warnings.map((w: string) => (
                      <Alert key={w} kind="warn">{w}</Alert>
                    ))}
                  </div>
                )}
                <div className="grid g4">
                  <Stat label="Models" value={`${r.models_enabled}/${r.models}`} detail="switched on" />
                  <Stat label="Last 7 days" value={num(r.last_7_days.calls)} detail={`${pct(r.last_7_days.success_rate)} succeeded`} kind={r.last_7_days.success_rate !== null && r.last_7_days.success_rate < 0.8 ? "bad" : ""} />
                  <Stat label="Average answer time" value={r.last_7_days.avg_latency_ms ? `${fmtNum(r.last_7_days.avg_latency_ms, 0)} ms` : "—"} detail={`Cost ${fmtMoney(r.last_7_days.cost)}`} />
                  <Stat label="Keys" value={r.keys.active} detail={r.keys.expiring_within_7d ? `${r.keys.expiring_within_7d} expiring soon` : "none expiring"} kind={r.keys.expiring_within_7d ? "warn" : ""} />
                </div>
                <div className="row wrap gap-sm mt small muted">
                  <span>Priority {r.priority}</span>
                  <span>·</span>
                  <span>{POLICIES.find((x) => x.value === r.data_policy)?.label || titleCase(r.data_policy)}</span>
                  <span>·</span>
                  <span>{r.data_handling?.recorded ? (r.data_handling.approved ? "Data handling approved" : "Data handling recorded, not approved") : "No data-handling record"}</span>
                  {r.circuit && r.circuit !== "closed" && <Badge kind="bad">circuit {r.circuit}</Badge>}
                </div>
              </Card>
            ))
          )}
          {tune && (
            <Modal title={`Settings for ${tune.name}`} onClose={() => setTune(null)} footer={<><Button onClick={() => setTune(null)}>Cancel</Button><Button variant="primary" loading={saveTune.busy} onClick={() => saveTune.run()}>Save</Button></>}>
              <div className="col gap">
                <Select label="What happens to the data sent to it" value={policy} onChange={setPolicy} options={POLICIES} hint="Confidential documents are only sent to providers whose handling allows it." />
                <NumberInput label="Priority" value={prio} onChange={setPrio} hint="Lower numbers are tried first" min={0} max={1000} />
              </div>
            </Modal>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Models ───────── */
function Models({ onList }: { onList: (m: any[]) => void }) {
  const m = useAsync(async () => {
    const r = await api.get("/adm/models");
    onList(r.tasks.flatMap((t: any) => t.models.map((x: any) => ({ id: x.id, label: `${x.display_name || x.name} · ${x.provider || ""}`, task: t.task }))));
    return r;
  }, []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<any>(null);
  const [cin, setCin] = useState<number | undefined>();
  const [cout, setCout] = useState<number | undefined>();
  const [ctx, setCtx] = useState<number | undefined>();
  const admin = can("adm.admin");
  const toggle = useAction(
    async (x: any, task: any) => {
      if (x.enabled && task.enabled === 1) {
        const ok = await confirm({ title: `Switch off ${x.display_name || x.name}`, body: `This is the only ${task.task} model that is switched on. Anything that needs ${task.task} will stop working until another is enabled.`, confirm: "Switch off", danger: true });
        if (!ok) return;
      }
      await api.put(`/adm/models/${x.id}/enabled`, { enabled: !x.enabled });
      toast.ok(x.enabled ? "Switched off" : "Switched on");
      m.reload();
    },
    { onError: toast.fail },
  );
  const save = useAction(
    async () => {
      await api.patch(`/adm/models/${edit.id}`, { cost_in_per_1k: cin, cost_out_per_1k: cout, context_window: ctx });
      toast.ok("Saved");
      setEdit(null);
      m.reload();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={m}>
      {(d) => (
        <div className="col gap-lg">
          {d.missing_required_tasks.length > 0 && (
            <Alert kind="bad" title="Spandrel cannot do everything it should">
              No model is switched on for: {d.missing_required_tasks.join(", ")}. Chat and search both depend on these.
            </Alert>
          )}
          {d.tasks.length === 0 && <Empty title="No models are registered yet">Add a provider, then use “Find models” on it.</Empty>}
          {d.tasks.map((t: any) => (
            <Card
              key={t.task}
              title={titleCase(t.task)}
              sub={t.uncovered ? "Nothing is switched on for this" : t.single_point_of_failure ? "Only one model is switched on, so there is no fallback" : `${t.enabled} switched on`}
              actions={t.uncovered ? <Badge kind="bad">uncovered</Badge> : t.single_point_of_failure ? <Badge kind="warn">no fallback</Badge> : <Badge kind="ok">covered</Badge>}
            >
              <Table
                compact
                rows={t.models}
                rowKey={(x: any) => x.id}
                cols={[
                  { key: "n", head: "Model", render: (x: any) => <div><b>{x.display_name || x.name}</b><div className="muted small">{x.provider} · {x.version || "latest"}</div></div> },
                  { key: "c", head: "Context", num: true, render: (x: any) => (x.context_window ? `${fmtNum(x.context_window / 1000, 0)}k` : "—") },
                  { key: "p", head: "Price per 1k words in / out", num: true, render: (x: any) => `${fmtNum(x.price_per_1k?.in ?? 0, 4)} / ${fmtNum(x.price_per_1k?.out ?? 0, 4)}` },
                  { key: "u", head: "Calls", num: true, render: (x: any) => num(x.calls) },
                  { key: "s", head: "Succeeded", num: true, render: (x: any) => pct(x.success_rate) },
                  { key: "l", head: "Speed", num: true, render: (x: any) => (x.avg_latency_ms ? `${fmtNum(x.avg_latency_ms, 0)} ms` : "—") },
                  {
                    key: "a",
                    head: "",
                    render: (x: any) =>
                      admin ? (
                        <div className="row gap-sm">
                          <Button size="xs" variant="ghost" onClick={() => { setEdit(x); setCin(x.price_per_1k?.in); setCout(x.price_per_1k?.out); setCtx(x.context_window); }}>Prices</Button>
                          <Switch checked={x.enabled} onChange={() => toggle.run(x, t)} />
                        </div>
                      ) : (
                        <StatusBadge status={x.enabled ? "on" : "off"} />
                      ),
                  },
                ]}
              />
            </Card>
          ))}
          <Card title="What each kind of model can do" sub="Models switched on for each capability">
            <div className="row wrap gap-sm">
              {Object.entries<any[]>(d.capability_matrix).map(([cap, ms]) => (
                <Badge key={cap} kind={ms.length ? "ok" : "mute"}>{titleCase(cap)} · {ms.length}</Badge>
              ))}
            </div>
          </Card>
          {edit && (
            <Modal title={`Prices for ${edit.display_name || edit.name}`} sub="Used only to estimate cost in the Control room." onClose={() => setEdit(null)} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={save.busy} onClick={() => save.run()}>Save</Button></>}>
              <div className="col gap">
                <NumberInput label="Cost to read 1,000 tokens" value={cin} onChange={setCin} step="0.0001" min={0} />
                <NumberInput label="Cost to write 1,000 tokens" value={cout} onChange={setCout} step="0.0001" min={0} />
                <NumberInput label="Context window (tokens)" value={ctx} onChange={setCtx} min={1} />
              </div>
            </Modal>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───────── Keys ───────── */
function Keys() {
  const k = useAsync(() => api.get("/adm/keys"), []);
  const providers = useAsync(() => api.get("/adm/providers"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [forP, setForP] = useState<string>("");
  const [secret, setSecret] = useState("");
  const [label, setLabel] = useState("");
  const [exp, setExp] = useState("");
  const save = useAction(
    async () => {
      await api.put(`/adm/keys/${forP}`, { secret, label: label || undefined, expires_at: exp ? toUnix(exp) : undefined });
      toast.ok("Key stored. It cannot be read back, only replaced or revoked.");
      setForP(""); setSecret(""); setLabel(""); setExp("");
      k.reload();
    },
    { onError: toast.fail },
  );
  const revoke = useAction(
    async (pid: string, name: string) => {
      const ok = await confirm({ title: `Revoke the key for ${name}`, body: "Calls to this provider fail until a new key is stored.", confirm: "Revoke key", danger: true });
      if (!ok) return;
      await api.del(`/adm/keys/${pid}`);
      toast.ok("Key revoked");
      k.reload();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={k}>
      {(d) => (
        <div className="col gap-lg">
          <Alert kind="info" title="Keys are write-only">Once stored, a key is never shown again, not even to administrators.</Alert>
          {(d.needs_rotation.length > 0 || d.expired.length > 0) && (
            <Alert kind="warn" title="Keys that need attention">
              {d.expired.length ? `${d.expired.length} expired. ` : ""}
              {d.needs_rotation.length ? `${d.needs_rotation.length} older than 180 days and due for replacement.` : ""}
            </Alert>
          )}
          <Card title="Stored keys">
            {d.keys.length ? (
              <Table
                compact
                rows={d.keys}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "p", head: "Provider", render: (r: any) => <b>{r.provider || r.provider_id}</b> },
                  { key: "l", head: "Label", render: (r: any) => r.label || "—" },
                  { key: "a", head: "Age", num: true, render: (r: any) => `${fmtNum(r.age_days, 0)} days` },
                  { key: "e", head: "Expires", render: (r: any) => (r.expires_in_days != null ? (r.expired ? <Badge kind="bad">expired</Badge> : `in ${fmtNum(r.expires_in_days, 0)} days`) : "never") },
                  { key: "u", head: "Last used", render: (r: any) => (r.last_used ? fmtRel(r.last_used) : "—") },
                  { key: "s", head: "State", render: (r: any) => (r.active ? (r.needs_rotation ? <Badge kind="warn">replace soon</Badge> : <Badge kind="ok">active</Badge>) : <Badge kind="mute">revoked</Badge>) },
                  { key: "x", head: "", render: (r: any) => (r.active ? <Button size="xs" variant="ghost" onClick={() => revoke.run(r.provider_id, r.provider || r.provider_id)}>Revoke</Button> : null) },
                ]}
              />
            ) : (
              <Empty title="No keys stored">Local models do not need one.</Empty>
            )}
          </Card>
          <Card title="Store or replace a key">
            <div className="col gap" style={{ maxWidth: 520 }}>
              <Select
                label="Provider"
                value={forP}
                onChange={setForP}
                placeholder="Choose a provider"
                options={(providers.data?.providers || []).map((p: any) => ({ value: p.id, label: p.name }))}
              />
              <TextInput label="Key" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} hint="Pasted once, encrypted, never displayed again" />
              <TextInput label="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. 2026 Q1 key" />
              <TextInput label="Expires on (optional)" type="date" value={exp} onChange={(e) => setExp(e.target.value)} />
              <div>
                <Button variant="primary" loading={save.busy} disabled={!forP || secret.length < 8} onClick={() => save.run()}>
                  Store key
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </AsyncView>
  );
}

export default function AiModels() {
  useTitle("AI models and quality");
  const [tab, setTab] = useState("providers");
  const [models, setModels] = useState<any[]>([]);
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="AI models and quality"
        lead="Which language models Spandrel may call, what they cost, how well they perform, and the standing instructions they are given."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "providers", label: "Providers" },
          { id: "models", label: "Models" },
          { id: "keys", label: "Keys" },
          { id: "prompts", label: "Prompts" },
          { id: "evals", label: "Quality tests" },
        ]}
      />
      <div className="mt">
        {tab === "providers" && <Providers />}
        {tab === "models" && <Models onList={setModels} />}
        {tab === "keys" && <Keys />}
        {tab === "prompts" && <Prompts />}
        {tab === "evals" && <EvalsWithModels models={models} onList={setModels} />}
      </div>
    </div>
  );
}

function EvalsWithModels({ models, onList }: { models: any[]; onList: (m: any[]) => void }) {
  // The test runner needs the model list; load it here if the Models tab has not been opened yet.
  useAsync(async () => {
    if (models.length) return null;
    const r = await api.get("/adm/models");
    onList(r.tasks.flatMap((t: any) => t.models.map((x: any) => ({ id: x.id, label: `${x.display_name || x.name} · ${x.provider || ""}`, task: t.task }))));
    return null;
  }, []);
  return <Evaluations models={models} />;
}
