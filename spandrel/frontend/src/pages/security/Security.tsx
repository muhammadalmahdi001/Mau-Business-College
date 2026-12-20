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
  Drawer,
  KV,
  Modal,
  NumberInput,
  PageHead,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
  Check,
  useConfirm,
} from "../../ui/kit";
import { Findings } from "../control/common";
import { Consent, Policies, Providers, Retention } from "./SecurityData";

const SEVERITIES = ["info", "low", "medium", "high", "critical"];
const CATEGORIES = [
  "data_breach",
  "prompt_injection",
  "model_misbehaviour",
  "unauthorised_access",
  "credential_exposure",
  "malicious_upload",
  "availability",
  "policy_violation",
  "provider_incident",
  "other",
];
const FLOW: Record<string, string[]> = {
  open: ["investigating", "contained", "resolved"],
  investigating: ["contained", "resolved"],
  contained: ["resolved", "investigating"],
  resolved: ["closed", "investigating"],
  closed: [],
};
const sevKind = (s?: string) => (s === "critical" || s === "high" ? "bad" : s === "medium" ? "warn" : "mute");
const label = (x: any): string =>
  typeof x === "string" ? x : x?.name || x?.key || x?.secret || x?.display_name || x?.rule || JSON.stringify(x);

export const SecSev = ({ value }: { value?: string }) =>
  value ? (
    <Badge kind={sevKind(value)} dot>
      {titleCase(value)}
    </Badge>
  ) : null;

/* ═════════════ Overview ═════════════ */
function Overview({ go }: { go: (t: string) => void }) {
  const st = useAsync(() => api.get("/sec/overview"), []);
  const toast = useToast();
  const scan = useAction(
    async () => {
      const r = await api.post("/sec/monitor/scan");
      toast.ok(r.alerts_raised ? `${r.alerts_raised} new alert(s) raised` : "Scan finished: nothing new");
      st.reload();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={st}>
      {(o) => {
        const findings: { severity?: string; title: string; body?: string; action?: string }[] = [];
        (o.authentication?.problems || []).forEach((p: any) => findings.push({ severity: "warning", title: label(p) }));
        (o.secrets_due?.expired || []).forEach((s: any) => findings.push({ severity: "critical", title: `Secret expired: ${label(s)}`, action: "Rotate it under keys and secrets." }));
        (o.secrets_due?.rotation_due || []).forEach((s: any) => findings.push({ severity: "warning", title: `Secret due for rotation: ${label(s)}` }));
        (o.governance?.dpia_missing || []).forEach((k: any) => findings.push({ severity: "warning", title: `No privacy impact assessment yet for ${label(k)}`, action: "Complete the assessment before approving the system." }));
        if (o.incidents?.notifications_overdue)
          findings.push({ severity: "critical", title: `${o.incidents.notifications_overdue} incident notification(s) overdue`, action: "Open the incidents tab and record the notification decision." });
        if (o.oversight?.overdue) findings.push({ severity: "warning", title: `${o.oversight.overdue} second-person decision(s) are overdue` });
        if (!o.audit_chain?.ok) findings.push({ severity: "critical", title: "The audit trail failed its tamper check", body: "Do not delete anything. Escalate to the platform administrator." });
        return (
          <div className="col gap-lg">
            <div className="grid g4">
              <Stat label="Open alerts" value={fmtNum(o.alerts?.open_total, 0)} detail={`Posture: ${titleCase(o.alerts?.posture || "calm")}`} kind={o.alerts?.open_total ? "warn" : "ok"} />
              <Stat label="Open incidents" value={fmtNum(o.incidents?.open, 0)} detail={`${fmtNum(o.incidents?.total, 0)} in total`} kind={o.incidents?.open ? "warn" : "ok"} />
              <Stat label="Notifications overdue" value={fmtNum(o.incidents?.notifications_overdue, 0)} kind={o.incidents?.notifications_overdue ? "bad" : "ok"} />
              <Stat label="Audit trail" value={o.audit_chain?.ok ? "Intact" : "Broken"} detail={`${fmtNum(o.audit_chain?.checked, 0)} entries checked`} kind={o.audit_chain?.ok ? "ok" : "bad"} />
            </div>
            <Card
              title="What needs attention"
              actions={
                <Button size="sm" loading={scan.busy} onClick={() => scan.run()}>
                  Scan for problems now
                </Button>
              }
            >
              <Findings items={findings} empty="No open findings. Nothing in alerts, incidents, secrets or oversight needs attention." />
            </Card>
            <div className="grid g2">
              <Card title="People who need a second pair of eyes" sub="Actions that wait for another person to decide">
                <KV
                  items={[
                    ["Waiting for decision", fmtNum(o.oversight?.by_status?.pending, 0)],
                    ["Overdue", fmtNum(o.oversight?.overdue, 0)],
                    ["Typical time to decide", o.oversight?.median_hours_to_decision != null ? `${fmtNum(o.oversight.median_hours_to_decision, 1)} hours` : "No decisions yet"],
                  ]}
                />
              </Card>
              <Card title="AI systems under review" sub="Governance register">
                <KV
                  items={[
                    ["Registered", fmtNum(o.governance?.systems, 0)],
                    ["Proposed, not yet approved", fmtNum(o.governance?.by_status?.proposed, 0)],
                    ["High risk", fmtNum(o.governance?.by_risk?.high, 0)],
                    ["In use without approval", fmtNum((o.governance?.unapproved_in_use || []).length, 0)],
                  ]}
                />
                <div className="mt-sm">
                  <Button size="xs" onClick={() => go("retention")}>
                    Rows the retention rules would remove: {fmtNum(o.retention, 0)}
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        );
      }}
    </AsyncView>
  );
}

/* ═════════════ Alerts ═════════════ */
function Alerts() {
  const [status, setStatus] = useState("open");
  const al = useAsync(() => api.get("/sec/alerts", { status }), [status]);
  const toast = useToast();
  const confirm = useConfirm();
  const handle = useAction(
    async (a: any, to: string) => {
      const note = await confirm({
        title: to === "false_positive" ? "Mark as a false alarm" : `${titleCase(to)} this alert`,
        body: "Your note is kept with the alert so the next person knows what was checked.",
        input: { label: "Note", placeholder: "What did you check?", required: to !== "acknowledged" },
        confirm: "Save",
      });
      if (note === false) return;
      await api.post(`/sec/alerts/${a.id}`, { status: to, note: typeof note === "string" ? note : "" });
      toast.ok("Alert updated");
      al.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="Alerts"
      sub="The same problem seen again is counted on one alert instead of creating a new one"
      actions={<Select size="sm" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...["open", "acknowledged", "resolved", "false_positive"].map((s) => ({ value: s, label: titleCase(s) }))]} />}
    >
      <AsyncView state={al}>
        {(d) => (
          <Table
            compact
            rows={d.alerts}
            rowKey={(r: any) => r.id}
            empty="No alerts with this status"
            cols={[
              { key: "k", head: "What", render: (r: any) => <div><b>{titleCase(r.kind)}</b>{r.subject && <div className="muted small">{r.subject}</div>}</div> },
              { key: "s", head: "How serious", render: (r: any) => <SecSev value={r.severity} /> },
              { key: "c", head: "Seen", num: true, render: (r: any) => `${r.count}×` },
              { key: "l", head: "Last seen", render: (r: any) => <span title={fmtDateTime(r.last_seen)}>{fmtRel(r.last_seen)}</span> },
              { key: "st", head: "Status", render: (r: any) => <div><StatusBadge status={r.status} />{r.note && <div className="muted small">{r.note}</div>}</div> },
              {
                key: "a",
                head: "",
                render: (r: any) =>
                  r.status === "resolved" || r.status === "false_positive" ? null : (
                    <div className="row gap-sm">
                      {r.status === "open" && (
                        <Button size="xs" onClick={() => handle.run(r, "acknowledged")}>
                          Acknowledge
                        </Button>
                      )}
                      <Button size="xs" variant="primary" onClick={() => handle.run(r, "resolved")}>
                        Resolve
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => handle.run(r, "false_positive")}>
                        False alarm
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        )}
      </AsyncView>
    </Card>
  );
}

/* ═════════════ Incidents ═════════════ */
function NewIncident({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ title: "", category: "other", severity: "medium", description: "", personal_data: false, affected_count: undefined as number | undefined });
  const toast = useToast();
  const save = useAction(
    async () => {
      const r = await api.post("/sec/incidents", { ...f, affected_count: f.personal_data ? f.affected_count : undefined });
      toast.ok(`Incident ${r.ref} opened`);
      onDone(r.id);
    },
    { onError: toast.fail },
  );
  const ok = f.title.trim().length > 2 && f.description.trim().length >= 10;
  return (
    <Modal
      title="Open a security incident"
      sub="Describe what happened. You can add detail later."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok} loading={save.busy} onClick={() => save.run()}>Open incident</Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput label="Short title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <div className="grid g2">
          <Select label="What kind" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={CATEGORIES} />
          <Select label="How serious" value={f.severity} onChange={(v) => setF({ ...f, severity: v })} options={SEVERITIES} />
        </div>
        <TextArea label="What happened" hint="At least 10 characters" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <Check checked={f.personal_data} onChange={(v) => setF({ ...f, personal_data: v })}>Personal data of students or staff may be involved</Check>
        {f.personal_data && (
          <NumberInput label="How many people (if known)" min={0} value={f.affected_count} onChange={(v) => setF({ ...f, affected_count: v })} hint="A 72 hour notification clock starts when personal data is involved." />
        )}
      </div>
    </Modal>
  );
}

function IncidentDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const inc = useAsync(() => api.get(`/sec/incidents/${id}`), [id]);
  const toast = useToast();
  const confirm = useConfirm();
  const [closing, setClosing] = useState(false);
  const [rc, setRc] = useState({ root_cause: "", lessons: "" });
  const [comment, setComment] = useState("");
  const after = () => {
    inc.reload();
    onChange();
  };
  const move = useAction(
    async (to: string) => {
      if (to === "closed") return setClosing(true);
      const note = await confirm({ title: `Move to “${titleCase(to)}”`, input: { label: "Note (optional)", required: false }, confirm: "Move" });
      if (note === false) return;
      await api.post(`/sec/incidents/${id}/transition`, { status: to, note: typeof note === "string" ? note : "" });
      after();
    },
    { onError: toast.fail },
  );
  const close = useAction(
    async () => {
      await api.post(`/sec/incidents/${id}/transition`, { status: "closed", ...rc });
      setClosing(false);
      toast.ok("Incident closed");
      after();
    },
    { onError: toast.fail },
  );
  const notify = useAction(
    async (notified: boolean) => {
      const who = await confirm({
        title: notified ? "Record that people were notified" : "Record a decision not to notify",
        body: notified ? "Say who was told (for example the Data Protection Commissioner and the people affected)." : "Say why notification is not required. This is kept in the record.",
        input: { label: notified ? "Who was told" : "Reason", required: true },
        confirm: "Record",
      });
      if (who === false) return;
      await api.post(`/sec/incidents/${id}/notification`, notified ? { notified: true, who: String(who) } : { notified: false, note: String(who) });
      toast.ok("Recorded");
      after();
    },
    { onError: toast.fail },
  );
  const sendComment = useAction(
    async () => {
      await api.post(`/sec/incidents/${id}/comments`, { text: comment.trim() });
      setComment("");
      inc.reload();
    },
    { onError: toast.fail },
  );
  const sev = useAction(
    async (severity: string) => {
      await api.patch(`/sec/incidents/${id}`, { severity });
      after();
    },
    { onError: toast.fail },
  );
  return (
    <Drawer title="Incident" onClose={onClose}>
      <AsyncView state={inc}>
        {(i) => (
          <div className="col gap">
            <div>
              <div className="row gap-sm"><b>{i.ref}</b><StatusBadge status={i.status} /><SecSev value={i.severity} /></div>
              <h3 style={{ margin: "6px 0" }}>{i.title}</h3>
              <div className="soft">{i.description}</div>
            </div>
            {i.notification_overdue && <Alert kind="bad" title="The notification deadline has passed">Record whether people were notified, or why they were not.</Alert>}
            <KV
              items={[
                ["Kind", titleCase(i.category)],
                ["Detected", fmtDateTime(i.detected_at)],
                ["Personal data involved", i.personal_data ? `Yes${i.affected_count != null ? `, about ${i.affected_count} people` : ""}` : "No"],
                ["Notify by", i.personal_data ? fmtDateTime(i.notify_by) : undefined],
                ["Notified", i.notified_at ? fmtDateTime(i.notified_at) : undefined],
                ["Root cause", i.root_cause],
                ["Lessons", i.lessons],
              ]}
            />
            <div className="row gap-sm wrap">
              {(FLOW[i.status] || []).map((to) => (
                <Button key={to} size="sm" variant={to === "closed" ? "primary" : ""} loading={move.busy} onClick={() => move.run(to)}>
                  {to === "closed" ? "Close incident" : `Mark ${to}`}
                </Button>
              ))}
              {i.personal_data && !i.notified_at && i.status !== "closed" && (
                <>
                  <Button size="sm" onClick={() => notify.run(true)}>Record notification</Button>
                  <Button size="sm" variant="ghost" onClick={() => notify.run(false)}>Decide not to notify</Button>
                </>
              )}
              {i.status !== "closed" && <Select size="sm" value={i.severity} onChange={(v) => sev.run(v)} options={SEVERITIES} />}
            </div>
            <Card title="What to do" tight>
              <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {(i.playbook || []).map((p: string, k: number) => <li key={k}>{p}</li>)}
              </ol>
            </Card>
            <Card title="Timeline" tight>
              <div className="col gap-sm">
                {(i.timeline || []).map((e: any, k: number) => (
                  <div key={k} className="small">
                    <b>{titleCase(String(e.event).replace(":", " "))}</b> <span className="muted">· {fmtRel(e.created_at)}</span>
                    {(e.detail?.text || e.detail?.note) && <div className="soft">{e.detail.text || e.detail.note}</div>}
                  </div>
                ))}
              </div>
              <div className="row gap-sm mt">
                <div style={{ flex: 1 }}><TextInput placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} /></div>
                <Button size="sm" disabled={!comment.trim()} loading={sendComment.busy} onClick={() => sendComment.run()}>Add</Button>
              </div>
            </Card>
          </div>
        )}
      </AsyncView>
      {closing && (
        <Modal
          title="Close this incident"
          sub="Closing needs a root cause and what was learned."
          size="narrow"
          onClose={() => setClosing(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setClosing(false)}>Cancel</Button>
              <Button variant="primary" disabled={!rc.root_cause.trim() || !rc.lessons.trim()} loading={close.busy} onClick={() => close.run()}>Close incident</Button>
            </>
          }
        >
          <div className="col gap">
            <TextArea label="Root cause" value={rc.root_cause} onChange={(e) => setRc({ ...rc, root_cause: e.target.value })} />
            <TextArea label="Lessons learned" value={rc.lessons} onChange={(e) => setRc({ ...rc, lessons: e.target.value })} />
          </div>
        </Modal>
      )}
    </Drawer>
  );
}

function Incidents() {
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useAsync(() => api.get("/sec/incidents", { status }), [status]);
  const stats = useAsync(() => api.get("/sec/incidents/stats"), []);
  const refresh = () => {
    list.reload();
    stats.reload();
  };
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Open" value={fmtNum(s.open, 0)} kind={s.open ? "warn" : "ok"} />
            <Stat label="Typical time to contain" value={s.median_hours_to_contain != null ? `${fmtNum(s.median_hours_to_contain, 1)} h` : "—"} />
            <Stat label="Typical time to resolve" value={s.median_hours_to_resolve != null ? `${fmtNum(s.median_hours_to_resolve, 1)} h` : "—"} />
            <Stat label="Notifications overdue" value={fmtNum(s.notifications_overdue, 0)} kind={s.notifications_overdue ? "bad" : "ok"} />
          </div>
        )}
      </AsyncView>
      <Card
        title="Incidents"
        actions={
          <div className="row gap-sm">
            <Select size="sm" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...Object.keys(FLOW).map((s) => ({ value: s, label: titleCase(s) }))]} />
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>Open an incident</Button>
          </div>
        }
      >
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.incidents}
              rowKey={(r: any) => r.id}
              onRow={(r: any) => setOpen(r.id)}
              empty="No incidents. Anyone can report one if something looks wrong."
              cols={[
                { key: "r", head: "Ref", render: (r: any) => <b>{r.ref}</b> },
                { key: "t", head: "What", render: (r: any) => <div>{r.title}<div className="muted small">{titleCase(r.category)}</div></div> },
                { key: "s", head: "Severity", render: (r: any) => <SecSev value={r.severity} /> },
                { key: "st", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "n", head: "Notification", render: (r: any) => (!r.personal_data ? <span className="muted">Not needed</span> : r.notified_at ? <Badge kind="ok" dot>Done</Badge> : r.notification_overdue ? <Badge kind="bad" dot>Overdue</Badge> : <Badge kind="warn" dot>{`${fmtNum(r.hours_to_notify, 0)} h left`}</Badge>) },
                { key: "o", head: "Opened", render: (r: any) => fmtRel(r.created_at) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {open && <IncidentDrawer id={open} onClose={() => setOpen(null)} onChange={refresh} />}
      {adding && (
        <NewIncident
          onClose={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            refresh();
            setOpen(id);
          }}
        />
      )}
    </div>
  );
}

/* ═════════════ Access review ═════════════ */
function Access() {
  const rv = useAsync(() => api.get("/sec/access-review"), []);
  const asg = useAsync(() => api.get("/sec/assignments"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const revoke = useAction(
    async (a: any) => {
      const ok = await confirm({ title: "End this assignment", body: `${label(a.display_name || a.user_id)} will lose the extra access it gave. This is recorded in the audit trail.`, confirm: "End assignment", danger: true });
      if (!ok) return;
      await api.del(`/sec/assignments/${a.id}`);
      toast.ok("Assignment ended");
      rv.reload();
      asg.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={rv}>
        {(r) => (
          <>
            <div className="grid g4">
              <Stat label="Active assignments" value={fmtNum(r.active_assignments, 0)} />
              <Stat label="With no end date" value={fmtNum(r.permanent_assignments, 0)} kind={r.permanent_assignments > 3 ? "warn" : ""} />
              <Stat label="Administrator accounts" value={fmtNum(r.admin_accounts, 0)} />
              <Stat label="Conflicting duties" value={fmtNum((r.sod_conflicts || []).length, 0)} kind={(r.sod_conflicts || []).length ? "bad" : "ok"} />
            </div>
            <Findings
              empty="Access looks tidy: no conflicts, no idle administrators."
              items={[
                ...(r.sod_conflicts || []).map((c: any) => ({ severity: "critical", title: `Conflicting duties: ${c.rule}`, body: `${c.user_id} can do both ${c.permissions.join(" and ")}.`, action: "Remove one of the two permissions, or split the work between two people." })),
                ...(r.idle_admins || []).map((a: any) => ({ severity: "warning", title: `Idle administrator: ${a.display_name || a.email}`, body: a.last_seen ? `Last seen ${fmtRel(a.last_seen)}.` : "Has never signed in.", action: "Suspend or downgrade the account if it is no longer needed." })),
                ...(r.expiring_soon || []).map((a: any) => ({ severity: "info", title: `Assignment ending soon: ${label(a.role_name || "custom grants")}`, body: `For ${a.display_name || a.user_id}, ends ${fmtDateTime(a.expires_at)}.` })),
                ...(r.recommendations || []).map((t: string) => ({ severity: "info", title: t })),
              ]}
            />
          </>
        )}
      </AsyncView>
      <Card title="Everyone with extra access" sub="Temporary or permanent assignments beyond a person's normal role">
        <AsyncView state={asg}>
          {(d) => (
            <Table
              compact
              rows={d.assignments || []}
              rowKey={(r: any) => r.id}
              empty="No extra assignments"
              cols={[
                { key: "u", head: "Person", render: (r: any) => r.display_name || r.user_id },
                { key: "r", head: "Role", render: (r: any) => (r.role_name ? titleCase(r.role_name) : <span className="muted">Custom</span>) },
                { key: "g", head: "Extra permissions", render: (r: any) => <span className="small">{(r.grants || []).join(", ") || "—"}</span> },
                { key: "e", head: "Ends", render: (r: any) => (r.expires_at ? fmtDateTime(r.expires_at) : <Badge kind="warn">No end date</Badge>) },
                { key: "x", head: "", render: (r: any) => <Button size="xs" variant="ghost" onClick={() => revoke.run(r)}>End</Button> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ═════════════ Page ═════════════ */
export default function Security() {
  useTitle("Security and privacy");
  const [tab, setTab] = useState("overview");
  const { can } = useSession();
  return (
    <div className="page">
      <PageHead
        eyebrow="Security officer"
        title="Security and privacy"
        lead="Watch for problems, handle incidents, review who can do what, and keep the college's promises about personal data."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "alerts", label: "Alerts", hidden: !can("sec.audit") && !can("sec.officer") },
          { id: "incidents", label: "Incidents" },
          { id: "access", label: "Access review" },
          { id: "retention", label: "Retention and holds" },
          { id: "consent", label: "Consent" },
          { id: "policies", label: "Policies" },
          { id: "providers", label: "AI providers" },
        ]}
      />
      <div className="mt">
        {tab === "overview" && <Overview go={setTab} />}
        {tab === "alerts" && <Alerts />}
        {tab === "incidents" && <Incidents />}
        {tab === "access" && <Access />}
        {tab === "retention" && <Retention />}
        {tab === "consent" && <Consent />}
        {tab === "policies" && <Policies />}
        {tab === "providers" && <Providers />}
      </div>
    </div>
  );
}

