import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtNum, fmtRel, pretty, titleCase } from "../../lib/format";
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

/* ═════════════ Records ═════════════ */
function RecordEditor({ kinds, initial, onClose, onDone }: { kinds: any[]; initial?: any; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState(initial?.kind || kinds[0]?.kind);
  const meta = kinds.find((k) => k.kind === kind);
  const [key, setKey] = useState(initial?.key || "");
  const [title, setTitle] = useState(initial?.title || "");
  const [json, setJson] = useState(initial?.data ? pretty(initial.data) : pretty(meta?.example || {}));
  const [note, setNote] = useState("");
  const [submit, setSubmit] = useState(true);
  const toast = useToast();
  let parsed: any = null;
  let bad = "";
  try {
    parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) bad = "The content must be an object, like the example.";
  } catch (e: any) {
    bad = "The content is not valid yet: " + String(e.message);
  }
  const save = useAction(
    async () => {
      await api.put(`/ins/records/${kind}/${key}`, { data: parsed, title: title || undefined, note, submit });
      toast.ok(submit ? "Sent for approval. Another person must approve it before it is used." : "Draft saved");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={initial ? `New version of ${initial.key}` : "Add a record"}
      sub={meta?.description}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.busy} disabled={!!bad || !/^[a-z0-9][a-z0-9._-]{1,80}$/.test(key)} onClick={() => save.run()}>
            {submit ? "Save and send for approval" : "Save draft"}
          </Button>
        </>
      }
    >
      <div className="col gap">
        <div className="grid g2">
          <Select label="Kind of record" disabled={!!initial} value={kind} onChange={(v) => { setKind(v); if (!initial) setJson(pretty(kinds.find((k) => k.kind === v)?.example || {})); }} options={kinds.map((k) => ({ value: k.kind, label: k.label }))} />
          <TextInput label="Key" disabled={!!initial} hint="Lower case letters, numbers, dots, dashes" value={key} onChange={(e) => setKey(e.target.value.trim().toLowerCase())} />
        </div>
        <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea tall label="Content" hint="Starts from an example for this kind. Replace the values." value={json} onChange={(e) => setJson(e.target.value)} />
        {bad && <Alert kind="warn">{bad}</Alert>}
        <TextInput label="What changed" value={note} onChange={(e) => setNote(e.target.value)} />
        <Check checked={submit} onChange={setSubmit}>Send for approval now</Check>
      </div>
    </Modal>
  );
}

function Versions({ rec, canManage, onClose, onChange }: { rec: any; canManage: boolean; onClose: () => void; onChange: () => void }) {
  const v = useAsync(() => api.get(`/ins/records/${rec.kind}/${rec.key}/versions`), [rec.key]);
  const toast = useToast();
  const confirm = useConfirm();
  const rollback = useAction(
    async (n: number) => {
      const note = await confirm({ title: `Go back to version ${n}`, body: "This creates a new version with the old content. It still needs approval.", input: { label: "Why", required: true }, confirm: "Go back" });
      if (note === false) return;
      await api.post(`/ins/records/${rec.kind}/${rec.key}/rollback`, { to_version: n, note: String(note) });
      toast.ok("Sent for approval");
      v.reload();
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Drawer title={rec.title || rec.key} onClose={onClose}>
      <AsyncView state={v}>
        {(d) => (
          <Table
            compact
            rows={d.versions}
            rowKey={(r: any) => r.version}
            cols={[
              { key: "v", head: "Version", num: true, render: (r: any) => <b>v{r.version}</b> },
              { key: "s", head: "Status", render: (r: any) => (r.live ? <Badge kind="ok" dot>In use</Badge> : <StatusBadge status={r.status} />) },
              { key: "n", head: "Note", render: (r: any) => <span className="small">{r.decision_note || r.note || "—"}</span> },
              { key: "w", head: "When", render: (r: any) => fmtRel(r.created_at) },
              { key: "a", head: "", render: (r: any) => (canManage && !r.live && r.status === "approved" ? <Button size="xs" onClick={() => rollback.run(r.version)}>Go back to this</Button> : null) },
            ]}
          />
        )}
      </AsyncView>
    </Drawer>
  );
}

function Records() {
  const kinds = useAsync(() => api.get("/ins/record-kinds"), []);
  const stats = useAsync(() => api.get("/ins/records/stats"), []);
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const list = useAsync(() => api.get("/ins/records", { kind, status, q, limit: 100 }), [kind, status, q]);
  const [editing, setEditing] = useState<any | null | false>(false);
  const [versions, setVersions] = useState<any | null>(null);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const reload = () => {
    list.reload();
    stats.reload();
  };
  const edit = useAction(
    async (r: any) => {
      const live = await api.get(`/ins/records/${r.kind}/${r.key}`);
      setEditing({ ...r, data: live.data });
    },
    { onError: toast.fail },
  );
  const retire = useAction(
    async (r: any) => {
      const reason = await confirm({ title: `Retire ${r.title || r.key}`, body: "It stops being used in answers straight away.", input: { label: "Reason", required: true }, confirm: "Retire", danger: true });
      if (reason === false) return;
      await api.post(`/ins/records/${r.kind}/${r.key}/retire`, { reason: String(reason) });
      reload();
    },
    { onError: toast.fail },
  );
  const submit = useAction(
    async (r: any) => {
      await api.post(`/ins/records/${r.kind}/${r.key}/submit`);
      toast.ok("Sent for approval");
      reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) =>
          s.kinds_without_live_records?.length ? (
            <Alert kind="info" title={`${s.kinds_without_live_records.length} kinds of record have nothing in use yet`}>
              The assistant answers from approved records, so these give weaker answers: {s.kinds_without_live_records.slice(0, 8).map((k: string) => titleCase(k.replace(/_/g, " "))).join(", ")}{s.kinds_without_live_records.length > 8 ? "…" : ""}.
            </Alert>
          ) : null
        }
      </AsyncView>
      <Card
        title="Official records"
        sub="Programmes, fees, rules, calendar and other facts the assistant answers from. Changes need a second person's approval."
        actions={
          <div className="row gap-sm wrap">
            <div style={{ width: 160 }}><TextInput placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <Select size="sm" value={kind} onChange={setKind} options={[{ value: "", label: "Every kind" }, ...(kinds.data?.kinds || []).map((k: any) => ({ value: k.kind, label: k.label }))]} />
            <Select size="sm" value={status} onChange={setStatus} options={[{ value: "", label: "Any status" }, ...["approved", "pending", "draft", "rejected", "retired"].map((s) => ({ value: s, label: titleCase(s) }))]} />
            {can("ins.manage") && kinds.data && <Button size="sm" variant="primary" onClick={() => setEditing(null)}>Add a record</Button>}
          </div>
        }
      >
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.records}
              rowKey={(r: any) => r.id}
              empty="No records match"
              cols={[
                { key: "t", head: "Record", render: (r: any) => <div><b>{r.title || r.key}</b><div className="muted small">{titleCase(r.kind.replace(/_/g, " "))} · {r.key}</div></div> },
                { key: "s", head: "Summary", render: (r: any) => <span className="small clamp-2">{r.summary}</span> },
                { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "v", head: "Version", num: true, render: (r: any) => `v${r.latest_version}` },
                { key: "u", head: "Updated", render: (r: any) => fmtRel(r.updated_at) },
                {
                  key: "a",
                  head: "",
                  render: (r: any) => (
                    <div className="row gap-sm">
                      <Button size="xs" onClick={() => setVersions(r)}>History</Button>
                      {can("ins.manage") && r.status === "approved" && <Button size="xs" onClick={() => edit.run(r)}>New version</Button>}
                      {can("ins.manage") && r.status === "draft" && <Button size="xs" variant="primary" onClick={() => submit.run(r)}>Send for approval</Button>}
                      {can("ins.approve") && r.status === "approved" && <Button size="xs" variant="ghost" onClick={() => retire.run(r)}>Retire</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {editing !== false && kinds.data && <RecordEditor kinds={kinds.data.kinds} initial={editing || undefined} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}
      {versions && <Versions rec={versions} canManage={can("ins.manage")} onClose={() => setVersions(null)} onChange={reload} />}
    </div>
  );
}

/* ═════════════ Approvals ═════════════ */
function Approvals({ onChange }: { onChange: () => void }) {
  const p = useAsync(() => api.get("/ins/records/pending"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const decide = useAction(
    async (r: any, approve: boolean) => {
      const note = await confirm({
        title: approve ? `Approve ${r.title || r.rkey}` : `Send back ${r.title || r.rkey}`,
        body: approve ? "It will be used in answers straight away." : "The author sees your reason and can revise it.",
        input: { label: approve ? "Note (optional)" : "What needs to change", required: !approve },
        confirm: approve ? "Approve" : "Send back",
        danger: !approve,
      });
      if (note === false) return;
      await api.post(`/ins/records/${r.kind}/${r.rkey}/${approve ? "approve" : "reject"}`, approve ? { note: String(note || ""), version: r.version } : { note: String(note) });
      toast.ok(approve ? "Approved" : "Sent back");
      p.reload();
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Waiting for your decision" sub="You cannot approve something you wrote yourself">
      <AsyncView state={p}>
        {(d) => (
          <Table
            compact
            rows={d.pending}
            rowKey={(r: any) => `${r.kind}/${r.rkey}/${r.version}`}
            empty="Nothing is waiting."
            cols={[
              { key: "t", head: "Record", render: (r: any) => <div><b>{r.title || r.rkey}</b><div className="muted small">{titleCase(r.kind.replace(/_/g, " "))} · v{r.version}</div></div> },
              { key: "w", head: "Sent", render: (r: any) => fmtRel(r.submitted_at) },
              { key: "a", head: "", render: (r: any) => (r.own ? <span className="muted small">Your own change</span> : <div className="row gap-sm"><Button size="xs" variant="primary" onClick={() => decide.run(r, true)}>Approve</Button><Button size="xs" variant="ghost" onClick={() => decide.run(r, false)}>Send back</Button></div>) },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ FAQ ═════════════ */
function NewFaq({ onClose, onDone, seed }: { onClose: () => void; onDone: () => void; seed?: any }) {
  const recs = useAsync(() => api.get("/ins/records", { limit: 200 }), []);
  const [f, setF] = useState({ domain: seed?.domain || "general", question: seed?.question || "", answer: seed?.proposed_answer || "", source: "" });
  const toast = useToast();
  const hasSeedSources = !!seed?.sources?.length;
  const save = useAction(
    async () => {
      const [kind, key] = f.source.split("::");
      await api.post("/ins/faq", { domain: f.domain, question: f.question.trim(), answer: f.answer.trim(), sources: f.source ? [{ type: "record", kind, key }] : seed.sources, publish: false });
      toast.ok("Draft saved. A registrar must publish it.");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal title="Write a frequently asked question" sub="Every FAQ points to an official record so it can be re-checked when that record changes." onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.busy} disabled={f.question.trim().length < 5 || f.answer.trim().length < 5 || (!f.source && !hasSeedSources)} onClick={() => save.run()}>Save draft</Button></>}>
      <div className="col gap">
        <TextInput label="Topic" value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} />
        <TextInput label="Question" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} />
        <TextArea label="Answer" value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} />
        <AsyncView state={recs}>
          {(d) => <Select label="Source record" value={f.source} onChange={(v) => setF({ ...f, source: v })} placeholder={hasSeedSources ? "Use the sources the assistant cited" : "Choose a record"} options={d.records.filter((r: any) => r.approved_version).map((r: any) => ({ value: `${r.kind}::${r.key}`, label: `${r.title || r.key} (${titleCase(r.kind.replace(/_/g, " "))})` }))} />}
        </AsyncView>
      </div>
    </Modal>
  );
}

function Faq() {
  const list = useAsync(() => api.get("/ins/faq", { limit: 100 }), []);
  const cand = useAsync(() => api.get("/ins/faq/candidates"), []);
  const metrics = useAsync(() => api.get("/ins/faq/metrics"), []);
  const { can } = useSession();
  const toast = useToast();
  const [adding, setAdding] = useState<any | null | false>(false);
  const reload = () => {
    list.reload();
    cand.reload();
    metrics.reload();
  };
  const act = useAction(
    async (f: any, kind: "publish" | "confirm" | "retire") => {
      await api.post(`/ins/faq/${f.id}/${kind}`);
      toast.ok("Done");
      reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={metrics}>
        {(m) => (
          <div className="grid g4">
            <Stat label="Published" value={fmtNum(m.published, 0)} />
            <Stat label="Waiting to publish" value={fmtNum(m.drafts, 0)} />
            <Stat label="Need a re-check" value={fmtNum(m.needs_review, 0)} kind={m.needs_review ? "warn" : "ok"} />
            <Stat label="Answered without staff" value={m.deflection_rate == null ? "—" : `${fmtNum(m.deflection_rate * (m.deflection_rate <= 1 ? 100 : 1), 0)}%`} />
          </div>
        )}
      </AsyncView>
      <AsyncView state={cand}>
        {(c) =>
          c.candidates.length ? (
            <Card title="Asked often, not yet an FAQ" sub="The assistant answered these repeatedly from approved sources">
              <Table compact rows={c.candidates} rowKey={(r: any) => r.from_question_id} cols={[{ key: "q", head: "Question", render: (r: any) => r.question }, { key: "n", head: "Times asked", num: true, render: (r: any) => fmtNum(r.count ?? r.times_asked, 0) }, { key: "a", head: "", render: (r: any) => (can("ins.manage") ? <Button size="xs" onClick={() => setAdding(r)}>Turn into an FAQ</Button> : null) }]} />
            </Card>
          ) : null
        }
      </AsyncView>
      <Card title="Frequently asked questions" actions={can("ins.manage") && <Button size="sm" variant="primary" onClick={() => setAdding(null)}>Write one</Button>}>
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.faqs}
              rowKey={(r: any) => r.id}
              empty="No FAQs yet"
              cols={[
                { key: "q", head: "Question", render: (r: any) => <div><b>{r.question}</b><div className="muted small clamp-2">{r.answer}</div>{r.needs_review && <Badge kind="warn" dot>{`Re-check: ${r.review_reason || "its source changed"}`}</Badge>}</div> },
                { key: "d", head: "Topic", render: (r: any) => titleCase(r.domain) },
                { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "h", head: "Helpful", num: true, render: (r: any) => `${r.helpful}/${r.helpful + r.unhelpful}` },
                {
                  key: "a",
                  head: "",
                  render: (r: any) => (
                    <div className="row gap-sm">
                      {r.status === "draft" && can("ins.approve") && <Button size="xs" variant="primary" onClick={() => act.run(r, "publish")}>Publish</Button>}
                      {r.needs_review && can("ins.manage") && <Button size="xs" onClick={() => act.run(r, "confirm")}>Still correct</Button>}
                      {r.status === "published" && can("ins.manage") && <Button size="xs" variant="ghost" onClick={() => act.run(r, "retire")}>Retire</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {adding !== false && <NewFaq seed={adding || undefined} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </div>
  );
}

/* ═════════════ Announcements composer ═════════════ */
function Compose() {
  const [f, setF] = useState({ title: "", body: "", roles: [] as string[] });
  const pend = useAsync(() => api.get("/ins/announcements/pending"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const create = useAction(
    async () => {
      await api.post("/ins/announcements", { title: f.title.trim(), body: f.body.trim(), audience: f.roles.length ? { roles: f.roles } : {} });
      toast.ok(can("ins.approve") ? "Draft saved. Another registrar must approve it." : "Draft saved. A registrar will approve it.");
      setF({ title: "", body: "", roles: [] });
      pend.reload();
    },
    { onError: toast.fail },
  );
  const decide = useAction(
    async (a: any, approve: boolean) => {
      if (approve) {
        await api.post(`/ins/announcements/${a.id}/approve`, { publish_now: true });
        toast.ok("Published");
      } else {
        const why = await confirm({ title: "Withdraw this notice", input: { label: "Reason", required: false }, confirm: "Withdraw", danger: true });
        if (why === false) return;
        await api.post(`/ins/announcements/${a.id}/withdraw`, { reason: String(why || "") });
      }
      pend.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Write an announcement" sub="Goes to the people you choose once someone else approves it.">
        <div className="col gap">
          <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <TextArea label="Message" hint="At least 20 characters" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          <div className="row gap wrap">
            {["student", "trainer", "staff", "registrar"].map((r) => (
              <Check key={r} checked={f.roles.includes(r)} onChange={(v) => setF({ ...f, roles: v ? [...f.roles, r] : f.roles.filter((x) => x !== r) })}>{titleCase(r)}s</Check>
            ))}
            <span className="muted small">None ticked means everyone.</span>
          </div>
          <div><Button variant="primary" disabled={f.title.trim().length < 3 || f.body.trim().length < 20} loading={create.busy} onClick={() => create.run()}>Save draft</Button></div>
        </div>
      </Card>
      <Card title="Waiting for approval">
        <AsyncView state={pend}>
          {(d) => (
            <Table
              compact
              rows={d.pending}
              rowKey={(r: any) => r.id}
              empty="Nothing is waiting"
              cols={[
                { key: "t", head: "Notice", render: (r: any) => <div><b>{r.title}</b><div className="muted small clamp-2">{r.preview}</div></div> },
                { key: "a", head: "For", render: (r: any) => <span className="small">{r.audience?.roles?.length ? r.audience.roles.map(titleCase).join(", ") : "Everyone"}</span> },
                { key: "w", head: "Written", render: (r: any) => fmtRel(r.created_at) },
                {
                  key: "x",
                  head: "",
                  render: (r: any) =>
                    !can("ins.approve") ? null : r.own ? (
                      <span className="muted small">Yours. Someone else must approve it.</span>
                    ) : (
                      <div className="row gap-sm"><Button size="xs" variant="primary" onClick={() => decide.run(r, true)}>Approve and publish</Button><Button size="xs" variant="ghost" onClick={() => decide.run(r, false)}>Withdraw</Button></div>
                    ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

export default function Office() {
  useTitle("Records and notices");
  const [tab, setTab] = useState("records");
  const { can } = useSession();
  const pend = useAsync(() => api.get("/ins/records/pending"), [], can("ins.approve"));
  const n = (pend.data?.pending || []).filter((r: any) => !r.own).length;
  return (
    <div className="page">
      <PageHead eyebrow="Offices" title="Records and notices" lead="Keep the facts the assistant answers from correct, publish common questions, and send announcements." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "records", label: "Official records" }, { id: "approvals", label: n ? `Approvals (${n})` : "Approvals", hidden: !can("ins.approve") }, { id: "faq", label: "FAQ" }, { id: "notices", label: "Announcements" }]} />
      <div className="mt">
        {tab === "records" && <Records />}
        {tab === "approvals" && <Approvals onChange={pend.reload} />}
        {tab === "faq" && <Faq />}
        {tab === "notices" && <Compose />}
      </div>
    </div>
  );
}
