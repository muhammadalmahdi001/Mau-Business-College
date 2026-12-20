import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtMoney, fmtNum, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Details,
  Empty,
  Modal,
  NumberInput,
  Segmented,
  Select,
  Table,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";

/* ───── Research questions ───── */
export function Questions({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const list = useAsync(() => api.get<any[]>(`/res/projects/${pid}/questions`), [pid]);
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
  const [gen, setGen] = useState<any>(null);
  const [ev, setEv] = useState<Record<string, any>>({});
  const add = useAction(
    async (t: string, status = "candidate") => {
      await api.post(`/res/projects/${pid}/questions`, { text: t, status });
      setText("");
      list.reload();
    },
    { onError: toast.fail },
  );
  const setStatus = useAction(
    async (id: string, status: string) => {
      await api.put(`/res/projects/${pid}/questions/${id}/status`, { status });
      list.reload();
    },
    { onError: toast.fail },
  );
  const generate = useAction(
    async () => setGen(await api.post("/res/questions/generate", { topic, project_id: pid })),
    { onError: toast.fail },
  );
  const evaluate = useAction(
    async (q: any) =>
      setEv({ ...ev, [q.id]: await api.post("/res/questions/evaluate", { question: q.text, project_id: pid }) }),
    { onError: toast.fail },
  );
  const sugg: any[] = gen?.questions || gen?.candidates || (Array.isArray(gen) ? gen : []);
  return (
    <div className="col gap-lg">
      {canEdit && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <Card title="Write a question">
            <div className="col gap">
              <TextArea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="How does … affect … among … in …?"
              />
              <div>
                <Button
                  variant="primary"
                  loading={add.busy}
                  disabled={text.trim().length < 3}
                  onClick={() => add.run(text)}
                >
                  Add question
                </Button>
              </div>
            </div>
          </Card>
          <Card title="Get question ideas" sub="Describe your topic and get well-formed questions to choose from.">
            <div className="row" style={{ alignItems: "flex-end" }}>
              <TextInput
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Your topic"
                style={{ flex: 1 }}
              />
              <Button loading={generate.busy} disabled={topic.trim().length < 5} onClick={() => generate.run()}>
                Suggest
              </Button>
            </div>
            {gen &&
              (sugg.length ? (
                <div className="col gap-sm mt">
                  {sugg.map((s, i) => {
                    const t = typeof s === "string" ? s : s.text || s.question;
                    return (
                      <div key={i} className="between">
                        <span className="small">{t}</span>
                        <Button size="xs" onClick={() => add.run(t)}>
                          Keep
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt">
                  <ResultView data={gen} />
                </div>
              ))}
          </Card>
        </div>
      )}
      <AsyncView state={list}>
        {(rows) =>
          rows.length ? (
            <div className="col gap">
              {rows.map((q) => (
                <Card
                  key={q.id}
                  actions={
                    <div className="row gap-sm">
                      <Badge kind={q.status === "selected" ? "ok" : q.status === "rejected" ? "bad" : ""}>
                        {titleCase(q.status)}
                      </Badge>
                      <Button size="xs" loading={evaluate.busy} onClick={() => evaluate.run(q)}>
                        Evaluate
                      </Button>
                      {canEdit &&
                        ["candidate", "selected", "rejected"]
                          .filter((s) => s !== q.status)
                          .map((s) => (
                            <Button key={s} size="xs" variant="ghost" onClick={() => setStatus.run(q.id, s)}>
                              {s === "selected" ? "Select" : s === "rejected" ? "Reject" : "Reconsider"}
                            </Button>
                          ))}
                    </div>
                  }
                >
                  <div style={{ fontSize: 16 }}>{q.text}</div>
                  {ev[q.id] && (
                    <div className="mt">
                      <ResultView data={ev[q.id]} />
                    </div>
                  )}
                </Card>
              ))}
            </div>
          ) : (
            <Empty title="No questions yet">Write your own or ask for ideas above.</Empty>
          )
        }
      </AsyncView>
    </div>
  );
}

/* ───── Proposal ───── */
export function Proposal({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const [part, setPart] = useState("sections");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "sections", label: "Sections" },
          { value: "check", label: "Completeness & alignment" },
          { value: "budget", label: "Budget" },
          { value: "work", label: "Work plan" },
        ]}
      />
      {part === "sections" && <Sections pid={pid} canEdit={canEdit} />}
      {part === "check" && <Check_ pid={pid} />}
      {part === "budget" && <Budget pid={pid} canEdit={canEdit} />}
      {part === "work" && <WorkPlan pid={pid} />}
      {toast && null}
    </div>
  );
}
function Sections({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const defs = useAsync(() => api.get<any>("/res/proposal/sections"), []);
  const saved = useAsync(() => api.get<any>(`/res/projects/${pid}/proposal/sections`), [pid]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [ins, setIns] = useState("");
  const asMap = (x: any) => {
    const m: Record<string, any> = {};
    const rows = Array.isArray(x) ? x : x?.sections || [];
    if (Array.isArray(rows))
      rows.forEach((r: any) => {
        m[r.key || r.section] = r;
      });
    else
      Object.entries(rows).forEach(([k, v]) => {
        m[k] = v;
      });
    return m;
  };
  const dm = asMap(defs.data),
    sm = asMap(saved.data);
  const draft = useAction(
    async (k: string) => {
      const r: any = await api.post(`/res/projects/${pid}/proposal/sections/${k}/draft`, {
        instructions: ins || undefined,
      });
      setText(r.text || r.content || "");
      toast.ok("Draft ready: read it, change it, then save");
    },
    { onError: toast.fail },
  );
  const save = useAction(
    async (k: string) => {
      await api.put(`/res/projects/${pid}/proposal/sections/${k}`, { text });
      toast.ok("Section saved");
      setOpen(null);
      saved.reload();
    },
    { onError: toast.fail },
  );
  const assemble = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/proposal/assemble`, {});
      toast.ok("Proposal assembled in Writing");
    },
    { onError: toast.fail },
  );
  const keys = Object.keys(dm);
  return (
    <div className="col gap-lg">
      <AsyncView state={defs}>
        {() => (
          <div className="col gap">
            {keys.map((k) => {
              const d = dm[k];
              const s = sm[k];
              const body = s?.text || s?.content;
              return (
                <Card
                  key={k}
                  title={d.title || titleCase(k)}
                  sub={`${d.guide || ""}${d.words ? ` About ${d.words} words.` : ""}`}
                  actions={
                    <div className="row gap-sm">
                      {body && <Badge kind="ok">Written</Badge>}
                      {canEdit && (
                        <Button
                          size="xs"
                          onClick={() => {
                            setOpen(k);
                            setText(body || "");
                            setIns("");
                          }}
                        >
                          {body ? "Edit" : "Write"}
                        </Button>
                      )}
                    </div>
                  }
                >
                  {body ? (
                    <div className="prose" style={{ whiteSpace: "pre-wrap" }}>
                      {body}
                    </div>
                  ) : (
                    <span className="muted">Not written yet.</span>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </AsyncView>
      {canEdit && (
        <div>
          <Button variant="primary" loading={assemble.busy} onClick={() => assemble.run()}>
            Assemble the proposal
          </Button>
        </div>
      )}
      {open && (
        <Modal
          title={dm[open]?.title || titleCase(open)}
          sub={dm[open]?.guide}
          size="wide"
          onClose={() => setOpen(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button variant="primary" loading={save.busy} disabled={!text.trim()} onClick={() => save.run(open)}>
                Save section
              </Button>
            </>
          }
        >
          <div className="col gap">
            <div className="row" style={{ alignItems: "flex-end" }}>
              <TextInput
                label="Guidance for the draft (optional)"
                value={ins}
                onChange={(e) => setIns(e.target.value)}
                placeholder="e.g. focus on SMEs in Nakuru"
                style={{ flex: 1 }}
              />
              <Button loading={draft.busy} onClick={() => draft.run(open)}>
                Draft it for me
              </Button>
            </div>
            <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />
            <div className="muted small">{text.trim() ? text.trim().split(/\s+/).length : 0} words</div>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Check_({ pid }: { pid: string }) {
  const toast = useToast();
  const chk = useAsync(() => api.get<any>(`/res/projects/${pid}/proposal/check`), [pid]);
  const [al, setAl] = useState<any>(null);
  const run = useAction(async () => setAl(await api.post("/res/proposal/alignment", { project_id: pid })), {
    onError: toast.fail,
  });
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Is the proposal complete?">
        <AsyncView state={chk}>{(d) => <ResultView data={d} />}</AsyncView>
      </Card>
      <Card
        title="Do the objectives, methods and questions line up?"
        sub="Checks that every research question has an objective, a method and a planned analysis."
      >
        <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
          Check alignment
        </Button>
        {al && (
          <div className="mt">
            <ResultView data={al} />
          </div>
        )}
      </Card>
    </div>
  );
}
function Budget({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const [lines, setLines] = useState([{ description: "", category: "travel", quantity: 1, unit_cost: 0 }]);
  const [cont, setCont] = useState(10);
  const [res, setRes] = useState<any>(null);
  const saved = useAsync(
    () => api.get<any>(`/res/projects/${pid}/analyses`, { kind: "budget" }).catch(() => null),
    [pid],
    false,
  );
  void saved;
  const set = (i: number, k: string, v: any) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const run = useAction(
    async () =>
      setRes(
        await api.post("/res/proposal/budget", {
          items: lines.filter((l) => l.description.trim()),
          contingency_pct: cont,
          project_id: canEdit ? pid : undefined,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Budget lines"
        actions={
          <Button
            size="xs"
            onClick={() => setLines([...lines, { description: "", category: "other", quantity: 1, unit_cost: 0 }])}
          >
            Add line
          </Button>
        }
      >
        <div className="col gap">
          {lines.map((l, i) => (
            <div key={i} className="row wrap" style={{ alignItems: "flex-end" }}>
              <TextInput
                label={i === 0 ? "Item" : undefined}
                value={l.description}
                onChange={(e) => set(i, "description", e.target.value)}
                style={{ flex: 2, minWidth: 160 }}
              />
              <Select
                label={i === 0 ? "Category" : undefined}
                value={l.category}
                onChange={(v) => set(i, "category", v)}
                options={["personnel", "travel", "equipment", "materials", "data", "publication", "other"].map((c) => ({
                  value: c,
                  label: titleCase(c),
                }))}
              />
              <NumberInput
                label={i === 0 ? "Qty" : undefined}
                value={l.quantity}
                min={0}
                onChange={(v) => set(i, "quantity", Number(v))}
              />
              <NumberInput
                label={i === 0 ? "Unit cost (KES)" : undefined}
                value={l.unit_cost}
                min={0}
                onChange={(v) => set(i, "unit_cost", Number(v))}
              />
              {lines.length > 1 && (
                <Button size="xs" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                  Remove
                </Button>
              )}
            </div>
          ))}
          <NumberInput label="Contingency %" value={cont} min={0} max={50} onChange={(v) => setCont(Number(v))} />
          <div>
            <Button
              variant="primary"
              loading={run.busy}
              disabled={!lines.some((l) => l.description.trim())}
              onClick={() => run.run()}
            >
              Calculate budget
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Summary">
        {res ? (
          <div className="col gap">
            <Table
              compact
              rows={res.lines || []}
              rowKey={(r: any) => String(r.line)}
              cols={[
                { key: "d", head: "Item", render: (r: any) => r.description },
                { key: "t", head: "Total", num: true, render: (r: any) => fmtMoney(r.total, res.currency) },
              ]}
            />
            <div className="small col gap-sm">
              {res.subtotal != null && (
                <div className="between">
                  <span>Subtotal</span>
                  <b>{fmtMoney(res.subtotal, res.currency)}</b>
                </div>
              )}
              {res.contingency != null && (
                <div className="between">
                  <span>Contingency</span>
                  <b>{fmtMoney(res.contingency, res.currency)}</b>
                </div>
              )}
              {res.grand_total != null && (
                <div className="between">
                  <span>Total</span>
                  <b>{fmtMoney(res.grand_total, res.currency)}</b>
                </div>
              )}
            </div>
            {!!res.warnings?.length && (
              <Alert kind="warn" title="Worth a second look">
                {res.warnings.join(". ")}.
              </Alert>
            )}
            {res.by_category && (
              <Table
                compact
                rows={Object.entries(res.by_category).map(([k, v]: any) => ({ k, ...v }))}
                rowKey={(r: any) => r.k}
                cols={[
                  { key: "c", head: "Category", render: (r: any) => titleCase(r.k) },
                  { key: "t", head: "Amount", num: true, render: (r: any) => fmtMoney(r.total, res.currency) },
                  { key: "s", head: "Share", num: true, render: (r: any) => `${Math.round((r.share || 0) * 100)}%` },
                ]}
              />
            )}
          </div>
        ) : (
          <Empty title="No budget yet" />
        )}
      </Card>
    </div>
  );
}
function WorkPlan({ pid }: { pid: string }) {
  const w = useAsync(() => api.get<any>(`/res/projects/${pid}/proposal/workplan`), [pid]);
  return (
    <AsyncView state={w}>
      {(d) => (
        <Card
          title="Suggested work plan"
          sub="Built from the proposal sections. Add these to your timeline to track them."
        >
          <ResultView data={d} />
        </Card>
      )}
    </AsyncView>
  );
}

/* ───── Literature ───── */
export function Literature({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const [part, setPart] = useState("themes");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "themes", label: "Themes & trends" },
          { value: "review", label: "Review writer" },
          { value: "compare", label: "Compare sources" },
          { value: "gaps", label: "Gaps" },
          { value: "contra", label: "Contradictions" },
        ]}
      />
      {part === "themes" && <Themes pid={pid} canEdit={canEdit} />}
      {part === "review" && <Review pid={pid} canEdit={canEdit} />}
      {part === "compare" && <Compare pid={pid} />}
      {part === "gaps" && <Gaps pid={pid} />}
      {part === "contra" && <Contradictions pid={pid} canEdit={canEdit} />}
    </div>
  );
}
function Themes({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const trends = useAsync(() => api.get<any>(`/res/projects/${pid}/literature/trends`), [pid]);
  const [k, setK] = useState(5);
  const [th, setTh] = useState<any>(null);
  const run = useAction(async () => setTh(await api.post(`/res/projects/${pid}/literature/themes`, { k })), {
    onError: toast.fail,
  });
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Themes across your sources" sub="Groups sources by what they talk about.">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <NumberInput label="Number of themes" value={k} min={2} max={12} onChange={(v) => setK(Number(v))} />
          <Button variant="primary" loading={run.busy} disabled={!canEdit} onClick={() => run.run()}>
            Find themes
          </Button>
        </div>
        {th && (
          <div className="mt">
            <ResultView data={th} />
          </div>
        )}
      </Card>
      <Card title="How the research has moved over time">
        <AsyncView state={trends}>{(d) => <ResultView data={d} />}</AsyncView>
      </Card>
    </div>
  );
}
function Review({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const [structure, setStructure] = useState("thematic");
  const outline = useAsync(() => api.get<any>(`/res/projects/${pid}/review/outline`, { structure }), [pid, structure]);
  const matrix = useAsync(() => api.get<any>(`/res/projects/${pid}/review/matrix`), [pid]);
  const [draft, setDraft] = useState<any>(null);
  const [text, setText] = useState("");
  const [chk, setChk] = useState<any>(null);
  const write = useAction(
    async (section: string) => setDraft(await api.post(`/res/projects/${pid}/review/draft`, { section, structure })),
    { onError: toast.fail },
  );
  const check = useAction(async () => setChk(await api.post(`/res/projects/${pid}/review/check`, { text })), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <Select
        label="Organise by"
        value={structure}
        onChange={setStructure}
        options={[
          { value: "thematic", label: "Theme" },
          { value: "chronological", label: "Date" },
          { value: "methodological", label: "Method" },
        ]}
      />
      <AsyncView state={outline}>
        {(o) => (
          <Card title="Outline of the review">
            {(o.sections || []).length ? (
              <div className="col gap">
                {o.sections.map((s: any) => (
                  <div key={s.key} className="cite-card">
                    <div className="between">
                      <b>{s.title}</b>
                      {canEdit && (
                        <Button
                          size="xs"
                          loading={write.busy}
                          disabled={!s.sources?.length}
                          onClick={() => write.run(s.key)}
                        >
                          Draft this section
                        </Button>
                      )}
                    </div>
                    <div className="muted small mt-sm">
                      {s.sources?.length || 0} sources{s.summary ? ` · ${s.summary}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="Nothing to outline yet">Add and analyse some sources first.</Empty>
            )}
          </Card>
        )}
      </AsyncView>
      {draft && (
        <Card
          title="Draft"
          actions={
            <Button size="xs" variant="ghost" onClick={() => setDraft(null)}>
              Close
            </Button>
          }
        >
          <div className="prose" style={{ whiteSpace: "pre-wrap" }}>
            {draft.text || draft.content || <ResultView data={draft} />}
          </div>
        </Card>
      )}
      <Card title="Literature matrix" sub="Each source against what it studied, how and what it found.">
        <AsyncView state={matrix}>{(m) => <ResultView data={m} />}</AsyncView>
      </Card>
      <Card title="Check my own review" sub="Paste a section you wrote. Every claim is matched to your sources.">
        <div className="col gap">
          <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />
          <div>
            <Button
              variant="primary"
              loading={check.busy}
              disabled={text.trim().length < 20}
              onClick={() => check.run()}
            >
              Check it
            </Button>
          </div>
          {chk && <ResultView data={chk} />}
        </div>
      </Card>
    </div>
  );
}
function Compare({ pid }: { pid: string }) {
  const toast = useToast();
  const src = useAsync(() => api.get<any[]>(`/res/projects/${pid}/sources`), [pid]);
  const [sel, setSel] = useState<string[]>([]);
  const [tol, setTol] = useState(0.2);
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () => setRes(await api.post(`/res/projects/${pid}/compare`, { sources: sel, tolerance: tol })),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Pick up to twelve sources">
        <AsyncView state={src}>
          {(rows) => (
            <div className="col gap-sm" style={{ maxHeight: 360, overflow: "auto" }}>
              {rows.map((s) => (
                <Check
                  key={s.id}
                  checked={sel.includes(s.cite_key)}
                  onChange={(v) => setSel(v ? [...sel, s.cite_key].slice(0, 12) : sel.filter((x) => x !== s.cite_key))}
                >
                  {s.title} <span className="muted small">({s.cite_key})</span>
                </Check>
              ))}
            </div>
          )}
        </AsyncView>
        <div className="row mt" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}>
            <div className="field-label">
              Treat results as the same when they differ by less than {Math.round(tol * 100)}%
            </div>
            <input
              type="range"
              min={0.05}
              max={0.5}
              step={0.05}
              value={tol}
              onChange={(e) => setTol(Number(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
          <Button variant="primary" loading={run.busy} disabled={sel.length < 2} onClick={() => run.run()}>
            Compare
          </Button>
        </div>
      </Card>
      <Card title="Where they agree and differ">
        {res ? <ResultView data={res} /> : <Empty title="Choose at least two sources" />}
      </Card>
    </div>
  );
}
function Gaps({ pid }: { pid: string }) {
  const toast = useToast();
  const [res, setRes] = useState<any>(null);
  const [m, setM] = useState(false);
  const run = useAction(async () => setRes(await api.post(`/res/projects/${pid}/gaps`, { use_model: m })), {
    onError: toast.fail,
  });
  return (
    <Card
      title="What has not been studied yet?"
      sub="Looks for themes, settings and methods that your sources leave thin or untouched."
    >
      <div className="row" style={{ alignItems: "center" }}>
        <Check checked={m} onChange={setM}>
          Ask the AI to suggest research directions
        </Check>
        <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
          Look for gaps
        </Button>
      </div>
      {res && (
        <div className="mt">
          <ResultView data={res} />
        </div>
      )}
    </Card>
  );
}
function Contradictions({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const list = useAsync(() => api.get<any[]>(`/res/projects/${pid}/contradictions`), [pid]);
  const [adj, setAdj] = useState(false);
  const detect = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/contradictions/detect`, { adjudicate: adj });
      toast.ok("Scan finished");
      list.reload();
    },
    { onError: toast.fail },
  );
  const mark = useAction(
    async (id: string, status: string) => {
      await api.patch(`/res/projects/${pid}/contradictions/${id}`, { status });
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      {canEdit && (
        <Card>
          <div className="between">
            <div>
              <b>Find sources that disagree</b>
              <div className="muted small">
                Compares the evidence you have extracted and flags claims that conflict.
              </div>
            </div>
            <div className="row gap">
              <Check checked={adj} onChange={setAdj}>
                Explain likely reasons
              </Check>
              <Button variant="primary" loading={detect.busy} onClick={() => detect.run()}>
                Scan
              </Button>
            </div>
          </div>
        </Card>
      )}
      <AsyncView state={list}>
        {(rows) =>
          rows.length ? (
            <div className="col gap">
              {rows.map((c) => (
                <Card
                  key={c.id}
                  actions={
                    <div className="row gap-sm">
                      <Badge kind={c.status === "open" ? "warn" : "ok"}>{titleCase(c.status)}</Badge>
                      {canEdit && c.status === "open" && (
                        <>
                          <Button size="xs" onClick={() => mark.run(c.id, "resolved")}>
                            Resolved
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => mark.run(c.id, "dismissed")}>
                            Dismiss
                          </Button>
                        </>
                      )}
                    </div>
                  }
                >
                  <ResultView data={c.detail || c} />
                </Card>
              ))}
            </div>
          ) : (
            <Empty title="No contradictions found" />
          )
        }
      </AsyncView>
    </div>
  );
}

/* ───── Evidence ───── */
export function Evidence({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const list = useAsync(() => api.get<any>(`/res/projects/${pid}/evidence`, { kind: kind || undefined }), [pid, kind]);
  const src = useAsync(() => api.get<any[]>(`/res/projects/${pid}/sources`), [pid]);
  const [add, setAdd] = useState<any>(null);
  const create = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/evidence`, add);
      toast.ok("Evidence added");
      setAdd(null);
      list.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      if (!(await confirm({ title: "Remove this evidence?", confirm: "Remove", danger: true }))) return;
      await api.del(`/res/projects/${pid}/evidence/${id}`);
      list.reload();
    },
    { onError: toast.fail },
  );
  const tag = useAction(
    async (id: string, tags: string[]) => {
      await api.put(`/res/projects/${pid}/evidence/${id}/tags`, { tags });
      list.reload();
    },
    { onError: toast.fail },
  );
  const rows: any[] = (Array.isArray(list.data) ? list.data : list.data?.items || list.data?.evidence || []).filter(
    (r: any) => !q || (r.text || r.quote || "").toLowerCase().includes(q.toLowerCase()),
  );
  const srcName = (id: string) => (src.data || []).find((s) => s.id === id)?.cite_key || "";
  return (
    <div className="col gap-lg">
      <div className="row wrap" style={{ alignItems: "flex-end" }}>
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search the evidence"
          style={{ flex: 1 }}
        />
        <Select
          value={kind}
          onChange={setKind}
          placeholder="Any kind"
          options={[
            { value: "", label: "Any kind" },
            ...["finding", "statistic", "claim", "limitation", "definition", "method"].map((k) => ({
              value: k,
              label: titleCase(k),
            })),
          ]}
        />
        {canEdit && (
          <Button variant="primary" onClick={() => setAdd({ source: "", quote: "", kind: "finding", tags: [] })}>
            Add evidence
          </Button>
        )}
      </div>
      <AsyncView state={list}>
        {() =>
          rows.length ? (
            <div className="col gap">
              {rows.map((r) => (
                <div key={r.id} className="cite-card">
                  <div className="between">
                    <div className="row gap-sm">
                      <Badge>{titleCase(r.kind)}</Badge>
                      <span className="mono small">{srcName(r.source_id)}</span>
                      {r.locator && <span className="muted small">{r.locator}</span>}
                    </div>
                    {canEdit && (
                      <button className="linklike" onClick={() => del.run(r.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="mt-sm" style={{ fontStyle: "italic" }}>
                    “{r.quote || r.text}”
                  </div>
                  {r.metric && (
                    <div className="small mt-sm">
                      <b>{r.metric}</b>: {r.value}
                      {r.unit ? ` ${r.unit}` : ""}
                    </div>
                  )}
                  {canEdit && (
                    <div className="mt-sm">
                      <TagInput value={r.tags || []} onChange={(t) => tag.run(r.id, t)} placeholder="Add a tag" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No evidence yet">Open a source and choose “Extract evidence”, or add a quote by hand.</Empty>
          )
        }
      </AsyncView>
      {add && (
        <Modal
          title="Add evidence"
          onClose={() => setAdd(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdd(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={create.busy}
                disabled={!add.source || add.quote.trim().length < 5}
                onClick={() => create.run()}
              >
                Add
              </Button>
            </>
          }
        >
          <div className="col gap">
            <Select
              label="From source"
              placeholder="Choose"
              value={add.source}
              onChange={(v) => setAdd({ ...add, source: v })}
              options={(src.data || []).map((s) => ({ value: s.cite_key, label: `${s.cite_key} · ${s.title}` }))}
            />
            <TextArea
              label="Exact quote"
              value={add.quote}
              onChange={(e) => setAdd({ ...add, quote: e.target.value })}
            />
            <Select
              label="Kind"
              value={add.kind}
              onChange={(v) => setAdd({ ...add, kind: v })}
              options={["finding", "statistic", "claim", "limitation", "definition", "method"].map((k) => ({
                value: k,
                label: titleCase(k),
              }))}
            />
            <TagInput label="Tags" value={add.tags} onChange={(t) => setAdd({ ...add, tags: t })} />
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ───── Discovery ───── */
export function Discovery({ pid }: { pid: string }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const [f, setF] = useState({ year_from: "", year_to: "", open: false, external: true, model: false });
  const [exp, setExp] = useState<any>(null);
  const run = useAction(
    async () =>
      setRes(
        await api.post("/res/discover", {
          query: q,
          project_id: pid,
          year_from: f.year_from ? Number(f.year_from) : undefined,
          year_to: f.year_to ? Number(f.year_to) : undefined,
          open_access_only: f.open,
          external: f.external,
          use_model: f.model,
        }),
      ),
    { onError: toast.fail },
  );
  const expand = useAction(
    async () => setExp(await api.post("/res/discover/expand", { query: q, use_model: f.model })),
    { onError: toast.fail },
  );
  const add = useAction(
    async (r: any) => {
      await api.post(`/res/projects/${pid}/discover/add`, { result: r });
      toast.ok("Added to your sources");
    },
    { onError: toast.fail },
  );
  const rows: any[] = res?.results || res?.items || [];
  return (
    <div className="col gap-lg">
      <Card title="Find sources" sub="Searches your knowledge base and, when allowed, scholarly databases.">
        <div className="col gap">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextInput
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && q.trim().length > 1 && run.run()}
              placeholder="What are you looking for?"
              style={{ flex: 1 }}
            />
            <Button onClick={() => expand.run()} disabled={q.trim().length < 2} loading={expand.busy}>
              Related terms
            </Button>
            <Button variant="primary" loading={run.busy} disabled={q.trim().length < 2} onClick={() => run.run()}>
              Search
            </Button>
          </div>
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <TextInput
              label="From year"
              value={f.year_from}
              onChange={(e) => setF({ ...f, year_from: e.target.value })}
              style={{ width: 100 }}
            />
            <TextInput
              label="To year"
              value={f.year_to}
              onChange={(e) => setF({ ...f, year_to: e.target.value })}
              style={{ width: 100 }}
            />
            <Check checked={f.open} onChange={(v) => setF({ ...f, open: v })}>
              Free to read only
            </Check>
            <Check checked={f.external} onChange={(v) => setF({ ...f, external: v })}>
              Include scholarly databases
            </Check>
            <Check checked={f.model} onChange={(v) => setF({ ...f, model: v })}>
              Widen the search with AI
            </Check>
          </div>
          {exp && <ResultView data={exp} />}
        </div>
      </Card>
      {res &&
        (rows.length ? (
          <Table
            rows={rows}
            rowKey={(r: any, i) => r.doi || r.id || String(i)}
            cols={[
              {
                key: "t",
                head: "Result",
                render: (r: any) => (
                  <>
                    <b>{r.title}</b>
                    <div className="muted small">
                      {(r.authors || [])
                        .map((a: any) => a.family || a)
                        .slice(0, 3)
                        .join(", ")}
                      {r.year ? ` (${r.year})` : ""}
                      {r.container ? ` · ${r.container}` : ""}
                    </div>
                    {r.abstract && (
                      <Details summary="Abstract">
                        <div className="small">{r.abstract}</div>
                      </Details>
                    )}
                  </>
                ),
              },
              { key: "o", head: "Origin", render: (r: any) => r.origin || r.provider || "" },
              {
                key: "a",
                head: "",
                render: (r: any) => (
                  <Button size="xs" loading={add.busy} onClick={() => add.run(r)}>
                    Add
                  </Button>
                ),
              },
            ]}
          />
        ) : (
          <Empty title="No results">Try different words or relax the filters.</Empty>
        ))}
      {res?.warnings?.length > 0 && <Alert kind="warn">{res.warnings.join(" ")}</Alert>}
    </div>
  );
}
export { fmtNum };
