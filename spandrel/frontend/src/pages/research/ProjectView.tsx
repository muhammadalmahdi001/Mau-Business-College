import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtDate, fmtNum, fmtPct, fmtRel, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Details,
  DropZone,
  Empty,
  Loader,
  Modal,
  PageHead,
  Progress,
  Segmented,
  Select,
  Stat,
  Table,
  Tabs,
  Tag,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { MethodAdvisor, StatsLab } from "./ResearchMethods";
import { Questions, Proposal, Literature, Evidence, Discovery } from "./ProjectWork";
import { Timeline } from "./ProjectPlan";
import { Writing, Citations } from "./ProjectWriting";
import { Appraisal, Integrity, ArchiveTab, Analysis } from "./ProjectQuality";
import { STYLE_OPTS } from "./Research";

const READY: Record<string, string> = {
  has_research_questions: "Research questions written",
  has_sources: "At least five sources collected",
  sources_analysed: "Every source analysed",
  has_evidence: "Evidence extracted",
  has_timeline: "Timeline planned",
  has_draft: "A draft started",
};

function Overview({ pid, go }: { pid: string; go: (t: string) => void }) {
  const o = useAsync(() => api.get<any>(`/res/projects/${pid}/overview`), [pid]);
  const plan = useAsync(() => api.get<any>(`/res/projects/${pid}/assistant/plan`), [pid]);
  return (
    <AsyncView state={o}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Sources" value={d.counts.sources} detail={`${d.sources_analysed} analysed`} />
            <Stat label="Evidence items" value={d.counts.evidence} />
            <Stat label="Notes" value={d.counts.notes} />
            <Stat
              label="Schedule progress"
              value={fmtPct(d.tasks.progress, 0, true)}
              detail={`${d.counts.tasks} tasks`}
            />
          </div>
          <div className="grid g2">
            <Card
              title="How ready is this project?"
              sub={`${Math.round(d.readiness_score * 100)}% of the basics are in place`}
            >
              <Progress value={d.readiness_score * 100} kind={d.readiness_score > 0.7 ? "ok" : "warn"} />
              <div className="col gap-sm mt">
                {d.readiness.map((r: any) => (
                  <div key={r.check} className="row gap-sm">
                    <Badge kind={r.done ? "ok" : ""}>{r.done ? "Done" : "To do"}</Badge>
                    <span>{READY[r.check] || titleCase(r.check.replace(/_/g, " "))}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card title="What to do next" sub="Based on where the project stands">
              <AsyncView state={plan}>{(p) => <ResultView data={p.steps || p.next_steps || p} />}</AsyncView>
            </Card>
          </div>
          {d.open_comments > 0 && (
            <Alert
              kind="info"
              title={`${d.open_comments} open comment${d.open_comments === 1 ? "" : "s"}`}
              action={
                <Button size="xs" onClick={() => go("team")}>
                  Review
                </Button>
              }
            >
              Your collaborators are waiting for a reply.
            </Alert>
          )}
          <Card title="Recent activity">
            <Activity rows={d.recent_activity} />
          </Card>
        </div>
      )}
    </AsyncView>
  );
}
function Activity({ rows }: { rows: any[] }) {
  return rows?.length ? (
    <div className="col gap-sm">
      {rows.map((a, i) => (
        <div key={a.id || i} className="between small">
          <span>
            <b>{a.actor_name || a.user_name || a.name || "Someone"}</b> {String(a.action || "").replace(/[._]/g, " ")}
            {a.summary ? ` — ${a.summary}` : a.detail && typeof a.detail === "string" ? ` — ${a.detail}` : ""}
          </span>
          <span className="muted">{fmtRel(a.created_at)}</span>
        </div>
      ))}
    </div>
  ) : (
    <Empty title="No activity yet" />
  );
}

/* ───── Sources ───── */
function AddSource({ pid, onClose, onDone }: { pid: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState("manual");
  const [f, setF] = useState({
    title: "",
    authors: "",
    year: "",
    type: "journal",
    container: "",
    doi: "",
    url: "",
    abstract: "",
    text: "",
  });
  const [tags, setTags] = useState<string[]>([]);
  const [fmt, setFmt] = useState("bibtex");
  const [content, setContent] = useState("");
  const docs = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), []);
  const kdocs = useAsync(() => api.get<any>("/knowledge/documents", { limit: 200 }), []);
  const [docId, setDocId] = useState("");
  const [kId, setKId] = useState("");
  const done = (m: string) => {
    toast.ok(m);
    onDone();
    onClose();
  };
  const manual = useAction(
    async () => {
      const authors = f.authors
        .split(";")
        .map((a) => a.trim())
        .filter(Boolean)
        .map((a) => {
          const [family, given] = a.split(",").map((x) => x.trim());
          return { family, given: given || "" };
        });
      await api.post(`/res/projects/${pid}/sources`, {
        source: {
          title: f.title,
          authors,
          year: f.year ? Number(f.year) : undefined,
          type: f.type,
          container: f.container || undefined,
          doi: f.doi || undefined,
          url: f.url || undefined,
          abstract: f.abstract || undefined,
        },
        text: f.text,
        tags,
      });
      done("Source added");
    },
    { onError: toast.fail },
  );
  const imp = useAction(
    async () => {
      const r: any = await api.post(`/res/projects/${pid}/sources/import`, { content, format: fmt });
      done(
        `Imported ${r.added ?? r.imported ?? r.count ?? ""} reference${(r.added ?? r.imported ?? r.count) === 1 ? "" : "s"}`.replace(
          "  ",
          " ",
        ),
      );
    },
    { onError: toast.fail },
  );
  const fromDoc = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/sources/from-document`, { document_id: docId });
      done("Added from your documents");
    },
    { onError: toast.fail },
  );
  const fromK = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/sources/from-knowledge`, { kno_document_id: kId });
      done("Added from the knowledge base");
    },
    { onError: toast.fail },
  );
  const dl = (x: any) => (x?.items || x?.documents || (Array.isArray(x) ? x : [])) as any[];
  return (
    <Modal title="Add a source" size="wide" onClose={onClose}>
      <div className="col gap">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "manual", label: "Type it in" },
            { value: "import", label: "Import references" },
            { value: "doc", label: "From my documents" },
            { value: "kb", label: "From the knowledge base" },
          ]}
        />
        {mode === "manual" && (
          <>
            <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <TextInput
              label="Authors"
              hint="Family name, given name; next author…"
              value={f.authors}
              onChange={(e) => setF({ ...f, authors: e.target.value })}
            />
            <div className="grid g3">
              <TextInput label="Year" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} />
              <Select
                label="Kind"
                value={f.type}
                onChange={(v) => setF({ ...f, type: v })}
                options={["journal", "book", "chapter", "report", "thesis", "web", "conference"].map((v) => ({
                  value: v,
                  label: titleCase(v),
                }))}
              />
              <TextInput
                label="Journal or publisher"
                value={f.container}
                onChange={(e) => setF({ ...f, container: e.target.value })}
              />
            </div>
            <div className="grid g2">
              <TextInput label="DOI" value={f.doi} onChange={(e) => setF({ ...f, doi: e.target.value })} />
              <TextInput label="Web address" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
            </div>
            <TextArea label="Abstract" value={f.abstract} onChange={(e) => setF({ ...f, abstract: e.target.value })} />
            <TextArea
              tall
              label="Full text (paste if you have it; improves analysis)"
              value={f.text}
              onChange={(e) => setF({ ...f, text: e.target.value })}
            />
            <TagInput label="Tags" value={tags} onChange={setTags} />
            <div>
              <Button
                variant="primary"
                loading={manual.busy}
                disabled={f.title.trim().length < 2}
                onClick={() => manual.run()}
              >
                Add source
              </Button>
            </div>
          </>
        )}
        {mode === "import" && (
          <>
            <Select
              label="Format"
              value={fmt}
              onChange={setFmt}
              options={[
                { value: "bibtex", label: "BibTeX" },
                { value: "ris", label: "RIS (EndNote, Mendeley, Zotero)" },
                { value: "csl", label: "CSL JSON" },
              ]}
            />
            <DropZone
              accept=".bib,.ris,.json,.txt"
              title="Drop an export file"
              onFile={async (file) => setContent(await file.text())}
            />
            <TextArea
              mono
              tall
              label="Or paste the references"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <div>
              <Button variant="primary" loading={imp.busy} disabled={!content.trim()} onClick={() => imp.run()}>
                Import
              </Button>
            </div>
          </>
        )}
        {mode === "doc" && (
          <>
            <Select
              label="Document"
              placeholder="Choose one of your documents"
              value={docId}
              onChange={setDocId}
              options={dl(docs.data).map((d: any) => ({ value: d.id, label: d.title || d.filename }))}
            />
            <div>
              <Button variant="primary" loading={fromDoc.busy} disabled={!docId} onClick={() => fromDoc.run()}>
                Add as a source
              </Button>
            </div>
          </>
        )}
        {mode === "kb" && (
          <>
            <Select
              label="Knowledge document"
              placeholder="Choose a document"
              value={kId}
              onChange={setKId}
              options={dl(kdocs.data).map((d: any) => ({ value: d.id, label: d.title }))}
            />
            <div>
              <Button variant="primary" loading={fromK.busy} disabled={!kId} onClick={() => fromK.run()}>
                Add as a source
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
function authorLine(a: any[]) {
  return (
    (a || [])
      .map((x) => x.family || x.name || x)
      .slice(0, 3)
      .join(", ") + ((a || []).length > 3 ? " et al." : "")
  );
}
function Sources({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useAsync(
    () => api.get<any[]>(`/res/projects/${pid}/sources`, { q: q || undefined, tag: tag || undefined }),
    [pid, q, tag],
  );
  const assessAll = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/sources/assess-all`, {});
      toast.ok("Reliability checked for every source");
      list.reload();
    },
    { onError: toast.fail },
  );
  const analyseAll = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/literature/analyze-all`, {});
      toast.ok("All sources analysed");
      list.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      if (
        !(await confirm({
          title: "Remove this source?",
          body: "Evidence taken from it is removed too.",
          confirm: "Remove",
          danger: true,
        }))
      )
        return;
      await api.del(`/res/projects/${pid}/sources/${id}`);
      setOpen(null);
      list.reload();
    },
    { onError: toast.fail },
  );
  const tags = Array.from(new Set((list.data || []).flatMap((s) => s.tags || [])));
  const rel = (s: any) => s.reliability?.score ?? s.reliability?.overall;
  return (
    <div className="col gap-lg">
      <div className="row wrap" style={{ alignItems: "flex-end" }}>
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search title, author or key"
          style={{ flex: 1, minWidth: 220 }}
        />
        {tags.length > 0 && (
          <Select
            placeholder="Any tag"
            value={tag}
            onChange={setTag}
            options={[{ value: "", label: "Any tag" }, ...tags.map((t) => ({ value: t, label: t }))]}
          />
        )}
        {canEdit && (
          <>
            <Button onClick={() => analyseAll.run()} loading={analyseAll.busy}>
              Analyse all
            </Button>
            <Button onClick={() => assessAll.run()} loading={assessAll.busy}>
              Check reliability
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}>
              Add source
            </Button>
          </>
        )}
      </div>
      <AsyncView state={list}>
        {(rows) =>
          rows.length ? (
            <Table
              rows={rows}
              rowKey={(r: any) => r.id}
              onRow={(r: any) => setOpen(r.id)}
              cols={[
                {
                  key: "t",
                  head: "Source",
                  render: (r: any) => (
                    <>
                      <b>{r.title}</b>
                      <div className="muted small">
                        {authorLine(r.authors)}
                        {r.year ? ` (${r.year})` : ""}
                        {r.container ? ` · ${r.container}` : ""}
                      </div>
                    </>
                  ),
                },
                { key: "k", head: "Key", render: (r: any) => <span className="mono small">{r.cite_key}</span> },
                {
                  key: "c",
                  head: "Kind",
                  render: (r: any) =>
                    r.classification?.label || r.classification?.type || (r.type ? titleCase(r.type) : "—"),
                },
                {
                  key: "r",
                  head: "Reliability",
                  render: (r: any) =>
                    rel(r) != null ? (
                      <Badge kind={rel(r) >= 0.7 ? "ok" : rel(r) >= 0.4 ? "warn" : "bad"}>
                        {Math.round(rel(r) * (rel(r) <= 1 ? 100 : 1))}%
                      </Badge>
                    ) : (
                      <span className="muted">Not checked</span>
                    ),
                },
                {
                  key: "g",
                  head: "Tags",
                  render: (r: any) => (
                    <div className="row wrap gap-sm">
                      {(r.tags || []).map((t: string) => (
                        <Tag key={t}>{t}</Tag>
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <Empty
              title="No sources yet"
              action={
                canEdit ? (
                  <Button variant="primary" onClick={() => setAdding(true)}>
                    Add your first source
                  </Button>
                ) : undefined
              }
            >
              Add papers, books and reports you will rely on. You can also import a reference-manager export.
            </Empty>
          )
        }
      </AsyncView>
      {adding && <AddSource pid={pid} onClose={() => setAdding(false)} onDone={list.reload} />}
      {open && (
        <SourceDetail
          pid={pid}
          sid={open}
          canEdit={canEdit}
          onClose={() => setOpen(null)}
          onChange={list.reload}
          onDelete={() => del.run(open)}
        />
      )}
    </div>
  );
}
function SourceDetail({
  pid,
  sid,
  canEdit,
  onClose,
  onChange,
  onDelete,
}: {
  pid: string;
  sid: string;
  canEdit: boolean;
  onClose: () => void;
  onChange: () => void;
  onDelete: () => void;
}) {
  const toast = useToast();
  const s = useAsync(() => api.get<any>(`/res/projects/${pid}/sources/${sid}`), [pid, sid]);
  const [tags, setTags] = useState<string[] | null>(null);
  const [topic, setTopic] = useState("");
  const act =
    (path: string, msg: string, body: any = {}) =>
    async () => {
      await api.post(`/res/projects/${pid}/sources/${sid}/${path}`, body);
      toast.ok(msg);
      s.reload();
      onChange();
    };
  const classify = useAction(act("classify", "Classified"), { onError: toast.fail });
  const assess = useAction(async () => act("assess", "Reliability checked", { topic: topic || undefined })(), {
    onError: toast.fail,
  });
  const analyse = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/literature/analyze/${sid}`, {});
      toast.ok("Analysed");
      s.reload();
    },
    { onError: toast.fail },
  );
  const extract = useAction(
    async () => {
      const r: any = await api.post(`/res/projects/${pid}/sources/${sid}/evidence/extract`, {});
      toast.ok(`Extracted ${r.added ?? r.count ?? r.items?.length ?? 0} evidence items`);
    },
    { onError: toast.fail },
  );
  const saveTags = useAction(
    async () => {
      await api.put(`/res/projects/${pid}/sources/${sid}/tags`, { tags });
      toast.ok("Tags saved");
      setTags(null);
      s.reload();
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={s.data?.title || "Source"}
      size="wide"
      onClose={onClose}
      footer={
        canEdit ? (
          <>
            <Button variant="danger" onClick={onDelete}>
              Remove
            </Button>
            <Button onClick={() => classify.run()} loading={classify.busy}>
              Classify
            </Button>
            <Button onClick={() => analyse.run()} loading={analyse.busy}>
              Analyse
            </Button>
            <Button onClick={() => extract.run()} loading={extract.busy}>
              Extract evidence
            </Button>
          </>
        ) : undefined
      }
    >
      <AsyncView state={s}>
        {(d) => (
          <div className="col gap">
            <div className="muted">
              {authorLine(d.authors)}
              {d.year ? ` (${d.year})` : ""}
              {d.container ? ` · ${d.container}` : ""}
            </div>
            <div className="row gap-sm wrap">
              <span className="mono small">{d.cite_key}</span>
              {d.doi && (
                <a href={`https://doi.org/${d.doi}`} target="_blank" rel="noreferrer">
                  DOI
                </a>
              )}
              {d.url && (
                <a href={d.url} target="_blank" rel="noreferrer">
                  Open the source
                </a>
              )}
            </div>
            {d.abstract && (
              <Card title="Abstract" tight>
                <div className="prose">{d.abstract}</div>
              </Card>
            )}
            <div className="grid g2">
              <Card title="Classification" tight>
                {Object.keys(d.classification || {}).length ? (
                  <ResultView data={d.classification} />
                ) : (
                  <span className="muted">Not classified yet.</span>
                )}
              </Card>
              <Card title="Reliability" tight>
                {Object.keys(d.reliability || {}).length ? (
                  <ResultView data={d.reliability} />
                ) : (
                  <span className="muted">Not checked yet.</span>
                )}
                {canEdit && (
                  <div className="row mt" style={{ alignItems: "flex-end" }}>
                    <TextInput
                      label="Relevant to"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      placeholder="Your topic (optional)"
                    />
                    <Button size="xs" loading={assess.busy} onClick={() => assess.run()}>
                      Check
                    </Button>
                  </div>
                )}
              </Card>
            </div>
            {d.analysis && (
              <Card title="What it says" tight>
                <ResultView data={d.analysis} />
              </Card>
            )}
            {canEdit && (
              <Card title="Tags" tight>
                <TagInput value={tags ?? d.tags ?? []} onChange={setTags} />
                {tags && (
                  <div className="mt">
                    <Button size="xs" variant="primary" loading={saveTags.busy} onClick={() => saveTags.run()}>
                      Save tags
                    </Button>
                  </div>
                )}
              </Card>
            )}
          </div>
        )}
      </AsyncView>
    </Modal>
  );
}

/* ───── Notes ───── */
function Notes({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const list = useAsync(() => api.get<any[]>(`/res/projects/${pid}/notes`, { q: q || undefined }), [pid, q]);
  const [edit, setEdit] = useState<any>(null);
  const save = useAction(
    async () => {
      const b = { title: edit.title, body: edit.body, tags: edit.tags || [] };
      if (edit.id) await api.patch(`/res/projects/${pid}/notes/${edit.id}`, { ...b, expected_version: edit.version });
      else await api.post(`/res/projects/${pid}/notes`, b);
      toast.ok("Note saved");
      setEdit(null);
      list.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      if (!(await confirm({ title: "Delete this note?", confirm: "Delete", danger: true }))) return;
      await api.del(`/res/projects/${pid}/notes/${id}`);
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="row">
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" style={{ flex: 1 }} />
        {canEdit && (
          <Button variant="primary" onClick={() => setEdit({ title: "", body: "", tags: [] })}>
            New note
          </Button>
        )}
      </div>
      <AsyncView state={list}>
        {(rows) =>
          rows.length ? (
            <div className="grid g3">
              {rows.map((n) => (
                <div key={n.id} className="tile" style={{ cursor: "pointer" }} onClick={() => setEdit(n)}>
                  <div className="between">
                    <b>{n.title}</b>
                    {canEdit && (
                      <button
                        className="linklike"
                        onClick={(e) => {
                          e.stopPropagation();
                          del.run(n.id);
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  <div
                    className="muted small mt-sm"
                    style={{
                      display: "-webkit-box",
                      WebkitLineClamp: 4,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {n.body}
                  </div>
                  <div className="row wrap gap-sm mt-sm">
                    {(n.tags || []).map((t: string) => (
                      <Tag key={t}>{t}</Tag>
                    ))}
                  </div>
                  <div className="muted small mt-sm">{fmtRel(n.updated_at)}</div>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No notes yet">Capture ideas, quotes and questions as you read.</Empty>
          )
        }
      </AsyncView>
      {edit && (
        <Modal
          title={edit.id ? "Edit note" : "New note"}
          size="wide"
          onClose={() => setEdit(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              {canEdit && (
                <Button variant="primary" loading={save.busy} disabled={!edit.title.trim()} onClick={() => save.run()}>
                  Save
                </Button>
              )}
            </>
          }
        >
          <div className="col gap">
            <TextInput label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <TextArea
              tall
              label="Note"
              value={edit.body}
              onChange={(e) => setEdit({ ...edit, body: e.target.value })}
            />
            <TagInput label="Tags" value={edit.tags || []} onChange={(t) => setEdit({ ...edit, tags: t })} />
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ───── Team ───── */
function Team({ pid, role }: { pid: string; role: string }) {
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const members = useAsync(() => api.get<any[]>(`/res/projects/${pid}/members`), [pid]);
  const users = useAsync(() => api.get<any[]>("/admin/users"), [], can("platform.read"));
  const comments = useAsync(() => api.get<any[]>(`/res/projects/${pid}/comments`), [pid]);
  const reviews = useAsync(() => api.get<any[]>(`/res/projects/${pid}/reviews`), [pid]);
  const [uid, setUid] = useState("");
  const [r, setR] = useState("editor");
  const [text, setText] = useState("");
  const [reply, setReply] = useState<Record<string, string>>({});
  const [rv, setRv] = useState({ reviewer_id: "", target_kind: "document", target_id: "", message: "" });
  const docs = useAsync(() => api.get<any[]>(`/res/projects/${pid}/documents`), [pid]);
  const isOwner = role === "owner";
  const canComment = role !== "viewer";
  const add = useAction(
    async () => {
      await api.put(`/res/projects/${pid}/members/${uid}`, { role: r });
      toast.ok("Member added");
      setUid("");
      members.reload();
    },
    { onError: toast.fail },
  );
  const rm = useAction(
    async (m: any) => {
      if (!(await confirm({ title: `Remove ${m.name}?`, confirm: "Remove", danger: true }))) return;
      await api.del(`/res/projects/${pid}/members/${m.user_id}`);
      members.reload();
    },
    { onError: toast.fail },
  );
  const post = useAction(
    async (parent?: string) => {
      const body = parent ? reply[parent] : text;
      await api.post(`/res/projects/${pid}/comments`, { target_kind: "project", body, parent_id: parent });
      if (parent) setReply({ ...reply, [parent]: "" });
      else setText("");
      comments.reload();
    },
    { onError: toast.fail },
  );
  const resolve = useAction(
    async (c: any) => {
      await api.patch(`/res/projects/${pid}/comments/${c.id}`, { resolved: !c.resolved });
      comments.reload();
    },
    { onError: toast.fail },
  );
  const ask = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/reviews`, { ...rv, message: rv.message || undefined });
      toast.ok("Review requested");
      setRv({ ...rv, message: "" });
      reviews.reload();
    },
    { onError: toast.fail },
  );
  const verdict = useAction(
    async (id: string, v: string) => {
      await api.post(`/res/projects/${pid}/reviews/${id}`, { verdict: v });
      reviews.reload();
    },
    { onError: toast.fail },
  );
  const top = (comments.data || []).filter((c) => !c.parent_id);
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="People on this project">
          <AsyncView state={members}>
            {(rows) => (
              <Table
                compact
                rows={rows}
                rowKey={(m: any) => m.user_id}
                cols={[
                  { key: "n", head: "Name", render: (m: any) => <b>{m.name}</b> },
                  {
                    key: "r",
                    head: "Can",
                    render: (m: any) =>
                      (({ owner: "Own it", editor: "Edit", commenter: "Comment", viewer: "View" }) as any)[m.role] ||
                      m.role,
                  },
                  {
                    key: "x",
                    head: "",
                    render: (m: any) =>
                      isOwner && m.role !== "owner" ? (
                        <Button size="xs" variant="ghost" onClick={() => rm.run(m)}>
                          Remove
                        </Button>
                      ) : null,
                  },
                ]}
              />
            )}
          </AsyncView>
          {isOwner && (
            <div className="row mt" style={{ alignItems: "flex-end" }}>
              {users.data ? (
                <Select
                  label="Add someone"
                  placeholder="Choose a person"
                  value={uid}
                  onChange={setUid}
                  options={users.data.map((u: any) => ({ value: u.id, label: u.display_name || u.email }))}
                />
              ) : (
                <TextInput label="Person's account ID" value={uid} onChange={(e) => setUid(e.target.value)} />
              )}
              <Select
                value={r}
                onChange={setR}
                options={[
                  { value: "editor", label: "Can edit" },
                  { value: "commenter", label: "Can comment" },
                  { value: "viewer", label: "Can view" },
                ]}
              />
              <Button variant="primary" disabled={!uid} loading={add.busy} onClick={() => add.run()}>
                Add
              </Button>
            </div>
          )}
        </Card>
        <Card title="Ask for a review" sub="Ask a team member to look over a draft.">
          <div className="col gap">
            <Select
              label="Reviewer"
              placeholder="Choose"
              value={rv.reviewer_id}
              onChange={(v) => setRv({ ...rv, reviewer_id: v })}
              options={(members.data || [])
                .filter((m) => m.role !== "owner" || true)
                .map((m) => ({ value: m.user_id, label: m.name }))}
            />
            <Select
              label="Draft"
              placeholder="Choose"
              value={rv.target_id}
              onChange={(v) => setRv({ ...rv, target_id: v })}
              options={(docs.data || []).map((d) => ({ value: d.id, label: d.title }))}
            />
            <TextInput label="Message" value={rv.message} onChange={(e) => setRv({ ...rv, message: e.target.value })} />
            <div>
              <Button
                variant="primary"
                loading={ask.busy}
                disabled={!rv.reviewer_id || !rv.target_id}
                onClick={() => ask.run()}
              >
                Request review
              </Button>
            </div>
          </div>
          <AsyncView state={reviews}>
            {(rows) =>
              rows.length ? (
                <div className="col gap-sm mt">
                  {rows.map((x: any) => (
                    <div key={x.id} className="between small">
                      <span>
                        {x.reviewer_name || "Reviewer"} · {x.target_title || "Draft"}
                      </span>
                      {x.verdict ? (
                        <Badge kind={x.verdict === "approved" ? "ok" : "warn"}>
                          {titleCase(x.verdict.replace(/_/g, " "))}
                        </Badge>
                      ) : (
                        <span className="row gap-sm">
                          <Button size="xs" onClick={() => verdict.run(x.id, "approved")}>
                            Approve
                          </Button>
                          <Button size="xs" onClick={() => verdict.run(x.id, "changes_requested")}>
                            Request changes
                          </Button>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : null
            }
          </AsyncView>
        </Card>
      </div>
      <Card title="Discussion">
        {canComment && (
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextArea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Share a thought with the team"
              style={{ flex: 1 }}
            />
            <Button variant="primary" disabled={!text.trim()} loading={post.busy} onClick={() => post.run()}>
              Post
            </Button>
          </div>
        )}
        <AsyncView state={comments}>
          {() =>
            top.length ? (
              <div className="col gap mt">
                {top.map((c: any) => (
                  <div key={c.id} className="cite-card" style={{ opacity: c.resolved ? 0.6 : 1 }}>
                    <div className="between">
                      <b>{c.author_name || c.user_name || "Someone"}</b>
                      <span className="muted small">{fmtRel(c.created_at)}</span>
                    </div>
                    <div className="mt-sm">{c.body}</div>
                    {(comments.data || [])
                      .filter((x) => x.parent_id === c.id)
                      .map((x: any) => (
                        <div
                          key={x.id}
                          className="small mt-sm"
                          style={{ paddingLeft: 12, borderLeft: "2px solid var(--line)" }}
                        >
                          <b>{x.author_name || x.user_name}</b> {x.body}
                        </div>
                      ))}
                    {canComment && (
                      <div className="row mt-sm">
                        <TextInput
                          size={1}
                          placeholder="Reply"
                          value={reply[c.id] || ""}
                          onChange={(e) => setReply({ ...reply, [c.id]: e.target.value })}
                          style={{ flex: 1 }}
                        />
                        <Button size="xs" disabled={!(reply[c.id] || "").trim()} onClick={() => post.run(c.id)}>
                          Reply
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => resolve.run(c)}>
                          {c.resolved ? "Reopen" : "Resolve"}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="No discussion yet" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── Assistant ───── */
function Assistant({ pid }: { pid: string }) {
  const toast = useToast();
  const [msg, setMsg] = useState("");
  const [session, setSession] = useState<string | undefined>();
  const [turns, setTurns] = useState<{ role: string; text: string; sources?: any[] }[]>([]);
  const sessions = useAsync(() => api.get<any[]>(`/res/projects/${pid}/assistant/sessions`), [pid]);
  const send = useAction(
    async () => {
      const m = msg;
      setMsg("");
      setTurns((t) => [...t, { role: "me", text: m }]);
      const r: any = await api.post(`/res/projects/${pid}/assistant/ask`, { message: m, session });
      setSession(r.session || session);
      setTurns((t) => [...t, { role: "ai", text: r.answer || r.reply || "", sources: r.sources || r.citations }]);
      sessions.reload();
    },
    { onError: toast.fail },
  );
  const load = useAction(
    async (sid: string) => {
      const r: any = await api.get(`/res/projects/${pid}/assistant/sessions/${sid}`);
      setSession(sid);
      setTurns(
        (r.messages || r.turns || []).map((x: any) => ({
          role: x.role === "user" ? "me" : "ai",
          text: x.content || x.text || x.message || "",
        })),
      );
    },
    { onError: toast.fail },
  );
  return (
    <div className="doc-layout">
      <Card
        title="Earlier conversations"
        tight
        actions={
          <Button
            size="xs"
            onClick={() => {
              setSession(undefined);
              setTurns([]);
            }}
          >
            New
          </Button>
        }
      >
        <AsyncView state={sessions}>
          {(rows) =>
            rows.length ? (
              <div className="col gap-sm">
                {rows.map((s: any) => (
                  <button
                    key={s.id || s.session}
                    className={`list-item ${session === (s.id || s.session) ? "on" : ""}`}
                    onClick={() => load.run(s.id || s.session)}
                  >
                    {s.title || s.first_message || "Conversation"}
                    <div className="muted small">{fmtRel(s.updated_at || s.created_at)}</div>
                  </button>
                ))}
              </div>
            ) : (
              <span className="muted small">None yet.</span>
            )
          }
        </AsyncView>
      </Card>
      <Card
        title="Ask about this project"
        sub="Answers use only your sources, notes and evidence, and say where each point comes from."
      >
        <div className="col gap">
          {turns.length ? (
            turns.map((t, i) => (
              <div
                key={i}
                className={t.role === "me" ? "msg-me" : "msg-ai"}
                style={{
                  padding: "10px 14px",
                  borderRadius: 10,
                  background: t.role === "me" ? "var(--panel-2)" : "transparent",
                  border: "1px solid var(--line)",
                }}
              >
                <div style={{ whiteSpace: "pre-wrap" }}>{t.text}</div>
                {!!t.sources?.length && (
                  <div className="row wrap gap-sm mt-sm">
                    {t.sources.map((s: any, j: number) => (
                      <Badge key={j}>{s.cite_key || s.title || s.source || "Source"}</Badge>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            <Empty title="Ask your first question">
              For example: “Which of my sources disagree about mobile money adoption?”
            </Empty>
          )}
          {send.busy && <Loader text="Reading your sources" />}
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextArea
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && msg.trim()) {
                  e.preventDefault();
                  send.run();
                }
              }}
              style={{ flex: 1 }}
            />
            <Button variant="primary" disabled={!msg.trim()} loading={send.busy} onClick={() => send.run()}>
              Ask
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ───── Settings ───── */
function Settings({ pid, data, reload }: { pid: string; data: any; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    title: data.title,
    discipline: data.discipline || "",
    description: data.description || "",
    style: data.settings?.citation_style || "apa7",
  });
  const save = useAction(
    async () => {
      await api.patch(`/res/projects/${pid}`, {
        title: f.title,
        discipline: f.discipline,
        description: f.description,
        settings: { ...data.settings, citation_style: f.style },
      });
      toast.ok("Saved");
      reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Project details">
      <div className="col gap" style={{ maxWidth: 640 }}>
        <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <TextInput
          label="Field of study"
          value={f.discipline}
          onChange={(e) => setF({ ...f, discipline: e.target.value })}
        />
        <TextArea
          label="Description"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        <Select
          label="Referencing style"
          value={f.style}
          onChange={(v) => setF({ ...f, style: v })}
          options={STYLE_OPTS}
        />
        <div>
          <Button variant="primary" loading={save.busy} disabled={f.title.trim().length < 3} onClick={() => save.run()}>
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function ProjectView() {
  const { pid = "" } = useParams();
  const [tab, setTab] = usePersisted(`res.tab.${pid}`, "overview");
  const p = useAsync(() => api.get<any>(`/res/projects/${pid}`), [pid]);
  useTitle(p.data?.title || "Research project");
  return (
    <div className="page">
      <AsyncView state={p}>
        {(d) => {
          const role = d.role || "owner";
          const canEdit = role === "owner" || role === "editor";
          const style = d.settings?.citation_style || "apa7";
          return (
            <>
              <PageHead
                eyebrow="Research project"
                title={d.title}
                lead={d.description || d.discipline}
                actions={
                  <div className="row gap-sm">
                    <Badge kind="ok">{titleCase(role)}</Badge>
                    <Link to="/research" className="btn ghost">
                      All projects
                    </Link>
                  </div>
                }
              />
              <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "overview", label: "Overview" },
                  { id: "sources", label: "Sources" },
                  { id: "discover", label: "Find sources", hidden: !canEdit },
                  { id: "notes", label: "Notes" },
                  { id: "questions", label: "Questions" },
                  { id: "proposal", label: "Proposal" },
                  { id: "literature", label: "Literature" },
                  { id: "evidence", label: "Evidence" },
                  { id: "method", label: "Method", hidden: !canEdit },
                  { id: "stats", label: "Statistics", hidden: !canEdit },
                  { id: "plan", label: "Timeline" },
                  { id: "writing", label: "Writing" },
                  { id: "cite", label: "References" },
                  { id: "appraisal", label: "Appraisal" },
                  { id: "integrity", label: "Integrity" },
                  { id: "analysis", label: "Text analysis" },
                  { id: "assistant", label: "Assistant" },
                  { id: "team", label: "Team" },
                  { id: "archive", label: "Archive" },
                  { id: "settings", label: "Settings", hidden: role !== "owner" },
                ]}
              />
              <div className="mt-lg">
                {tab === "overview" && <Overview pid={pid} go={setTab} />}
                {tab === "sources" && <Sources pid={pid} canEdit={canEdit} />}
                {tab === "discover" && <Discovery pid={pid} />}
                {tab === "notes" && <Notes pid={pid} canEdit={canEdit} />}
                {tab === "questions" && <Questions pid={pid} canEdit={canEdit} />}
                {tab === "proposal" && <Proposal pid={pid} canEdit={canEdit} />}
                {tab === "literature" && <Literature pid={pid} canEdit={canEdit} />}
                {tab === "evidence" && <Evidence pid={pid} canEdit={canEdit} />}
                {tab === "method" && <MethodAdvisor projectId={pid} />}
                {tab === "stats" && <StatsLab projectId={pid} />}
                {tab === "plan" && <Timeline pid={pid} canEdit={canEdit} />}
                {tab === "writing" && <Writing pid={pid} canEdit={canEdit} style={style} />}
                {tab === "cite" && <Citations pid={pid} style={style} />}
                {tab === "appraisal" && <Appraisal pid={pid} canEdit={canEdit} />}
                {tab === "integrity" && <Integrity pid={pid} />}
                {tab === "analysis" && <Analysis pid={pid} />}
                {tab === "assistant" && <Assistant pid={pid} />}
                {tab === "team" && <Team pid={pid} role={role} />}
                {tab === "archive" && <ArchiveTab pid={pid} title={d.title} />}
                {tab === "settings" && <Settings pid={pid} data={d} reload={p.reload} />}
              </div>
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}
