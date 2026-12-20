import { useMemo, useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, pretty, safeJson } from "../../lib/format";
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
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { LineChart } from "../../ui/viz";
import { num, pct } from "./common";

/* ═════════════ Prompts ═════════════ */
function PromptDetail({ k, onBack }: { k: string; onBack: () => void }) {
  const p = useAsync(() => api.get(`/adm/prompts/${k}`), [k]);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [cmp, setCmp] = useState<{ a: number; b: number } | null>(null);
  const diff = useAsync(() => api.get(`/adm/prompts/${k}/diff`, { a: cmp!.a, b: cmp!.b }), [k, cmp?.a, cmp?.b], !!cmp);
  const [vars, setVars] = useState("{}");
  const [rendered, setRendered] = useState<string | null>(null);
  const body: string = p.data?.body || "";
  const versions: any[] = p.data?.versions || [];
  const editing = draft !== null;
  const propose = useAction(
    async () => {
      await api.post(`/adm/prompts/${k}/versions`, { body: draft, note });
      toast.ok("Saved as a draft. It does not go live until someone approves it.");
      setDraft(null);
      setNote("");
      p.reload();
    },
    { onError: toast.fail },
  );
  const approve = useAction(
    async (version: number) => {
      const ok = await confirm({ title: `Put version ${version} live`, body: "From now on this wording is what the assistant is given. The previous version stays available to roll back to.", confirm: "Approve and publish" });
      if (!ok) return;
      await api.post(`/adm/prompts/${k}/approve`, { version });
      toast.ok(`Version ${version} is live`);
      p.reload();
    },
    { onError: toast.fail },
  );
  const rollback = useAction(
    async (v: number) => {
      const reason = await confirm({ title: `Go back to version ${v}`, body: "The current version stops being used immediately.", input: { label: "Reason", required: true }, confirm: "Roll back", danger: true });
      if (!reason) return;
      await api.post(`/adm/prompts/${k}/rollback`, { to_version: v, reason });
      toast.ok(`Rolled back to version ${v}`);
      p.reload();
    },
    { onError: toast.fail },
  );
  const render = useAction(
    async () => {
      const j = safeJson(vars);
      if (!j.ok) return toast.fail("The values must be valid JSON, for example {\"college\": \"MAU\"}");
      const r = await api.post(`/adm/prompts/${k}/render`, { variables: j.value });
      setRendered(typeof r === "string" ? r : r.text || r.rendered || pretty(r));
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="row between">
        <div>
          <Button size="sm" variant="ghost" onClick={onBack}>← All prompts</Button>
          <h2 className="mt-sm">{k}</h2>
          <div className="muted small">{p.data?.description}</div>
        </div>
        {can("adm.admin") && !editing && (
          <Button variant="primary" onClick={() => setDraft(body)}>
            Write a new version
          </Button>
        )}
      </div>
      <AsyncView state={p}>
        {() => (
          <>
            {editing ? (
              <Card title="New version" sub="Variables are written as {{name}}. The draft is reviewed before it goes live.">
                <TextArea mono tall value={draft!} onChange={(e) => setDraft(e.target.value)} />
                <div className="mt">
                  <TextInput label="What changed and why" value={note} onChange={(e) => setNote(e.target.value)} hint="At least 5 characters" />
                </div>
                <div className="row gap-sm mt">
                  <Button onClick={() => setDraft(null)}>Cancel</Button>
                  <Button variant="primary" loading={propose.busy} disabled={draft!.trim().length < 10 || note.trim().length < 5 || draft === body} onClick={() => propose.run()}>
                    Save as draft
                  </Button>
                </div>
              </Card>
            ) : (
              <Card title={p.data.current_version ? `Live: version ${p.data.current_version}` : "Nothing is live yet"}>
                {body ? <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 12 }}>{body}</pre> : <Alert kind="warn">No version has been approved, so the assistant uses its built-in wording.</Alert>}
              </Card>
            )}
            <Card title="History" sub="Select two versions to see what changed between them">
              <Table
                compact
                rows={versions}
                rowKey={(v: any) => String(v.version)}
                cols={[
                  { key: "v", head: "Version", render: (v: any) => <b>{v.version}{v.version === p.data.current_version && <> <Badge kind="ok">live</Badge></>}</b> },
                  { key: "s", head: "State", render: (v: any) => <StatusBadge status={v.status} /> },
                  { key: "n", head: "Why", render: (v: any) => v.change_note },
                  { key: "b", head: "By", render: (v: any) => <span className="muted small">{v.created_by} · {fmtRel(v.created_at)}</span> },
                  {
                    key: "a",
                    head: "",
                    render: (v: any) => (
                      <div className="row gap-sm">
                        {can("adm.moderate") && v.status !== "approved" && v.version !== p.data.current_version && (
                          <Button size="xs" loading={approve.busy} onClick={() => approve.run(v.version)}>Approve</Button>
                        )}
                        {can("adm.admin") && v.status === "approved" && v.version !== p.data.current_version && (
                          <Button size="xs" onClick={() => rollback.run(v.version)}>Roll back to this</Button>
                        )}
                        {versions.length > 1 && (
                          <Button size="xs" variant="ghost" onClick={() => setCmp({ a: Math.max(1, v.version - 1), b: v.version })}>
                            Compare with previous
                          </Button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </Card>
            {cmp && (
              <Modal title={`Version ${cmp.a} → ${cmp.b}`} size="wide" onClose={() => setCmp(null)}>
                <AsyncView state={diff}>
                  {(d) => (
                    <div className="diff">
                      {(d.lines || d.diff || []).map((l: any, i: number) => {
                        const text = typeof l === "string" ? l : l.text;
                        const kind = typeof l === "string" ? (l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : "") : l.kind || l.type;
                        return <span key={i} className={kind === "add" || kind === "added" ? "add" : kind === "del" || kind === "removed" ? "del" : ""} style={{ display: "block", whiteSpace: "pre-wrap" }}>{text}</span>;
                      })}
                      {!(d.lines || d.diff || []).length && <pre>{pretty(d)}</pre>}
                    </div>
                  )}
                </AsyncView>
              </Modal>
            )}
            <Card title="Try it with sample values" sub="Shows the wording exactly as the assistant would receive it">
              <TextArea mono label="Values (JSON)" value={vars} onChange={(e) => setVars(e.target.value)} />
              <div className="mt-sm"><Button size="sm" loading={render.busy} onClick={() => render.run()}>Fill in the blanks</Button></div>
              {rendered !== null && <pre className="code mt" style={{ whiteSpace: "pre-wrap", padding: 12 }}>{rendered}</pre>}
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}

export function Prompts() {
  const list = useAsync(() => api.get("/adm/prompts"), []);
  const { can } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [key, setKey] = useState("");
  const [desc, setDesc] = useState("");
  const [body, setBody] = useState("");
  const create = useAction(
    async () => {
      await api.post("/adm/prompts", { key: key.trim(), description: desc.trim() || undefined, body });
      toast.ok("Prompt saved as a draft");
      setAdding(false);
      setKey(""); setDesc(""); setBody("");
      list.reload();
      setOpen(key.trim());
    },
    { onError: toast.fail },
  );
  if (open) return <PromptDetail k={open} onBack={() => { setOpen(null); list.reload(); }} />;
  return (
    <div className="col gap-lg">
      <Alert kind="info" title="Prompts are the standing instructions the assistant is given">
        Changes are written as drafts, approved by a second pair of eyes, and can be rolled back in one step.
      </Alert>
      <Card title="Prompts" actions={can("adm.admin") && <Button size="sm" variant="primary" onClick={() => setAdding(true)}>Write a prompt</Button>}>
        <AsyncView state={list}>
          {(d) =>
            d.prompts.length ? (
              <Table
                rows={d.prompts}
                rowKey={(r: any) => r.key}
                onRow={(r: any) => setOpen(r.key)}
                cols={[
                  { key: "k", head: "Name", render: (r: any) => <b>{r.key}</b> },
                  { key: "d", head: "Used for", render: (r: any) => <span className="muted">{r.description || "—"}</span> },
                  { key: "v", head: "Live version", render: (r: any) => (r.current_version ? `v${r.current_version}` : <Badge kind="warn">none approved</Badge>) },
                  { key: "t", head: "Created", render: (r: any) => fmtRel(r.created_at) },
                ]}
              />
            ) : (
              <Empty title="No prompts yet">Until a prompt is approved the assistant uses its built-in wording.</Empty>
            )
          }
        </AsyncView>
      </Card>
      {adding && (
        <Modal
          title="Write a prompt"
          size="wide"
          onClose={() => setAdding(false)}
          footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" loading={create.busy} disabled={!key.trim() || body.trim().length < 10} onClick={() => create.run()}>Save as draft</Button></>}
        >
          <div className="col gap">
            <TextInput label="Name" value={key} onChange={(e) => setKey(e.target.value)} hint="Lower case with dots, for example chat.system" />
            <TextInput label="What it is used for" value={desc} onChange={(e) => setDesc(e.target.value)} />
            <TextArea mono tall label="Wording" value={body} onChange={(e) => setBody(e.target.value)} hint="Write {{name}} where a value should be filled in" />
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Evaluations ═════════════ */
export function Evaluations({ models }: { models: { id: string; label: string; task: string }[] }) {
  const suites = useAsync(() => api.get("/adm/evaluations/suites"), []);
  const summary = useAsync(() => api.get("/adm/evaluations"), []);
  const history = useAsync(() => api.get("/adm/evaluations/history", { limit: 30 }), []);
  const { can } = useSession();
  const toast = useToast();
  const [suite, setSuite] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<any>(null);
  const [look, setLook] = useState<string | null>(null);
  const detail = useAsync(() => api.get(`/adm/evaluations/suites/${look}`), [look], !!look);
  const chatModels = models.filter((m) => m.task === "chat" || !m.task);
  const run = useAction(
    async () => {
      if (picked.length === 1) setResult({ one: await api.post("/adm/evaluations/run", { suite, model_id: picked[0] }) });
      else setResult({ many: await api.post("/adm/evaluations/compare", { suite, model_ids: picked }) });
      history.reload();
      summary.reload();
    },
    { onError: toast.fail },
  );
  const gate = useAsync(() => api.get("/adm/evaluations/gate", { suite, model_id: picked[0] }), [suite, picked[0]], !!suite && picked.length === 1);
  const regress = useAsync(() => api.get("/adm/evaluations/regressions", { suite, model_id: picked[0] }), [suite, picked[0]], !!suite && picked.length === 1);
  const runs: any[] = history.data?.runs || [];
  const trend = useMemo(() => runs.filter((r) => r.suite === suite && (!picked[0] || r.model_id === picked[0])).slice().reverse(), [runs, suite, picked]);
  return (
    <div className="col gap-lg">
      <AsyncView state={summary}>
        {(s) =>
          s.never_evaluated?.length ? (
            <Alert kind="warn" title={`${s.never_evaluated.length} model${s.never_evaluated.length === 1 ? "" : "s"} never tested`}>
              Run a test suite before relying on a model for real work: {s.never_evaluated.slice(0, 5).join(", ")}
            </Alert>
          ) : null
        }
      </AsyncView>
      <div className="grid g2">
        <Card title="Test suites" sub="Fixed questions with checks, so a model can be judged the same way each time">
          <AsyncView state={suites}>
            {(d) => (
              <Table
                compact
                rows={d.suites}
                rowKey={(r: any) => r.name}
                onRow={(r: any) => { setSuite(r.name); setLook(r.name); }}
                selected={(r: any) => r.name === suite}
                cols={[
                  { key: "n", head: "Suite", render: (r: any) => <b>{r.name}</b> },
                  { key: "t", head: "For", render: (r: any) => r.task },
                  { key: "c", head: "Cases", num: true, render: (r: any) => r.cases },
                  { key: "b", head: "", render: (r: any) => (r.builtin ? <Badge kind="mute">built in</Badge> : null) },
                ]}
              />
            )}
          </AsyncView>
        </Card>
        <Card title="Run a test" sub={can("adm.moderate") ? "Choose a suite on the left, then one model to score it or several to compare" : "You can read results but not start tests"}>
          {chatModels.length === 0 ? (
            <Alert kind="info">No chat model is registered yet. Add a provider and models first.</Alert>
          ) : (
            <div className="col gap-sm">
              <div className="small"><b>Suite:</b> {suite || <span className="muted">none chosen</span>}</div>
              {chatModels.map((m) => (
                <Check key={m.id} checked={picked.includes(m.id)} onChange={(v) => setPicked(v ? [...picked, m.id] : picked.filter((x) => x !== m.id))}>
                  {m.label}
                </Check>
              ))}
              <div>
                <Button variant="primary" loading={run.busy} disabled={!suite || !picked.length || !can("adm.moderate")} onClick={() => run.run()}>
                  {picked.length > 1 ? `Compare ${picked.length} models` : "Run test"}
                </Button>
              </div>
              {run.error && <Alert kind="bad">{run.error}</Alert>}
            </div>
          )}
        </Card>
      </div>

      {look && (
        <Card title={`Cases in ${look}`}>
          <AsyncView state={detail}>
            {(d) => (
              <Table
                compact
                rows={d.cases}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "i", head: "Case", render: (r: any) => <code>{r.id}</code> },
                  { key: "p", head: "Question put to the model", render: (r: any) => r.prompt },
                  { key: "c", head: "Checks", num: true, render: (r: any) => r.checks?.length || 0 },
                ]}
              />
            )}
          </AsyncView>
        </Card>
      )}

      {picked.length === 1 && suite && (
        <div className="grid g2">
          <Card title="Safe to switch on?">
            <AsyncView state={gate}>
              {(g) => <Alert kind={g.cleared ? "ok" : "warn"} title={g.cleared ? "Cleared" : "Not cleared"}>{g.reason}</Alert>}
            </AsyncView>
          </Card>
          <Card title="Compared with its last run">
            <AsyncView state={regress}>
              {(r) => (r.comparable ? <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 10 }}>{pretty(r)}</pre> : <span className="muted">{r.note}</span>)}
            </AsyncView>
          </Card>
        </div>
      )}

      {result && (
        <Card title="Result">
          {result.one && (
            <div className="grid g4">
              <Stat label="Score" value={pct(result.one.score)} kind={result.one.score >= 0.8 ? "ok" : "warn"} />
              <Stat label="Cases passed" value={`${result.one.passed ?? "—"}/${result.one.total ?? result.one.cases ?? "—"}`} />
              <Stat label="Average time" value={result.one.avg_latency_ms ? `${fmtNum(result.one.avg_latency_ms, 0)} ms` : "—"} />
              <Stat label="Cost" value={result.one.cost != null ? fmtNum(result.one.cost, 4) : "—"} />
            </div>
          )}
          {result.many && <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 10 }}>{pretty(result.many)}</pre>}
        </Card>
      )}

      {trend.length > 1 && (
        <Card title="Score over time">
          <LineChart labels={trend.map((r) => fmtDateTime(r.created_at).slice(0, 6))} series={[{ name: "Score", values: trend.map((r) => r.score) }]} height={180} />
        </Card>
      )}

      <Card title="Recent runs">
        <AsyncView state={history}>
          {(d) =>
            d.runs.length ? (
              <Table
                compact
                rows={d.runs}
                rowKey={(r: any) => r.id}
                cols={[
                  { key: "t", head: "When", render: (r: any) => fmtRel(r.created_at) },
                  { key: "s", head: "Suite", render: (r: any) => r.suite },
                  { key: "m", head: "Model", render: (r: any) => r.model_id },
                  { key: "x", head: "Score", num: true, render: (r: any) => pct(r.score) },
                ]}
              />
            ) : (
              <Empty title="No tests have been run yet" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}
