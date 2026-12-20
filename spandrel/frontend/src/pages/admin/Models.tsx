import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtMoney, fmtNum, fmtMs, fmtRel, pretty, titleCase } from "../../lib/format";
import { CLASSIFICATIONS } from "../../lib/labels";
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
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { BarChart } from "../../ui/viz";
import { Prose } from "../../ui/Prose";

const KINDS = [
  { value: "openai_compatible", label: "OpenAI-compatible server (vLLM, Ollama, LM Studio, hosted)" },
  { value: "huggingface_local", label: "Hugging Face model run on this server" },
  { value: "anthropic", label: "Anthropic API" },
];
const POLICY = [
  { value: "local_only", label: "Stays on college infrastructure" },
  { value: "institutional", label: "Institution-approved external service" },
  { value: "external", label: "Public external service" },
];
const TASKS = [
  "chat",
  "embedding",
  "rerank",
  "vision",
  "ocr",
  "speech_to_text",
  "text_to_speech",
  "classification",
].map((t) => ({ value: t, label: titleCase(t.replace(/_/g, " ")) }));
const policyLabel = (p?: string) => POLICY.find((x) => x.value === p)?.label || titleCase(p || "");

function ProviderForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    kind: "openai_compatible",
    name: "",
    base_url: "",
    api_key: "",
    data_policy: "local_only",
    priority: 50,
  });
  const toast = useToast();
  const save = useAction(
    async () => {
      await api.post("/models/providers", { ...f, api_key: f.api_key || undefined, base_url: f.base_url || undefined });
      toast.ok("Provider added");
      onSaved();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Add a model provider"
      sub="A provider is where language models come from."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={!f.name.trim()} onClick={() => save.run()}>
            Add provider
          </Button>
        </>
      }
    >
      <div className="col gap">
        <Select label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
        <TextInput
          label="Name"
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          placeholder="For example, Campus GPU server"
        />
        {f.kind !== "huggingface_local" && (
          <TextInput
            label="Address"
            hint="The base web address of the service."
            value={f.base_url}
            onChange={(e) => setF({ ...f, base_url: e.target.value })}
            placeholder="http://gpu-01.mau.local:8000/v1"
          />
        )}
        {f.kind !== "huggingface_local" && (
          <TextInput
            label="Access key"
            hint="Stored encrypted. It can never be read back, only replaced or revoked."
            type="password"
            value={f.api_key}
            onChange={(e) => setF({ ...f, api_key: e.target.value })}
            autoComplete="off"
          />
        )}
        <Select
          label="Where may data go?"
          hint="Confidential and restricted material is only ever sent to providers whose policy allows it."
          value={f.data_policy}
          onChange={(v) => setF({ ...f, data_policy: v })}
          options={POLICY}
        />
        <NumberInput
          label="Priority"
          hint="Lower numbers are tried first. 0 to 100."
          value={f.priority}
          onChange={(v) => setF({ ...f, priority: Number(v) })}
          min={0}
          max={100}
        />
      </div>
    </Modal>
  );
}

function Providers() {
  const prov = useAsync(() => api.get<any[]>("/models/providers"), []);
  const keys = useAsync(() => api.get<any[]>("/models/keys"), []);
  const [adding, setAdding] = useState(false);
  const [keyFor, setKeyFor] = useState<any>(null);
  const [healthOf, setHealthOf] = useState<Record<string, any>>({});
  const toast = useToast();
  const confirm = useConfirm();
  const check = useAction(
    async (id: string) => {
      const h = await api.get(`/models/providers/${id}/health`);
      setHealthOf((s) => ({ ...s, [id]: h }));
    },
    { onError: toast.fail },
  );
  const discover = useAction(
    async (id: string) => {
      const r: any = await api.post(`/models/providers/${id}/discover`);
      const n = r?.registered ?? r?.models?.length ?? r?.discovered ?? 0;
      toast.ok(`Discovery finished. ${n} model${n === 1 ? "" : "s"} found.`);
    },
    { onError: toast.fail },
  );
  const toggle = useAction(
    async (p: any, v: boolean) => {
      await api.patch(`/models/providers/${p.id}`, { enabled: v });
      prov.reload();
    },
    { onError: toast.fail },
  );
  const revoke = useAction(
    async (p: any) => {
      if (
        !(await confirm({
          title: `Revoke the key for ${p.name}?`,
          body: "The provider stops working until a new key is added.",
          confirm: "Revoke key",
          danger: true,
        }))
      )
        return;
      const r: any = await api.del(`/models/providers/${p.id}/keys`);
      toast.ok(`${r?.revoked ?? 0} key revoked`);
      keys.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Providers"
        sub="Where models come from, and what data each is allowed to see"
        actions={
          <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
            Add provider
          </Button>
        }
      >
        <AsyncView state={prov}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty title="No providers yet">Add a provider to give Spandrel a language model to work with.</Empty>
            ) : (
              <div className="col gap">
                {rows.map((p) => {
                  const h = healthOf[p.id];
                  const pk = (keys.data || []).filter((k) => k.provider_id === p.id && k.active);
                  return (
                    <div key={p.id} className="card tight">
                      <div className="row between wrap">
                        <div>
                          <div className="row gap-sm">
                            <b>{p.name}</b>
                            <Badge>
                              {KINDS.find((k) => k.value === p.kind)?.label.split(" (")[0] || titleCase(p.kind)}
                            </Badge>
                            {p.breaker && p.breaker !== "closed" && (
                              <Badge kind="bad">Paused after repeated failures</Badge>
                            )}
                          </div>
                          <div className="muted small mt-sm">
                            {p.base_url || "Runs on this server"} · {policyLabel(p.data_policy)} · priority {p.priority}
                          </div>
                        </div>
                        <div className="row gap-sm">
                          <Switch checked={!!p.enabled} onChange={(v) => toggle.run(p, v)} label="Enabled" />
                        </div>
                      </div>
                      {h && (
                        <div className="mt-sm">
                          <StatusBadge status={h.status} />{" "}
                          <span className="muted small">
                            {h.status === "healthy" ? `Responded in ${fmtMs(h.latency_ms)}` : h.error}
                          </span>
                        </div>
                      )}
                      <div className="row gap-sm mt wrap">
                        <Button size="xs" loading={check.busy} onClick={() => check.run(p.id)}>
                          Test connection
                        </Button>
                        <Button size="xs" loading={discover.busy} onClick={() => discover.run(p.id)}>
                          Find its models
                        </Button>
                        <Button size="xs" onClick={() => setKeyFor(p)}>
                          {pk.length ? "Replace key" : "Add key"}
                        </Button>
                        {!!pk.length && (
                          <Button size="xs" variant="danger" onClick={() => revoke.run(p)}>
                            Revoke key
                          </Button>
                        )}
                        {!!pk.length && (
                          <span className="muted small">
                            Key fingerprint {pk[0].fingerprint?.slice(0, 18)} · added {fmtRel(pk[0].created_at)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          }
        </AsyncView>
      </Card>
      {adding && (
        <ProviderForm
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            prov.reload();
          }}
        />
      )}
      {keyFor && (
        <KeyForm
          p={keyFor}
          onClose={() => setKeyFor(null)}
          onSaved={() => {
            setKeyFor(null);
            keys.reload();
          }}
        />
      )}
    </div>
  );
}
function KeyForm({ p, onClose, onSaved }: { p: any; onClose: () => void; onSaved: () => void }) {
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const toast = useToast();
  const save = useAction(
    async () => {
      await api.post(`/models/providers/${p.id}/keys`, { api_key: key, label: label || undefined });
      toast.ok("Key stored");
      onSaved();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={`Access key for ${p.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={key.length < 4} onClick={() => save.run()}>
            Store key
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput
          label="Access key"
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
        />
        <TextInput
          label="Label"
          hint="A note to help you recognise this key later."
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <Alert kind="info">
          Keys are encrypted at rest and are never shown again. Any previous key for this provider is replaced.
        </Alert>
      </div>
    </Modal>
  );
}

function ModelRegister({
  providers,
  onClose,
  onSaved,
}: {
  providers: any[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<any>({
    provider_id: providers[0]?.id || "",
    model_name: "",
    display_name: "",
    task: "chat",
    context_window: 8192,
    max_output: 1024,
    cost_in_per_1k: 0,
    cost_out_per_1k: 0,
    version: "",
  });
  const toast = useToast();
  const save = useAction(
    async () => {
      const b = { ...f };
      Object.keys(b).forEach((k) => (b[k] === "" ? delete b[k] : 0));
      await api.post("/models", b);
      toast.ok("Model registered");
      onSaved();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Register a model"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={save.busy}
            disabled={!f.model_name.trim() || !f.provider_id}
            onClick={() => save.run()}
          >
            Register
          </Button>
        </>
      }
    >
      <div className="col gap">
        <Select
          label="Provider"
          value={f.provider_id}
          onChange={(v) => setF({ ...f, provider_id: v })}
          options={providers.map((p) => ({ value: p.id, label: p.name }))}
        />
        <TextInput
          label="Model identifier"
          hint="Exactly as the provider names it."
          value={f.model_name}
          onChange={(e) => setF({ ...f, model_name: e.target.value })}
        />
        <TextInput
          label="Friendly name"
          value={f.display_name}
          onChange={(e) => setF({ ...f, display_name: e.target.value })}
        />
        <div className="grid g2">
          <Select label="Purpose" value={f.task} onChange={(v) => setF({ ...f, task: v })} options={TASKS} />
          <TextInput label="Version" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} />
        </div>
        <div className="grid g2">
          <NumberInput
            label="Context size (tokens)"
            value={f.context_window}
            onChange={(v) => setF({ ...f, context_window: Number(v) })}
          />
          <NumberInput
            label="Longest reply (tokens)"
            value={f.max_output}
            onChange={(v) => setF({ ...f, max_output: Number(v) })}
          />
        </div>
        <div className="grid g2">
          <NumberInput
            label="Cost to read, per 1,000 tokens"
            value={f.cost_in_per_1k}
            step={0.0001}
            onChange={(v) => setF({ ...f, cost_in_per_1k: Number(v) })}
          />
          <NumberInput
            label="Cost to write, per 1,000 tokens"
            value={f.cost_out_per_1k}
            step={0.0001}
            onChange={(v) => setF({ ...f, cost_out_per_1k: Number(v) })}
          />
        </div>
      </div>
    </Modal>
  );
}

function ModelDetail({ m, onClose, onChanged }: { m: any; onClose: () => void; onChanged: () => void }) {
  const stats = useAsync(() => api.get(`/models/${m.id}/stats`), [m.id]);
  const toast = useToast();
  const [bench, setBench] = useState<any>(null);
  const [integ, setInteg] = useState<any>(null);
  const [ver, setVer] = useState("");
  const confirm = useConfirm();
  const rb = useAction(
    async () => {
      const r = await api.post(`/models/${m.id}/benchmark`, { suite: "basic_qa" });
      setBench(r);
      stats.reload();
    },
    { onError: toast.fail },
  );
  const it = useAction(async () => setInteg(await api.post(`/models/${m.id}/integration-test`)), {
    onError: toast.fail,
  });
  const nv = useAction(
    async () => {
      await api.post(`/models/${m.id}/versions`, { version: ver });
      toast.ok("New version recorded");
      setVer("");
      onChanged();
    },
    { onError: toast.fail },
  );
  const roll = useAction(
    async () => {
      const v = await confirm({
        title: "Roll back this model?",
        body: "Enter the version to go back to. Requests will use it straight away.",
        confirm: "Roll back",
        danger: true,
        input: { label: "Version", placeholder: m.version || "", required: true },
      });
      if (typeof v !== "string" || !v.trim()) return;
      await api.post("/models/rollback", { model_name: m.model_name, version: v.trim() });
      toast.ok("Rolled back");
      onChanged();
    },
    { onError: toast.fail },
  );
  const l = stats.data?.latency;
  return (
    <Modal
      title={m.display_name || m.model_name}
      sub={`${titleCase(m.task)} model${m.version ? " · version " + m.version : ""}`}
      onClose={onClose}
      size="wide"
    >
      <div className="col gap-lg">
        <KV
          items={[
            ["Identifier", <span className="mono">{m.model_name}</span>],
            ["Context size", `${fmtNum(m.context_window, 0)} tokens`],
            ["Longest reply", `${fmtNum(m.max_output, 0)} tokens`],
            [
              "Cost per 1,000 tokens",
              `${fmtMoney(m.cost_in_per_1k, "USD")} read · ${fmtMoney(m.cost_out_per_1k, "USD")} written`,
            ],
            ["Abilities", (m.capabilities || []).map((c: string) => titleCase(c.replace(/_/g, " "))).join(", ")],
          ]}
        />
        <AsyncView state={stats}>
          {() => (
            <div className="grid g4">
              <Stat label="Requests" value={fmtNum(l?.calls, 0)} />
              <Stat label="Errors" value={fmtNum(l?.errors, 0)} kind={l?.errors ? "warn" : ""} />
              <Stat label="Typical speed" value={fmtMs(l?.p50_ms)} detail={`95% under ${fmtMs(l?.p95_ms)}`} />
              <Stat label="In flight now" value={stats.data?.inflight ?? 0} />
            </div>
          )}
        </AsyncView>
        <div className="row gap wrap">
          <Button loading={it.busy} onClick={() => it.run()}>
            Run connection test
          </Button>
          <Button loading={rb.busy} onClick={() => rb.run()}>
            Run quality benchmark
          </Button>
          <div className="row gap-sm">
            <TextInput
              placeholder="New version label"
              value={ver}
              onChange={(e) => setVer(e.target.value)}
              style={{ width: 170 }}
            />
            <Button disabled={!ver} loading={nv.busy} onClick={() => nv.run()}>
              Record version
            </Button>
          </div>
          <Button variant="ghost" onClick={() => roll.run()}>
            Roll back…
          </Button>
        </div>
        {integ && (
          <Card title="Connection test" sub={`${integ.passed} of ${integ.total} checks passed`}>
            <Table
              compact
              rows={integ.checks || []}
              cols={[
                { key: "c", head: "Check", render: (r: any) => titleCase(String(r.check).replace(/_/g, " ")) },
                {
                  key: "p",
                  head: "Result",
                  render: (r: any) => (
                    <StatusBadge status={r.passed ? "ok" : "failed"} label={r.passed ? "Passed" : "Failed"} />
                  ),
                },
                { key: "m", head: "Time", num: true, render: (r: any) => fmtMs(r.ms) },
                { key: "e", head: "Note", render: (r: any) => r.error || "" },
              ]}
            />
          </Card>
        )}
        {bench && (
          <Card
            title="Quality benchmark"
            sub={`Score ${fmtNum(bench.score * 100, 0)}% · ${bench.passed} of ${bench.total} questions answered correctly`}
          >
            <Table
              compact
              rows={bench.cases || []}
              cols={[
                { key: "c", head: "Question", render: (r: any) => titleCase(String(r.case).replace(/_/g, " ")) },
                {
                  key: "p",
                  head: "Result",
                  render: (r: any) => (
                    <StatusBadge status={r.passed ? "ok" : "failed"} label={r.passed ? "Correct" : "Missed"} />
                  ),
                },
                { key: "e", head: "Note", render: (r: any) => r.error || "" },
              ]}
            />
          </Card>
        )}
        {stats.data?.benchmarks && Object.keys(stats.data.benchmarks).length > 0 && (
          <Details summary="Earlier benchmark scores">
            <pre className="code">{pretty(stats.data.benchmarks)}</pre>
          </Details>
        )}
      </div>
    </Modal>
  );
}

function ModelList() {
  const models = useAsync(() => api.get<any[]>("/models"), []);
  const prov = useAsync(() => api.get<any[]>("/models/providers"), []);
  const caps = useAsync(() => api.get<Record<string, string[]>>("/models/capabilities"), []);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<any>(null);
  const toast = useToast();
  const toggle = useAction(
    async (m: any, on: boolean) => {
      await api.post(`/models/${m.id}/${on ? "enable" : "disable"}`);
      toast.ok(on ? "Model enabled" : "Model disabled");
      models.reload();
      caps.reload();
    },
    { onError: toast.fail },
  );
  const pname = (id: string) => prov.data?.find((p) => p.id === id)?.name || "—";
  return (
    <div className="col gap-lg">
      <Card
        title="Registered models"
        sub="Everything Spandrel may call. The router picks among enabled models by task, size and data policy."
        actions={
          <Button size="sm" variant="primary" disabled={!prov.data?.length} onClick={() => setAdding(true)}>
            Register a model
          </Button>
        }
      >
        <AsyncView state={models}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              onRow={setOpen}
              cols={[
                {
                  key: "n",
                  head: "Model",
                  render: (r) => (
                    <>
                      <b>{r.display_name || r.model_name}</b>
                      <div className="muted small mono">{r.model_name}</div>
                    </>
                  ),
                },
                { key: "t", head: "Purpose", render: (r) => titleCase(r.task) },
                { key: "p", head: "Provider", render: (r) => pname(r.provider_id) },
                { key: "c", head: "Context", num: true, render: (r) => fmtNum(r.context_window, 0) },
                { key: "v", head: "Version", render: (r) => r.version || "—" },
                {
                  key: "e",
                  head: "Enabled",
                  render: (r) => (
                    <span onClick={(e) => e.stopPropagation()}>
                      <Switch checked={!!r.enabled} onChange={(v) => toggle.run(r, v)} />
                    </span>
                  ),
                },
              ]}
              empty="No models are registered yet."
            />
          )}
        </AsyncView>
      </Card>
      <Card title="What the college can do right now" sub="Abilities available from the enabled models">
        <AsyncView state={caps}>
          {(c) => (
            <div className="grid g3">
              {Object.entries(c).map(([k, v]) => (
                <div key={k} className="row between cite-card">
                  <span>{titleCase(k.replace(/_/g, " "))}</span>
                  {v.length ? (
                    <Badge kind="ok" dot>
                      {v.length} model{v.length > 1 ? "s" : ""}
                    </Badge>
                  ) : (
                    <Badge kind="mute">None</Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </AsyncView>
      </Card>
      {adding && prov.data && (
        <ModelRegister
          providers={prov.data}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            models.reload();
          }}
        />
      )}
      {open && <ModelDetail m={open} onClose={() => setOpen(null)} onChanged={() => models.reload()} />}
    </div>
  );
}

function HuggingFace() {
  const cache = useAsync(() => api.get("/models/huggingface/cache"), []);
  const [repo, setRepo] = useState("");
  const [rev, setRev] = useState("");
  const [job, setJob] = useState<string | null>(null);
  const [chat, setChat] = useState<string[]>([]);
  const [emb, setEmb] = useState<string[]>([]);
  const [rer, setRer] = useState<string[]>([]);
  const toast = useToast();
  const dl = useAction(
    async () => {
      const r: any = await api.post("/models/huggingface/download", {
        repo_id: repo.trim(),
        revision: rev || undefined,
      });
      setJob(r.job_id);
      toast.ok("Download queued. It continues in the background.");
      setRepo("");
    },
    { onError: toast.fail },
  );
  const boot = useAction(
    async () => {
      const r: any = await api.post("/models/huggingface/bootstrap", {
        chat_models: chat,
        embedding_models: emb,
        reranker_models: rer,
      });
      toast.ok("Models registered");
      cache.reload();
      return r;
    },
    { onError: toast.fail },
  );
  const jobState = useAsync(() => api.get(`/admin/jobs/${job}`), [job], !!job);
  return (
    <div className="col gap-lg">
      <Card
        title="Download a model"
        sub="Fetch an open model from Hugging Face onto this server so it can run on college hardware."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <TextInput
            label="Repository"
            placeholder="BAAI/bge-small-en-v1.5"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            style={{ minWidth: 320 }}
          />
          <TextInput
            label="Revision (optional)"
            value={rev}
            onChange={(e) => setRev(e.target.value)}
            style={{ width: 160 }}
          />
          <Button variant="primary" loading={dl.busy} disabled={!repo.includes("/")} onClick={() => dl.run()}>
            Download
          </Button>
        </div>
        {job && jobState.data && (
          <Alert
            kind={jobState.data.status === "failed" ? "bad" : jobState.data.status === "done" ? "ok" : "info"}
            title={`Download ${titleCase(jobState.data.status)}`}
          >
            {jobState.data.last_error || jobState.data.error || "Large models can take several minutes."}{" "}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                jobState.reload();
                cache.reload();
              }}
            >
              Refresh
            </Button>
          </Alert>
        )}
      </Card>
      <Card
        title="Set up several at once"
        sub="List model repositories to download and register as chat, embedding and re-ranking models."
      >
        <div className="col gap">
          <TagInput
            label="Chat models"
            value={chat}
            onChange={setChat}
            placeholder="Add a repository and press Enter"
          />
          <TagInput label="Embedding models" value={emb} onChange={setEmb} />
          <TagInput label="Re-ranking models" value={rer} onChange={setRer} />
          <div>
            <Button
              loading={boot.busy}
              disabled={!chat.length && !emb.length && !rer.length}
              onClick={() => boot.run()}
            >
              Download and register
            </Button>
          </div>
        </div>
      </Card>
      <Card
        title="Downloaded models"
        sub={cache.data ? `Stored in ${cache.data.hf_home} · ${fmtBytes(cache.data.disk_bytes)} used` : undefined}
      >
        <AsyncView state={cache}>
          {(c) =>
            (c.models || []).length ? (
              <Table
                compact
                rows={c.models}
                cols={[
                  { key: "n", head: "Repository", render: (r: any) => r.repo_id || r.name || String(r) },
                  { key: "s", head: "Size", num: true, render: (r: any) => fmtBytes(r.size_bytes ?? r.size) },
                  {
                    key: "r",
                    head: "Revision",
                    render: (r: any) => (
                      <span className="mono small">{String(r.revision || r.commit || "").slice(0, 10) || "—"}</span>
                    ),
                  },
                ]}
              />
            ) : (
              <Empty title="Nothing downloaded yet" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}

function Compare() {
  const avail = useAsync(() => api.get<any[]>("/models/available"), []);
  const [prompt, setPrompt] = useState("");
  const [system, setSystem] = useState("");
  const [reference, setRef] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const toast = useToast();
  const run = useAction(
    async () =>
      api.post<any>("/models/compare", {
        prompt,
        model_ids: sel,
        system: system || undefined,
        reference: reference || undefined,
      }),
    { onError: toast.fail },
  );
  const [res, setRes] = useState<any>(null);
  const rows: any[] = Array.isArray(res) ? res : res?.results || res?.models || [];
  return (
    <div className="col gap-lg">
      <Card title="Compare models" sub="Send the same question to several models and read the answers side by side.">
        <div className="col gap">
          <AsyncView state={avail}>
            {(m) => (
              <div>
                <div className="field-label">Choose two or more models</div>
                <div className="row wrap gap-sm mt-sm">
                  {m
                    .filter((x) => x.task === "chat")
                    .map((x) => {
                      const on = sel.includes(x.id);
                      return (
                        <button
                          key={x.id}
                          type="button"
                          className={`chip ${on ? "on" : ""}`}
                          onClick={() => setSel(on ? sel.filter((s) => s !== x.id) : [...sel, x.id])}
                        >
                          {x.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </AsyncView>
          <TextArea
            label="Question"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="What would you like to ask each model?"
          />
          <div className="grid g2">
            <TextArea label="Instructions (optional)" value={system} onChange={(e) => setSystem(e.target.value)} />
            <TextArea
              label="Ideal answer (optional)"
              hint="If supplied, each answer is scored against it."
              value={reference}
              onChange={(e) => setRef(e.target.value)}
            />
          </div>
          <div>
            <Button
              variant="primary"
              loading={run.busy}
              disabled={!prompt.trim() || sel.length < 2}
              onClick={async () => setRes(await run.run())}
            >
              Compare
            </Button>
          </div>
        </div>
      </Card>
      {res &&
        (rows.length ? (
          <div className="grid g2">
            {rows.map((r, i) => (
              <Card
                key={i}
                title={r.model || r.model_name || `Model ${i + 1}`}
                sub={[r.latency_ms != null && fmtMs(r.latency_ms), r.score != null && `score ${fmtNum(r.score, 2)}`]
                  .filter(Boolean)
                  .join(" · ")}
              >
                {r.error ? <Alert kind="bad">{r.error}</Alert> : <Prose text={r.text || r.content || r.answer || ""} />}
              </Card>
            ))}
          </div>
        ) : (
          <Details summary="Raw result">
            <pre className="code">{pretty(res)}</pre>
          </Details>
        ))}
    </div>
  );
}

function Playground() {
  const [text, setText] = useState("");
  const [system, setSystem] = useState("");
  const [cls, setCls] = useState("internal");
  const [temp, setTemp] = useState(0.2);
  const [strategy, setStrategy] = useState("auto");
  const [maxTok, setMaxTok] = useState(512);
  const [out, setOut] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      const messages = [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: text }];
      setOut(
        await api.post("/models/chat", {
          messages,
          classification: cls,
          temperature: temp,
          strategy,
          max_tokens: maxTok,
        }),
      );
    },
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <Card title="Try a model" sub="Send a single prompt through the same router the assistant uses.">
        <div className="col gap">
          <TextArea
            label="Instructions to the model (optional)"
            value={system}
            onChange={(e) => setSystem(e.target.value)}
          />
          <TextArea label="Your message" tall value={text} onChange={(e) => setText(e.target.value)} />
          <div className="grid g2">
            <Select
              label="Sensitivity of the content"
              hint="Decides which providers may receive it."
              value={cls}
              onChange={setCls}
              options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
            />
            <Select
              label="Pick by"
              value={strategy}
              onChange={setStrategy}
              options={[
                { value: "auto", label: "Automatic" },
                { value: "quality", label: "Best quality" },
                { value: "latency", label: "Fastest" },
                { value: "cost", label: "Lowest cost" },
                { value: "balanced", label: "Balanced" },
              ]}
            />
          </div>
          <div className="grid g2">
            <NumberInput
              label="Creativity"
              hint="0 is precise, 2 is very varied."
              value={temp}
              step={0.1}
              min={0}
              max={2}
              onChange={(v) => setTemp(Number(v))}
            />
            <NumberInput
              label="Longest reply (tokens)"
              value={maxTok}
              min={1}
              max={8192}
              onChange={(v) => setMaxTok(Number(v))}
            />
          </div>
          <div>
            <Button variant="primary" loading={run.busy} disabled={!text.trim()} onClick={() => run.run()}>
              Send
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Reply">
        {!out ? (
          <Empty title="No reply yet">
            Send a message to see the model's answer, which model replied and what it cost.
          </Empty>
        ) : (
          <div className="col gap">
            <Prose text={out.text || out.content || ""} />
            <KV
              items={[
                ["Answered by", out.model],
                [
                  "Tokens",
                  out.usage
                    ? `${out.usage.tokens_in ?? out.usage.prompt_tokens ?? 0} in · ${out.usage.tokens_out ?? out.usage.completion_tokens ?? 0} out`
                    : undefined,
                ],
                ["Time", out.latency_ms != null ? fmtMs(out.latency_ms) : undefined],
                ["Finished because", out.finish_reason && titleCase(out.finish_reason)],
              ]}
            />
          </div>
        )}
      </Card>
    </div>
  );
}

function Cost() {
  const [days, setDays] = usePersisted("models.cost.days", "30");
  const c = useAsync(
    () => api.get("/models/cost", { since: Math.floor(Date.now() / 1000) - Number(days) * 86400 }),
    [days],
  );
  const models = useAsync(() => api.get<any[]>("/models"), []);
  const nm = (id: string) => {
    const m = models.data?.find((x) => x.id === id);
    return m?.display_name || m?.model_name || id;
  };
  return (
    <div className="col gap-lg">
      <div className="row between">
        <span className="muted">What model use has cost the college</span>
        <Select
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
            { value: "90", label: "Last 90 days" },
            { value: "365", label: "Last year" },
          ]}
        />
      </div>
      <AsyncView state={c}>
        {(d) => (
          <>
            <div className="grid g3">
              <Stat label="Spent" value={fmtMoney(d.budget?.spent, "USD")} />
              <Stat
                label="Budget"
                value={d.budget?.budget != null ? fmtMoney(d.budget.budget, "USD") : "Not set"}
                detail={
                  d.budget?.pct != null ? `${fmtNum(d.budget.pct, 0)}% used` : "Set llm.monthly_budget in Settings"
                }
                kind={d.budget?.exceeded ? "bad" : ""}
              />
              <Stat
                label="Requests"
                value={fmtNum(
                  (d.by_model || []).reduce((n: number, r: any) => n + r.calls, 0),
                  0,
                )}
              />
            </div>
            {d.budget?.pct != null && (
              <Progress value={d.budget.pct} kind={d.budget.exceeded ? "bad" : d.budget.pct > 80 ? "warn" : "ok"} />
            )}
            <Card title="Spend by model">
              <Table
                rows={d.by_model || []}
                rowKey={(r) => r.k}
                cols={[
                  { key: "m", head: "Model", render: (r: any) => nm(r.k) },
                  { key: "c", head: "Requests", num: true, render: (r: any) => fmtNum(r.calls, 0) },
                  { key: "i", head: "Tokens read", num: true, render: (r: any) => fmtNum(r.tokens_in, 0) },
                  { key: "o", head: "Tokens written", num: true, render: (r: any) => fmtNum(r.tokens_out, 0) },
                  { key: "$", head: "Cost", num: true, render: (r: any) => fmtMoney(r.cost, "USD") },
                ]}
                empty="No model use in this period."
              />
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}

export default function Models() {
  useTitle("Models");
  const [tab, setTab] = usePersisted("models.tab", "models");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Models"
        lead="The language models behind Spandrel, where they run, what they cost, and how well they perform."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "models", label: "Models" },
          { id: "providers", label: "Providers & keys" },
          { id: "hf", label: "Hugging Face" },
          { id: "compare", label: "Compare" },
          { id: "play", label: "Try a prompt" },
          { id: "cost", label: "Cost" },
        ]}
      />
      <div className="mt">
        {tab === "models" && <ModelList />}
        {tab === "providers" && <Providers />}
        {tab === "hf" && <HuggingFace />}
        {tab === "compare" && <Compare />}
        {tab === "play" && <Playground />}
        {tab === "cost" && <Cost />}
      </div>
    </div>
  );
}
