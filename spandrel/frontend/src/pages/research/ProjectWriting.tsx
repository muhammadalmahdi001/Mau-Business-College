import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtBytes, fmtRel, saveBlob, saveText, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  CopyButton,
  Empty,
  Modal,
  Segmented,
  Select,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { STYLE_OPTS } from "./Research";

/* ───── Writing with version history ───── */
function DiffView({ unified }: { unified: string }) {
  return (
    <pre className="diff">
      {(unified || "").split("\n").map((l, i) => (
        <div
          key={i}
          className={
            l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "del" : ""
          }
        >
          {l || " "}
        </div>
      ))}
    </pre>
  );
}
function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [branch, setBranch] = useState("main");
  const doc = useAsync(() => api.get<any>(`/res/documents/${id}`, { branch }), [id, branch]);
  const hist = useAsync(() => api.get<any[]>(`/res/documents/${id}/history`, { branch }), [id, branch]);
  const branches = useAsync(() => api.get<any[]>(`/res/documents/${id}/branches`), [id]);
  const [text, setText] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [view, setView] = useState("write");
  const [cmp, setCmp] = useState<{ a: string; b: string }>({ a: "", b: "" });
  const [diff, setDiff] = useState<any>(null);
  const [nb, setNb] = useState("");
  const [merge, setMerge] = useState<any>(null);
  const [tagName, setTagName] = useState("");
  const blame = useAsync(
    () => api.get<any[]>(`/res/documents/${id}/blame`, { branch }),
    [id, branch, doc.data?.version?.id],
    view === "blame",
  );
  const d = doc.data;
  const content = text ?? d?.content ?? "";
  const dirty = text !== null && text !== d?.content;
  const reloadAll = () => {
    setText(null);
    doc.reload();
    hist.reload();
    branches.reload();
  };
  const commit = useAction(
    async () => {
      await api.post(`/res/documents/${id}/commits`, {
        content: text,
        message: msg,
        branch,
        expected_head: d.version.id,
      });
      toast.ok("Saved as a new version");
      setMsg("");
      reloadAll();
    },
    { onError: toast.fail },
  );
  const diffRun = useAction(async () => setDiff(await api.get(`/res/documents/${id}/diff`, { a: cmp.a, b: cmp.b })), {
    onError: toast.fail,
  });
  const mkBranch = useAction(
    async () => {
      await api.post(`/res/documents/${id}/branches`, { name: nb, from_branch: branch });
      toast.ok("Branch created");
      setBranch(nb);
      setNb("");
      branches.reload();
    },
    { onError: toast.fail },
  );
  const doMerge = useAction(
    async (resolution?: string) => {
      const r: any = await api.post(`/res/documents/${id}/merge`, { source: branch, target: "main", resolution });
      if (r.status === "conflict") {
        setMerge(r);
        return;
      }
      toast.ok(r.status === "already_merged" ? "Nothing new to merge" : "Merged into the main draft");
      setMerge(null);
      setBranch("main");
      reloadAll();
    },
    { onError: toast.fail },
  );
  const tag = useAction(
    async () => {
      await api.post(`/res/documents/${id}/tags`, { name: tagName, branch });
      toast.ok("Milestone marked");
      setTagName("");
      doc.reload();
    },
    { onError: toast.fail },
  );
  const revert = useAction(
    async (v: string) => {
      if (
        !(await confirm({
          title: "Go back to this version?",
          body: "Your later versions stay in the history. The text becomes a new version.",
          confirm: "Go back",
        }))
      )
        return;
      await api.post(`/res/documents/${id}/revert`, { version: v, branch });
      toast.ok("Restored");
      reloadAll();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="between">
        <Button variant="ghost" onClick={onBack}>
          ← All drafts
        </Button>
        {d && (
          <div className="row gap-sm">
            <span className="muted small">{d.words} words</span>
            <Badge>{titleCase(d.kind)}</Badge>
          </div>
        )}
      </div>
      <AsyncView state={doc}>
        {() => (
          <>
            <Card
              title={d.title}
              actions={
                <div className="row gap-sm">
                  <Select
                    size="sm"
                    value={branch}
                    onChange={(v) => {
                      setBranch(v);
                      setText(null);
                    }}
                    options={(branches.data || [{ name: "main" }]).map((b: any) => ({
                      value: b.name,
                      label: b.name === "main" ? "Main draft" : `Branch: ${b.name}`,
                    }))}
                  />
                  <CopyButton text={content} />
                  <Button size="xs" onClick={() => saveText(content, `${d.title}.md`, "text/markdown")}>
                    Download
                  </Button>
                </div>
              }
            >
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "write", label: "Write" },
                  { value: "history", label: "History" },
                  { value: "compare", label: "Compare" },
                  { value: "blame", label: "Who wrote what" },
                  { value: "branches", label: "Branches" },
                ]}
              />
              <div className="mt">
                {view === "write" && (
                  <div className="col gap">
                    <TextArea
                      tall
                      mono
                      value={content}
                      onChange={(e) => setText(e.target.value)}
                      style={{ minHeight: 420 }}
                    />
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <TextInput
                        label="What changed?"
                        value={msg}
                        onChange={(e) => setMsg(e.target.value)}
                        placeholder="Short note for the history"
                        style={{ flex: 1 }}
                      />
                      <Button
                        variant="primary"
                        loading={commit.busy}
                        disabled={!dirty || !msg.trim()}
                        onClick={() => commit.run()}
                      >
                        Save version
                      </Button>
                      {dirty && (
                        <Button variant="ghost" onClick={() => setText(null)}>
                          Discard
                        </Button>
                      )}
                    </div>
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <TextInput
                        label="Mark this version as a milestone"
                        value={tagName}
                        onChange={(e) => setTagName(e.target.value)}
                        placeholder="e.g. first-draft"
                      />
                      <Button disabled={!tagName.trim() || dirty} loading={tag.busy} onClick={() => tag.run()}>
                        Mark
                      </Button>
                      {Object.keys(d.tags || {}).map((t) => (
                        <Badge key={t}>{t}</Badge>
                      ))}
                    </div>
                  </div>
                )}
                {view === "history" && (
                  <AsyncView state={hist}>
                    {(rows) => (
                      <Table
                        compact
                        rows={rows}
                        rowKey={(r: any) => r.id}
                        cols={[
                          {
                            key: "m",
                            head: "Version",
                            render: (r: any) => (
                              <>
                                <b>{r.message}</b>
                                {r.merge && <Badge>Merge</Badge>}
                                <div className="muted small">
                                  {r.author_name} · {fmtRel(r.created_at)}
                                </div>
                              </>
                            ),
                          },
                          {
                            key: "s",
                            head: "Change",
                            render: (r: any) =>
                              r.stats ? (
                                <span className="small">
                                  <span className="text-ok">+{r.stats.added ?? r.stats.added_lines ?? 0}</span>{" "}
                                  <span className="text-bad">−{r.stats.removed ?? r.stats.removed_lines ?? 0}</span>
                                </span>
                              ) : (
                                ""
                              ),
                          },
                          {
                            key: "x",
                            head: "",
                            render: (r: any) => (
                              <div className="row gap-sm">
                                <Button
                                  size="xs"
                                  onClick={() => {
                                    setCmp({ a: r.id, b: d.version.id });
                                    setView("compare");
                                  }}
                                >
                                  Compare with now
                                </Button>
                                {r.id !== d.version.id && (
                                  <Button size="xs" variant="ghost" onClick={() => revert.run(r.id)}>
                                    Go back
                                  </Button>
                                )}
                              </div>
                            ),
                          },
                        ]}
                      />
                    )}
                  </AsyncView>
                )}
                {view === "compare" && (
                  <div className="col gap">
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <Select
                        label="Older"
                        placeholder="Choose"
                        value={cmp.a}
                        onChange={(v) => setCmp({ ...cmp, a: v })}
                        options={(hist.data || []).map((h) => ({ value: h.id, label: h.message }))}
                      />
                      <Select
                        label="Newer"
                        placeholder="Choose"
                        value={cmp.b}
                        onChange={(v) => setCmp({ ...cmp, b: v })}
                        options={(hist.data || []).map((h) => ({ value: h.id, label: h.message }))}
                      />
                      <Button
                        variant="primary"
                        loading={diffRun.busy}
                        disabled={!cmp.a || !cmp.b}
                        onClick={() => diffRun.run()}
                      >
                        Compare
                      </Button>
                    </div>
                    {diff && (
                      <>
                        <div className="small muted">{diff.stats && <ResultView data={diff.stats} />}</div>
                        <DiffView unified={diff.unified} />
                      </>
                    )}
                  </div>
                )}
                {view === "blame" && (
                  <AsyncView state={blame}>
                    {(rows) => (
                      <div className="col" style={{ fontFamily: "var(--font-mono)", fontSize: 12.5 }}>
                        {rows.map((r) => (
                          <div key={r.line} className="row" style={{ gap: 12, borderBottom: "1px solid var(--line)" }}>
                            <span className="muted" style={{ width: 28, textAlign: "right" }}>
                              {r.line}
                            </span>
                            <span
                              className="muted"
                              style={{ width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                              title={r.message}
                            >
                              {r.author}
                            </span>
                            <span style={{ whiteSpace: "pre-wrap" }}>{r.text || " "}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </AsyncView>
                )}
                {view === "branches" && (
                  <div className="col gap">
                    <div className="muted small">
                      A branch lets you try a different version of the text without touching the main draft. Merge it
                      back when you are happy.
                    </div>
                    <AsyncView state={branches}>
                      {(rows) => (
                        <Table
                          compact
                          rows={rows}
                          rowKey={(r: any) => r.name}
                          cols={[
                            {
                              key: "n",
                              head: "Branch",
                              render: (r: any) => <b>{r.name === "main" ? "Main draft" : r.name}</b>,
                            },
                            { key: "a", head: "Ahead of main", num: true, render: (r: any) => r.ahead_of_main },
                            { key: "b", head: "Behind main", num: true, render: (r: any) => r.behind_main },
                          ]}
                        />
                      )}
                    </AsyncView>
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <TextInput
                        label="New branch"
                        value={nb}
                        onChange={(e) => setNb(e.target.value)}
                        placeholder="e.g. shorter-intro"
                      />
                      <Button loading={mkBranch.busy} disabled={!nb.trim()} onClick={() => mkBranch.run()}>
                        Create from current
                      </Button>
                      {branch !== "main" && (
                        <Button variant="primary" loading={doMerge.busy} onClick={() => doMerge.run()}>
                          Merge “{branch}” into main
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </>
        )}
      </AsyncView>
      {merge && (
        <ConflictDialog
          merge={merge}
          onClose={() => setMerge(null)}
          onResolve={(t) => doMerge.run(t)}
          busy={doMerge.busy}
        />
      )}
    </div>
  );
}
function ConflictDialog({
  merge,
  onClose,
  onResolve,
  busy,
}: {
  merge: any;
  onClose: () => void;
  onResolve: (t: string) => void;
  busy: boolean;
}) {
  const [t, setT] = useState<string>(merge.merged_text || "");
  return (
    <Modal
      title="Both drafts changed the same passage"
      sub="The places that clash are marked with <<<<<<<, ======= and >>>>>>>. Edit the text so it reads the way you want, and remove the markers."
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={/^<{7}/m.test(t)} onClick={() => onResolve(t)}>
            Save merged text
          </Button>
        </>
      }
    >
      <TextArea tall mono value={t} onChange={(e) => setT(e.target.value)} style={{ minHeight: 360 }} />
    </Modal>
  );
}
export function Writing({ pid, canEdit, style }: { pid: string; canEdit: boolean; style: string }) {
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [part, setPart] = useState("drafts");
  const docs = useAsync(() => api.get<any[]>(`/res/projects/${pid}/documents`), [pid]);
  const [add, setAdd] = useState<any>(null);
  const create = useAction(
    async () => {
      const r: any = await api.post(`/res/projects/${pid}/documents`, add);
      toast.ok("Draft created");
      setAdd(null);
      docs.reload();
      setOpen(r.id);
    },
    { onError: toast.fail },
  );
  if (open)
    return (
      <Editor
        id={open}
        onBack={() => {
          setOpen(null);
          docs.reload();
        }}
      />
    );
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "drafts", label: "Drafts" },
          { value: "report", label: "Generate a report" },
          { value: "export", label: "Download" },
        ]}
      />
      {part === "drafts" && (
        <>
          <div className="between">
            <div className="muted">Every save is kept, so you can compare, branch and go back.</div>
            {canEdit && (
              <Button variant="primary" onClick={() => setAdd({ title: "", content: "", kind: "draft" })}>
                New draft
              </Button>
            )}
          </div>
          <AsyncView state={docs}>
            {(rows) =>
              rows.length ? (
                <div className="grid g3">
                  {rows.map((d) => (
                    <div key={d.id} className="tile" style={{ cursor: "pointer" }} onClick={() => setOpen(d.id)}>
                      <Badge>{titleCase(d.kind)}</Badge>
                      <h3 style={{ margin: "10px 0 4px" }}>{d.title}</h3>
                      <div className="muted small">
                        {d.words != null ? `${d.words} words · ` : ""}Updated {fmtRel(d.updated_at)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="No drafts yet">Start one here, or assemble your proposal from the Proposal tab.</Empty>
              )
            }
          </AsyncView>
        </>
      )}
      {part === "report" && (
        <Report
          pid={pid}
          canEdit={canEdit}
          style={style}
          onOpen={(id) => {
            setOpen(id);
            setPart("drafts");
          }}
        />
      )}
      {part === "export" && <Export pid={pid} />}
      {add && (
        <Modal
          title="New draft"
          size="wide"
          onClose={() => setAdd(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdd(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={create.busy}
                disabled={!add.title.trim() || !add.content.trim()}
                onClick={() => create.run()}
              >
                Create
              </Button>
            </>
          }
        >
          <div className="col gap">
            <div className="grid g2">
              <TextInput label="Title" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} />
              <Select
                label="Kind"
                value={add.kind}
                onChange={(v) => setAdd({ ...add, kind: v })}
                options={["proposal", "draft", "report", "review", "notes"].map((k) => ({
                  value: k,
                  label: titleCase(k),
                }))}
              />
            </div>
            <TextArea
              tall
              mono
              label="Text"
              value={add.content}
              onChange={(e) => setAdd({ ...add, content: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
function Report({
  pid,
  canEdit,
  style,
  onOpen,
}: {
  pid: string;
  canEdit: boolean;
  style: string;
  onOpen: (id: string) => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({ kind: "imrad", title: "", style, use_model: false });
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () =>
      setRes(
        await api.post(`/res/projects/${pid}/report/generate`, {
          kind: f.kind,
          title: f.title || undefined,
          style: f.style,
          use_model: f.use_model,
          commit: true,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Build a report from your work"
        sub="Pulls together your questions, evidence, statistics and references into a structured draft that you then edit."
      >
        <div className="col gap">
          <Select
            label="Structure"
            value={f.kind}
            onChange={(v) => setF({ ...f, kind: v })}
            options={[
              { value: "imrad", label: "Full report: introduction, methods, results, discussion" },
              { value: "short", label: "Short summary report" },
            ]}
          />
          <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <Select
            label="Referencing style"
            value={f.style}
            onChange={(v) => setF({ ...f, style: v })}
            options={STYLE_OPTS}
          />
          <Check checked={f.use_model} onChange={(v) => setF({ ...f, use_model: v })}>
            Let the AI polish the wording
          </Check>
          <div>
            <Button variant="primary" loading={run.busy} disabled={!canEdit} onClick={() => run.run()}>
              Generate
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">
        {res ? (
          <div className="col gap">
            {(res.document_id || res.id) && (
              <Alert
                kind="ok"
                title="Saved as a draft"
                action={
                  <Button size="xs" onClick={() => onOpen(res.document_id || res.id)}>
                    Open it
                  </Button>
                }
              >
                You can now edit it and keep the history.
              </Alert>
            )}
            <ResultView data={res.warnings || res.notes || res.summary || {}} />
          </div>
        ) : (
          <Empty title="No report yet" />
        )}
      </Card>
    </div>
  );
}
function Export({ pid }: { pid: string }) {
  const toast = useToast();
  const list = useAsync(() => api.get<any[]>(`/res/projects/${pid}/exports`), [pid]);
  const [fm, setFm] = useState<string[]>(["docx", "pdf"]);
  const names: Record<string, string> = {
    md: "Plain text (Markdown)",
    html: "Web page",
    docx: "Word document",
    pdf: "PDF",
  };
  const dl = useAction(
    async () => {
      const r = await api.blob("GET", `/res/projects/${pid}/export`, undefined, { formats: fm.join(",") });
      saveBlob(r.blob, r.filename);
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Download the report"
        sub="Packages your latest report with its references, evidence table and a fingerprint file so it can be verified later."
      >
        <div className="col gap">
          <div className="row wrap gap">
            {Object.entries(names).map(([k, l]) => (
              <Check
                key={k}
                checked={fm.includes(k)}
                onChange={(v) => setFm(v ? [...fm, k] : fm.filter((x) => x !== k))}
              >
                {l}
              </Check>
            ))}
          </div>
          <div>
            <Button variant="primary" loading={dl.busy} disabled={!fm.length} onClick={() => dl.run()}>
              Download package
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Earlier downloads">
        <AsyncView state={list}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r: any) => r.id}
              empty="Nothing exported yet."
              cols={[
                { key: "w", head: "When", render: (r: any) => fmtRel(r.at) },
                { key: "f", head: "Files", num: true, render: (r: any) => r.files },
                { key: "b", head: "Size", num: true, render: (r: any) => fmtBytes(r.bytes) },
                {
                  key: "s",
                  head: "Fingerprint",
                  render: (r: any) => <span className="mono small">{String(r.sha256 || "").slice(0, 12)}</span>,
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── References ───── */
export function Citations({ pid, style }: { pid: string; style: string }) {
  const toast = useToast();
  const [st, setSt] = useState(style);
  const [fmt, setFmt] = useState("text");
  const [res, setRes] = useState<any>(null);
  const src = useAsync(() => api.get<any[]>(`/res/projects/${pid}/sources`), [pid]);
  const [keys, setKeys] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [chk, setChk] = useState<any>(null);
  const build = useAction(
    async () =>
      setRes(
        await api.post(`/res/projects/${pid}/bibliography`, {
          style: st,
          format: fmt,
          keys: keys.length ? keys : undefined,
        }),
      ),
    { onError: toast.fail },
  );
  const check = useAction(
    async () => setChk(await api.post(`/res/projects/${pid}/references/check`, { text, style: st })),
    { onError: toast.fail },
  );
  const out =
    res?.text ||
    (res?.entries || res?.references || [])
      .map((e: any) => (typeof e === "string" ? e : e.text || e.reference))
      .join("\n\n");
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="Reference list" sub="Built from the sources in this project.">
          <div className="col gap">
            <div className="grid g2">
              <Select label="Style" value={st} onChange={setSt} options={STYLE_OPTS} />
              <Select
                label="Format"
                value={fmt}
                onChange={setFmt}
                options={[
                  { value: "text", label: "Ready to paste" },
                  { value: "bibtex", label: "BibTeX" },
                  { value: "ris", label: "RIS" },
                  { value: "csl", label: "CSL JSON" },
                ]}
              />
            </div>
            <details>
              <summary className="small muted">Only some sources ({keys.length || "all"})</summary>
              <div className="col gap-sm mt-sm" style={{ maxHeight: 220, overflow: "auto" }}>
                {(src.data || []).map((s) => (
                  <Check
                    key={s.id}
                    checked={keys.includes(s.cite_key)}
                    onChange={(v) => setKeys(v ? [...keys, s.cite_key] : keys.filter((k) => k !== s.cite_key))}
                  >
                    {s.title}
                  </Check>
                ))}
              </div>
            </details>
            <div>
              <Button variant="primary" loading={build.busy} onClick={() => build.run()}>
                Build list
              </Button>
            </div>
          </div>
        </Card>
        <Card
          title="Result"
          actions={
            out ? (
              <div className="row gap-sm">
                <CopyButton text={out} />
                <Button
                  size="xs"
                  onClick={() =>
                    saveText(
                      out,
                      `references.${fmt === "text" ? "txt" : fmt === "bibtex" ? "bib" : fmt === "ris" ? "ris" : "json"}`,
                    )
                  }
                >
                  Download
                </Button>
              </div>
            ) : undefined
          }
        >
          {res ? (
            <>
              <div
                className="prose"
                style={{
                  whiteSpace: "pre-wrap",
                  fontFamily: fmt === "text" ? undefined : "var(--font-mono)",
                  fontSize: fmt === "text" ? undefined : 12.5,
                }}
              >
                {out}
              </div>
              {res.warnings?.length > 0 && <Alert kind="warn">{res.warnings.join(" ")}</Alert>}
            </>
          ) : (
            <Empty title="Nothing built yet" />
          )}
        </Card>
      </div>
      <Card
        title="Check my citations"
        sub="Paste your text. Every in-text citation is matched to your reference list, and loose ends are reported."
      >
        <div className="col gap">
          <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />
          <div>
            <Button
              variant="primary"
              loading={check.busy}
              disabled={text.trim().length < 20}
              onClick={() => check.run()}
            >
              Check
            </Button>
          </div>
          {chk && <ResultView data={chk} />}
        </div>
      </Card>
    </div>
  );
}
