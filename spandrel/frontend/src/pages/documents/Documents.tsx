import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, usePersisted, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtNum, fmtRel, titleCase, clip, fmtDateTime } from "../../lib/format";
import { CLASSIFICATIONS, CLASS_HELP, CLASS_TONE } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  DropZone,
  Empty,
  FileTypeBadge,
  Modal,
  PageHead,
  Pager,
  Segmented,
  Select,
  Stat,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Prose } from "../../ui/Prose";

export function UploadDoc({ onClose, onDone }: { onClose: () => void; onDone: (r: any) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [cls, setCls] = useState("internal");
  const [dup, setDup] = useState(false);
  const toast = useToast();
  const go = useAction(
    async () => {
      const r: any = await api.upload("/doc/documents", file!, {
        title: title || undefined,
        classification: cls,
        allow_duplicate: dup ? "1" : undefined,
      });
      toast.ok("Document added");
      onDone(r);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Add a document"
      sub="Word, PDF, Excel, PowerPoint, web pages, Markdown, text and images of scanned pages."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={go.busy} disabled={!file} onClick={() => go.run()}>
            Add document
          </Button>
        </>
      }
    >
      <div className="col gap">
        <DropZone
          file={file}
          onFile={(f) => {
            setFile(f);
            if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
          }}
        />
        <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select
          label="Who may see it"
          value={cls}
          onChange={setCls}
          options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
          hint={CLASS_HELP[cls]}
        />
        <Check checked={dup} onChange={setDup}>
          Add it even if an identical file already exists
        </Check>
        <Alert kind="info">
          Files are scanned for hidden content and personal data. Anything found is listed on the document.
        </Alert>
      </div>
    </Modal>
  );
}

function Library() {
  const nav = useNavigate();
  const { can } = useSession();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [scope, setScope] = usePersisted("doc.scope", "all");
  const [label, setLabel] = useState("");
  const [cls, setCls] = useState("");
  const [off, setOff] = useState(0);
  const docs = useAsync(
    () =>
      api.get<any>("/doc/documents", {
        q: dq || undefined,
        label: label || undefined,
        classification: cls || undefined,
        mine: scope === "mine" ? 1 : undefined,
        shared: scope === "shared" ? 1 : undefined,
        limit: 25,
        offset: off,
      }),
    [dq, scope, label, cls, off],
  );
  const [up, setUp] = useState(false);
  return (
    <>
      <Card
        title="Your documents"
        actions={
          <Button size="sm" variant="primary" onClick={() => setUp(true)}>
            Add a document
          </Button>
        }
      >
        <div className="row wrap mb">
          <TextInput
            placeholder="Filter by title or content"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOff(0);
            }}
            style={{ width: 260 }}
          />
          <Segmented
            value={scope}
            onChange={(v) => {
              setScope(v);
              setOff(0);
            }}
            options={[
              { value: "all", label: "All I can see" },
              { value: "mine", label: "Mine" },
              { value: "shared", label: "Shared with me" },
            ]}
          />
          <Select
            value={cls}
            onChange={setCls}
            placeholder="Any access level"
            options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
          />
        </div>
        <AsyncView state={docs}>
          {(d) => (
            <>
              <Table
                rows={(d.items || []) as any[]}
                rowKey={(r) => r.id}
                onRow={(r) => nav(`/documents/${r.id}`)}
                empty="No documents yet. Add one to get started."
                cols={[
                  {
                    key: "t",
                    head: "Title",
                    render: (r) => (
                      <div className="row gap-sm">
                        <FileTypeBadge mime={r.mime} name={r.filename} />
                        <div>
                          <b>{r.title}</b>
                          <div className="muted small">{r.filename}</div>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "l",
                    head: "Type",
                    render: (r) => (r.label ? titleCase(r.label) : <span className="muted">—</span>),
                  },
                  { key: "w", head: "Words", num: true, render: (r) => fmtNum(r.words, 0) },
                  { key: "p", head: "Pages", num: true, render: (r) => r.pages ?? "—" },
                  {
                    key: "c",
                    head: "Access",
                    render: (r) => <Badge kind={CLASS_TONE[r.classification]}>{titleCase(r.classification)}</Badge>,
                  },
                  { key: "a", head: "Your role", render: (r) => titleCase(r.access) },
                  { key: "u", head: "Updated", render: (r) => fmtRel(r.updated_at) },
                ]}
              />
              <Pager offset={off} limit={25} total={d.total || 0} onChange={setOff} />
            </>
          )}
        </AsyncView>
      </Card>
      {up && (
        <UploadDoc
          onClose={() => setUp(false)}
          onDone={(r) => {
            setUp(false);
            docs.reload();
            if (r?.id || r?.file_id) nav(`/documents/${r.id || r.file_id}`);
          }}
        />
      )}
    </>
  );
}

function Search() {
  const [q, setQ] = useState("");
  const [sem, setSem] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const go = useAction(async () => setRes(await api.get("/doc/search", { q, semantic: sem ? 1 : 0, limit: 20 })), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <Card
        title="Search inside your documents"
        sub="Finds the exact passage, not just the file. You can use quotes for phrases, and -word to exclude."
      >
        <div className="row" style={{ alignItems: "flex-end" }}>
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && q.trim() && go.run()}
            placeholder="“late submission” penalty"
            style={{ flex: 1, minWidth: 260 }}
          />
          <Check checked={sem} onChange={setSem}>
            Also match by meaning
          </Check>
          <Button variant="primary" loading={go.busy} disabled={!q.trim()} onClick={() => go.run()}>
            Search
          </Button>
        </div>
      </Card>
      {res &&
        (res.results?.length ? (
          <div className="doc-layout">
            <div className="col gap">
              {res.results.map((r: any, i: number) => (
                <Card key={i}>
                  <div className="row between">
                    <Link to={`/documents/${r.file_id}`}>
                      <b>{r.title}</b>
                    </Link>
                    <Badge>
                      {r.matching_passages} match{r.matching_passages === 1 ? "" : "es"}
                    </Badge>
                  </div>
                  <div className="muted small">
                    {[r.section, r.page != null && `page ${r.page}`].filter(Boolean).join(" · ")}
                  </div>
                  <div className="mt-sm">
                    <Prose
                      text={
                        typeof r.snippet === "string"
                          ? r.snippet
                          : r.snippet?.text || r.snippet?.html?.replace(/<[^>]+>/g, "") || ""
                      }
                    />
                  </div>
                </Card>
              ))}
            </div>
            <Card title="Narrow down">
              {Object.entries<any>(res.facets || {}).map(([k, v]) => (
                <div key={k} className="mb">
                  <div className="field-label">{titleCase(k)}</div>
                  {Object.entries<number>(v).map(([n, c]) => (
                    <div key={n} className="row between small">
                      <span>{titleCase(n)}</span>
                      <span className="muted">{c}</span>
                    </div>
                  ))}
                </div>
              ))}
            </Card>
          </div>
        ) : (
          <Empty title="No matches">Try fewer or different words.</Empty>
        ))}
    </div>
  );
}

function Collections() {
  const cols = useAsync(() => api.get<any[]>("/doc/collections"), []);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState<string | null>(null);
  const create = useAction(
    async () => {
      await api.post("/doc/collections", { name, description: desc });
      setName("");
      setDesc("");
      toast.ok("Collection created");
      cols.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="New collection" sub="Group related documents, share them together, and read a combined digest.">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextInput label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} style={{ flex: 1 }} />
          <Button
            variant="primary"
            disabled={name.trim().length < 2}
            loading={create.busy}
            onClick={() => create.run()}
          >
            Create
          </Button>
        </div>
      </Card>
      <AsyncView state={cols}>
        {(rows) =>
          rows.length ? (
            <div className="grid g3">
              {rows.map((c) => (
                <button key={c.id} className="tile" style={{ textAlign: "left" }} onClick={() => setOpen(c.id)}>
                  <div>
                    <h4>{c.name}</h4>
                    <div className="muted small">{c.description || "No description"}</div>
                    <div className="muted small mt-sm">{c.documents ?? c.document_count ?? 0} documents</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <Empty title="No collections yet" />
          )
        }
      </AsyncView>
      {open && (
        <CollectionDialog
          id={open}
          onClose={() => {
            setOpen(null);
            cols.reload();
          }}
        />
      )}
    </div>
  );
}
function CollectionDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const c = useAsync(() => api.get<any>(`/doc/collections/${id}`), [id]);
  const digest = useAsync(() => api.get<any>(`/doc/collections/${id}/digest`), [id]);
  const all = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), []);
  const users = useAsync(() => api.get<any[]>("/admin/users"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [add, setAdd] = useState("");
  const [uid, setUid] = useState("");
  const [perm, setPerm] = useState("view");
  const addDoc = useAction(
    async () => {
      await api.post(`/doc/collections/${id}/documents`, { document_ids: [add] });
      setAdd("");
      c.reload();
      digest.reload();
    },
    { onError: toast.fail },
  );
  const rm = useAction(
    async (d: string) => {
      await api.del(`/doc/collections/${id}/documents/${d}`);
      c.reload();
    },
    { onError: toast.fail },
  );
  const member = useAction(
    async () => {
      await api.put(`/doc/collections/${id}/members/${uid}`, { permission: perm });
      toast.ok("Access given");
      setUid("");
      c.reload();
    },
    { onError: toast.fail },
  );
  const unmember = useAction(
    async (u: string) => {
      await api.del(`/doc/collections/${id}/members/${u}`);
      c.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async () => {
      if (
        !(await confirm({
          title: "Delete this collection?",
          body: "The documents themselves are not deleted.",
          confirm: "Delete",
          danger: true,
        }))
      )
        return;
      await api.del(`/doc/collections/${id}`);
      onClose();
    },
    { onError: toast.fail },
  );
  const docs: any[] = c.data?.documents || [];
  const members: any[] = c.data?.members || [];
  return (
    <Modal
      title={c.data?.name || "Collection"}
      sub={c.data?.description}
      onClose={onClose}
      size="wide"
      footer={
        <Button variant="danger" onClick={() => del.run()}>
          Delete collection
        </Button>
      }
    >
      <AsyncView state={c}>
        {() => (
          <div className="col gap-lg">
            <div>
              <div className="divider-label">Documents</div>
              <Table
                compact
                rows={docs}
                rowKey={(r) => r.id || r.file_id}
                empty="No documents in this collection yet."
                cols={[
                  {
                    key: "t",
                    head: "Title",
                    render: (r: any) => <Link to={`/documents/${r.id || r.file_id}`}>{r.title}</Link>,
                  },
                  {
                    key: "x",
                    head: "",
                    render: (r: any) => (
                      <Button size="xs" variant="ghost" onClick={() => rm.run(r.id || r.file_id)}>
                        Remove
                      </Button>
                    ),
                  },
                ]}
              />
              <div className="row mt" style={{ alignItems: "flex-end" }}>
                <Select
                  label="Add a document"
                  value={add}
                  onChange={setAdd}
                  placeholder="Choose"
                  options={(all.data?.items || [])
                    .filter((d: any) => !docs.some((x) => (x.id || x.file_id) === d.id))
                    .map((d: any) => ({ value: d.id, label: d.title }))}
                />
                <Button disabled={!add} onClick={() => addDoc.run()}>
                  Add
                </Button>
              </div>
            </div>
            <div>
              <div className="divider-label">People with access</div>
              {members.length ? (
                <div className="list">
                  {members.map((m) => (
                    <div key={m.user_id} className="list-item">
                      <span>{users.data?.find((u) => u.id === m.user_id)?.display_name || m.user_id}</span>
                      <span className="row gap-sm">
                        <Badge>{titleCase(m.permission)}</Badge>
                        <Button size="xs" variant="ghost" onClick={() => unmember.run(m.user_id)}>
                          Remove
                        </Button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted">Only you.</div>
              )}
              <div className="row mt" style={{ alignItems: "flex-end" }}>
                <Select
                  label="Person"
                  value={uid}
                  onChange={setUid}
                  placeholder="Choose"
                  options={(users.data || []).map((u) => ({ value: u.id, label: u.display_name }))}
                />
                <Select
                  label="May"
                  value={perm}
                  onChange={setPerm}
                  options={[
                    { value: "view", label: "View" },
                    { value: "comment", label: "Comment" },
                    { value: "edit", label: "Edit" },
                  ]}
                />
                <Button disabled={!uid} onClick={() => member.run()}>
                  Give access
                </Button>
              </div>
            </div>
            <AsyncView state={digest}>
              {(d) => (
                <div>
                  <div className="divider-label">Digest</div>
                  <Prose text={d.digest || d.summary || ""} />
                  {!d.digest && !d.summary && <pre className="code">{JSON.stringify(d, null, 2).slice(0, 1500)}</pre>}
                </div>
              )}
            </AsyncView>
          </div>
        )}
      </AsyncView>
    </Modal>
  );
}

function Compare() {
  const docs = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), []);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [narr, setNarr] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const go = useAction(async () => setRes(await api.post("/doc/compare", { a, b, narrate: narr })), {
    onError: toast.fail,
  });
  const opts = (docs.data?.items || []).map((d: any) => ({ value: d.id, label: d.title }));
  return (
    <div className="col gap-lg">
      <Card
        title="Compare two documents"
        sub="See exactly what was added, removed or reworded between two files or versions."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select label="First" value={a} onChange={setA} placeholder="Choose" options={opts} />
          <Select label="Second" value={b} onChange={setB} placeholder="Choose" options={opts} />
          <Check checked={narr} onChange={setNarr}>
            Explain the differences in words
          </Check>
          <Button variant="primary" loading={go.busy} disabled={!a || !b || a === b} onClick={() => go.run()}>
            Compare
          </Button>
        </div>
      </Card>
      {res && (
        <Card title="Differences">
          <div className="row gap wrap mb">
            {["added", "removed", "changed", "similarity"].map((k) =>
              res[k] != null || res.stats?.[k] != null ? (
                <Badge key={k} kind={k === "added" ? "ok" : k === "removed" ? "bad" : ""}>
                  {titleCase(k)}:{" "}
                  {typeof (res[k] ?? res.stats?.[k]) === "number"
                    ? fmtNum(res[k] ?? res.stats?.[k], 2)
                    : String(res[k] ?? res.stats?.[k]).length}
                </Badge>
              ) : null,
            )}
          </div>
          {res.narrative && (
            <Alert kind="info" title="In words">
              <Prose text={res.narrative} />
            </Alert>
          )}
          <div className="diff card tight mt">
            {(res.diff || res.changes || []).slice(0, 400).map((l: any, i: number) => {
              const s =
                typeof l === "string"
                  ? l
                  : `${l.op === "insert" || l.op === "add" ? "+" : l.op === "delete" || l.op === "remove" ? "-" : " "}${l.text ?? l.b ?? l.a ?? ""}`;
              return (
                <span key={i} className={s.startsWith("+") ? "add" : s.startsWith("-") ? "del" : "ctx"}>
                  {s}
                </span>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}

function MultiChat() {
  const docs = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), []);
  const chats = useAsync(() => api.get<any[]>("/doc/chats"), []);
  const [sel, setSel] = useState<string[]>([]);
  const [cid, setCid] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [text, setText] = useState("");
  const [mode, setMode] = useState("answer");
  const [rq, setRq] = useState("");
  const [rres, setRres] = useState<any>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const open = async (id: string) => {
    try {
      const c: any = await api.get(`/doc/chats/${id}`);
      setCid(id);
      setMsgs(c.messages || []);
    } catch (e: any) {
      toast.fail(e.human || e.message);
    }
  };
  const start = useAction(
    async () => {
      const c: any = await api.post("/doc/chats", { document_ids: sel });
      await chats.reload();
      await open(c.id);
    },
    { onError: toast.fail },
  );
  const send = useAction(
    async () => {
      const m = text;
      setText("");
      setMsgs((x) => [...x, { role: "user", content: m }]);
      const r: any = await api.post(`/doc/chats/${cid}/messages`, { message: m });
      setMsgs((x) => [
        ...x,
        { role: "assistant", content: r.answer || r.text || r.content || "", sources: r.sources || r.citations },
      ]);
    },
    { onError: toast.fail },
  );
  const reason = useAction(
    async () => setRres(await api.post("/doc/reason", { question: rq, document_ids: sel, mode })),
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      if (!(await confirm({ title: "Delete this chat?", confirm: "Delete", danger: true }))) return;
      await api.del(`/doc/chats/${id}`);
      if (cid === id) {
        setCid(null);
        setMsgs([]);
      }
      chats.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <div className="col gap">
        <Card title="Choose documents" sub="Pick up to 10 to talk to together">
          <AsyncView state={docs}>
            {(d) => (
              <div className="list" style={{ maxHeight: 260, overflowY: "auto" }}>
                {(d.items || []).map((x: any) => (
                  <label key={x.id} className="list-item">
                    <span>{x.title}</span>
                    <input
                      type="checkbox"
                      checked={sel.includes(x.id)}
                      onChange={() =>
                        setSel(
                          sel.includes(x.id) ? sel.filter((s) => s !== x.id) : sel.length < 10 ? [...sel, x.id] : sel,
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            )}
          </AsyncView>
          <div className="mt">
            <Button variant="primary" loading={start.busy} disabled={!sel.length} onClick={() => start.run()}>
              Start a conversation
            </Button>
          </div>
        </Card>
        <Card title="Earlier conversations">
          <AsyncView state={chats}>
            {(rows) =>
              rows.length ? (
                <div className="list">
                  {rows.map((c) => (
                    <div key={c.id} className={`list-item ${cid === c.id ? "on" : ""}`}>
                      <button className="linklike" onClick={() => open(c.id)}>
                        <b>{c.title}</b>
                        <div className="muted small">
                          {c.documents} documents · {fmtRel(c.updated_at)}
                        </div>
                      </button>
                      <Button size="xs" variant="ghost" onClick={() => del.run(c.id)}>
                        Delete
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted">None yet.</div>
              )
            }
          </AsyncView>
        </Card>
      </div>
      <div className="col gap">
        <Card title="Conversation">
          {cid ? (
            <>
              <div className="msgs" style={{ maxHeight: 420, minHeight: 200 }}>
                {msgs.map((m, i) => (
                  <div key={i} className={`msg ${m.role === "user" ? "user" : "ai"}`}>
                    <div className="bubble">{m.role === "assistant" ? <Prose text={m.content} /> : m.content}</div>
                  </div>
                ))}
                {send.busy && <div className="muted">Reading…</div>}
              </div>
              <div className="row mt">
                <TextInput
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && text.trim() && send.run()}
                  placeholder="Ask across these documents"
                  style={{ flex: 1 }}
                />
                <Button variant="primary" loading={send.busy} disabled={!text.trim()} onClick={() => send.run()}>
                  Send
                </Button>
              </div>
            </>
          ) : (
            <Empty title="Choose documents to begin" />
          )}
        </Card>
        <Card
          title="Analyse across documents"
          sub="Build a timeline, a comparison table, or find where documents disagree."
        >
          <div className="col gap">
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "answer", label: "Answer" },
                { value: "timeline", label: "Timeline" },
                { value: "matrix", label: "Comparison table" },
                { value: "conflicts", label: "Conflicts" },
              ]}
            />
            <TextInput value={rq} onChange={(e) => setRq(e.target.value)} placeholder="What should be examined?" />
            <div>
              <Button loading={reason.busy} disabled={!rq.trim() || !sel.length} onClick={() => reason.run()}>
                Analyse
              </Button>
            </div>
          </div>
          {rres && (
            <div className="mt">
              {rres.answer && <Prose text={rres.answer} />}
              {(rres.timeline || rres.events) && (
                <Table
                  compact
                  rows={rres.timeline || rres.events}
                  cols={[
                    { key: "d", head: "When", render: (r: any) => r.date || r.when },
                    { key: "e", head: "What", render: (r: any) => r.event || r.text },
                    { key: "s", head: "Source", render: (r: any) => r.document || r.title || "" },
                  ]}
                />
              )}
              {rres.matrix && <pre className="code">{JSON.stringify(rres.matrix, null, 2)}</pre>}
              {rres.conflicts && <pre className="code">{JSON.stringify(rres.conflicts, null, 2)}</pre>}
              {!rres.answer && !rres.timeline && !rres.events && !rres.matrix && !rres.conflicts && (
                <pre className="code">{JSON.stringify(rres, null, 2).slice(0, 3000)}</pre>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Activity() {
  const a = useAsync(() => api.get<any[]>("/doc/activity"), []);
  const ov = useAsync(() => api.get<any>("/doc/admin/overview"), []);
  const { can } = useSession();
  return (
    <div className="col gap-lg">
      {can("doc.admin") && (
        <AsyncView state={ov}>
          {(d) => (
            <div className="grid g4">
              <Stat label="Documents" value={fmtNum(d.documents, 0)} />
              <Stat
                label="Broadly shared"
                value={(d.broad_shares || []).length}
                kind={(d.broad_shares || []).length ? "warn" : "ok"}
                detail="Shared with a whole role or the college"
              />
              <Stat label="Access refusals this week" value={d.access_denials_7d} />
              {Object.entries<number>(d.by_classification || {})
                .slice(0, 1)
                .map(([k, v]) => (
                  <Stat key={k} label={`${titleCase(k)} documents`} value={v} />
                ))}
            </div>
          )}
        </AsyncView>
      )}
      <Card title="Recent activity" sub="Every action taken on your documents, newest first">
        <AsyncView state={a}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r, i) => `${r.file_id}-${r.seq}-${i}`}
              cols={[
                { key: "w", head: "When", render: (r) => fmtDateTime(r.created_at) },
                { key: "a", head: "Action", render: (r) => titleCase(String(r.action).replace(/_/g, " ")) },
                { key: "d", head: "Document", render: (r) => <Link to={`/documents/${r.file_id}`}>Open</Link> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

export default function Documents() {
  useTitle("Documents");
  const [tab, setTab] = usePersisted("doc.tab", "library");
  return (
    <div className="page">
      <PageHead
        eyebrow="Workspace"
        title="Documents"
        lead="Upload any file, then read it, question it, translate it, extract from it, and keep a trail of everything done to it."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "library", label: "Library" },
          { id: "search", label: "Search" },
          { id: "collections", label: "Collections" },
          { id: "compare", label: "Compare" },
          { id: "chat", label: "Talk to several" },
          { id: "activity", label: "Activity" },
        ]}
      />
      <div className="mt">
        {tab === "library" && <Library />}
        {tab === "search" && <Search />}
        {tab === "collections" && <Collections />}
        {tab === "compare" && <Compare />}
        {tab === "chat" && <MultiChat />}
        {tab === "activity" && <Activity />}
      </div>
    </div>
  );
}
