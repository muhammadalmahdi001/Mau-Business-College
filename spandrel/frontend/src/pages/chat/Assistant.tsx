import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, errorText } from "../../api/client";
import { useAction, useAsync, useDebounced, usePersisted, useTitle } from "../../lib/hooks";
import { fmtRel, fmtMs, saveBlob, titleCase, clip } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CopyButton,
  Details,
  Empty,
  KV,
  Loader,
  Modal,
  Select,
  Switch,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { I } from "../../ui/icons";
import { Prose } from "../../ui/Prose";

interface Msg {
  id?: string;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
  meta?: any;
  created_at?: number;
  streaming?: boolean;
  error?: string;
  sources?: any[];
  verification?: any;
  rating?: number;
}

const PERSONA_HELP: Record<string, string> = {
  general: "A balanced assistant for everyday college questions.",
};
const personaName = (p: string) => titleCase(p.replace(/_/g, " "));

function SourceCard({ s, flash }: { s: any; flash: boolean }) {
  return (
    <div id={`src-${s.marker}`} className={`cite-card ${flash ? "flash" : ""}`}>
      <div className="row between">
        <b>
          [{s.marker}] {s.title}
        </b>
        {s.version != null && <Badge>v{s.version}</Badge>}
      </div>
      <div className="muted small">
        {[s.heading, s.page != null && `page ${s.page}`].filter(Boolean).join(" · ") || "Document"}
      </div>
    </div>
  );
}

function ShareDialog({ cid, onClose }: { cid: string; onClose: () => void }) {
  const list = useAsync(() => api.get<any[]>(`/chat/conversations/${cid}/shares`), [cid]);
  const users = useAsync(() => api.get<any[]>("/admin/users"), []);
  const { me } = useSession();
  const toast = useToast();
  const [uid, setUid] = useState("");
  const [perm, setPerm] = useState("read");
  const add = useAction(
    async () => {
      await api.post(`/chat/conversations/${cid}/shares`, { user_id: uid, permission: perm });
      toast.ok("Shared");
      setUid("");
      list.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (gid: string) => {
      await api.del(`/chat/conversations/${cid}/shares/${gid}`);
      list.reload();
    },
    { onError: toast.fail },
  );
  const nameOf = (id: string) => users.data?.find((u) => u.id === id)?.display_name || id;
  return (
    <Modal
      title="Share this conversation"
      sub="People you share with can read it, and optionally continue it."
      onClose={onClose}
    >
      <div className="col gap">
        <div className="row" style={{ alignItems: "flex-end" }}>
          {users.data ? (
            <Select
              label="Person"
              value={uid}
              onChange={setUid}
              placeholder="Choose someone"
              options={users.data
                .filter((u) => u.id !== me?.user_id)
                .map((u) => ({ value: u.id, label: `${u.display_name} (${u.email})` }))}
            />
          ) : (
            <TextInput label="Person's id" value={uid} onChange={(e) => setUid(e.target.value)} />
          )}
          <Select
            label="Can"
            value={perm}
            onChange={setPerm}
            options={[
              { value: "read", label: "Read" },
              { value: "write", label: "Read and reply" },
            ]}
          />
          <Button variant="primary" loading={add.busy} disabled={!uid} onClick={() => add.run()}>
            Share
          </Button>
        </div>
        <div className="divider-label">Currently shared with</div>
        {list.data?.length ? (
          <div className="list">
            {list.data.map((g) => (
              <div key={g.id} className="list-item">
                <div>
                  <b>{g.user_id ? nameOf(g.user_id) : titleCase(g.role || "")}</b>
                  <div className="muted small">{g.permission === "write" ? "Can reply" : "Can read"}</div>
                </div>
                <Button size="xs" variant="ghost" onClick={() => del.run(g.id)}>
                  Stop sharing
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="muted">Not shared with anyone.</div>
        )}
      </div>
    </Modal>
  );
}

const REPORT_REASONS: [string, string][] = [
  ["inaccurate", "It is wrong or misleading"],
  ["unsafe", "It is unsafe or harmful"],
  ["private_data", "It exposes private information"],
  ["harassment", "It is abusive or harassing"],
  ["cheating", "It helps with cheating"],
  ["off_topic", "It is off topic"],
  ["other", "Something else"],
];

function ReportDialog({ cid, mid, onClose }: { cid: string; mid: string; onClose: () => void }) {
  const [category, setCategory] = useState("inaccurate");
  const [reason, setReason] = useState("");
  const toast = useToast();
  const send = useAction(
    async () => {
      await api.post("/adm/moderation/reports", { conversation_id: cid, message_id: mid, category, reason: reason.trim() });
      toast.ok("Report sent. A moderator will look at it. Nothing else is shared.");
      onClose();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Report this answer"
      sub="A moderator sees this answer and your note, not your other conversations."
      onClose={onClose}
      size="narrow"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={reason.trim().length < 5} loading={send.busy} onClick={() => send.run()}>
            Send report
          </Button>
        </>
      }
    >
      <div className="col gap">
        <Select label="What is the problem" value={category} onChange={setCategory} options={REPORT_REASONS.map(([value, label]) => ({ value, label }))} />
        <TextArea label="Tell the moderator what happened" hint="At least 5 characters" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  );
}

function FeedbackDialog({ mid, onClose, onDone }: { mid: string; onClose: () => void; onDone: (r: number) => void }) {
  const [rating, setRating] = useState(-1);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const toast = useToast();
  const opts = ["Wrong or out of date", "Not what I asked", "Too long", "Too vague", "Missing sources", "Tone was off"];
  const send = useAction(
    async () => {
      await api.post(`/chat/messages/${mid}/feedback`, { rating, tags, comment: comment || undefined });
      toast.ok("Thank you. Your feedback helps improve answers.");
      onDone(rating);
      onClose();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="What went wrong?"
      onClose={onClose}
      size="narrow"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={send.busy} onClick={() => send.run()}>
            Send feedback
          </Button>
        </>
      }
    >
      <div className="col gap">
        <div className="row wrap gap-sm">
          {opts.map((o) => (
            <button
              key={o}
              type="button"
              className={`chip ${tags.includes(o) ? "on" : ""}`}
              onClick={() => setTags(tags.includes(o) ? tags.filter((t) => t !== o) : [...tags, o])}
            >
              {o}
            </button>
          ))}
        </div>
        <TextArea label="Anything else? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
    </Modal>
  );
}

export default function Assistant() {
  useTitle("Assistant");
  const { id } = useParams();
  const nav = useNavigate();
  const { feature, can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [cid, setCid] = useState<string | undefined>(id);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conv, setConv] = useState<any>(null);
  const [loadingConv, setLoadingConv] = useState(false);
  const [text, setText] = useState("");
  const [persona, setPersona] = usePersisted("chat.persona", "general");
  const [useKnowledge, setUseKnowledge] = usePersisted("chat.knowledge", true);
  const [verify, setVerify] = usePersisted("chat.verify", true);
  const [temp, setTemp] = usePersisted("chat.temp", 0.3);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [flash, setFlash] = useState<number | null>(null);
  const [sourcesFor, setSourcesFor] = useState<any[]>([]);
  const [share, setShare] = useState(false);
  const [fb, setFb] = useState<string | null>(null);
  const [rep, setRep] = useState<string | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const list = useAsync(() => api.get<any>("/chat/conversations"), []);
  const found = useAsync(() => api.get<any[]>("/chat/search", { q: dq, limit: 20 }), [dq], dq.trim().length > 1);
  const personas = useAsync(() => api.get<string[]>("/chat/personas"), []);
  const streaming = feature("chat.streaming");

  const load = useCallback(async (c: string) => {
    setLoadingConv(true);
    try {
      const d = await api.get<any>(`/chat/conversations/${c}`);
      setConv(d);
      setPersona(d.persona || "general");
      const rows: Msg[] = (d.messages || [])
        .filter((m: any) => !m.superseded && (m.role === "user" || m.role === "assistant"))
        .map((m: any) => ({ ...m, sources: m.meta?.citations, verification: m.meta?.verification }));
      setMsgs(rows);
      setSourcesFor([...rows].reverse().find((m) => m.sources?.length)?.sources || []);
    } catch (e) {
      toast.fail(errorText(e));
      nav("/assistant", { replace: true });
    } finally {
      setLoadingConv(false);
    }
    // eslint-disable-next-line
  }, []);
  useEffect(() => {
    setCid(id);
    if (id) load(id);
    else {
      setMsgs([]);
      setConv(null);
      setSourcesFor([]);
      setSummary(null);
    }
  }, [id, load]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs]);

  const patch = (fn: (last: Msg) => Msg) => setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? fn(x) : x)));

  const send = async (override?: string) => {
    const message = (override ?? text).trim();
    if (!message || busy) return;
    setText("");
    setBusy(true);
    setNotice(null);
    setMsgs((m) => [...m, { role: "user", content: message }, { role: "assistant", content: "", streaming: true }]);
    const body: any = {
      message,
      conversation_id: cid,
      persona,
      use_knowledge: useKnowledge,
      verify_citations: verify,
      temperature: temp,
    };
    try {
      if (streaming) {
        abort.current = new AbortController();
        let newId = cid;
        await api.stream(
          "/chat/stream",
          body,
          ({ event, data }) => {
            const t = data?.type || event;
            if (t === "meta") {
              newId = data.conversation_id;
              if (data.model) patch((x) => ({ ...x, model: data.model }));
            } else if (t === "sources") {
              patch((x) => ({ ...x, sources: data.sources }));
              setSourcesFor(data.sources);
            } else if (t === "delta") patch((x) => ({ ...x, content: x.content + (data.text || "") }));
            else if (t === "replace") patch((x) => ({ ...x, content: data.text }));
            else if (t === "verification") patch((x) => ({ ...x, verification: data }));
            else if (t === "error") patch((x) => ({ ...x, error: data.message }));
            else if (t === "done") {
              patch((x) => ({
                ...x,
                id: data.message_id || undefined,
                streaming: false,
                error: data.error || x.error,
                sources: data.citations || x.sources,
                meta: {
                  partial: data.partial,
                  finish_reason: data.finish_reason,
                  tokens_in: data.tokens_in,
                  tokens_out: data.tokens_out,
                },
              }));
              if (data.citations) setSourcesFor(data.citations);
            }
          },
          abort.current.signal,
        );
        if (newId && newId !== cid) {
          setCid(newId);
          nav(`/assistant/${newId}`, { replace: true });
        }
      } else {
        const r = await api.post<any>("/chat/messages", body);
        patch(() => ({
          role: "assistant",
          id: r.message?.id,
          content: r.answer,
          model: r.model,
          sources: r.sources,
          verification: r.verification,
          meta: r.message?.meta,
        }));
        setSourcesFor(r.sources || []);
        if (r.conversation_id !== cid) {
          setCid(r.conversation_id);
          nav(`/assistant/${r.conversation_id}`, { replace: true });
        }
      }
      patch((x) => ({ ...x, streaming: false }));
    } catch (e) {
      patch((x) => ({ ...x, streaming: false, error: errorText(e) }));
    } finally {
      setBusy(false);
      abort.current = null;
      list.reload();
    }
  };

  const stop = () => abort.current?.abort();

  const regenerate = async (different: boolean) => {
    if (!cid) return;
    setBusy(true);
    try {
      await api.post(`/chat/conversations/${cid}/regenerate`, { different_model: different });
      await load(cid);
    } catch (e) {
      toast.fail(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const branch = async (m: Msg) => {
    if (!cid || !m.id) return;
    const title = await confirm({
      title: "Branch from here",
      body: "Start a new conversation that keeps everything up to this message, so you can explore a different direction.",
      input: { label: "Name for the branch (optional)" },
      confirm: "Create branch",
    });
    if (title === false) return;
    try {
      const b = await api.post<any>(`/chat/conversations/${cid}/branch`, {
        from_message_id: m.id,
        title: typeof title === "string" && title ? title : undefined,
      });
      list.reload();
      nav(`/assistant/${b.id}`);
    } catch (e) {
      toast.fail(errorText(e));
    }
  };
  const rename = async () => {
    if (!cid) return;
    const t = await confirm({
      title: "Rename conversation",
      input: { label: "Title", required: true, placeholder: conv?.title },
      confirm: "Rename",
    });
    if (typeof t !== "string") return;
    try {
      await api.patch(`/chat/conversations/${cid}`, { title: t });
      setConv({ ...conv, title: t });
      list.reload();
    } catch (e) {
      toast.fail(errorText(e));
    }
  };
  const archive = async (c: any) => {
    try {
      await api.patch(`/chat/conversations/${c.id}`, { archived: true });
      toast.ok("Archived");
      list.reload();
      if (c.id === cid) nav("/assistant");
    } catch (e) {
      toast.fail(errorText(e));
    }
  };
  const remove = async (c: any) => {
    if (
      !(await confirm({
        title: "Delete this conversation?",
        body: "It will be permanently removed, including any branches' shared history.",
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await api.del(`/chat/conversations/${c.id}`);
      toast.ok("Deleted");
      list.reload();
      if (c.id === cid) nav("/assistant");
    } catch (e) {
      toast.fail(errorText(e));
    }
  };
  const exportAs = async (format: string) => {
    if (!cid) return;
    try {
      const r = await api.blob("GET", `/chat/conversations/${cid}/export`, undefined, { format });
      saveBlob(r.blob, r.filename);
    } catch (e) {
      toast.fail(errorText(e));
    }
  };
  const summarise = useAction(
    async () => {
      const r = await api.post<any>(`/chat/conversations/${cid}/summarize`);
      setSummary(r);
    },
    { onError: toast.fail },
  );

  const convs: any[] = list.data?.conversations || [];
  const shared: any[] = list.data?.shared_with_me || [];
  const lastAI = [...msgs].reverse().find((m) => m.role === "assistant" && !m.streaming);
  const onCite = (n: number) => {
    setFlash(n);
    document.getElementById(`src-${n}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(() => setFlash(null), 1800);
  };
  const suggestions = useMemo(
    () => [
      "What is the fee payment deadline?",
      "Summarise the examination regulations for me.",
      "Explain the difference between a diploma and a certificate at MAU.",
      "Help me draft an email to my trainer asking for an extension.",
    ],
    [],
  );

  return (
    <div className="page wide">
      <div className="chat-shell">
        {/* conversations */}
        <section className="left-col card tight" style={{ padding: 12 }}>
          <Button variant="primary" block onClick={() => nav("/assistant")}>
            <I.plus /> New conversation
          </Button>
          <TextInput
            className="mt"
            placeholder="Search your conversations"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div style={{ overflowY: "auto", flex: 1, marginTop: 10 }}>
            {dq.trim().length > 1 ? (
              found.loading ? (
                <Loader />
              ) : (found.data || []).length ? (
                <div className="list">
                  {(found.data || []).map((r: any, i) => (
                    <button
                      key={i}
                      className="list-item"
                      onClick={() => {
                        setQ("");
                        nav(`/assistant/${r.conversation_id}`);
                      }}
                    >
                      <div>
                        <b>{r.title || "Conversation"}</b>
                        <div className="muted small">{clip(r.snippet || r.content, 90)}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="muted small">Nothing found.</div>
              )
            ) : (
              <>
                {list.loading && !list.data && <Loader />}
                <div className="list">
                  {convs.map((c) => (
                    <div
                      key={c.id}
                      className={`list-item ${c.id === cid ? "on" : ""}`}
                      onClick={() => nav(`/assistant/${c.id}`)}
                      style={{ cursor: "pointer" }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <b
                          style={{
                            display: "block",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {c.title || "New conversation"}
                        </b>
                        <div className="muted small">
                          {fmtRel(c.updated_at)} · {c.message_count} messages
                        </div>
                      </div>
                      <span className="row gap-sm" onClick={(e) => e.stopPropagation()}>
                        <button className="icon-btn" title="Archive" onClick={() => archive(c)}>
                          <I.download />
                        </button>
                        <button className="icon-btn" title="Delete" onClick={() => remove(c)}>
                          <I.trash />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
                {!convs.length && !list.loading && <div className="muted small">No conversations yet.</div>}
                {!!shared.length && (
                  <>
                    <div className="divider-label">Shared with me</div>
                    <div className="list">
                      {shared.map((c) => (
                        <button key={c.id} className="list-item" onClick={() => nav(`/assistant/${c.id}`)}>
                          <div>
                            <b>{c.title || "Conversation"}</b>
                            <div className="muted small">{fmtRel(c.updated_at)}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </section>

        {/* conversation */}
        <section className="card" style={{ padding: 0 }}>
          <div className="row between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <div style={{ minWidth: 0 }}>
              <b>{conv?.title || (cid ? "Conversation" : "New conversation")}</b>
              {conv?.parent_id && <span className="muted small"> · a branch</span>}
            </div>
            {cid && (
              <div className="row gap-sm">
                <Button size="xs" variant="ghost" onClick={rename}>
                  <I.edit /> Rename
                </Button>
                <Button size="xs" variant="ghost" loading={summarise.busy} onClick={() => summarise.run()}>
                  Summarise
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setShare(true)}>
                  Share
                </Button>
                <Select
                  size="sm"
                  value=""
                  onChange={(f) => f && exportAs(f)}
                  placeholder="Export"
                  options={[
                    { value: "markdown", label: "Markdown" },
                    { value: "json", label: "JSON" },
                    { value: "txt", label: "Plain text" },
                  ]}
                />
              </div>
            )}
          </div>
          {summary && (
            <div style={{ padding: "10px 16px" }}>
              <Alert
                kind="info"
                title="Summary of this conversation"
                action={
                  <Button size="xs" variant="ghost" onClick={() => setSummary(null)}>
                    Dismiss
                  </Button>
                }
              >
                <Prose text={summary.summary || summary.text || String(summary)} />
              </Alert>
            </div>
          )}
          <div className="msgs">
            {loadingConv && <Loader />}
            {!loadingConv && !msgs.length && (
              <div style={{ margin: "auto", textAlign: "center", maxWidth: 560 }}>
                <img src="/mark-192.png" alt="" style={{ width: 84, opacity: 0.9 }} />
                <h2 style={{ marginTop: 10 }}>How can I help today?</h2>
                <p className="muted">
                  Ask about college policy and I will answer from approved knowledge, with sources you can check. Or
                  just think out loud.
                </p>
                <div className="col gap-sm mt">
                  {suggestions.map((s) => (
                    <button key={s} className="list-item" onClick={() => send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={m.id || i} className={`msg ${m.role === "user" ? "user" : "ai"}`}>
                <div className="who">{m.role === "user" ? "You" : <img src="/mark-192.png" alt="Spandrel" />}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="bubble">
                    {m.role === "assistant" ? (
                      m.content ? (
                        <Prose text={m.content} onCite={onCite} />
                      ) : m.error ? null : (
                        <span className="typing">
                          <i />
                          <i />
                          <i />
                        </span>
                      )
                    ) : (
                      <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
                    )}
                    {m.error && (
                      <Alert kind="bad" title="This answer could not be completed">
                        {m.error}
                      </Alert>
                    )}
                    {m.meta?.partial && !m.error && (
                      <div className="muted small mt-sm">This answer was stopped early.</div>
                    )}
                  </div>
                  {m.role === "assistant" && !m.streaming && (
                    <div className="meta">
                      {m.model && <span>{m.model}</span>}
                      {m.verification &&
                        (m.verification.ok ? (
                          <Badge kind="ok" dot>
                            Sources checked
                          </Badge>
                        ) : (
                          <Badge kind="warn" dot>
                            {Math.round((m.verification.support_rate ?? 0) * 100)}% supported by sources
                          </Badge>
                        ))}
                      {!!m.verification?.uncited_factual_claims?.length && (
                        <span title={m.verification.uncited_factual_claims.join("\n")}>
                          {m.verification.uncited_factual_claims.length} claim(s) without a source
                        </span>
                      )}
                      {m.content && <CopyButton text={m.content} label="Copy" />}
                      {m.id && (
                        <button
                          className={`chip ${m.rating === 1 ? "on" : ""}`}
                          onClick={async () => {
                            try {
                              await api.post(`/chat/messages/${m.id}/feedback`, { rating: 1 });
                              setMsgs((x) => x.map((y) => (y.id === m.id ? { ...y, rating: 1 } : y)));
                              toast.ok("Thanks for the feedback");
                            } catch (e) {
                              toast.fail(errorText(e));
                            }
                          }}
                        >
                          Helpful
                        </button>
                      )}
                      {m.id && (
                        <button className={`chip ${m.rating === -1 ? "on" : ""}`} onClick={() => setFb(m.id!)}>
                          Not helpful
                        </button>
                      )}
                      {m.id && cid && (
                        <button className="chip" onClick={() => setRep(m.id!)}>
                          Report
                        </button>
                      )}
                      {m.id && cid && (
                        <button className="chip" onClick={() => branch(m)}>
                          <I.branch /> Branch
                        </button>
                      )}
                      {m === lastAI && cid && !busy && (
                        <>
                          <button className="chip" onClick={() => regenerate(false)}>
                            <I.refresh /> Try again
                          </button>
                          <button className="chip" onClick={() => regenerate(true)}>
                            Try another model
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="composer">
            <TextArea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ask Spandrel anything…  (Enter to send, Shift+Enter for a new line)"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={conv?.status === "archived"}
            />
            <div className="row between wrap">
              <div className="row gap wrap">
                <Select
                  size="sm"
                  value={persona}
                  onChange={setPersona}
                  options={(personas.data || [persona]).map((p) => ({ value: p, label: personaName(p) }))}
                />
                <Switch checked={useKnowledge} onChange={setUseKnowledge} label="Use college knowledge" />
                <Switch checked={verify} onChange={setVerify} label="Check sources" />
              </div>
              {busy ? (
                <Button onClick={stop} variant="danger">
                  <I.stop /> Stop
                </Button>
              ) : (
                <Button variant="primary" disabled={!text.trim()} onClick={() => send()}>
                  <I.send /> Send
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* sources */}
        <section className="right-col col gap">
          <Card title="Sources" sub="What the latest answer relied on">
            {sourcesFor.length ? (
              <div className="col gap-sm">
                {sourcesFor.map((s) => (
                  <SourceCard key={s.marker} s={s} flash={flash === s.marker} />
                ))}
              </div>
            ) : (
              <div className="muted small">
                When an answer draws on college documents, they appear here. Select a number like [1] in an answer to
                jump to its source.
              </div>
            )}
          </Card>
          <Card title="This conversation">
            <KV
              items={[
                ["Voice", personaName(persona)],
                ["Creativity", `${Math.round(temp * 100)}%`],
                ["Messages", msgs.length || undefined],
              ]}
            />
            <div className="mt">
              <div className="field-label">Creativity</div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={temp}
                onChange={(e) => setTemp(Number(e.target.value))}
                style={{ width: "100%" }}
              />
              <div className="row between muted small">
                <span>Precise</span>
                <span>Imaginative</span>
              </div>
            </div>
          </Card>
        </section>
      </div>
      {rep && cid && <ReportDialog cid={cid} mid={rep} onClose={() => setRep(null)} />}
      {share && cid && <ShareDialog cid={cid} onClose={() => setShare(false)} />}
      {fb && (
        <FeedbackDialog
          mid={fb}
          onClose={() => setFb(null)}
          onDone={(r) => setMsgs((x) => x.map((y) => (y.id === fb ? { ...y, rating: r } : y)))}
        />
      )}
    </div>
  );
}
