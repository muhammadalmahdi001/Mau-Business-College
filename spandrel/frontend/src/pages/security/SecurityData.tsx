import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, titleCase } from "../../lib/format";
import { CLASSIFICATIONS } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Modal,
  NumberInput,
  Progress,
  Select,
  StatusBadge,
  Switch,
  Table,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";

/* ═════════════ Retention, holds, erasure ═════════════ */
function Holds() {
  const holds = useAsync(() => api.get("/sec/holds"), []);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", reason: "", users: [] as string[], tables: [] as string[] });
  const toast = useToast();
  const confirm = useConfirm();
  const create = useAction(
    async () => {
      await api.post("/sec/holds", { name: f.name.trim(), reason: f.reason.trim(), user_ids: f.users, tables: f.tables });
      toast.ok("Legal hold placed. Matching data is now protected from deletion.");
      setAdding(false);
      setF({ name: "", reason: "", users: [], tables: [] });
      holds.reload();
    },
    { onError: toast.fail },
  );
  const release = useAction(
    async (h: any) => {
      const ok = await confirm({ title: `Release “${h.name}”`, body: "Data covered only by this hold becomes eligible for deletion again at the next retention run.", confirm: "Release hold", danger: true });
      if (!ok) return;
      await api.del(`/sec/holds/${h.id}`);
      holds.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="Legal holds"
      sub="While a hold is in place, the named people's data and tables are skipped by every deletion"
      actions={<Button size="sm" onClick={() => setAdding(true)}>Place a hold</Button>}
    >
      <AsyncView state={holds}>
        {(d) => (
          <Table
            compact
            rows={d.holds}
            rowKey={(r: any) => r.id}
            empty="No legal holds"
            cols={[
              { key: "n", head: "Hold", render: (r: any) => <div><b>{r.name}</b><div className="muted small">{r.reason}</div></div> },
              { key: "u", head: "People", render: (r: any) => (r.user_ids?.length ? `${r.user_ids.length} person(s)` : <span className="muted">—</span>) },
              { key: "t", head: "Tables", render: (r: any) => <span className="small">{(r.tables || []).join(", ") || "—"}</span> },
              { key: "c", head: "Placed", render: (r: any) => fmtRel(r.created_at) },
              { key: "x", head: "", render: (r: any) => <Button size="xs" variant="ghost" onClick={() => release.run(r)}>Release</Button> },
            ]}
          />
        )}
      </AsyncView>
      {adding && (
        <Modal
          title="Place a legal hold"
          sub="Name the people (by user id) and/or the tables that must not be deleted."
          onClose={() => setAdding(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              <Button variant="primary" loading={create.busy} disabled={!f.name.trim() || f.reason.trim().length < 10 || (!f.users.length && !f.tables.length)} onClick={() => create.run()}>Place hold</Button>
            </>
          }
        >
          <div className="col gap">
            <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <TextArea label="Reason" hint="At least 10 characters. Kept in the audit trail." value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <TagInput label="User ids" value={f.users} onChange={(v) => setF({ ...f, users: v })} placeholder="Press Enter after each id" />
            <TagInput label="Tables" value={f.tables} onChange={(v) => setF({ ...f, tables: v })} placeholder="For example chat_messages" />
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Erasure() {
  const q = useAsync(() => api.get("/sec/deletions"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const { me } = useSession();
  const decide = useAction(
    async (r: any, approve: boolean) => {
      const note = await confirm({
        title: approve ? "Approve this erasure" : "Decline this erasure",
        body: approve ? "Approving does not delete anything yet. A second step carries it out and issues a certificate." : "The person is told it was declined, with your reason.",
        input: { label: "Note", required: !approve },
        confirm: approve ? "Approve" : "Decline",
        danger: !approve,
      });
      if (note === false) return;
      await api.post(`/sec/deletions/${r.id}/decision`, { approve, note: typeof note === "string" ? note : "" });
      toast.ok(approve ? "Approved" : "Declined");
      q.reload();
    },
    { onError: toast.fail },
  );
  const execute = useAction(
    async (r: any) => {
      const typed = await confirm({
        title: "Erase this person's data",
        body: `This permanently deletes or anonymises ${fmtNum(r.plan?.will_delete, 0)} record(s) and anonymises ${fmtNum(r.plan?.will_anonymise, 0)}. It cannot be undone. Type ${r.plan?.confirmation_phrase || "ERASE MY DATA"} to confirm.`,
        input: { label: "Confirmation phrase", required: true },
        confirm: "Erase now",
        danger: true,
      });
      if (typed === false) return;
      if (String(typed).trim() !== (r.plan?.confirmation_phrase || "ERASE MY DATA")) return toast.fail("The phrase did not match, so nothing was erased.");
      await api.post(`/sec/deletions/${r.id}/execute`);
      toast.ok("Erasure carried out. A certificate was issued.");
      q.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Erasure requests" sub="Requests from students and staff to have their data deleted. A second person must approve.">
      <AsyncView state={q}>
        {(d) => (
          <Table
            compact
            rows={d.requests}
            rowKey={(r: any) => r.id}
            empty="No erasure requests"
            cols={[
              { key: "s", head: "Person", render: (r: any) => <span className="small">{r.subject_user_id}</span> },
              { key: "r", head: "Reason", render: (r: any) => r.reason || <span className="muted">—</span> },
              { key: "p", head: "What would happen", render: (r: any) => <span className="small">{r.plan?.legal_hold ? <Badge kind="bad" dot>Under legal hold</Badge> : `${fmtNum(r.plan?.will_delete, 0)} deleted, ${fmtNum(r.plan?.will_anonymise, 0)} anonymised, ${fmtNum(r.plan?.will_keep, 0)} kept`}</span> },
              { key: "d", head: "Due", render: (r: any) => (r.overdue ? <Badge kind="bad" dot>Overdue</Badge> : fmtDateTime(r.due_at)) },
              { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
              {
                key: "a",
                head: "",
                render: (r: any) =>
                  r.status === "requested" ? (
                    <div className="row gap-sm">
                      <Button size="xs" variant="primary" disabled={r.requested_by === me?.user_id} title={r.requested_by === me?.user_id ? "Someone else must decide your own request" : undefined} onClick={() => decide.run(r, true)}>Approve</Button>
                      <Button size="xs" variant="ghost" onClick={() => decide.run(r, false)}>Decline</Button>
                    </div>
                  ) : r.status === "approved" ? (
                    <Button size="xs" variant="danger" onClick={() => execute.run(r)}>Carry out</Button>
                  ) : null,
              },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

export function Retention() {
  const pol = useAsync(() => api.get("/sec/retention/policies"), []);
  const plan = useAsync(() => api.get("/sec/retention/plan"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const reload = () => {
    pol.reload();
    plan.reload();
  };
  const seed = useAction(
    async () => {
      const r = await api.post("/sec/retention/seed");
      toast.ok(r.created_disabled?.length ? `${r.created_disabled.length} starter rules added, all switched off until you review them` : "Starter rules were already there");
      reload();
    },
    { onError: toast.fail },
  );
  const toggle = useAction(
    async (p: any, enabled: boolean) => {
      if (enabled) {
        const wouldAffect = (plan.data?.policies || []).find((x: any) => x.policy === p.name)?.would_affect ?? 0;
        const ok = await confirm({ title: `Switch on “${p.name}”`, body: `Once on, this rule removes or anonymises records older than ${p.days} days in ${p.table_name}. Right now that would affect ${fmtNum(wouldAffect, 0)} row(s).`, confirm: "Switch on" });
        if (!ok) return;
      }
      await api.post(`/sec/retention/policies/${p.name}/enabled`, { enabled });
      reload();
    },
    { onError: toast.fail },
  );
  const run = useAction(
    async (p: any) => {
      const would = (plan.data?.policies || []).find((x: any) => x.policy === p.name)?.would_affect ?? 0;
      const typed = await confirm({ title: `Run “${p.name}” now`, body: `${fmtNum(would, 0)} row(s) will be ${p.action === "delete" ? "permanently deleted" : "anonymised"}. Legal holds are respected. Type the rule name to confirm.`, input: { label: "Rule name", required: true }, confirm: "Run now", danger: true });
      if (typed === false) return;
      if (String(typed).trim() !== p.name) return toast.fail("The name did not match, so nothing was run.");
      const r = await api.post("/sec/retention/run", { policy: p.name });
      toast.ok(`Done: ${fmtNum(r.results?.[0]?.affected ?? 0, 0)} row(s) affected`);
      reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Retention rules"
        sub="How long each kind of record is kept. Rules start switched off so nothing is removed until you decide."
        actions={<Button size="sm" loading={seed.busy} onClick={() => seed.run()}>Add the standard rules</Button>}
      >
        <AsyncView state={pol}>
          {(d) => (
            <Table
              compact
              rows={d.policies}
              rowKey={(r: any) => r.id}
              empty="No rules yet. Add the standard set to begin."
              cols={[
                { key: "n", head: "Rule", render: (r: any) => <div><b>{r.name}</b><div className="muted small">{r.table_name}</div></div> },
                { key: "d", head: "Keep for", num: true, render: (r: any) => `${r.days} days` },
                { key: "a", head: "Then", render: (r: any) => (r.action === "delete" ? "Delete" : "Anonymise") },
                { key: "w", head: "Would affect now", num: true, render: (r: any) => fmtNum((plan.data?.policies || []).find((x: any) => x.policy === r.name)?.would_affect, 0) },
                { key: "l", head: "Last run", render: (r: any) => (r.last_run_at ? `${fmtRel(r.last_run_at)} · ${fmtNum(r.last_affected, 0)} rows` : <span className="muted">Never</span>) },
                { key: "e", head: "On", render: (r: any) => <Switch checked={!!r.enabled} onChange={(v) => toggle.run(r, v)} /> },
                { key: "x", head: "", render: (r: any) => can("sec.admin") && r.enabled ? <Button size="xs" variant="ghost" onClick={() => run.run(r)}>Run now</Button> : null },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Holds />
      <Erasure />
    </div>
  );
}

/* ═════════════ Consent ═════════════ */
export function Consent() {
  const purposes = useAsync(() => api.get("/sec/consent/purposes"), []);
  const cover = useAsync(() => api.get("/sec/consent/coverage"), []);
  const { can } = useSession();
  const toast = useToast();
  const [edit, setEdit] = useState<any | null>(null);
  const save = useAction(
    async () => {
      await api.put(`/sec/consent/purposes/${edit.key}`, { title: edit.title, description: edit.description, required: !!edit.required, lawful_basis: edit.lawful_basis });
      toast.ok("Saved. If the wording changed, people will be asked again.");
      setEdit(null);
      purposes.reload();
      cover.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="How many people have agreed" sub="Share of active accounts that have granted each purpose">
        <AsyncView state={cover}>
          {(d) => (
            <div className="col gap">
              {d.purposes.map((p: any) => (
                <div key={p.purpose}>
                  <div className="row between small"><span>{titleCase(p.purpose.replace(/_/g, " "))}</span><span className="muted">{fmtNum(p.granted, 0)} of {fmtNum(p.of_active_users, 0)} · {titleCase(String(p.basis).replace(/_/g, " "))}</span></div>
                  <Progress value={p.percent} kind={p.percent < 50 ? "warn" : "ok"} />
                </div>
              ))}
            </div>
          )}
        </AsyncView>
      </Card>
      <Card
        title="Purposes people are asked about"
        actions={can("sec.officer") && <Button size="sm" onClick={() => setEdit({ key: "", title: "", description: "", required: false, lawful_basis: "consent", isNew: true })}>Add a purpose</Button>}
      >
        <AsyncView state={purposes}>
          {(d) => (
            <Table
              compact
              rows={d.purposes}
              rowKey={(r: any) => r.key}
              cols={[
                { key: "t", head: "Purpose", render: (r: any) => <div><b>{r.title}</b><div className="muted small">{r.description}</div></div> },
                { key: "b", head: "Lawful basis", render: (r: any) => titleCase(r.lawful_basis.replace(/_/g, " ")) },
                { key: "r", head: "Needed to use Spandrel", render: (r: any) => (r.required ? <Badge kind="warn">Required</Badge> : <Badge>Optional</Badge>) },
                { key: "v", head: "Version", num: true, render: (r: any) => r.version },
                { key: "e", head: "", render: (r: any) => <Button size="xs" variant="ghost" onClick={() => setEdit(r)}>Edit</Button> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {edit && (
        <Modal
          title={edit.isNew ? "Add a purpose" : "Edit purpose"}
          onClose={() => setEdit(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
              <Button variant="primary" loading={save.busy} disabled={!edit.key.trim() || !edit.title.trim() || !edit.description.trim()} onClick={() => save.run()}>Save</Button>
            </>
          }
        >
          <div className="col gap">
            {edit.isNew && <TextInput label="Key" hint="Lower case with underscores, for example research_use" value={edit.key} onChange={(e) => setEdit({ ...edit, key: e.target.value.trim() })} />}
            <TextInput label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <TextArea label="What the person is agreeing to" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            <Select label="Lawful basis" value={edit.lawful_basis} onChange={(v) => setEdit({ ...edit, lawful_basis: v })} options={["consent", "contract", "legal_obligation", "vital_interest", "public_task", "legitimate_interest"]} />
            <Check checked={!!edit.required} onChange={(v) => setEdit({ ...edit, required: v })}>Required to use Spandrel</Check>
            {!edit.isNew && <Alert kind="warn">Changing the wording starts a new version, and people who agreed before will be asked again.</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Policies ═════════════ */
function PolicyRow({ p, onChange }: { p: any; onChange: () => void }) {
  const acc = useAsync(() => api.get(`/sec/policies/${p.key}/acceptance`), [p.key, p.current_version], !!p.current_version);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [draft, setDraft] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const full = useAsync(() => api.get(`/sec/policies/${p.key}`), [p.key, p.current_version], open);
  const drafts = (p.versions || []).filter((v: any) => v.status === "draft");
  const publish = useAction(
    async (version: number) => {
      const ok = await confirm({ title: `Publish version ${version}`, body: "A policy must be published by someone other than its author. Everyone in the audience will be asked to accept it.", confirm: "Publish" });
      if (!ok) return;
      await api.post(`/sec/policies/${p.key}/publish`, { version });
      toast.ok("Published");
      onChange();
    },
    { onError: toast.fail },
  );
  const addVersion = useAction(
    async () => {
      await api.post(`/sec/policies/${p.key}/versions`, { body });
      toast.ok("Draft saved. Someone else needs to publish it.");
      setDraft(false);
      setBody("");
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title={<span>{p.title} <span className="muted small">{p.key}</span></span>}
      sub={p.current_version ? `Version ${p.current_version} in force since ${fmtDateTime(p.published_at)}` : "Not published yet"}
      actions={
        <div className="row gap-sm">
          {p.enforce && <Badge kind="warn">Must accept to continue</Badge>}
          <Button size="xs" onClick={() => setOpen(!open)}>{open ? "Hide text" : "Read"}</Button>
          <Button size="xs" onClick={() => setDraft(true)}>New version</Button>
        </div>
      }
    >
      {p.current_version && (
        <AsyncView state={acc}>
          {(a) => (
            <div>
              <div className="row between small"><span>{fmtNum(a.accepted, 0)} of {fmtNum(a.audience_size, 0)} have accepted</span><span className="muted">{fmtNum(a.percent, 1)}%</span></div>
              <Progress value={a.percent} kind={a.percent < 80 ? "warn" : "ok"} />
              <div className="muted small mt-sm">{Object.entries(a.by_role || {}).map(([r, v]: any) => `${titleCase(r)} ${v.accepted}/${v.of}`).join(" · ")}</div>
            </div>
          )}
        </AsyncView>
      )}
      {drafts.map((v: any) => (
        <div key={v.version} className="row between mt-sm">
          <span className="small">Draft version {v.version} is waiting to be published</span>
          <Button size="xs" variant="primary" loading={publish.busy} onClick={() => publish.run(v.version)}>Publish</Button>
        </div>
      ))}
      {open && <AsyncView state={full}>{(f) => <pre className="small mt" style={{ whiteSpace: "pre-wrap" }}>{f.body || "No published text yet."}</pre>}</AsyncView>}
      {draft && (
        <Modal
          title={`New version of ${p.title}`}
          size="wide"
          onClose={() => setDraft(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDraft(false)}>Cancel</Button>
              <Button variant="primary" loading={addVersion.busy} disabled={body.trim().length < 40} onClick={() => addVersion.run()}>Save draft</Button>
            </>
          }
        >
          <TextArea tall label="Full text" hint="At least 40 characters" value={body} onChange={(e) => setBody(e.target.value)} />
        </Modal>
      )}
    </Card>
  );
}

export function Policies() {
  const list = useAsync(() => api.get("/sec/policies"), []);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ key: "", title: "", body: "", audience: [] as string[], enforce: false });
  const toast = useToast();
  const create = useAction(
    async () => {
      await api.post("/sec/policies", f);
      toast.ok("Draft created. Another officer needs to publish it.");
      setAdding(false);
      setF({ key: "", title: "", body: "", audience: [], enforce: false });
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <div className="row between">
        <div className="muted">Policies people must read and accept, such as acceptable use of the AI assistant.</div>
        <Button size="sm" variant="primary" onClick={() => setAdding(true)}>Write a policy</Button>
      </div>
      <AsyncView state={list}>
        {(d) => (d.policies.length ? <div className="col gap">{d.policies.map((p: any) => <PolicyRow key={p.key} p={p} onChange={list.reload} />)}</div> : <Alert kind="info">No policies yet.</Alert>)}
      </AsyncView>
      {adding && (
        <Modal
          title="Write a policy"
          size="wide"
          onClose={() => setAdding(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              <Button variant="primary" loading={create.busy} disabled={!f.key.trim() || !f.title.trim() || f.body.trim().length < 40} onClick={() => create.run()}>Save as draft</Button>
            </>
          }
        >
          <div className="col gap">
            <div className="grid g2">
              <TextInput label="Key" hint="Short, no spaces. For example acceptable_use" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.trim() })} />
              <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            </div>
            <TextArea tall label="Full text" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
            <TagInput label="Who must accept (roles)" hint="Leave empty for everyone" value={f.audience} onChange={(v) => setF({ ...f, audience: v })} placeholder="student, trainer, staff…" />
            <Check checked={f.enforce} onChange={(v) => setF({ ...f, enforce: v })}>People cannot continue until they accept</Check>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Providers ═════════════ */
export function Providers() {
  const list = useAsync(() => api.get("/sec/providers"), []);
  const { can } = useSession();
  const toast = useToast();
  const [edit, setEdit] = useState<any | null>(null);
  const save = useAction(
    async () => {
      const e = edit;
      await api.put(`/sec/providers/${e.name}`, {
        region: e.region,
        retains_data: !!e.retains_data,
        retention_days: e.retains_data ? e.retention_days : undefined,
        trains_on_data: !!e.trains_on_data,
        dpa_signed: !!e.dpa_signed,
        subprocessors: e.subprocessors || [],
        max_classification: e.max_classification,
        approved: !!e.approved,
        notes: e.notes || "",
      });
      toast.ok("Saved");
      setEdit(null);
      list.reload();
    },
    { onError: toast.fail },
  );
  const blank = { isNew: true, name: "", region: "", retains_data: false, trains_on_data: false, dpa_signed: false, subprocessors: [], max_classification: "public", approved: false, notes: "" };
  return (
    <div className="col gap-lg">
      <Alert kind="info" title="Why this matters">
        Each AI provider sees the text we send it. Record where it processes data, whether it keeps or trains on it, and the most sensitive class of data it is approved for. Spandrel refuses to send anything more sensitive.
      </Alert>
      <Card
        title="AI providers"
        actions={can("sec.admin") && <Button size="sm" onClick={() => setEdit(blank)}>Record a provider</Button>}
      >
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.providers}
              rowKey={(r: any) => r.id}
              empty="No providers recorded. Models cannot be approved for confidential data until they are."
              cols={[
                { key: "n", head: "Provider", render: (r: any) => <b>{r.name}</b> },
                { key: "r", head: "Where", render: (r: any) => r.region },
                { key: "k", head: "Keeps data", render: (r: any) => (r.retains_data ? `${r.retention_days ?? "?"} days` : "No") },
                { key: "t", head: "Trains on it", render: (r: any) => (r.trains_on_data ? <Badge kind="bad" dot>Yes</Badge> : "No") },
                { key: "d", head: "Agreement signed", render: (r: any) => (r.dpa_signed ? "Yes" : <span className="muted">No</span>) },
                { key: "c", head: "Up to", render: (r: any) => <Badge>{titleCase(r.max_classification)}</Badge> },
                { key: "a", head: "Approved", render: (r: any) => (r.approved ? <Badge kind="ok" dot>Approved</Badge> : <Badge kind="warn" dot>Not approved</Badge>) },
                { key: "e", head: "", render: (r: any) => can("sec.admin") ? <Button size="xs" variant="ghost" onClick={() => setEdit(r)}>Edit</Button> : null },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {edit && (
        <Modal
          title={edit.isNew ? "Record a provider" : `Edit ${edit.name}`}
          onClose={() => setEdit(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
              <Button variant="primary" loading={save.busy} disabled={!edit.name.trim() || !edit.region.trim()} onClick={() => save.run()}>Save</Button>
            </>
          }
        >
          <div className="col gap">
            <div className="grid g2">
              <TextInput label="Name" hint="Same name as in AI models" disabled={!edit.isNew} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value.trim() })} />
              <TextInput label="Where it processes data" hint="Country, or “local”" value={edit.region} onChange={(e) => setEdit({ ...edit, region: e.target.value })} />
            </div>
            <Check checked={!!edit.retains_data} onChange={(v) => setEdit({ ...edit, retains_data: v })}>The provider keeps what we send</Check>
            {edit.retains_data && <NumberInput label="Days kept" min={0} max={3650} value={edit.retention_days} onChange={(v) => setEdit({ ...edit, retention_days: v })} />}
            <Check checked={!!edit.trains_on_data} onChange={(v) => setEdit({ ...edit, trains_on_data: v })}>The provider trains its models on what we send</Check>
            <Check checked={!!edit.dpa_signed} onChange={(v) => setEdit({ ...edit, dpa_signed: v })}>A data processing agreement is signed</Check>
            <TagInput label="Subprocessors" value={edit.subprocessors || []} onChange={(v) => setEdit({ ...edit, subprocessors: v })} />
            <Select label="Most sensitive data it may receive" value={edit.max_classification} onChange={(v) => setEdit({ ...edit, max_classification: v })} options={[...CLASSIFICATIONS]} />
            <Switch checked={!!edit.approved} onChange={(v) => setEdit({ ...edit, approved: v })} label="Approved for use" />
            <TextArea label="Notes" value={edit.notes || ""} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
          </div>
        </Modal>
      )}
    </div>
  );
}

