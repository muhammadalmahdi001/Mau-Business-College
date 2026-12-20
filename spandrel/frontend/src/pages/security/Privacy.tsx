import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, titleCase } from "../../lib/format";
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
  PageHead,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TextArea,
  useConfirm,
} from "../../ui/kit";

/* ═════════════ Policies waiting for me ═════════════ */
function PendingPolicies({ onDone }: { onDone: () => void }) {
  const pending = useAsync(() => api.get("/sec/me/policies/pending"), []);
  const [read, setRead] = useState<any | null>(null);
  const toast = useToast();
  const doc = useAsync(() => api.get(`/sec/policies/${read.key}`), [read?.key], !!read);
  const accept = useAction(
    async () => {
      await api.post(`/sec/policies/${read.key}/accept`, { version: read.version });
      toast.ok("Thank you. Your acceptance is recorded.");
      setRead(null);
      pending.reload();
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <AsyncView state={pending}>
      {(d) =>
        d.pending.length ? (
          <Alert kind="warn" title={`${d.pending.length} policy${d.pending.length > 1 ? " policies need" : " needs"} your attention`}>
            <div className="col gap-sm mt-sm">
              {d.pending.map((p: any) => (
                <div key={p.key} className="row between">
                  <span>{p.title} <span className="muted small">version {p.version}{p.enforced ? " · required to continue" : ""}</span></span>
                  <Button size="sm" variant="primary" onClick={() => setRead(p)}>Read and accept</Button>
                </div>
              ))}
            </div>
            {read && (
              <Modal
                title={read.title}
                sub={`Version ${read.version}`}
                size="wide"
                onClose={() => setRead(null)}
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setRead(null)}>Not now</Button>
                    <Button variant="primary" loading={accept.busy} onClick={() => accept.run()}>I have read this and accept</Button>
                  </>
                }
              >
                <AsyncView state={doc}>{(f) => <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{f.body}</pre>}</AsyncView>
              </Modal>
            )}
          </Alert>
        ) : null
      }
    </AsyncView>
  );
}

/* ═════════════ Consents ═════════════ */
function Consents() {
  const c = useAsync(() => api.get("/sec/me/consents"), []);
  const hist = useAsync(() => api.get("/sec/consent/history"), []);
  const purposes = useAsync(() => api.get("/sec/consent/purposes"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const set = useAction(
    async (key: string, grant: boolean, required: boolean) => {
      if (!grant) {
        const ok = await confirm({
          title: "Withdraw your agreement",
          body: required ? "This purpose is needed for the feature to work, so withdrawing may stop it working for you." : "You can change your mind again at any time.",
          confirm: "Withdraw",
          danger: true,
        });
        if (!ok) return;
      }
      await api.post(`/sec/consent/${key}/${grant ? "grant" : "withdraw"}`, {});
      toast.ok(grant ? "Thank you. Recorded." : "Withdrawn. Recorded.");
      c.reload();
      hist.reload();
    },
    { onError: toast.fail },
  );
  const info = (key: string) => (purposes.data?.purposes || []).find((p: any) => p.key === key);
  return (
    <div className="col gap-lg">
      <Card title="What you have agreed to" sub="Each item says how your information is used. Where the law lets the college rely on something other than consent, you can object but not switch it off here.">
        <AsyncView state={c}>
          {(d) => (
            <div className="col">
              {d.consents.map((p: any) => {
                const meta = info(p.purpose);
                const switchable = !meta || meta.lawful_basis === "consent";
                return (
                  <div key={p.purpose} className="list-item">
                    <div style={{ flex: 1 }}>
                      <b>{p.title}</b>
                      {meta?.description && <div className="muted small">{meta.description}</div>}
                      <div className="small mt-sm">
                        {p.needs_reconsent && <Badge kind="warn" dot>The wording changed, please confirm again</Badge>}{" "}
                        {p.granted ? <span className="muted">Agreed {fmtDateTime(p.since)}</span> : p.withdrawn_at ? <span className="muted">Withdrawn {fmtDateTime(p.withdrawn_at)}</span> : <span className="muted">Not yet answered</span>}
                        {!switchable && <span className="muted"> · Based on {titleCase(String(p.lawful_basis).replace(/_/g, " "))}. To object, contact the data protection officer.</span>}
                      </div>
                    </div>
                    {switchable ? (
                      <Switch checked={!!p.granted && !p.needs_reconsent} onChange={(v) => set.run(p.purpose, v, !!p.required)} />
                    ) : (
                      <Badge>{p.granted ? "In place" : "Applies"}</Badge>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </AsyncView>
      </Card>
      <Card title="Your history" sub="Every time you agreed or withdrew">
        <AsyncView state={hist}>
          {(d) => (
            <Table
              compact
              rows={d.history}
              empty="Nothing recorded yet"
              cols={[
                { key: "p", head: "Purpose", render: (r: any) => titleCase(String(r.purpose_key).replace(/_/g, " ")) },
                { key: "v", head: "Wording", num: true, render: (r: any) => `v${r.purpose_version}` },
                { key: "s", head: "What you did", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "g", head: "When", render: (r: any) => fmtDateTime(r.withdrawn_at || r.granted_at) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ═════════════ My data: erasure request ═════════════ */
function MyData() {
  const reqs = useAsync(() => api.get("/sec/deletions"), []);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const make = useAction(
    async () => {
      await api.post("/sec/deletions", { reason: reason.trim() });
      toast.ok("Your request was sent. A member of staff will review it.");
      setOpen(false);
      setReason("");
      reqs.reload();
    },
    { onError: toast.fail },
  );
  const mine = (d: any) => d.requests || [];
  return (
    <div className="col gap-lg">
      <Card
        title="Ask for your data to be erased"
        sub="You can ask the college to delete the information Spandrel holds about you: conversations, documents, study records and so on."
        actions={<Button variant="primary" size="sm" onClick={() => setOpen(true)}>Make a request</Button>}
      >
        <div className="soft small">
          Some records must be kept by law or are protected while a case is open. Before anything is deleted you will see exactly what will be removed, anonymised or kept. A second person must approve the request, and you receive a certificate when it is done. The college answers within 30 days.
        </div>
      </Card>
      <Card title="Your requests">
        <AsyncView state={reqs}>
          {(d) => (
            <Table
              compact
              rows={mine(d)}
              rowKey={(r: any) => r.id}
              empty="You have not made a request"
              cols={[
                { key: "c", head: "Sent", render: (r: any) => fmtRel(r.created_at) },
                { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                { key: "p", head: "What it would do", render: (r: any) => <span className="small">{r.plan?.legal_hold ? "Held while a legal case is open" : `${fmtNum(r.plan?.will_delete, 0)} deleted, ${fmtNum(r.plan?.will_anonymise, 0)} anonymised, ${fmtNum(r.plan?.will_keep, 0)} kept`}</span> },
                { key: "d", head: "Answer due", render: (r: any) => fmtDateTime(r.due_at) },
                { key: "x", head: "", render: (r: any) => r.certificate ? <Badge kind="ok" dot>Certificate issued</Badge> : null },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {open && (
        <Modal
          title="Ask for your data to be erased"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                variant="danger"
                loading={make.busy}
                onClick={async () => {
                  const ok = await confirm({ title: "Send this request?", body: "Nothing is deleted yet. Staff will review it first.", confirm: "Send request" });
                  if (ok) make.run();
                }}
              >
                Send request
              </Button>
            </>
          }
        >
          <TextArea label="Why (optional)" hint="This helps staff but is not required." value={reason} onChange={(e) => setReason(e.target.value)} />
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Prompt history ═════════════ */
function Prompts() {
  const list = useAsync(() => api.get("/sec/prompts", { limit: 100 }), []);
  const views = useAsync(() => api.get("/sec/me/prompt-access"), []);
  const [open, setOpen] = useState<string | null>(null);
  const one = useAsync(() => api.get(`/sec/prompts/${open}`), [open], !!open);
  const toast = useToast();
  const confirm = useConfirm();
  const wipe = useAction(
    async () => {
      const ok = await confirm({ title: "Delete your whole prompt history", body: "This removes the copies of your questions and answers kept for safety review. It does not delete your conversations in the Assistant.", confirm: "Delete history", danger: true });
      if (!ok) return;
      const r = await api.del("/sec/prompts");
      toast.ok(`${fmtNum(r.deleted, 0)} entr${r.deleted === 1 ? "y" : "ies"} deleted`);
      list.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={views}>
        {(d) =>
          d.access?.length ? (
            <Alert kind="info" title="Staff have opened some of your prompts">
              Opening them needs a permission and a written reason, and every view is logged. This is the record.
              <div className="col gap-sm mt-sm small">
                {d.access.map((a: any, i: number) => (
                  <div key={i}>{fmtDateTime(a.created_at || a.at)} · {a.reason || a.detail?.reason || "Reason recorded"}</div>
                ))}
              </div>
            </Alert>
          ) : null
        }
      </AsyncView>
      <Card
        title="Your prompt history"
        sub="A private, encrypted copy of what you asked, kept so that unsafe use can be investigated. Only you can read it unless staff record a reason."
        actions={<Button size="sm" variant="danger" loading={wipe.busy} onClick={() => wipe.run()}>Delete all</Button>}
      >
        <AsyncView state={list}>
          {(d) => (
            <Table
              compact
              rows={d.prompts}
              rowKey={(r: any) => r.id}
              onRow={(r: any) => setOpen(r.id)}
              empty="Nothing is stored"
              cols={[
                { key: "t", head: "When", render: (r: any) => fmtDateTime(r.created_at) },
                { key: "m", head: "Where", render: (r: any) => titleCase(r.module) },
                { key: "c", head: "Sensitivity", render: (r: any) => <Badge kind={r.classification === "restricted" || r.classification === "confidential" ? "warn" : ""}>{titleCase(r.classification)}</Badge> },
                { key: "f", head: "Personal data spotted", render: (r: any) => (r.flags?.length ? <span className="small">{r.flags.map((f: string) => titleCase(f.replace(/_/g, " "))).join(", ")}</span> : <span className="muted">None</span>) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      {open && (
        <Drawer title="One entry" onClose={() => setOpen(null)}>
          <AsyncView state={one}>
            {(p) => (
              <div className="col gap">
                <KV items={[["When", fmtDateTime(p.created_at)], ["Where", titleCase(p.module)], ["Model", p.model], ["Sensitivity", titleCase(p.classification)]]} />
                <Card title="You asked" tight><pre className="small" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{p.prompt}</pre></Card>
                {p.response && <Card title="The answer" tight><pre className="small" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{p.response}</pre></Card>}
              </div>
            )}
          </AsyncView>
        </Drawer>
      )}
    </div>
  );
}

/* ═════════════ My access ═════════════ */
function MyAccess() {
  const a = useAsync(() => api.get("/sec/me/access"), []);
  return (
    <AsyncView state={a}>
      {(d) => (
        <div className="col gap-lg">
          <Card title="What your account can do" sub={`Your role is ${titleCase(d.role)}.`}>
            <div className="row wrap gap-sm">
              {d.effective.map((p: string) => <Badge key={p}>{p}</Badge>)}
            </div>
          </Card>
          {d.assignments?.length > 0 && (
            <Card title="Extra access you were given">
              <Table
                compact
                rows={d.assignments}
                cols={[
                  { key: "r", head: "Role", render: (r: any) => (r.role_name ? titleCase(r.role_name) : "Custom") },
                  { key: "g", head: "Permissions", render: (r: any) => <span className="small">{(r.grants || []).join(", ") || "—"}</span> },
                  { key: "e", head: "Ends", render: (r: any) => (r.expires_at ? fmtDateTime(r.expires_at) : "No end date") },
                ]}
              />
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

export default function Privacy() {
  useTitle("My privacy");
  const [tab, setTab] = useState("consents");
  return (
    <div className="page">
      <PageHead eyebrow="Your data" title="My privacy" lead="See what Spandrel keeps about you, decide what you agree to, and ask for your information to be erased." />
      <PendingPolicies onDone={() => undefined} />
      <div className="mt">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "consents", label: "What I agreed to" },
            { id: "prompts", label: "My prompt history" },
            { id: "data", label: "Erase my data" },
            { id: "access", label: "My access" },
          ]}
        />
      </div>
      <div className="mt">
        {tab === "consents" && <Consents />}
        {tab === "prompts" && <Prompts />}
        {tab === "data" && <MyData />}
        {tab === "access" && <MyAccess />}
      </div>
    </div>
  );
}

