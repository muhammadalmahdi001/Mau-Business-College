// B9 AUD-004/005/006/010/015/016 — internal audit desk.
// Routes called: GET/POST /registry-b9-audit/controls, GET/POST /audits, GET /audits/:id, POST /audits/:id/advance, /evidence, /findings, /report, /close,
//   GET /audits/:id/report/:version, POST /evidence/:id/review, /evidence/:id/provide, /findings/:id/verify, /findings/:id/address, GET /my/evidence, /my/findings, /people
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, when, words } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { StaffPicker } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone, toDayIso } from "./b9ui";

const BASE = "/registry-b9-audit";
type Control = {
  id: string;
  code: string;
  title: string;
  area: string;
  objective: string;
  procedure: string;
  frequency: string;
  active: boolean;
};
type AuditRow = {
  id: string;
  title: string;
  status: string;
  lead: string;
  findings: number;
  unverified: number;
  evidenceOutstanding: number;
};
type Ev = {
  id: string;
  control: string;
  owner: string;
  description: string;
  dueDate: string;
  status: string;
  evidenceUrl: string | null;
  response: string;
  reviewNote: string;
  overdue: boolean;
};
type Fi = {
  id: string;
  control: string;
  title: string;
  detail: string;
  severity: string;
  owner: string;
  status: string;
  actionNote: string;
  verifyNote: string;
  verifiedBy: string;
};
type Detail = {
  id: string;
  title: string;
  scope: string;
  status: string;
  lead: string;
  isLead: boolean;
  closureNote: string;
  evidence: Ev[];
  findings: Fi[];
  reports: { id: string; version: number; by: string; at: string }[];
  history: { id: string; action: string; note: string; by: string; at: string }[];
};

function Controls() {
  const [q, setQ] = useState("");
  const list = useGet<Control[]>(`${BASE}/controls?q=${encodeURIComponent(q)}`, [q]);
  const [f, setF] = useState({
    code: "",
    title: "",
    area: "",
    objective: "",
    procedure: "",
    frequency: "annual",
  });
  const set = (k: string) => (v: string) => setF({ ...f, [k]: v });
  const act = useAction(() => {
    setF({ code: "", title: "", area: "", objective: "", procedure: "", frequency: "annual" });
    list.reload();
  });
  const bad = !/^[A-Za-z]{2,6}-\d{1,4}$/.test(f.code.trim())
    ? "Code looks like FIN-012."
    : f.title.trim().length < 5
      ? "Add a title."
      : f.objective.trim().length < 10
        ? "State the objective."
        : f.procedure.trim().length < 10
          ? "Describe the test procedure."
          : "";
  return (
    <div className="space-y-3">
      <Card title="Add a control">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextBox
            label="Control code"
            value={f.code}
            onChange={set("code")}
            placeholder="FIN-012"
          />
          <TextBox label="Title" value={f.title} onChange={set("title")} />
          <TextBox
            label="Area"
            value={f.area}
            onChange={set("area")}
            placeholder="Finance, Admissions…"
          />
          <SelectField
            label="Tested"
            value={f.frequency}
            onChange={set("frequency")}
            options={["monthly", "quarterly", "termly", "annual", "ad_hoc"].map((x) => ({
              id: x,
              label: words(x),
            }))}
          />
          <TextArea label="Objective" value={f.objective} onChange={set("objective")} rows={2} />
          <TextArea
            label="How it is tested"
            value={f.procedure}
            onChange={set("procedure")}
            rows={2}
          />
        </div>
        <div className="mt-3">
          <ActionButton
            onClick={() => void act.run(`${BASE}/controls`, "POST", f, "Control added.")}
            disabled={!!bad}
            why={bad}
            busy={act.busy}
          >
            Add control
          </ActionButton>
        </div>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <TextBox label="Search controls" value={q} onChange={setQ} />
      <Loaded q={list} empty={<Empty>No controls.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No controls match.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((c) => (
                <li key={c.id} className="border border-line bg-white p-3">
                  <p className="font-medium">
                    {c.code} · {c.title} <Pill text={words(c.frequency)} />
                  </p>
                  <p className="text-xs text-ink/65">{c.area}</p>
                  <p className="text-sm">{c.objective}</p>
                  <p className="text-sm text-ink/70">Test: {c.procedure}</p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function EvidenceForm({
  auditId,
  controls,
  reload,
}: {
  auditId: string;
  controls: Control[];
  reload: () => void;
}) {
  const [who, setWho] = useState("");
  const [ctl, setCtl] = useState("");
  const [desc, setDesc] = useState("");
  const [due, setDue] = useState("");
  const act = useAction(() => {
    setDesc("");
    reload();
  });
  const bad = !who
    ? "Pick who must supply it."
    : desc.trim().length < 10
      ? "Describe the evidence (10+ characters)."
      : !due
        ? "Set a due date."
        : "";
  return (
    <Card title="Request evidence">
      <div className="space-y-3">
        <StaffPicker
          base={BASE}
          picked={who}
          onPick={(p) => setWho(p.id)}
          label="Who must supply it?"
        />
        <SelectField
          label="Control (optional)"
          value={ctl}
          onChange={setCtl}
          blank="Not tied to a control"
          options={controls.map((c) => ({ id: c.id, label: `${c.code} ${c.title}` }))}
        />
        <TextArea label="What do you need?" value={desc} onChange={setDesc} rows={2} />
        <DateBox label="Due" value={due} onChange={setDue} />
        <ActionButton
          onClick={() =>
            void act.run(
              `${BASE}/audits/${auditId}/evidence`,
              "POST",
              { ownerId: who, controlId: ctl || null, description: desc, dueDate: toDayIso(due) },
              "Evidence requested.",
            )
          }
          disabled={!!bad}
          why={bad}
          busy={act.busy}
        >
          Send request
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function FindingForm({
  auditId,
  controls,
  reload,
}: {
  auditId: string;
  controls: Control[];
  reload: () => void;
}) {
  const [who, setWho] = useState("");
  const [ctl, setCtl] = useState("");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [sev, setSev] = useState("medium");
  const act = useAction(() => {
    setTitle("");
    setDetail("");
    reload();
  });
  const bad = !who
    ? "Pick the owner of the fix."
    : title.trim().length < 5
      ? "Add a title."
      : detail.trim().length < 15
        ? "Describe the finding (15+ characters)."
        : "";
  return (
    <Card title="Raise a finding">
      <div className="space-y-3">
        <TextBox label="Title" value={title} onChange={setTitle} />
        <TextArea label="What was found" value={detail} onChange={setDetail} rows={3} />
        <SelectField
          label="Severity"
          value={sev}
          onChange={setSev}
          options={[
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ]}
        />
        <SelectField
          label="Control (optional)"
          value={ctl}
          onChange={setCtl}
          blank="Not tied to a control"
          options={controls.map((c) => ({ id: c.id, label: `${c.code} ${c.title}` }))}
        />
        <StaffPicker
          base={BASE}
          picked={who}
          onPick={(p) => setWho(p.id)}
          label="Who owns the fix?"
        />
        <ActionButton
          onClick={() =>
            void act.run(
              `${BASE}/audits/${auditId}/findings`,
              "POST",
              { title, detail, severity: sev, ownerId: who, controlId: ctl || null },
              "Finding raised.",
            )
          }
          disabled={!!bad}
          why={bad}
          busy={act.busy}
        >
          Raise finding
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function EvidenceRow({ e, lead, reload }: { e: Ev; lead: boolean; reload: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    reload();
  });
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <strong>{e.description}</strong> — {e.owner}, due {day(e.dueDate)}
          {e.overdue ? " (overdue)" : ""}
        </p>
        <Pill text={words(e.status)} tone={e.overdue ? "danger" : statusTone(e.status)} />
      </div>
      {e.evidenceUrl && (
        <p>
          <a className="text-navy underline" href={e.evidenceUrl} target="_blank" rel="noreferrer">
            Open the evidence
          </a>{" "}
          {e.response && `· ${e.response}`}
        </p>
      )}
      {e.reviewNote && <p className="text-ink/70">Reviewer: {e.reviewNote}</p>}
      {lead && e.status === "provided" && (
        <div className="mt-2 space-y-2">
          <TextBox label="Review note (required to reject)" value={note} onChange={setNote} />
          <div className="flex gap-2">
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/evidence/${e.id}/review`,
                  "POST",
                  { accept: true, note },
                  "Accepted.",
                )
              }
              busy={act.busy}
            >
              Accept
            </ActionButton>
            <ActionButton
              kind="warn"
              onClick={() =>
                void act.run(
                  `${BASE}/evidence/${e.id}/review`,
                  "POST",
                  { accept: false, note },
                  "Sent back.",
                )
              }
              disabled={note.trim().length < 10}
              why="Say what is missing (10+ characters)."
              busy={act.busy}
            >
              Reject
            </ActionButton>
          </div>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

function FindingRow({ f, lead, reload }: { f: Fi; lead: boolean; reload: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    reload();
  });
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <strong>{f.title}</strong> — owner {f.owner}
        </p>
        <span className="flex gap-1">
          <Pill text={f.severity} tone={f.severity === "high" ? "danger" : "warn"} />
          <Pill text={words(f.status)} tone={statusTone(f.status)} />
        </span>
      </div>
      <p>{f.detail}</p>
      {f.actionNote && <p className="text-ink/70">Action taken: {f.actionNote}</p>}
      {f.verifiedBy && <p className="text-ink/70">Verified by {f.verifiedBy}</p>}
      {f.verifyNote && <p className="text-ink/70">Auditor: {f.verifyNote}</p>}
      {lead && f.status === "addressed" && (
        <div className="mt-2 space-y-2">
          <TextBox label="Verification note (required to reopen)" value={note} onChange={setNote} />
          <div className="flex gap-2">
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/findings/${f.id}/verify`,
                  "POST",
                  { accept: true, note },
                  "Verified.",
                )
              }
              busy={act.busy}
            >
              Verify fix
            </ActionButton>
            <ActionButton
              kind="warn"
              onClick={() =>
                void act.run(
                  `${BASE}/findings/${f.id}/verify`,
                  "POST",
                  { accept: false, note },
                  "Reopened.",
                )
              }
              disabled={note.trim().length < 10}
              why="Say why it is not enough (10+ characters)."
              busy={act.busy}
            >
              Reopen
            </ActionButton>
          </div>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

function AuditCase({
  id,
  onBack,
  controls,
}: {
  id: string;
  onBack: () => void;
  controls: Control[];
}) {
  const d = useGet<Detail>(`${BASE}/audits/${id}`);
  const [note, setNote] = useState("");
  const [view, setView] = useState<number | null>(null);
  const rep = useGet<{ version: number; body: string }>(
    view ? `${BASE}/audits/${id}/report/${view}` : null,
    [view],
  );
  const act = useAction(() => {
    d.reload();
  });
  return (
    <div className="space-y-3">
      <button type="button" className="min-h-[44px] text-sm text-navy underline" onClick={onBack}>
        ← All audits
      </button>
      <Loaded q={d}>
        {(a) => (
          <>
            <Card title={a.title}>
              <p className="text-sm">{a.scope}</p>
              <p className="mt-1 text-xs text-ink/65">
                Lead {a.lead} · <Pill text={words(a.status)} tone={statusTone(a.status)} />
              </p>
              {a.isLead &&
                a.status !== "closed" &&
                ["planning", "fieldwork"].includes(a.status) && (
                  <div className="mt-2">
                    <ActionButton
                      kind="plain"
                      onClick={() =>
                        void act.run(`${BASE}/audits/${id}/advance`, "POST", {}, "Audit moved on.")
                      }
                      busy={act.busy}
                    >
                      {a.status === "planning" ? "Start fieldwork" : "Move to reporting"}
                    </ActionButton>
                  </div>
                )}
              {a.closureNote && <p className="mt-2 text-sm">Closed: {a.closureNote}</p>}
              <Notice msg={act.msg} err={act.err} />
            </Card>
            <section aria-label="Evidence">
              <h3 className="mb-2 font-medium">Evidence ({a.evidence.length})</h3>
              {a.evidence.length === 0 ? (
                <Empty>No evidence requested.</Empty>
              ) : (
                <ul className="space-y-2">
                  {a.evidence.map((e) => (
                    <EvidenceRow key={e.id} e={e} lead={a.isLead} reload={d.reload} />
                  ))}
                </ul>
              )}
            </section>
            {a.isLead && a.status !== "closed" && a.status !== "planning" && (
              <EvidenceForm auditId={id} controls={controls} reload={d.reload} />
            )}
            <section aria-label="Findings">
              <h3 className="mb-2 font-medium">Findings ({a.findings.length})</h3>
              {a.findings.length === 0 ? (
                <Empty>No findings.</Empty>
              ) : (
                <ul className="space-y-2">
                  {a.findings.map((f) => (
                    <FindingRow key={f.id} f={f} lead={a.isLead} reload={d.reload} />
                  ))}
                </ul>
              )}
            </section>
            {a.isLead && a.status !== "closed" && a.status !== "planning" && (
              <FindingForm auditId={id} controls={controls} reload={d.reload} />
            )}
            <section aria-label="Reports">
              <h3 className="mb-2 font-medium">Reports</h3>
              {a.isLead && a.status !== "closed" && a.status !== "planning" && (
                <ActionButton
                  kind="plain"
                  onClick={() =>
                    void act.run(
                      `${BASE}/audits/${id}/report`,
                      "POST",
                      {},
                      "New report version generated.",
                    )
                  }
                  busy={act.busy}
                >
                  Generate a new report version
                </ActionButton>
              )}
              <ul className="mt-2 space-y-1 text-sm">
                {a.reports.map((r) => (
                  <li key={r.id}>
                    Version {r.version} · {r.by} · {when(r.at)}{" "}
                    <button
                      type="button"
                      className="min-h-[44px] px-2 text-navy underline"
                      onClick={() => setView(r.version)}
                    >
                      View v{r.version}
                    </button>
                  </li>
                ))}
              </ul>
              {view && (
                <Loaded q={rep}>
                  {(r) => (
                    <pre
                      className="mt-2 overflow-x-auto whitespace-pre-wrap border border-line bg-white p-3 text-xs"
                      aria-label={`Report version ${r.version}`}
                    >
                      {r.body}
                    </pre>
                  )}
                </Loaded>
              )}
            </section>
            {a.isLead && a.status === "reporting" && (
              <Card title="Close the audit">
                <TextArea
                  label="Closing note"
                  value={note}
                  onChange={setNote}
                  rows={2}
                  hint="Closing is refused while findings are unverified or evidence is outstanding."
                />
                <ActionButton
                  onClick={() =>
                    void act.run(`${BASE}/audits/${id}/close`, "POST", { note }, "Audit closed.")
                  }
                  disabled={note.trim().length < 10}
                  why="Write a closing note (10+ characters)."
                  busy={act.busy}
                >
                  Close audit
                </ActionButton>
              </Card>
            )}
            <section aria-label="History">
              <h3 className="mb-2 font-medium">History</h3>
              <ol className="space-y-1 text-sm">
                {a.history.map((h) => (
                  <li key={h.id}>
                    <span className="text-ink/60">{when(h.at)}</span> — {h.action}
                    {h.note ? `: ${h.note}` : ""} ({h.by})
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </Loaded>
    </div>
  );
}

function Audits({ controls }: { controls: Control[] }) {
  const list = useGet<AuditRow[]>(`${BASE}/audits`);
  const [open, setOpen] = useState("");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const act = useAction(() => {
    setTitle("");
    setScope("");
    list.reload();
  });
  if (open)
    return (
      <AuditCase
        id={open}
        controls={controls}
        onBack={() => {
          setOpen("");
          list.reload();
        }}
      />
    );
  return (
    <div className="space-y-3">
      <Card title="Open an audit">
        <div className="space-y-3">
          <TextBox label="Title" value={title} onChange={setTitle} />
          <TextArea label="Scope" value={scope} onChange={setScope} rows={2} />
          <ActionButton
            onClick={() =>
              void act.run(`${BASE}/audits`, "POST", { title, scope }, "Audit opened.")
            }
            disabled={title.trim().length < 5 || scope.trim().length < 10}
            why="Add a title and describe the scope."
            busy={act.busy}
          >
            Open audit
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={list} empty={<Empty>No audits.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No audits yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3"
                >
                  <div>
                    <p className="font-medium">{a.title}</p>
                    <p className="text-xs text-ink/65">
                      Lead {a.lead} · {a.findings} findings ({a.unverified} not verified) ·{" "}
                      {a.evidenceOutstanding} evidence outstanding
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    <Pill text={words(a.status)} tone={statusTone(a.status)} />
                    <button
                      type="button"
                      className="min-h-[44px] px-2 text-sm text-navy underline"
                      onClick={() => setOpen(a.id)}
                    >
                      Open
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function MyTasks() {
  const ev = useGet<
    {
      id: string;
      audit: string;
      description: string;
      dueDate: string;
      status: string;
      reviewNote: string;
      overdue: boolean;
    }[]
  >(`${BASE}/my/evidence`);
  const fi = useGet<
    {
      id: string;
      title: string;
      detail: string;
      severity: string;
      status: string;
      verifyNote: string;
    }[]
  >(`${BASE}/my/findings`);
  const [url, setUrl] = useState<Record<string, string>>({});
  const [txt, setTxt] = useState<Record<string, string>>({});
  const act = useAction(() => {
    ev.reload();
    fi.reload();
  });
  return (
    <div className="space-y-4">
      <section aria-label="Evidence asked of me">
        <h3 className="mb-2 font-medium">Evidence asked of me</h3>
        <Loaded q={ev} empty={<Empty>Nothing asked of you.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nothing asked of you.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.id} className="border border-line bg-white p-3 text-sm">
                    <p>
                      <strong>{r.description}</strong> ({r.audit}) — due {day(r.dueDate)}
                      {r.overdue ? " · overdue" : ""}{" "}
                      <Pill text={words(r.status)} tone={statusTone(r.status)} />
                    </p>
                    {r.reviewNote && <p className="text-ink/70">Auditor: {r.reviewNote}</p>}
                    {["requested", "rejected"].includes(r.status) && (
                      <div className="mt-2 space-y-2">
                        <TextBox
                          label="Link to the evidence"
                          value={url[r.id] ?? ""}
                          onChange={(v) => setUrl({ ...url, [r.id]: v })}
                          placeholder="https://…"
                        />
                        <TextBox
                          label="Comment (optional)"
                          value={txt[r.id] ?? ""}
                          onChange={(v) => setTxt({ ...txt, [r.id]: v })}
                        />
                        <ActionButton
                          onClick={() =>
                            void act.run(
                              `${BASE}/evidence/${r.id}/provide`,
                              "POST",
                              { url: url[r.id], response: txt[r.id] },
                              "Evidence sent.",
                            )
                          }
                          disabled={!/^https?:\/\//i.test(url[r.id] ?? "")}
                          why="Paste a link starting with http:// or https://."
                          busy={act.busy}
                        >
                          Send evidence
                        </ActionButton>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </section>
      <section aria-label="Findings I own">
        <h3 className="mb-2 font-medium">Findings I own</h3>
        <Loaded q={fi} empty={<Empty>No findings assigned to you.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No findings assigned to you.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((f) => (
                  <li key={f.id} className="border border-line bg-white p-3 text-sm">
                    <p>
                      <strong>{f.title}</strong>{" "}
                      <Pill text={words(f.status)} tone={statusTone(f.status)} />
                    </p>
                    <p>{f.detail}</p>
                    {f.verifyNote && <p className="text-ink/70">Auditor: {f.verifyNote}</p>}
                    {["open", "reopened"].includes(f.status) && (
                      <div className="mt-2 space-y-2">
                        <TextArea
                          label="What did you do to fix it?"
                          value={txt[f.id] ?? ""}
                          onChange={(v) => setTxt({ ...txt, [f.id]: v })}
                          rows={2}
                        />
                        <ActionButton
                          onClick={() =>
                            void act.run(
                              `${BASE}/findings/${f.id}/address`,
                              "POST",
                              { note: txt[f.id] },
                              "Sent for verification.",
                            )
                          }
                          disabled={(txt[f.id] ?? "").trim().length < 15}
                          why="Describe the fix (15+ characters)."
                          busy={act.busy}
                        >
                          Mark as fixed
                        </ActionButton>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </section>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

export default function AuditDeskScreen() {
  const [tab, setTab] = useState("tasks");
  const controls = useGet<Control[]>(`${BASE}/controls`);
  const list = controls.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit desk"
        intro="Controls, audits, evidence and findings. Fixes are verified by the lead auditor, never by the person who owns them."
      />
      <Tabs
        label="Audit desk"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "tasks", label: "My tasks" },
          { id: "audits", label: "Audits" },
          { id: "controls", label: "Control library" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "tasks" ? (
          <MyTasks />
        ) : tab === "audits" ? (
          <Audits controls={list} />
        ) : (
          <Controls />
        )}
      </TabPanel>
    </div>
  );
}
