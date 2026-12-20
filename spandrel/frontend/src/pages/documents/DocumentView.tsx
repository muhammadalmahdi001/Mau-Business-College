import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDateTime, fmtNum, fmtRel, saveBlob, titleCase } from "../../lib/format";
import { CLASSIFICATIONS, CLASS_TONE } from "../../lib/labels";
import { useSession } from "../../state/session";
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
  PageHead,
  Select,
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { AiTools, Analysis, Extraction } from "./DocTools";
import { Access, History, Links, StructureTab, TablesTab } from "./DocMore";

const ANN_KINDS = [
  { value: "comment", label: "Comment" },
  { value: "question", label: "Question" },
  { value: "task", label: "To do" },
  { value: "issue", label: "Problem" },
];
const COLORS: Record<string, string> = {
  yellow: "rgba(255, 214, 102, .35)",
  green: "rgba(98, 195, 160, .35)",
  blue: "rgba(127, 176, 232, .35)",
  pink: "rgba(232, 118, 160, .35)",
};

/** The reader: page through the text, select any passage to comment on or highlight it. */
function Reader({ id, doc }: { id: string; doc: any }) {
  const PAGE = 8000;
  const [offset, setOffset] = useState(0);
  const read = useAsync(() => api.get<any>(`/doc/documents/${id}/read`, { offset, limit: PAGE }), [id, offset]);
  const ann = useAsync(() => api.get<any>(`/doc/documents/${id}/annotations`), [id]);
  const hl = useAsync(() => api.get<any[]>(`/doc/documents/${id}/highlights`), [id]);
  const [sel, setSel] = useState<{ start: number; end: number; quote: string } | null>(null);
  const [kind, setKind] = useState("comment");
  const [body, setBody] = useState("");
  const [color, setColor] = useState("yellow");
  const [filter, setFilter] = useState("open");
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const text: string = read.data?.text || "";
  const base: number = read.data?.offset ?? offset;

  const capture = () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !box.current || !box.current.contains(s.anchorNode)) return;
    const quote = s.toString();
    if (quote.trim().length < 2) return;
    const idx = text.indexOf(quote.trim());
    if (idx < 0) {
      setSel(null);
      return;
    }
    setSel({ start: base + idx, end: base + idx + quote.trim().length, quote: quote.trim().slice(0, 4000) });
  };
  const addAnn = useAction(
    async (parent?: string, text?: string) => {
      await api.post(`/doc/documents/${id}/annotations`, {
        kind,
        body: text ?? body,
        parent_id: parent,
        ...(parent || !sel ? {} : { start: sel.start, end: sel.end, quote: sel.quote }),
      });
      setBody("");
      setSel(null);
      ann.reload();
      toast.ok(parent ? "Reply added" : "Note added");
    },
    { onError: toast.fail },
  );
  const patch = useAction(
    async (aid: string, p: any) => {
      await api.patch(`/doc/annotations/${aid}`, p);
      ann.reload();
    },
    { onError: toast.fail },
  );
  const rm = useAction(
    async (aid: string) => {
      await api.del(`/doc/annotations/${aid}`);
      ann.reload();
    },
    { onError: toast.fail },
  );
  const addHl = useAction(
    async () => {
      await api.post(`/doc/documents/${id}/highlights`, { start: sel!.start, end: sel!.end, color });
      setSel(null);
      hl.reload();
    },
    { onError: toast.fail },
  );
  const rmHl = useAction(
    async (hid: string) => {
      await api.del(`/doc/highlights/${hid}`);
      hl.reload();
    },
    { onError: toast.fail },
  );
  const auto = useAction(
    async (strategy: string, query?: string) => {
      const r: any = await api.post(`/doc/documents/${id}/highlights/auto`, { strategy, query, color });
      toast.ok(`${r?.count ?? r?.created ?? "Some"} passages highlighted`);
      hl.reload();
    },
    { onError: toast.fail },
  );
  const exportAnn = useAction(
    async () => {
      const t = await api.text("GET", `/doc/documents/${id}/annotations/export`, undefined, { format: "markdown" });
      saveBlob(new Blob([t], { type: "text/markdown" }), `${doc.title}-notes.md`);
    },
    { onError: toast.fail },
  );
  const [q, setQ] = useState("");

  // Split the visible page into plain and highlighted runs.
  const runs = useMemo(() => {
    const marks = [
      ...(hl.data || []).map((h) => ({
        s: h.start_char ?? h.start,
        e: h.end_char ?? h.end,
        c: h.color || "yellow",
        id: h.id,
        kind: "h",
      })),
      ...(ann.data?.annotations || [])
        .filter((a: any) => a.start_char != null && a.status !== "resolved")
        .map((a: any) => ({ s: a.start_char, e: a.end_char, c: "blue", id: a.id, kind: "a" })),
    ]
      .filter((m) => m.e > base && m.s < base + text.length)
      .sort((a, b) => a.s - b.s);
    const out: { t: string; c?: string; id?: string }[] = [];
    let pos = 0;
    for (const m of marks) {
      const s = Math.max(m.s - base, pos),
        e = Math.min(m.e - base, text.length);
      if (e <= s) continue;
      if (s > pos) out.push({ t: text.slice(pos, s) });
      out.push({ t: text.slice(s, e), c: COLORS[m.c] || COLORS.yellow, id: m.id });
      pos = e;
    }
    if (pos < text.length) out.push({ t: text.slice(pos) });
    return out;
  }, [hl.data, ann.data, text, base]);

  const threads: any[] = (ann.data?.annotations || []).filter((a: any) => filter === "all" || a.status === filter);
  const total = read.data?.total_chars ?? doc.chars;
  return (
    <div className="doc-layout">
      <Card
        title="Text"
        actions={
          <div className="row gap-sm">
            <span className="muted small">
              {fmtNum(base + 1, 0)}–{fmtNum(read.data?.end ?? base, 0)} of {fmtNum(total, 0)} characters
            </span>
            <Button size="xs" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
              Previous
            </Button>
            <Button
              size="xs"
              disabled={!read.data || read.data.next_offset == null || read.data.next_offset >= total}
              onClick={() => setOffset(read.data.next_offset)}
            >
              Next
            </Button>
          </div>
        }
      >
        <div className="row wrap mb gap-sm">
          <span className="muted small">Highlight automatically:</span>
          <Button size="xs" onClick={() => auto.run("key_sentences")}>
            Key sentences
          </Button>
          <Button size="xs" onClick={() => auto.run("entities")}>
            Names and dates
          </Button>
          <TextInput
            placeholder="or a word to find"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: 160 }}
          />
          <Button size="xs" disabled={!q} onClick={() => auto.run("search", q)}>
            Highlight
          </Button>
        </div>
        <AsyncView state={read}>
          {() => (
            <div ref={box} className="reader" onMouseUp={capture}>
              {runs.map((r, i) =>
                r.c ? (
                  <mark key={i} style={{ background: r.c, color: "inherit", borderRadius: 3 }}>
                    {r.t}
                  </mark>
                ) : (
                  <span key={i}>{r.t}</span>
                ),
              )}
            </div>
          )}
        </AsyncView>
        {sel && (
          <div className="card tight mt glow">
            <div className="muted small">
              Selected: “{sel.quote.slice(0, 160)}
              {sel.quote.length > 160 ? "…" : ""}”
            </div>
            <div className="row wrap mt-sm gap-sm">
              <Select size="sm" value={kind} onChange={setKind} options={ANN_KINDS} />
              <TextInput
                placeholder="Add a note about this passage"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <Button
                size="sm"
                variant="primary"
                disabled={!body.trim()}
                loading={addAnn.busy}
                onClick={() => addAnn.run()}
              >
                Add note
              </Button>
              <span className="row gap-sm">
                {Object.keys(COLORS).map((c) => (
                  <button
                    key={c}
                    title={c}
                    onClick={() => setColor(c)}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: "50%",
                      background: COLORS[c],
                      border: color === c ? "2px solid #fff" : "1px solid var(--line-2)",
                    }}
                  />
                ))}
                <Button size="sm" onClick={() => addHl.run()}>
                  Highlight
                </Button>
              </span>
              <Button size="sm" variant="ghost" onClick={() => setSel(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Card>
      <div className="col gap">
        <Card
          title="Notes"
          sub="Select text on the left to attach a note to it"
          actions={
            <div className="row gap-sm">
              <Select
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "open", label: "Open" },
                  { value: "resolved", label: "Resolved" },
                  { value: "all", label: "All" },
                ]}
              />
              <Button size="xs" variant="ghost" onClick={() => exportAnn.run()}>
                Export
              </Button>
            </div>
          }
        >
          {!sel && (
            <div className="row mb">
              <TextInput
                placeholder="A note about the whole document"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                style={{ flex: 1 }}
              />
              <Button size="sm" disabled={!body.trim()} onClick={() => addAnn.run()}>
                Add
              </Button>
            </div>
          )}
          <AsyncView state={ann}>
            {() =>
              threads.length ? (
                <div className="col gap-sm">
                  {threads.map((a) => (
                    <Thread
                      key={a.id}
                      a={a}
                      onReply={(t) => addAnn.run(a.id, t)}
                      onPatch={(p) => patch.run(a.id, p)}
                      onDelete={() => rm.run(a.id)}
                    />
                  ))}
                </div>
              ) : (
                <Empty title="No notes here" />
              )
            }
          </AsyncView>
        </Card>
        {!!hl.data?.length && (
          <Card title="Highlights">
            {hl.data.map((h) => (
              <div key={h.id} className="row between small mb">
                <span style={{ background: COLORS[h.color] || COLORS.yellow, padding: "0 4px", borderRadius: 3 }}>
                  {(h.label || h.quote || `Characters ${h.start_char ?? h.start}–${h.end_char ?? h.end}`)
                    .toString()
                    .slice(0, 60)}
                </span>
                <button className="linklike" onClick={() => rmHl.run(h.id)}>
                  Remove
                </button>
              </div>
            ))}
          </Card>
        )}
      </div>
    </div>
  );
}
function Thread({
  a,
  onReply,
  onPatch,
  onDelete,
}: {
  a: any;
  onReply: (t: string) => void;
  onPatch: (p: any) => void;
  onDelete: () => void;
}) {
  const [r, setR] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <div className="cite-card">
      <div className="row between">
        <div className="row gap-sm">
          <Badge kind={a.kind === "issue" ? "bad" : a.kind === "task" ? "warn" : ""}>
            {ANN_KINDS.find((k) => k.value === a.kind)?.label}
          </Badge>
          <b>{a.author}</b>
        </div>
        <span className="muted small">{fmtRel(a.created_at)}</span>
      </div>
      {a.quote && (
        <div className="muted small mt-sm" style={{ borderLeft: "2px solid var(--line-3)", paddingLeft: 8 }}>
          “{a.quote.slice(0, 140)}”{a.anchor_status && a.anchor_status !== "exact" && <Badge kind="warn"> moved</Badge>}
        </div>
      )}
      <div className="mt-sm" style={{ whiteSpace: "pre-wrap" }}>
        {a.body}
      </div>
      {(a.replies || []).map((x: any) => (
        <div key={x.id} className="mt-sm small" style={{ paddingLeft: 10, borderLeft: "2px solid var(--line)" }}>
          <b>{x.author}</b> · {x.body}
        </div>
      ))}
      <div className="row gap-sm mt-sm">
        <button className="linklike" onClick={() => setOpen(!open)}>
          Reply
        </button>
        <button className="linklike" onClick={() => onPatch({ status: a.status === "open" ? "resolved" : "open" })}>
          {a.status === "open" ? "Mark resolved" : "Reopen"}
        </button>
        <button className="linklike" onClick={onDelete}>
          Delete
        </button>
      </div>
      {open && (
        <div className="row mt-sm">
          <TextInput value={r} onChange={(e) => setR(e.target.value)} style={{ flex: 1 }} />
          <Button
            size="xs"
            disabled={!r.trim()}
            onClick={() => {
              onReply(r);
              setR("");
              setOpen(false);
            }}
          >
            Send
          </Button>
        </div>
      )}
    </div>
  );
}

export default function DocumentView() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const doc = useAsync(() => api.get<any>(`/doc/documents/${id}`), [id]);
  const [tab, setTab] = usePersisted("doc.view.tab", "read");
  useTitle(doc.data?.title || "Document");
  const original = useAction(
    async () => {
      const r = await api.blob("GET", `/doc/documents/${id}/original`);
      saveBlob(r.blob, r.filename);
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async () => {
      if (
        !(await confirm({
          title: "Delete this document?",
          body: "The file, notes, highlights and history are permanently removed.",
          confirm: "Delete",
          danger: true,
        }))
      )
        return;
      await api.del(`/doc/documents/${id}`);
      toast.ok("Deleted");
      nav("/documents");
    },
    { onError: toast.fail },
  );
  const d = doc.data;
  const tabs = [
    { id: "read", label: "Read" },
    { id: "structure", label: "Structure" },
    { id: "ai", label: "Summarise & ask" },
    { id: "checks", label: "Quality" },
    { id: "extract", label: "Extract" },
    { id: "tables", label: "Tables & convert" },
    { id: "links", label: "Connections" },
    { id: "access", label: "Access" },
    { id: "history", label: "History" },
  ];
  return (
    <div className="page wide">
      <AsyncView state={doc}>
        {(x) => (
          <>
            <PageHead
              eyebrow={(<Link to="/documents">← Documents</Link>) as any}
              title={x.title}
              lead={
                <span className="row gap-sm wrap">
                  <Badge kind={CLASS_TONE[x.classification]}>{titleCase(x.classification)}</Badge>
                  {x.label && <Badge>{titleCase(x.label)}</Badge>}
                  <span className="muted">
                    {x.filename} · {fmtBytes(x.size_bytes)} · {fmtNum(x.words, 0)} words
                    {x.pages ? ` · ${x.pages} pages` : ""} · version {x.version}
                  </span>
                </span>
              }
              actions={
                <div className="row gap-sm">
                  <Button onClick={() => original.run()} loading={original.busy}>
                    Download original
                  </Button>
                  {x.access === "admin" && (
                    <Button variant="danger" onClick={() => del.run()}>
                      Delete
                    </Button>
                  )}
                </div>
              }
            />
            {!!x.metadata?.security_findings?.length && (
              <Alert kind="warn" title="Security notes from scanning this file">
                {x.metadata.security_findings
                  .map((f: any) => (typeof f === "string" ? f : f.message || f.kind))
                  .join(" · ")}
              </Alert>
            )}
            {!!x.metadata?.warnings?.length && (
              <Alert kind="info" title="About reading this file">
                {x.metadata.warnings.join(" ")}
              </Alert>
            )}
            <Tabs tabs={tabs} value={tab} onChange={setTab} />
            <div className="mt">
              {tab === "read" && <Reader id={id} doc={x} />}
              {tab === "structure" && <StructureTab id={id} />}
              {tab === "ai" && <AiTools id={id} doc={x} />}
              {tab === "checks" && <Analysis id={id} />}
              {tab === "extract" && <Extraction id={id} />}
              {tab === "tables" && <TablesTab id={id} doc={x} />}
              {tab === "links" && <Links id={id} />}
              {tab === "access" && <Access id={id} doc={x} onChanged={() => doc.reload()} />}
              {tab === "history" && <History id={id} />}
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}
