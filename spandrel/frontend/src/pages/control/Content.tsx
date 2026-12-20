import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useTitle } from "../../lib/hooks";
import { fmtNum, fmtRel, titleCase } from "../../lib/format";
import { CLASS_TONE } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  BarList,
  Button,
  Card,
  Check,
  Empty,
  Modal,
  PageHead,
  Pager,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { LineChart } from "../../ui/viz";
import { dayLabels, num, pct } from "./common";

/* ───────── Knowledge and documents ───────── */
function ArchiveReview({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState<any>(null);
  const check = useAction(async () => setPlan(await api.post("/adm/documents/archive", { document_ids: ids, reason, dry_run: true })), { onError: toast.fail });
  const apply = useAction(
    async () => {
      const r = await api.post("/adm/documents/archive", { document_ids: ids, reason, dry_run: false });
      toast.ok(`${r.archived.length} archived. Answers stop citing them straight away.`);
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={`Archive ${ids.length} ${ids.length === 1 ? "document" : "documents"}`}
      sub="Archived documents stay on record but are no longer used to answer questions."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {!plan ? (
            <Button variant="primary" loading={check.busy} disabled={reason.trim().length < 8} onClick={() => check.run()}>Review</Button>
          ) : (
            <Button variant="danger" loading={apply.busy} disabled={!plan.would_archive?.length} onClick={() => apply.run()}>Archive {plan.would_archive?.length}</Button>
          )}
        </>
      }
    >
      <div className="col gap">
        <TextArea label="Reason" value={reason} onChange={(e) => { setReason(e.target.value); setPlan(null); }} />
        {plan && (
          <div className="col gap-sm">
            <div className="small"><b>Will be archived ({plan.would_archive?.length || 0})</b></div>
            <div className="small muted">{(plan.would_archive || []).map((d: any) => d.title).join(" · ") || "nothing"}</div>
            {plan.already_archived?.length > 0 && <Alert kind="info">{plan.already_archived.length} are already archived and will be left alone.</Alert>}
            {plan.not_found?.length > 0 && <Alert kind="warn">{plan.not_found.length} could not be found.</Alert>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Knowledge() {
  const k = useAsync(() => api.get("/adm/knowledge"), []);
  const { can } = useSession();
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [cls, setCls] = useState("");
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const dq = useDebounced(q);
  const limit = 25;
  const docs = useAsync(() => api.get("/adm/documents", { q: dq, state, classification: cls, limit, offset }), [dq, state, cls, offset]);
  return (
    <div className="col gap-lg">
      <AsyncView state={k}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Documents" value={num(d.documents)} detail={`${num(d.active_chunks)} searchable passages`} />
              <Stat label="Waiting for approval" value={num(d.waiting_for_approval)} kind={d.waiting_for_approval ? "warn" : "ok"} />
              <Stat label="Over a year old" value={num(d.stale_over_1y)} detail="May be out of date" kind={d.stale_over_1y ? "warn" : ""} />
              <Stat label="Sources" value={d.sources.length} />
            </div>
            <div className="grid g3">
              <Card title="By state"><BarList items={Object.entries<number>(d.by_state).map(([name, value]) => ({ name: titleCase(name), value }))} /></Card>
              <Card title="By sensitivity"><BarList items={Object.entries<number>(d.by_classification).map(([name, value]) => ({ name: titleCase(name), value }))} /></Card>
              <Card title="By kind"><BarList items={Object.entries<number>(d.by_type).map(([name, value]) => ({ name: titleCase(name), value }))} /></Card>
            </div>
            {d.unanswered_topics_30d?.length > 0 && (
              <Card title="Questions the library could not answer" sub="Last 30 days. These are gaps worth filling.">
                <Table compact rows={d.unanswered_topics_30d} cols={[{ key: "t", head: "Topic", render: (r: any) => r.topic || r.question || String(r) }, { key: "n", head: "Times asked", num: true, render: (r: any) => r.n ?? r.count ?? "" }]} />
              </Card>
            )}
          </>
        )}
      </AsyncView>
      <Card
        title="Documents"
        actions={can("adm.admin") && picked.length > 0 && <Button size="sm" onClick={() => setReview(true)}>Archive {picked.length}</Button>}
      >
        <div className="row gap-sm wrap mb">
          <div style={{ flex: 1, minWidth: 220 }}>
            <TextInput placeholder="Search by title" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
          </div>
          <Select value={state} onChange={(v) => { setState(v); setOffset(0); }} placeholder="Any state" options={["draft", "pending", "approved", "rejected", "archived"].map((s) => ({ value: s, label: titleCase(s) }))} />
          <Select value={cls} onChange={(v) => { setCls(v); setOffset(0); }} placeholder="Any sensitivity" options={["public", "internal", "confidential", "restricted"].map((s) => ({ value: s, label: titleCase(s) }))} />
        </div>
        <AsyncView state={docs}>
          {(d) =>
            d.documents.length ? (
              <>
                <Table
                  compact
                  rows={d.documents}
                  rowKey={(r: any) => r.id}
                  cols={[
                    ...(can("adm.admin") ? [{ key: "p", head: "", width: 34, render: (r: any) => <Check checked={picked.includes(r.id)} onChange={(v) => setPicked(v ? [...picked, r.id] : picked.filter((x) => x !== r.id))}><span className="sr-only">Select</span></Check> }] : []),
                    { key: "t", head: "Title", render: (r: any) => <b>{r.title}</b> },
                    { key: "s", head: "Source", render: (r: any) => <span className="muted">{r.source}</span> },
                    { key: "c", head: "Sensitivity", render: (r: any) => <Badge kind={CLASS_TONE[r.classification] || ""}>{titleCase(r.classification)}</Badge> },
                    { key: "a", head: "State", render: (r: any) => <StatusBadge status={r.approval_state} /> },
                    { key: "n", head: "Passages", num: true, render: (r: any) => num(r.chunks) },
                  ]}
                />
                <Pager offset={offset} limit={limit} total={d.total} onChange={setOffset} />
              </>
            ) : (
              <Empty title="No documents match" />
            )
          }
        </AsyncView>
      </Card>
      {review && <ArchiveReview ids={picked} onClose={() => setReview(false)} onDone={() => { setReview(false); setPicked([]); docs.reload(); k.reload(); }} />}
    </div>
  );
}

/* ───────── Moderation ───────── */
function Reader({ item, onClose, onDecided }: { item: any; onClose: () => void; onDecided: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [view, setView] = useState<any>(null);
  const [action, setAction] = useState("dismiss");
  const [note, setNote] = useState("");
  const open = useAction(async () => setView(await api.post(`/adm/moderation/${item.id}/view`, { reason })), { onError: toast.fail });
  const decide = useAction(
    async () => {
      await api.post(`/adm/moderation/${item.id}/decision`, { action, note });
      toast.ok("Decision recorded");
      onDecided();
    },
    { onError: toast.fail },
  );
  return (
    <Modal title={`Report: ${titleCase(item.category)}`} sub={item.reason} size="wide" onClose={onClose}>
      <div className="col gap-lg">
        {!view ? (
          <Card title="Read the conversation" sub="Reading someone’s conversation needs a reason. The reason is logged and the person can see that it happened.">
            <TextArea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do you need to read it? (at least 10 characters)" />
            <div className="mt-sm"><Button variant="primary" loading={open.busy} disabled={reason.trim().length < 10} onClick={() => open.run()}>Open conversation</Button></div>
          </Card>
        ) : (
          <Card title="Conversation" sub={view.note}>
            <div className="col gap-sm">
              {view.messages.map((m: any) => (
                <div key={m.id} className={`bubble ${m.role === "user" ? "" : ""}`} style={{ padding: 10, border: "1px solid var(--line)", borderRadius: 10, background: m.id === item.message_id ? "rgba(227,181,96,.12)" : undefined }}>
                  <div className="muted small">{m.role === "user" ? "Person" : "Spandrel"}{m.id === item.message_id ? " · reported message" : ""}</div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
                </div>
              ))}
            </div>
          </Card>
        )}
        <Card title="Decide">
          <div className="col gap">
            <Select
              label="What should happen"
              value={action}
              onChange={setAction}
              options={[
                { value: "dismiss", label: "Dismiss: nothing wrong here" },
                { value: "hide_message", label: "Hide the reported answer" },
                { value: "warn_user", label: "Send the person a notice" },
                { value: "escalate", label: "Escalate to the security officer" },
              ]}
            />
            {action !== "dismiss" && <TextArea label="Note (required)" value={note} onChange={(e) => setNote(e.target.value)} hint={action === "warn_user" ? "The person will read this note" : undefined} />}
            <div className="row gap-sm">
              <Button onClick={onClose}>Close without deciding</Button>
              <Button variant="primary" loading={decide.busy} disabled={action !== "dismiss" && note.trim().length < 5} onClick={() => decide.run()}>Record decision</Button>
            </div>
          </div>
        </Card>
      </div>
    </Modal>
  );
}

function Moderation() {
  const stats = useAsync(() => api.get("/adm/moderation/stats"), []);
  const [status, setStatus] = useState("open");
  const queue = useAsync(() => api.get("/adm/moderation/queue", { status }), [status]);
  const { can } = useSession();
  const [open, setOpen] = useState<any>(null);
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Reports, 30 days" value={num(s.reports)} />
            <Stat label="Open" value={num(s.open)} kind={s.open ? "warn" : "ok"} />
            <Stat label="Median time to decide" value={s.median_hours_to_decision != null ? `${fmtNum(s.median_hours_to_decision, 1)} h` : "—"} />
            <Stat label="Most common" value={Object.entries<number>(s.by_category).sort((a, b) => b[1] - a[1])[0]?.[0] ? titleCase(Object.entries<number>(s.by_category).sort((a, b) => b[1] - a[1])[0][0]) : "—"} />
          </div>
        )}
      </AsyncView>
      <Card title="Reported conversations" actions={<Select value={status} onChange={setStatus} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Decided" }]} />}>
        {!can("adm.moderate") ? (
          <Alert kind="info">You can see how many reports there are, but only moderators can read and decide them.</Alert>
        ) : (
          <AsyncView state={queue}>
            {(d) =>
              d.reports.length ? (
                <Table
                  rows={d.reports}
                  rowKey={(r: any) => r.id}
                  onRow={status === "open" ? (r: any) => setOpen(r) : undefined}
                  cols={[
                    { key: "c", head: "Kind", render: (r: any) => <b>{titleCase(r.category)}</b> },
                    { key: "r", head: "Reason given", render: (r: any) => r.reason },
                    { key: "t", head: "Reported", render: (r: any) => fmtRel(r.created_at) },
                    { key: "a", head: status === "open" ? "" : "Outcome", render: (r: any) => (status === "open" ? <Button size="xs">Review</Button> : <StatusBadge status={r.action} />) },
                  ]}
                />
              ) : (
                <Empty title={status === "open" ? "Nothing waiting" : "No decided reports yet"} />
              )
            }
          </AsyncView>
        )}
      </Card>
      {open && <Reader item={open} onClose={() => setOpen(null)} onDecided={() => { setOpen(null); queue.reload(); stats.reload(); }} />}
    </div>
  );
}

/* ───────── Feedback ───────── */
function Feedback() {
  const f = useAsync(() => api.get("/adm/feedback"), []);
  const q = useAsync(() => api.get("/adm/feedback/queue"), []);
  const { can } = useSession();
  const toast = useToast();
  const review = useAction(
    async (id: string, status: string) => {
      await api.post(`/adm/feedback/${id}/review`, { status });
      toast.ok("Saved");
      q.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={f}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Ratings, 30 days" value={num(d.total)} />
              <Stat label="Satisfied" value={pct(d.satisfaction)} detail={`${num(d.positive)} up · ${num(d.negative)} down`} kind={d.satisfaction !== null && d.satisfaction < 0.7 ? "warn" : ""} />
              <Stat label="Most common complaint" value={Object.entries<number>(d.negative_tags).sort((a, b) => b[1] - a[1])[0]?.[0] || "—"} />
            </div>
            <div className="grid g2">
              <Card title="Satisfaction by day"><LineChart labels={dayLabels(d.daily_satisfaction)} series={[{ name: "Satisfied", values: d.daily_satisfaction.map((r: any) => r.value) }]} height={180} /></Card>
              <Card title="By model">{Object.keys(d.by_model).length ? <BarList items={Object.entries<any>(d.by_model).map(([name, v]) => ({ name, value: typeof v === "number" ? v : v.satisfaction ?? v.total ?? 0 }))} /> : <span className="muted">No ratings yet.</span>}</Card>
            </div>
          </>
        )}
      </AsyncView>
      <Card title="Down-voted answers to review" sub="Read these to learn where the assistant is letting people down">
        {!can("adm.moderate") ? (
          <Alert kind="info">Only moderators can read individual comments.</Alert>
        ) : (
          <AsyncView state={q}>
            {(d) =>
              d.items.length ? (
                <div className="col gap-sm">
                  {d.items.map((i: any) => (
                    <div key={i.id} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12 }}>
                      <div className="muted small">{i.model} · {fmtRel(i.created_at)}{i.tags ? ` · ${Array.isArray(i.tags) ? i.tags.join(", ") : i.tags}` : ""}</div>
                      {i.comment && <div className="mt-sm"><b>“{i.comment}”</b></div>}
                      <div className="soft small mt-sm" style={{ whiteSpace: "pre-wrap" }}>{String(i.content || "").slice(0, 400)}</div>
                      <div className="row gap-sm mt-sm">
                        <Button size="xs" onClick={() => review.run(i.id, "actioned")}>We fixed or acted on this</Button>
                        <Button size="xs" onClick={() => review.run(i.id, "reviewed")}>Read, no action</Button>
                        <Button size="xs" variant="ghost" onClick={() => review.run(i.id, "ignored")}>Ignore</Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="Nothing to review" />
              )
            }
          </AsyncView>
        )}
      </Card>
    </div>
  );
}

export default function Content() {
  useTitle("Content and conversations");
  const [tab, setTab] = useState("knowledge");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Content and conversations"
        lead="The library Spandrel answers from, reports about its answers, and how people rate them."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "knowledge", label: "Library" }, { id: "moderation", label: "Reports" }, { id: "feedback", label: "Ratings" }]} />
      <div className="mt">
        {tab === "knowledge" && <Knowledge />}
        {tab === "moderation" && <Moderation />}
        {tab === "feedback" && <Feedback />}
      </div>
    </div>
  );
}
