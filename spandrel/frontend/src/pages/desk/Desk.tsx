import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Drawer,
  KV,
  Modal,
  PageHead,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";

const KINDS = [
  { value: "student_support", label: "Student support" },
  { value: "registrar", label: "Registrar" },
  { value: "library", label: "Library" },
  { value: "ict", label: "ICT help" },
  { value: "trainer_support", label: "Trainer support" },
  { value: "quality", label: "Quality" },
];
const STATUSES = ["open", "in_progress", "waiting_requester", "resolved", "closed", "cancelled"];
const STATUS_WORD: Record<string, string> = { waiting_requester: "Waiting for the requester", in_progress: "In progress" };
const kindLabel = (k: string) => KINDS.find((x) => x.value === k)?.label || titleCase(k);
const StatusTag = ({ s }: { s: string }) => (
  <Badge kind={s === "resolved" || s === "closed" ? "ok" : s === "waiting_requester" ? "warn" : ""} dot>
    {STATUS_WORD[s] || titleCase(s)}
  </Badge>
);
const Prio = ({ p }: { p: string }) => (p === "urgent" || p === "high" ? <Badge kind={p === "urgent" ? "bad" : "warn"}>{titleCase(p)}</Badge> : <span className="muted small">{titleCase(p)}</span>);
const eventText = (e: any) => {
  const d = e.detail || {};
  if (e.event === "comment") return d.text;
  if (e.event === "status") return `Status changed to ${titleCase(d.to || d.status || "")}${d.resolution ? `: ${d.resolution}` : ""}`;
  if (e.event === "assigned") return "Assigned to a staff member";
  if (e.event === "created") return `Request opened with ${d.office || "the office"}`;
  return titleCase(String(e.event).replace(/_/g, " "));
};

/* ═════════════ Request drawer ═════════════ */
function RequestDrawer({ id, staff, onClose, onChange }: { id: string; staff: boolean; onClose: () => void; onChange: () => void }) {
  const q = useAsync(() => api.get(`/ins/requests/${id}`), [id]);
  const { me } = useSession();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [rating, setRating] = useState(0);
  const toast = useToast();
  const confirm = useConfirm();
  const after = () => {
    q.reload();
    onChange();
  };
  const comment = useAction(
    async () => {
      await api.post(`/ins/requests/${id}/comments`, { text: text.trim(), internal });
      setText("");
      after();
    },
    { onError: toast.fail },
  );
  const status = useAction(
    async (s: string) => {
      let resolution: string | undefined;
      if (s === "resolved" || s === "closed") {
        const t = await confirm({ title: s === "resolved" ? "Mark as resolved" : "Close this request", body: "Say how it was resolved. The person who asked will see this.", input: { label: "Outcome", required: true }, confirm: "Save" });
        if (t === false) return;
        resolution = String(t);
      }
      await api.post(`/ins/requests/${id}/status`, { status: s, resolution });
      toast.ok("Updated");
      after();
    },
    { onError: toast.fail },
  );
  const rate = useAction(
    async (n: number) => {
      await api.post(`/ins/requests/${id}/rate`, { rating: n });
      setRating(n);
      toast.ok("Thank you for the feedback");
      after();
    },
    { onError: toast.fail },
  );
  return (
    <Drawer title="Request" onClose={onClose}>
      <AsyncView state={q}>
        {(r) => (
          <div className="col gap">
            <div>
              <div className="row gap-sm"><b>{r.ref}</b><StatusTag s={r.status} /><Prio p={r.priority} />{r.overdue && <Badge kind="bad" dot>Past its target</Badge>}</div>
              <h3 style={{ margin: "6px 0" }}>{r.subject}</h3>
              <div className="soft" style={{ whiteSpace: "pre-wrap" }}>{r.body}</div>
            </div>
            <KV items={[["Handled by", r.office], ["Kind", kindLabel(r.kind)], ["Opened", fmtDateTime(r.created_at)], ["Answer due by", r.status === "resolved" || r.status === "closed" ? undefined : fmtDateTime(r.sla_due_at)], ["First reply", r.first_response_at ? fmtDateTime(r.first_response_at) : undefined], ["Outcome", r.resolution]]} />
            {staff && (
              <div className="row gap-sm wrap">
                {STATUSES.filter((s) => s !== r.status).map((s) => (
                  <Button key={s} size="xs" loading={status.busy} onClick={() => status.run(s)}>{STATUS_WORD[s] || titleCase(s)}</Button>
                ))}
              </div>
            )}
            {!staff && r.status !== "closed" && r.status !== "cancelled" && r.status !== "resolved" && (
              <div className="row gap-sm"><Button size="xs" variant="ghost" onClick={() => status.run("cancelled")}>Withdraw this request</Button></div>
            )}
            {(r.status === "resolved" || r.status === "closed") && r.requester_id === me?.user_id && !r.rating && (
              <Card title="How was this handled?" tight>
                <div className="row gap-sm">{[1, 2, 3, 4, 5].map((n) => <Button key={n} size="sm" variant={rating === n ? "primary" : ""} onClick={() => rate.run(n)}>{n}</Button>)}</div>
                <div className="muted small mt-sm">1 is poor, 5 is excellent.</div>
              </Card>
            )}
            {r.rating && <div className="muted small">Rated {r.rating} out of 5.</div>}
            <Card title="Conversation" tight>
              <div className="col gap-sm">
                {(r.events || []).filter((e: any) => e.event !== "created" || true).map((e: any, i: number) => (
                  <div key={i} className="small">
                    <span className="muted">{fmtRel(e.at)}{e.internal ? " · staff only" : ""}</span>
                    <div>{eventText(e)}</div>
                  </div>
                ))}
              </div>
              {r.status !== "closed" && r.status !== "cancelled" && (
                <div className="col gap-sm mt">
                  <TextArea placeholder="Write a reply" value={text} onChange={(e) => setText(e.target.value)} />
                  <div className="row between">
                    {staff ? <Check checked={internal} onChange={setInternal}>Staff only note</Check> : <span />}
                    <Button size="sm" variant="primary" disabled={!text.trim()} loading={comment.busy} onClick={() => comment.run()}>Send</Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
      </AsyncView>
    </Drawer>
  );
}

/* ═════════════ My requests ═════════════ */
function NewRequest({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ kind: "student_support", subject: "", body: "", priority: "normal", confidential: false });
  const toast = useToast();
  const save = useAction(
    async () => {
      const r = await api.post("/ins/requests", f);
      toast.ok(`Sent. Your reference is ${r.ref}`);
      onDone(r.id);
    },
    { onError: toast.fail },
  );
  return (
    <Modal title="Ask an office for help" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.subject.trim().length < 3 || f.body.trim().length < 3} loading={save.busy} onClick={() => save.run()}>Send</Button></>}>
      <div className="col gap">
        <div className="grid g2">
          <Select label="Who should look at it" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
          <Select label="How urgent" value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={[{ value: "low", label: "Can wait" }, { value: "normal", label: "Normal" }, { value: "high", label: "Soon" }, { value: "urgent", label: "Urgent" }]} />
        </div>
        <TextInput label="In a few words" value={f.subject} maxLength={200} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        <TextArea label="Details" hint="Include dates, course codes or amounts if they matter." value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <Check checked={f.confidential} onChange={(v) => setF({ ...f, confidential: v })}>Keep this private to the staff handling it</Check>
      </div>
    </Modal>
  );
}

function Mine({ open }: { open: (id: string) => void }) {
  const list = useAsync(() => api.get("/ins/requests", { limit: 100 }), []);
  const [adding, setAdding] = useState(false);
  return (
    <Card title="My requests" actions={<Button size="sm" variant="primary" onClick={() => setAdding(true)}>New request</Button>}>
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.requests}
            rowKey={(r: any) => r.id}
            onRow={(r: any) => open(r.id)}
            empty="You have not asked an office for anything yet."
            cols={[
              { key: "r", head: "Ref", render: (r: any) => <b>{r.ref}</b> },
              { key: "s", head: "About", render: (r: any) => <div>{r.subject}<div className="muted small">{r.office}</div></div> },
              { key: "st", head: "Status", render: (r: any) => <StatusTag s={r.status} /> },
              { key: "d", head: "Updated", render: (r: any) => fmtRel(r.updated_at) },
            ]}
          />
        )}
      </AsyncView>
      {adding && <NewRequest onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); list.reload(); open(id); }} />}
    </Card>
  );
}

/* ═════════════ Desk queue ═════════════ */
function Queue({ open, refreshKey }: { open: (id: string) => void; refreshKey: number }) {
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [overdue, setOverdue] = useState(false);
  const q = useAsync(() => api.get("/ins/queue", { kind, status, overdue: overdue ? 1 : 0, limit: 100 }), [kind, status, overdue, refreshKey]);
  const { me } = useSession();
  const toast = useToast();
  const mine = useAction(
    async (r: any) => {
      await api.post(`/ins/requests/${r.id}/assign`, { assignee_id: me!.user_id });
      toast.ok("Assigned to you");
      q.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="Desk queue"
      sub={q.data ? `${fmtNum(q.data.total, 0)} request(s)` : undefined}
      actions={
        <div className="row gap-sm wrap">
          <Check checked={overdue} onChange={setOverdue}>Past target only</Check>
          <Select size="sm" value={kind} onChange={setKind} options={[{ value: "", label: "Every office" }, ...KINDS]} />
          <Select size="sm" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s] || titleCase(s) }))]} />
        </div>
      }
    >
      <AsyncView state={q}>
        {(d) => (
          <Table
            compact
            rows={d.requests}
            rowKey={(r: any) => r.id}
            onRow={(r: any) => open(r.id)}
            empty="The queue is clear."
            cols={[
              { key: "r", head: "Ref", render: (r: any) => <b>{r.ref}</b> },
              { key: "s", head: "About", render: (r: any) => <div>{r.subject}{r.confidential && <> <Badge>Private</Badge></>}<div className="muted small">{r.office}</div></div> },
              { key: "p", head: "Priority", render: (r: any) => <Prio p={r.priority} /> },
              { key: "st", head: "Status", render: (r: any) => <StatusTag s={r.status} /> },
              { key: "due", head: "Due", render: (r: any) => (r.overdue ? <Badge kind="bad" dot>Overdue</Badge> : ["resolved", "closed", "cancelled"].includes(r.status) ? "—" : fmtRel(r.sla_due_at)) },
              { key: "a", head: "", render: (r: any) => (!r.assignee_id && !["resolved", "closed", "cancelled"].includes(r.status) ? <Button size="xs" onClick={(e: any) => { e.stopPropagation?.(); mine.run(r); }}>Take it</Button> : r.assignee_id === me?.user_id ? <Badge kind="ok">Yours</Badge> : null) },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ Insights ═════════════ */
function Insights() {
  const [days, setDays] = useState("30");
  const m = useAsync(() => api.get("/ins/desk/metrics", { days }), [days]);
  const unans = useAsync(() => api.get("/ins/analytics/unanswered", { days }), [days]);
  const cov = useAsync(() => api.get("/ins/analytics/coverage"), []);
  const fresh = useAsync(() => api.get("/ins/analytics/freshness"), []);
  const load = useAsync(() => api.get("/ins/analytics/office-load", { days }), [days]);
  const hrs = (v: any) => (v == null ? "—" : v < 1 ? `${Math.round(v * 60)} min` : `${fmtNum(v, 1)} h`);
  return (
    <div className="col gap-lg">
      <div className="row"><Select size="sm" value={days} onChange={setDays} options={[{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }]} /></div>
      <AsyncView state={m}>
        {(d) => (
          <div className="grid g4">
            <Stat label="Requests" value={fmtNum(d.requests, 0)} detail={`${fmtNum(d.backlog, 0)} still open`} />
            <Stat label="Typical first reply" value={hrs(d.median_first_response_hours)} />
            <Stat label="Answered in time" value={d.resolved_within_sla_percent == null ? "—" : `${fmtNum(d.resolved_within_sla_percent, 0)}%`} kind={d.resolved_within_sla_percent != null && d.resolved_within_sla_percent < 80 ? "warn" : "ok"} />
            <Stat label="Satisfaction" value={d.average_rating == null ? "—" : `${fmtNum(d.average_rating, 1)} / 5`} detail={`${fmtNum(d.rated, 0)} rating(s)`} kind={d.overdue_now ? "bad" : undefined} />
          </div>
        )}
      </AsyncView>
      <div className="grid g2">
        <Card title="Questions the assistant could not answer" sub="Grouped by topic. These are the gaps worth filling in the knowledge base.">
          <AsyncView state={unans}>
            {(d) => (
              <Table compact rows={d.clusters} empty="Nothing unanswered in this period" cols={[{ key: "t", head: "Topic", render: (r: any) => <span className="small">{r.topic || r.label || (r.examples || [])[0] || "—"}</span> }, { key: "n", head: "Times asked", num: true, render: (r: any) => fmtNum(r.count ?? r.n, 0) }]} />
            )}
          </AsyncView>
        </Card>
        <Card title="Where the offices are busiest">
          <AsyncView state={load}>
            {(d) => (
              <Table compact rows={d.offices} empty="No requests in this period" cols={[{ key: "o", head: "Office", render: (r: any) => r.office }, { key: "n", head: "Requests", num: true, render: (r: any) => fmtNum(r.requests ?? r.total ?? r.n, 0) }, { key: "b", head: "Open", num: true, render: (r: any) => fmtNum(r.open ?? r.backlog, 0) }]} />
            )}
          </AsyncView>
        </Card>
      </div>
      <Card title="Which topics have sources" sub="Topics with no approved records or documents give weak answers">
        <AsyncView state={cov}>
          {(d) => (
            <>
              {d.domains_without_sources?.length > 0 && <Alert kind="warn" title={`${d.domains_without_sources.length} topic(s) have nothing to answer from`}>{d.domains_without_sources.map((x: string) => titleCase(x.replace(/_/g, " "))).join(", ")}</Alert>}
              <Table compact rows={(d.domains || []).filter((x: any) => x.questions > 0 || x.health !== "no_sources")} empty="No topic has been asked about yet." cols={[{ key: "d", head: "Topic", render: (r: any) => titleCase(String(r.domain).replace(/_/g, " ")) }, { key: "q", head: "Questions", num: true, render: (r: any) => fmtNum(r.questions, 0) }, { key: "a", head: "Answered", num: true, render: (r: any) => (r.answer_rate == null ? "—" : `${fmtNum(r.answer_rate * (r.answer_rate <= 1 ? 100 : 1), 0)}%`) }, { key: "h", head: "Health", render: (r: any) => <StatusBadge status={r.health} /> }]} />
            </>
          )}
        </AsyncView>
      </Card>
      <AsyncView state={fresh}>
        {(d) => {
          const n = (d.records?.expired?.length || 0) + (d.records?.expiring?.length || 0) + (d.document_issues?.length || 0);
          return n ? <Alert kind="warn" title="Some sources are out of date">{fmtNum(d.records?.expired?.length, 0)} expired, {fmtNum(d.records?.expiring?.length, 0)} expiring soon, {fmtNum(d.document_issues?.length, 0)} document(s) with problems. Review them before people rely on the answers.</Alert> : <Alert kind="ok">Every source the assistant used recently is up to date.</Alert>;
        }}
      </AsyncView>
    </div>
  );
}

/* ═════════════ Announcements inbox ═════════════ */
function Inbox() {
  const list = useAsync(() => api.get("/ins/announcements", { limit: 50 }), []);
  const [open, setOpen] = useState<any | null>(null);
  const one = useAsync(() => api.get(`/ins/announcements/${open.id}`), [open?.id], !!open);
  const toast = useToast();
  const mark = useAction(
    async (id: string, acknowledge: boolean) => {
      await api.post(`/ins/announcements/${id}/read`, { acknowledge });
      if (acknowledge) toast.ok("Thank you. Recorded.");
      list.reload();
      one.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Announcements" sub="Notices from the college for you">
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={d.announcements}
            rowKey={(r: any) => r.id}
            onRow={(r: any) => { setOpen(r); if (!r.read) mark.run(r.id, false); }}
            empty="No announcements"
            cols={[
              { key: "t", head: "Notice", render: (r: any) => <div>{!r.read && <Badge kind="warn" dot>New</Badge>} <b>{r.title}</b><div className="muted small clamp-2">{r.preview}</div></div> },
              { key: "w", head: "Posted", render: (r: any) => fmtRel(r.publish_at || r.created_at) },
            ]}
          />
        )}
      </AsyncView>
      {open && (
        <Drawer title={open.title} onClose={() => setOpen(null)}>
          <AsyncView state={one}>
            {(a) => (
              <div className="col gap">
                <div className="soft" style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>
                {a.acknowledged ? <Badge kind="ok" dot>You confirmed you have read this</Badge> : <div><Button size="sm" variant="primary" onClick={() => mark.run(a.id, true)}>I have read this</Button></div>}
              </div>
            )}
          </AsyncView>
        </Drawer>
      )}
    </Card>
  );
}

/* ═════════════ Trainer ═════════════ */
function Trainer() {
  const t = useAsync(() => api.get("/ins/trainer/term-tasks"), []);
  return (
    <Card title="Your tasks this term" sub="Deadlines and duties for trainers from the academic calendar">
      <AsyncView state={t}>
        {(d) => <Table compact rows={d.tasks} empty="Nothing due." cols={[{ key: "t", head: "Task", render: (r: any) => <b>{r.title || r.task}</b> }, { key: "d", head: "Due", render: (r: any) => (r.due ? fmtDateTime(r.due) : r.due_date || "—") }, { key: "s", head: "", render: (r: any) => (r.overdue ? <Badge kind="bad" dot>Overdue</Badge> : null) }]} />}
      </AsyncView>
    </Card>
  );
}

export default function Desk() {
  useTitle("Help desk");
  const { can } = useSession();
  const [tab, setTab] = useState("mine");
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const staff = can("ins.desk");
  return (
    <div className="page">
      <PageHead eyebrow="Offices" title="Help desk" lead="Ask the registrar, library, ICT or student support for help, and follow what happens to your request." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "mine", label: "My requests" },
          { id: "notices", label: "Announcements" },
          { id: "queue", label: "Desk queue", hidden: !staff },
          { id: "insights", label: "Insights", hidden: !can("ins.analytics") },
          { id: "trainer", label: "Trainer tasks", hidden: !can("ins.trainer") },
        ]}
      />
      <div className="mt">
        {tab === "mine" && <Mine open={setOpen} />}
        {tab === "notices" && <Inbox />}
        {tab === "queue" && <Queue open={setOpen} refreshKey={tick} />}
        {tab === "insights" && <Insights />}
        {tab === "trainer" && <Trainer />}
      </div>
      {open && <RequestDrawer id={open} staff={staff && tab === "queue"} onClose={() => setOpen(null)} onChange={() => setTick(tick + 1)} />}
    </div>
  );
}
