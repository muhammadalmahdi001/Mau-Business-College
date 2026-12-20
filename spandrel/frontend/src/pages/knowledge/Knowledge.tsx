import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, usePersisted, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDate, fmtDateTime, fmtNum, fmtPct, fmtRel, titleCase, toUnix, clip } from "../../lib/format";
import { CLASSIFICATIONS, CLASS_HELP, CLASS_TONE, ROLE_LABEL } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Details,
  DropZone,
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
  Table,
  Tabs,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
  Check,
} from "../../ui/kit";
import { BarChart, Donut } from "../../ui/viz";
import { Prose } from "../../ui/Prose";

const DOC_TYPES = [
  "policy",
  "procedure",
  "handbook",
  "guideline",
  "form",
  "circular",
  "syllabus",
  "faq",
  "minutes",
  "report",
  "other",
].map((t) => ({ value: t, label: titleCase(t) }));
const CATEGORIES = [
  "academic",
  "finance",
  "admissions",
  "examinations",
  "hr",
  "ict",
  "student_affairs",
  "library",
  "quality",
  "governance",
].map((t) => ({ value: t, label: titleCase(t.replace(/_/g, " ")) }));
const KINDS = [
  { value: "document_set", label: "A set of documents" },
  { value: "website", label: "A website" },
  { value: "repository", label: "A shared repository" },
  { value: "database", label: "A database" },
];
const APPROVAL: Record<string, string> = {
  approved: "Approved",
  pending: "Waiting for approval",
  draft: "Draft",
  rejected: "Rejected",
  expired: "Expired",
  archived: "Archived",
};

/* ───────── Upload ───────── */
function UploadDialog({
  sources,
  replace,
  onClose,
  onDone,
}: {
  sources: any[];
  replace?: any;
  onClose: () => void;
  onDone: (r: any) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState<any>({
    source_id: replace?.source_id || sources.find((s) => s.status === "active")?.id || "",
    title: replace?.title || "",
    doc_type: replace?.doc_type || "",
    category: replace?.category || "",
    classification: replace?.classification || "",
    change_note: "",
    expires: "",
    auto_approve: false,
  });
  const toast = useToast();
  const { can } = useSession();
  const go = useAction(
    async () => {
      const r: any = await api.upload("/knowledge/documents", file!, {
        source_id: f.source_id,
        title: f.title,
        doc_type: f.doc_type,
        category: f.category,
        classification: f.classification,
        change_note: f.change_note,
        replace_document_id: replace?.id,
        auto_approve: f.auto_approve ? "1" : undefined,
        expires_at: f.expires ? toUnix(f.expires) : undefined,
      });
      toast.ok(
        r.unchanged
          ? "That file is identical to the current version. Nothing changed."
          : replace
            ? "New version added"
            : "Document added to the knowledge base",
      );
      onDone(r);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={replace ? `New version of ${replace.title}` : "Add a document"}
      sub="PDF, Word, Excel, PowerPoint, web pages and plain text are all supported."
      onClose={onClose}
      size="wide"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={go.busy} disabled={!file || !f.source_id} onClick={() => go.run()}>
            {replace ? "Upload new version" : "Add to knowledge base"}
          </Button>
        </>
      }
    >
      <div className="col gap">
        <DropZone
          file={file}
          onFile={(x) => {
            setFile(x);
            if (!f.title) setF((p: any) => ({ ...p, title: x.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") }));
          }}
          hint="Drag a file here or choose one"
        />
        <div className="grid g2">
          <Select
            label="Source"
            hint="The collection this belongs to"
            value={f.source_id}
            onChange={(v) => setF({ ...f, source_id: v })}
            options={sources.filter((s) => s.status === "active").map((s) => ({ value: s.id, label: s.name }))}
            disabled={!!replace}
          />
          <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <Select
            label="Kind of document"
            placeholder="Detect automatically"
            value={f.doc_type}
            onChange={(v) => setF({ ...f, doc_type: v })}
            options={DOC_TYPES}
          />
          <Select
            label="Area"
            placeholder="Detect automatically"
            value={f.category}
            onChange={(v) => setF({ ...f, category: v })}
            options={CATEGORIES}
          />
          <Select
            label="Who may see it"
            placeholder="Use the source's setting"
            value={f.classification}
            onChange={(v) => setF({ ...f, classification: v })}
            options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
            hint={f.classification ? CLASS_HELP[f.classification] : undefined}
          />
          <TextInput
            label="Review by"
            type="date"
            hint="After this date it is flagged as out of date"
            value={f.expires}
            onChange={(e) => setF({ ...f, expires: e.target.value })}
          />
        </div>
        {replace && (
          <TextInput
            label="What changed?"
            value={f.change_note}
            onChange={(e) => setF({ ...f, change_note: e.target.value })}
            placeholder="For example, updated the 2026 fee table"
          />
        )}
        {can("knowledge.approve") && (
          <Check checked={f.auto_approve} onChange={(v) => setF({ ...f, auto_approve: v })}>
            Approve immediately. Otherwise it waits for an approver before the assistant can use it.
          </Check>
        )}
      </div>
    </Modal>
  );
}

/* ───────── Library ───────── */
function Library() {
  const { can } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [source, setSource] = useState("");
  const [state, setState] = useState("");
  const [type, setType] = useState("");
  const sources = useAsync(() => api.get<any[]>("/knowledge/sources"), []);
  const docs = useAsync(
    () =>
      api.get<any[]>("/knowledge/documents", {
        q: dq || undefined,
        source_id: source || undefined,
        state: state || undefined,
        type: type || undefined,
        limit: 200,
      }),
    [dq, source, state, type],
  );
  const [up, setUp] = useState(false);
  return (
    <>
      <Card
        title="Documents"
        sub="Everything the assistant is allowed to draw on"
        actions={
          can("knowledge.write") && (
            <Button size="sm" variant="primary" onClick={() => setUp(true)} disabled={!sources.data?.length}>
              Add a document
            </Button>
          )
        }
      >
        <div className="row wrap mb">
          <TextInput
            placeholder="Search titles and content"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: 280 }}
          />
          <Select
            value={source}
            onChange={setSource}
            placeholder="All sources"
            options={(sources.data || []).map((s) => ({ value: s.id, label: s.name }))}
          />
          <Select value={type} onChange={setType} placeholder="All kinds" options={DOC_TYPES} />
          <Select
            value={state}
            onChange={setState}
            placeholder="Any status"
            options={Object.entries(APPROVAL).map(([v, l]) => ({ value: v, label: l }))}
          />
        </div>
        <AsyncView state={docs}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              onRow={(r) => nav(`/knowledge/documents/${r.id}`)}
              empty="No documents match."
              cols={[
                {
                  key: "t",
                  head: "Title",
                  render: (r) => (
                    <>
                      <b>{r.title}</b>
                      <div className="muted small">{r.metadata?.filename}</div>
                    </>
                  ),
                },
                { key: "k", head: "Kind", render: (r) => titleCase(r.doc_type) },
                { key: "c", head: "Area", render: (r) => titleCase(r.category?.replace(/_/g, " ")) },
                { key: "v", head: "Version", num: true, render: (r) => `v${r.current_version}` },
                {
                  key: "a",
                  head: "Status",
                  render: (r) => <StatusBadge status={r.approval_state} label={APPROVAL[r.approval_state]} />,
                },
                {
                  key: "l",
                  head: "Access",
                  render: (r) => <Badge kind={CLASS_TONE[r.classification]}>{titleCase(r.classification)}</Badge>,
                },
                {
                  key: "q",
                  head: "Quality",
                  num: true,
                  render: (r) => (r.quality_score != null ? fmtPct(r.quality_score, 0, true) : "—"),
                },
                { key: "u", head: "Updated", render: (r) => fmtRel(r.updated_at) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {up && sources.data && (
        <UploadDialog
          sources={sources.data}
          onClose={() => setUp(false)}
          onDone={(r) => {
            setUp(false);
            docs.reload();
            if (r.document_id) nav(`/knowledge/documents/${r.document_id}`);
          }}
        />
      )}
    </>
  );
}

/* ───────── Search & ask ───────── */
function SearchAsk() {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState("hybrid");
  const [view, setView] = useState("ask");
  const [hits, setHits] = useState<any>(null);
  const [ans, setAns] = useState<any>(null);
  const toast = useToast();
  const nav = useNavigate();
  const search = useAction(async () => setHits(await api.post("/knowledge/search", { query: q, mode, top_k: 8 })), {
    onError: toast.fail,
  });
  const ask = useAction(async () => setAns(await api.post("/knowledge/ask", { question: q, top_k: 6 })), {
    onError: toast.fail,
  });
  const go = () => (view === "ask" ? ask.run() : search.run());
  return (
    <div className="col gap-lg">
      <Card>
        <div className="col gap">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "ask", label: "Ask a question" },
              { value: "search", label: "Find passages" },
            ]}
          />
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextInput
              label={view === "ask" ? "Your question" : "What are you looking for?"}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && q.trim() && go()}
              style={{ flex: 1, minWidth: 280 }}
              placeholder={view === "ask" ? "What is the deadline for fee payment?" : "fee payment deadline"}
            />
            {view === "search" && (
              <Select
                label="Method"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "hybrid", label: "Smart (recommended)" },
                  { value: "keyword", label: "Exact words" },
                  { value: "semantic", label: "By meaning" },
                ]}
              />
            )}
            <Button variant="primary" loading={ask.busy || search.busy} disabled={!q.trim()} onClick={go}>
              {view === "ask" ? "Answer" : "Search"}
            </Button>
          </div>
        </div>
      </Card>
      {view === "ask" && ans && (
        <div className="doc-layout">
          <Card
            title="Answer"
            actions={ans.grounded === false && <Badge kind="warn">Not found in the knowledge base</Badge>}
          >
            <Prose text={ans.answer || ans.text || ""} />
            {ans.verification && (
              <div className="mt row gap-sm wrap">
                {ans.verification.ok ? (
                  <Badge kind="ok" dot>
                    Every claim is supported by a source
                  </Badge>
                ) : (
                  <Badge kind="warn" dot>
                    {fmtPct(ans.verification.support_rate, 0, true)} of claims supported
                  </Badge>
                )}
                {!!ans.verification.uncited_factual_claims?.length && (
                  <Badge kind="warn">{ans.verification.uncited_factual_claims.length} claims without a source</Badge>
                )}
              </div>
            )}
          </Card>
          <Card title="Sources">
            {(ans.sources || []).length ? (
              <div className="col gap-sm">
                {ans.sources.map((s: any) => (
                  <Link key={s.marker} className="cite-card" to={`/knowledge/documents/${s.document_id}`}>
                    <b>
                      [{s.marker}] {s.title}
                    </b>
                    <div className="muted small">
                      {[s.heading, s.page != null && `page ${s.page}`, `version ${s.version}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="muted">No sources were used.</div>
            )}
          </Card>
        </div>
      )}
      {view === "search" &&
        hits &&
        (hits.hits.length ? (
          <div className="col gap">
            {hits.hits.map((h: any) => (
              <Card key={h.chunk_id}>
                <div className="row between">
                  <Link to={`/knowledge/documents/${h.document_id}`}>
                    <b>{h.title}</b>
                  </Link>
                  <div className="row gap-sm">
                    <Badge>{h.source}</Badge>
                    <Badge kind="ok">{fmtNum(h.score * 100, 0)}% match</Badge>
                  </div>
                </div>
                <div className="muted small">
                  {[h.heading, h.page != null && `page ${h.page}`, `version ${h.version}`].filter(Boolean).join(" · ")}
                </div>
                <p className="mt-sm" style={{ whiteSpace: "pre-wrap" }}>
                  {clip(h.text, 700)}
                </p>
              </Card>
            ))}
          </div>
        ) : (
          <Empty title="No passages found">Try different words, or switch to searching by meaning.</Empty>
        ))}
    </div>
  );
}

/* ───────── Sources ───────── */
function Sources() {
  const s = useAsync(() => api.get<any[]>("/knowledge/sources"), []);
  const { can } = useSession();
  const toast = useToast();
  const [add, setAdd] = useState(false);
  const setStatus = useAction(
    async (id: string, status: string) => {
      await api.put(`/knowledge/sources/${id}/status`, { status });
      toast.ok("Source updated");
      s.reload();
    },
    { onError: toast.fail },
  );
  return (
    <>
      <Card
        title="Sources"
        sub="Collections of documents, each with an owner, a level of trust and a list of roles who may read it"
        actions={
          can("knowledge.write") && (
            <Button size="sm" variant="primary" onClick={() => setAdd(true)}>
              Add a source
            </Button>
          )
        }
      >
        <AsyncView state={s}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              cols={[
                {
                  key: "n",
                  head: "Source",
                  render: (r) => (
                    <>
                      <b>{r.name}</b>
                      <div className="muted small">
                        {KINDS.find((k) => k.value === r.kind)?.label || titleCase(r.kind)}
                        {r.uri ? ` · ${r.uri}` : ""}
                      </div>
                    </>
                  ),
                },
                { key: "d", head: "Documents", num: true, render: (r) => r.doc_count },
                {
                  key: "t",
                  head: "Trust",
                  render: (r) => (
                    <div style={{ width: 100 }}>
                      <Progress value={r.trust * 100} kind={r.trust >= 0.7 ? "ok" : r.trust >= 0.4 ? "warn" : "bad"} />
                    </div>
                  ),
                },
                {
                  key: "c",
                  head: "Access",
                  render: (r) => <Badge kind={CLASS_TONE[r.classification]}>{titleCase(r.classification)}</Badge>,
                },
                {
                  key: "r",
                  head: "Visible to",
                  render: (r) => (
                    <span className="muted small">
                      {(r.allowed_roles || []).map((x: string) => ROLE_LABEL[x] || x).join(", ")}
                    </span>
                  ),
                },
                { key: "s", head: "Status", render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: "a",
                  head: "",
                  render: (r) =>
                    can("knowledge.admin") && (
                      <Select
                        size="sm"
                        value={r.status}
                        onChange={(v) => setStatus.run(r.id, v)}
                        options={[
                          { value: "active", label: "Active" },
                          { value: "paused", label: "Paused" },
                          { value: "retired", label: "Retired" },
                        ]}
                      />
                    ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {add && (
        <SourceForm
          onClose={() => setAdd(false)}
          onSaved={() => {
            setAdd(false);
            s.reload();
          }}
        />
      )}
    </>
  );
}
function SourceForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({
    name: "",
    kind: "document_set",
    classification: "internal",
    owner: "",
    uri: "",
    trust: 0.7,
    allowed_roles: ["student", "trainer", "staff", "registrar", "admin"],
    refresh_days: "",
  });
  const toast = useToast();
  const save = useAction(
    async () => {
      await api.post("/knowledge/sources", {
        ...f,
        owner: f.owner || undefined,
        uri: f.uri || undefined,
        refresh_days: f.refresh_days ? Number(f.refresh_days) : undefined,
      });
      toast.ok("Source added");
      onSaved();
    },
    { onError: toast.fail },
  );
  const toggle = (r: string) =>
    setF({
      ...f,
      allowed_roles: f.allowed_roles.includes(r)
        ? f.allowed_roles.filter((x: string) => x !== r)
        : [...f.allowed_roles, r],
    });
  return (
    <Modal
      title="Add a source"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={f.name.trim().length < 2} onClick={() => save.run()}>
            Add source
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput
          label="Name"
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          placeholder="Examinations Office circulars"
        />
        <div className="grid g2">
          <Select label="Kind" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
          <Select
            label="Default access level"
            value={f.classification}
            onChange={(v) => setF({ ...f, classification: v })}
            options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
          />
        </div>
        <TextInput
          label="Owner"
          hint="The office or person responsible for keeping it correct"
          value={f.owner}
          onChange={(e) => setF({ ...f, owner: e.target.value })}
        />
        <TextInput
          label="Where it lives (optional)"
          value={f.uri}
          onChange={(e) => setF({ ...f, uri: e.target.value })}
        />
        <div>
          <div className="field-label">How much should the assistant trust it? {Math.round(f.trust * 100)}%</div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={f.trust}
            onChange={(e) => setF({ ...f, trust: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <div className="field-label">Who may read it</div>
          <div className="row wrap gap-sm mt-sm">
            {Object.entries(ROLE_LABEL).map(([r, l]) => (
              <button
                key={r}
                type="button"
                className={`chip ${f.allowed_roles.includes(r) ? "on" : ""}`}
                onClick={() => toggle(r)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <NumberInput
          label="Review every (days)"
          hint="Documents are flagged as stale when not refreshed in this time"
          value={f.refresh_days}
          onChange={(v) => setF({ ...f, refresh_days: v })}
          min={1}
        />
      </div>
    </Modal>
  );
}

/* ───────── Approvals ───────── */
function Approvals() {
  const a = useAsync(() => api.get<any[]>("/knowledge/approvals"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const decide = useAction(
    async (r: any, approve: boolean) => {
      const note = await confirm({
        title: approve ? `Approve “${r.title || r.document_title || "this document"}”?` : "Send back with a reason",
        input: { label: approve ? "Note (optional)" : "Reason", required: !approve },
        confirm: approve ? "Approve" : "Reject",
        danger: !approve,
      });
      if (note === false) return;
      await api.post(`/knowledge/approvals/${r.id}`, { approve, note: typeof note === "string" ? note : "" });
      toast.ok(approve ? "Approved. The assistant can now use it." : "Sent back");
      a.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="Waiting for approval"
      sub="Documents are only used by the assistant after an approver has accepted them"
    >
      <AsyncView state={a}>
        {(rows) =>
          rows.length ? (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              cols={[
                {
                  key: "t",
                  head: "Document",
                  render: (r) => (
                    <Link to={`/knowledge/documents/${r.document_id}`}>
                      <b>{r.title || r.document_title || r.document_id}</b>
                    </Link>
                  ),
                },
                { key: "v", head: "Version", num: true, render: (r) => (r.version ? `v${r.version}` : "—") },
                { key: "b", head: "Requested by", render: (r) => r.requested_by_name || r.requested_by || "—" },
                { key: "w", head: "When", render: (r) => fmtRel(r.created_at || r.requested_at) },
                {
                  key: "x",
                  head: "",
                  render: (r) => (
                    <div className="row gap-sm">
                      <Button size="xs" variant="primary" onClick={() => decide.run(r, true)}>
                        Approve
                      </Button>
                      <Button size="xs" onClick={() => decide.run(r, false)}>
                        Reject
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <Empty title="Nothing is waiting">Every document has been reviewed.</Empty>
          )
        }
      </AsyncView>
    </Card>
  );
}

/* ───────── Quality ───────── */
function Quality() {
  const conflicts = useAsync(() => api.get<any[]>("/knowledge/conflicts", { status: "open" }), []);
  const dups = useAsync(() => api.get<any[]>("/knowledge/duplicates"), []);
  const gaps = useAsync(() => api.get<any>("/knowledge/gaps"), []);
  const stale = useAsync(() => api.get<any>("/knowledge/stale"), []);
  const { can } = useSession();
  const toast = useToast();
  const detect = useAction(
    async () => {
      const r: any = await api.post("/knowledge/conflicts/detect");
      const n = Array.isArray(r) ? r.length : (r?.found ?? r?.conflicts?.length ?? 0);
      toast.ok(n ? `${n} possible conflict${n > 1 ? "s" : ""} found` : "No new conflicts found");
      conflicts.reload();
    },
    { onError: toast.fail },
  );
  const resolve = useAction(
    async (id: string, resolution: string) => {
      await api.post(`/knowledge/conflicts/${id}/resolve`, { resolution });
      toast.ok("Conflict resolved");
      conflicts.reload();
    },
    { onError: toast.fail },
  );
  const gap = useAction(
    async (id: string, status: string) => {
      await api.put(`/knowledge/gaps/${id}`, { status });
      gaps.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Documents that disagree"
        sub="Two approved documents that say different things about the same subject confuse the assistant and staff"
        actions={
          <Button size="sm" loading={detect.busy} onClick={() => detect.run()}>
            Look for conflicts
          </Button>
        }
      >
        <AsyncView state={conflicts}>
          {(rows) =>
            rows.length ? (
              <div className="col gap">
                {rows.map((c) => (
                  <div key={c.id} className="cite-card">
                    <div className="row between wrap">
                      <b>{c.topic || c.subject || "Possible conflict"}</b>
                      {can("knowledge.approve") && (
                        <div className="row gap-sm">
                          <Button size="xs" onClick={() => resolve.run(c.id, "keep_both")}>
                            Both are right
                          </Button>
                          <Button size="xs" onClick={() => resolve.run(c.id, "superseded")}>
                            One replaces the other
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => resolve.run(c.id, "dismissed")}>
                            Dismiss
                          </Button>
                        </div>
                      )}
                    </div>
                    <div className="muted small mt-sm">{c.detail || c.description || c.reason || ""}</div>
                    <div className="row wrap gap-sm mt-sm">
                      {[c.doc_a ?? c.document_a ?? c.a, c.doc_b ?? c.document_b ?? c.b]
                        .filter(Boolean)
                        .map((d: any, i: number) => (
                          <Link key={i} to={`/knowledge/documents/${d.id || d.document_id || d}`} className="node-pill">
                            {d.title || d.id || String(d)}
                          </Link>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="No conflicts open" />
            )
          }
        </AsyncView>
      </Card>
      <div className="grid g2">
        <Card title="Possible duplicates" sub="Documents that are almost identical">
          <AsyncView state={dups}>
            {(rows) =>
              rows.length ? (
                <Table
                  compact
                  rows={rows}
                  cols={[
                    {
                      key: "a",
                      head: "Document",
                      render: (r: any) => (
                        <Link to={`/knowledge/documents/${r.document_id || r.a?.id}`}>{r.title || r.a?.title}</Link>
                      ),
                    },
                    {
                      key: "b",
                      head: "Looks like",
                      render: (r: any) => (
                        <Link to={`/knowledge/documents/${r.duplicate_of || r.b?.id}`}>
                          {r.duplicate_title || r.b?.title || r.duplicate_of}
                        </Link>
                      ),
                    },
                    { key: "s", head: "Similarity", num: true, render: (r: any) => fmtPct(r.similarity, 0, true) },
                  ]}
                />
              ) : (
                <Empty title="No duplicates found" />
              )
            }
          </AsyncView>
        </Card>
        <Card title="Going out of date" sub="Sources not refreshed within their review period">
          <AsyncView state={stale}>
            {(d) =>
              (d.stale_sources || []).length ? (
                <Table
                  compact
                  rows={d.stale_sources}
                  cols={[
                    { key: "n", head: "Source", render: (r: any) => <b>{r.name || r.source}</b> },
                    {
                      key: "d",
                      head: "Last refreshed",
                      render: (r: any) => fmtDate(r.last_refreshed || r.last_update),
                    },
                    {
                      key: "o",
                      head: "Overdue by",
                      render: (r: any) => (r.days_overdue != null ? `${r.days_overdue} days` : "—"),
                    },
                  ]}
                />
              ) : (
                <Empty title="Everything is current" />
              )
            }
          </AsyncView>
        </Card>
      </div>
      <Card
        title="What people ask that we cannot answer"
        sub="Questions that returned nothing useful. Each is a document waiting to be written."
      >
        <AsyncView state={gaps}>
          {(d) => (
            <div className="col gap">
              {(d.gaps || []).length ? (
                <Table
                  rows={d.gaps}
                  rowKey={(r: any) => r.id}
                  cols={[
                    {
                      key: "t",
                      head: "Topic",
                      render: (r: any) => (
                        <>
                          <b>{titleCase(r.topic)}</b>
                          <div className="muted small">
                            {(r.sample_queries || [])
                              .slice(0, 2)
                              .map((s: string) => `“${s}”`)
                              .join(" · ")}
                          </div>
                        </>
                      ),
                    },
                    { key: "c", head: "Asked", num: true, render: (r: any) => `${r.query_count}×` },
                    { key: "l", head: "Last asked", render: (r: any) => fmtRel(r.last_seen) },
                    { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                    {
                      key: "a",
                      head: "",
                      render: (r: any) => (
                        <div className="row gap-sm">
                          <Button size="xs" onClick={() => gap.run(r.id, "resolved")}>
                            Resolved
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => gap.run(r.id, "ignored")}>
                            Ignore
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                />
              ) : (
                <Empty title="No gaps recorded" />
              )}
              {!!d.coverage?.missing_categories?.length && (
                <div>
                  <div className="field-label">Areas with no documents yet</div>
                  <div className="row wrap gap-sm mt-sm">
                    {d.coverage.missing_categories.map((c: string) => (
                      <Badge key={c} kind="warn">
                        {titleCase(c.replace(/_/g, " "))}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───────── Insights ───────── */
function Insights() {
  const [days, setDays] = usePersisted("kno.days", "30");
  const a = useAsync(
    () => api.get<any>("/knowledge/analytics", { since: Math.floor(Date.now() / 1000) - Number(days) * 86400 }),
    [days],
  );
  return (
    <div className="col gap-lg">
      <div className="row between">
        <span className="muted">How people use the knowledge base</span>
        <Select
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
            { value: "90", label: "Last 90 days" },
          ]}
        />
      </div>
      <AsyncView state={a}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Searches" value={fmtNum(d.searches, 0)} />
              <Stat
                label="Searches with no result"
                value={fmtPct(d.zero_result_rate, 0, true)}
                kind={d.zero_result_rate > 0.2 ? "warn" : "ok"}
              />
              <Stat label="Average best match" value={fmtPct(d.avg_top_score, 0, true)} />
              <Stat label="Response time" value={`${fmtNum(d.avg_latency_ms, 0)} ms`} />
            </div>
            <div className="grid g2">
              <Card title="Searches per day">
                {(d.searches_by_day || []).length ? (
                  <BarChart
                    labels={d.searches_by_day.map((x: any) => String(x.day))}
                    values={d.searches_by_day.map((x: any) => x.searches)}
                  />
                ) : (
                  <Empty title="No searches yet" />
                )}
              </Card>
              <Card title="What people search for">
                <AsyncList rows={d.top_queries} label={(r) => r.query} value={(r) => `${r.count}×`} />
              </Card>
              <Card title="Most used documents">
                <AsyncList
                  rows={d.most_used_documents}
                  label={(r) => <Link to={`/knowledge/documents/${r.document_id}`}>{r.title}</Link>}
                  value={(r) => `${r.hits} hits · ${r.users} people`}
                />
              </Card>
              <Card title="Never used" sub="Candidates for review or removal">
                <AsyncList
                  rows={d.unused_documents}
                  label={(r) => <Link to={`/knowledge/documents/${r.document_id || r.id}`}>{r.title}</Link>}
                  value={() => ""}
                  empty="Every document has been used."
                />
              </Card>
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}
function AsyncList({
  rows,
  label,
  value,
  empty = "Nothing yet.",
}: {
  rows?: any[];
  label: (r: any) => any;
  value: (r: any) => string;
  empty?: string;
}) {
  if (!rows?.length) return <div className="muted">{empty}</div>;
  return (
    <div className="list">
      {rows.map((r, i) => (
        <div key={i} className="list-item">
          <span>{label(r)}</span>
          <span className="muted small">{value(r)}</span>
        </div>
      ))}
    </div>
  );
}

/* ───────── Administration ───────── */
function Admin() {
  const backups = useAsync(() => api.get<any[]>("/knowledge/backups"), []);
  const vs = useAsync(() => api.get<any>("/knowledge/vector-store"), []);
  const caps = useAsync(() => api.get<any>("/knowledge/capabilities"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [cases, setCases] = useState("fee payment deadline => Fee Payment Policy");
  const [evalRes, setEvalRes] = useState<any>(null);
  const backup = useAction(
    async () => {
      await api.post("/knowledge/backups");
      toast.ok("Backup created");
      backups.reload();
    },
    { onError: toast.fail },
  );
  const restore = useAction(
    async (b: any) => {
      const ok = await confirm({
        title: "Restore this backup?",
        body: "Documents in the backup are merged back into the knowledge base. Existing documents are kept.",
        confirm: "Restore",
      });
      if (!ok) return;
      await api.post(`/knowledge/backups/${b.id}/restore`, { mode: "merge" });
      toast.ok("Backup restored");
    },
    { onError: toast.fail },
  );
  const reindex = useAction(
    async () => {
      if (
        !(await confirm({
          title: "Rebuild the search index?",
          body: "Runs in the background. Search keeps working while it runs.",
          confirm: "Rebuild",
        }))
      )
        return;
      await api.post("/knowledge/reindex", {});
      toast.ok("Rebuild started");
    },
    { onError: toast.fail },
  );
  const evaluate = useAction(
    async () => {
      const parsed = cases
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const [query, expect] = l.split("=>").map((x) => x.trim());
          return { query, question: query, expected_titles: expect ? [expect] : [], expected: expect ? [expect] : [] };
        });
      setEvalRes(await api.post("/knowledge/evaluate", { cases: parsed }));
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="grid g2">
        <Card
          title="Search index"
          actions={
            <Button size="sm" loading={reindex.busy} onClick={() => reindex.run()}>
              Rebuild
            </Button>
          }
        >
          <AsyncView state={vs}>
            {(d) => (
              <KV
                items={[
                  ["Storage", d.backend],
                  ["Fast maths library", d.numpy ? "Installed" : "Not installed. Using the built-in method."],
                  ...(d.embedders || []).map(
                    (e: any, i: number) =>
                      [
                        `Embedding model ${i + 1}`,
                        `${e.embedder} · ${e.dim} dimensions · ${fmtNum(e.n, 0)} passages`,
                      ] as [string, string],
                  ),
                ]}
              />
            )}
          </AsyncView>
        </Card>
        <Card title="File types that can be read">
          <AsyncView state={caps}>
            {(d) => (
              <div className="col gap-sm">
                <div className="row wrap gap-sm">
                  {(d.always || []).map((x: string) => (
                    <Badge key={x} kind="ok">
                      {x.toUpperCase()}
                    </Badge>
                  ))}
                </div>
                {Object.entries<string[]>(d.needs_packages || {}).map(([k, v]) => (
                  <div key={k} className="row between">
                    <span>{titleCase(k)}</span>
                    <Badge kind={Object.values(d.installed || {}).some(Boolean) ? "ok" : "warn"}>
                      {Object.values(d.installed || {}).some(Boolean) ? "Available" : "Needs " + v.join(", ")}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </AsyncView>
        </Card>
      </div>
      <Card
        title="Backups"
        sub="A full copy of documents, versions and settings"
        actions={
          <Button size="sm" variant="primary" loading={backup.busy} onClick={() => backup.run()}>
            Back up now
          </Button>
        }
      >
        <AsyncView state={backups}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r) => r.id}
              empty="No backups yet."
              cols={[
                { key: "w", head: "Taken", render: (r: any) => fmtDateTime(r.created_at) },
                { key: "d", head: "Documents", num: true, render: (r: any) => r.documents ?? r.doc_count ?? "—" },
                { key: "s", head: "Size", num: true, render: (r: any) => fmtBytes(r.size_bytes ?? r.size) },
                {
                  key: "x",
                  head: "",
                  render: (r: any) => (
                    <Button size="xs" onClick={() => restore.run(r)}>
                      Restore
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card
        title="Check retrieval quality"
        sub="One test per line: a question, then => and the document that should be found. Shows how often the right document is in the top results."
      >
        <TextArea mono value={cases} onChange={(e) => setCases(e.target.value)} />
        <div className="mt">
          <Button loading={evaluate.busy} onClick={() => evaluate.run()}>
            Run check
          </Button>
        </div>
        {evalRes && (
          <div className="mt">
            <div className="grid g4 mb">
              {Object.entries(evalRes)
                .filter(([, v]) => typeof v === "number")
                .slice(0, 4)
                .map(([k, v]) => (
                  <Stat key={k} label={titleCase(k.replace(/_/g, " "))} value={fmtNum(v as number, 2)} />
                ))}
            </div>
            <Details summary="Per-question results">
              <pre className="code">{JSON.stringify(evalRes, null, 2)}</pre>
            </Details>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function Knowledge() {
  useTitle("Knowledge");
  const { can } = useSession();
  const [tab, setTab] = usePersisted("kno.tab", "library");
  const tabs = [
    { id: "library", label: "Library" },
    { id: "ask", label: "Search & ask" },
    { id: "sources", label: "Sources" },
    { id: "approvals", label: "Approvals", hidden: !can("knowledge.approve") },
    { id: "quality", label: "Quality", hidden: !can("knowledge.write") },
    { id: "insights", label: "Usage", hidden: !can("knowledge.write") },
    { id: "admin", label: "Administration", hidden: !can("knowledge.admin") },
  ].filter((t) => !t.hidden);
  const cur = tabs.find((t) => t.id === tab) ? tab : "library";
  return (
    <div className="page">
      <PageHead
        eyebrow="Workspace"
        title="Knowledge"
        lead="The college's approved policies, handbooks and guidance — versioned, reviewed and ready for the assistant to cite."
      />
      <Tabs tabs={tabs} value={cur} onChange={setTab} />
      <div className="mt">
        {cur === "library" && <Library />}
        {cur === "ask" && <SearchAsk />}
        {cur === "sources" && <Sources />}
        {cur === "approvals" && <Approvals />}
        {cur === "quality" && <Quality />}
        {cur === "insights" && <Insights />}
        {cur === "admin" && <Admin />}
      </div>
    </div>
  );
}
export { UploadDialog, APPROVAL, DOC_TYPES, CATEGORIES };
