// B10 — Registry change control: request → second-person approval → immutable version history; reconciliation of the live record against its history.
// Routes: GET /registry-b10-reg/catalogue, /students, /requests, /versions/:id, /reconciliation; POST /requests, /requests/:id/decide, /reconciliation/resolve
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone } from "../b9/b9ui";
import { Stats, Tbl } from "./b10ui";

const BASE = "/registry-b10-reg";
type Cat = {
  reasons: Record<string, { code: string; label: string }[]>;
  fields: Record<string, string>;
};
type Stu = { id: string; name: string; number: string; status: string }[];
type Req = {
  id: string;
  student: string;
  number: string;
  type: string;
  detail: string;
  effectiveDate: string;
  reason: string;
  reasonNote: string;
  field: string | null;
  newValue: string | null;
  status: string;
  requestedBy: string;
  decidedBy: string;
  decisionNote: string;
}[];
type Ver = {
  id: string;
  version: number;
  reasonCode: string;
  by: string;
  at: string;
  changed: { field: string; from: unknown; to: unknown }[];
}[];
type Rec = {
  checked: number;
  open: number;
  rows: {
    key: string;
    kind: string;
    student: string;
    number: string;
    detail: string;
    resolved: boolean;
    resolution: string | null;
    resolutionNote: string;
  }[];
};

function NewRequest({ onDone }: { onDone: () => void }) {
  const cat = useGet<Cat>(`${BASE}/catalogue`);
  const stu = useGet<Stu>(`${BASE}/students`);
  const [studentId, setStudentId] = useState("");
  const [type, setType] = useState("");
  const [reasonCode, setReason] = useState("");
  const [reasonNote, setNote] = useState("");
  const [detail, setDetail] = useState("");
  const [eff, setEff] = useState("");
  const [field, setField] = useState("");
  const [nv, setNv] = useState("");
  const act = useAction(() => {
    setDetail("");
    setNote("");
    setNv("");
    onDone();
  });
  return (
    <Loaded q={cat}>
      {(c) => (
        <Card title="Ask for a change to a learner's record">
          <div className="space-y-3">
            <Loaded q={stu}>
              {(s) => (
                <SelectField
                  label="Learner"
                  value={studentId}
                  onChange={setStudentId}
                  blank="Choose…"
                  options={s.map((x) => ({
                    id: x.id,
                    label: `${x.name} (${x.number}, ${words(x.status.toLowerCase())})`,
                  }))}
                />
              )}
            </Loaded>
            <SelectField
              label="Type of change"
              value={type}
              onChange={(v) => {
                setType(v);
                setReason("");
              }}
              blank="Choose…"
              options={Object.keys(c.reasons).map((k) => ({ id: k, label: words(k) }))}
            />
            {type && (
              <SelectField
                label="Reason"
                value={reasonCode}
                onChange={setReason}
                blank="Choose…"
                options={c.reasons[type].map((r) => ({ id: r.code, label: r.label }))}
              />
            )}
            {type === "correction" && (
              <>
                <SelectField
                  label="Detail to correct"
                  value={field}
                  onChange={setField}
                  blank="Choose…"
                  options={Object.entries(c.fields).map(([id, label]) => ({ id, label }))}
                />
                <TextBox label="Corrected value" value={nv} onChange={setNv} />
              </>
            )}
            <TextArea label="What is changing" value={detail} onChange={setDetail} />
            <TextBox label="Extra note (optional)" value={reasonNote} onChange={setNote} />
            <DateBox label="Effective date" value={eff} onChange={setEff} />
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/requests`,
                  "POST",
                  {
                    studentId,
                    type,
                    reasonCode,
                    reasonNote,
                    detail,
                    effectiveDate: eff,
                    field: field || undefined,
                    newValue: nv || undefined,
                  },
                  "Sent for approval. A second person must approve it before it changes the record.",
                )
              }
              disabled={
                !studentId ||
                !type ||
                !reasonCode ||
                detail.trim().length < 3 ||
                !eff ||
                (type === "correction" && (!field || !nv.trim()))
              }
              why="Choose the learner, type, reason and date, and say what is changing."
              busy={act.busy}
            >
              Send for approval
            </ActionButton>
            <Notice msg={act.msg} err={act.err} />
          </div>
        </Card>
      )}
    </Loaded>
  );
}

function Requests({ reloadKey, bump }: { reloadKey: number; bump: () => void }) {
  const q = useGet<Req>(`${BASE}/requests?k=${reloadKey}`);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = useAction(() => {
    q.reload();
    bump();
  });
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No change requests yet.</Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className="border border-line bg-white p-3 text-sm">
                <p>
                  <strong>{r.student}</strong> ({r.number}) · {words(r.type)} · {r.reason}{" "}
                  <Pill text={words(r.status)} tone={statusTone(r.status)} />
                </p>
                <p>
                  {r.detail}
                  {r.field ? ` — ${r.field} to “${r.newValue}”` : ""} · effective{" "}
                  {day(r.effectiveDate)}
                </p>
                <p className="text-xs text-ink/65">
                  Asked by {r.requestedBy}
                  {r.decidedBy ? ` · decided by ${r.decidedBy}` : ""}
                  {r.decisionNote ? ` — ${r.decisionNote}` : ""}
                </p>
                {r.status === "pending" && (
                  <div className="mt-2 space-y-2">
                    <TextBox
                      label={`Decision note for ${r.student}`}
                      value={notes[r.id] ?? ""}
                      onChange={(v) => setNotes((n) => ({ ...n, [r.id]: v }))}
                    />
                    <div className="flex gap-2">
                      <ActionButton
                        onClick={() =>
                          void act.run(
                            `${BASE}/requests/${r.id}/decide`,
                            "POST",
                            { approve: true, note: notes[r.id] ?? "" },
                            "Approved and applied.",
                          )
                        }
                        busy={act.busy}
                      >
                        Approve {r.student}
                      </ActionButton>
                      <ActionButton
                        kind="warn"
                        onClick={() =>
                          void act.run(
                            `${BASE}/requests/${r.id}/decide`,
                            "POST",
                            { approve: false, note: notes[r.id] ?? "" },
                            "Rejected.",
                          )
                        }
                        busy={act.busy}
                      >
                        Reject {r.student}
                      </ActionButton>
                    </div>
                  </div>
                )}
              </li>
            ))}
            <li>
              <Notice msg={act.msg} err={act.err} />
            </li>
          </ul>
        )
      }
    </Loaded>
  );
}

function History({ reloadKey }: { reloadKey: number }) {
  const stu = useGet<Stu>(`${BASE}/students`);
  const [id, setId] = useState("");
  return (
    <div className="space-y-3">
      <Loaded q={stu}>
        {(s) => (
          <SelectField
            label="Show history for"
            value={id}
            onChange={setId}
            blank="Choose a learner…"
            options={s.map((x) => ({ id: x.id, label: `${x.name} (${x.number})` }))}
          />
        )}
      </Loaded>
      {id && <Versions key={`${id}-${reloadKey}`} id={id} />}
    </div>
  );
}
function Versions({ id }: { id: string }) {
  const q = useGet<Ver>(`${BASE}/versions/${id}`);
  return (
    <Loaded q={q}>
      {(v) => (
        <Tbl
          caption="Record versions"
          empty="No versions yet. The first approved change creates version 1 (the record as it was) and version 2."
          rows={v}
          cols={[
            { head: "Version", cell: (r) => `v${r.version}` },
            { head: "Reason", cell: (r) => r.reasonCode },
            { head: "By", cell: (r) => r.by },
            { head: "When", cell: (r) => day(r.at) },
            {
              head: "What changed",
              cell: (r) =>
                r.changed.length
                  ? r.changed
                      .map((c) => `${c.field}: ${String(c.from)} → ${String(c.to)}`)
                      .join("; ")
                  : "Starting point",
            },
          ]}
        />
      )}
    </Loaded>
  );
}

type Ver2 = {
  valid: boolean;
  message?: string;
  reference?: string;
  student?: string;
  number?: string;
  term?: string;
  version?: number;
  status?: string;
  issuedAt?: string;
  units?: { code: string; credits: number }[];
  totalCredits?: number;
  stillMatchesRegistration?: boolean;
};
function VerifySlip() {
  const [ref, setRef] = useState("");
  const [res, setRes] = useState<Ver2 | null>(null);
  const [err, setErr] = useState("");
  const go = async () => {
    setErr("");
    setRes(null);
    try {
      const { apiFetch } = await import("../../../lib/api");
      setRes(
        (await apiFetch(
          `/registry-b10-engage/slip/verify?reference=${encodeURIComponent(ref.trim())}`,
        )) as Ver2,
      );
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Card title="Check a registration slip">
      <div className="space-y-3">
        <TextBox label="Slip reference" value={ref} onChange={setRef} />
        <ActionButton
          onClick={() => void go()}
          disabled={ref.trim().length < 5}
          why="Enter the reference printed on the slip."
        >
          Check slip
        </ActionButton>
        <Notice err={err} />
        {res &&
          (res.valid ? (
            <div className="text-sm">
              <p>
                <Pill
                  text={res.status === "current" ? "Genuine and current" : "Genuine but replaced"}
                  tone={res.status === "current" ? "ok" : "warn"}
                />{" "}
                {res.student} ({res.number}) · {res.term} · version {res.version}
              </p>
              <p>
                {res.units?.map((u) => u.code).join(", ")} — {res.totalCredits} credits
              </p>
              <p>
                {res.stillMatchesRegistration
                  ? "Matches the learner's registration today."
                  : "The learner's registration has changed since this slip was issued."}
              </p>
            </div>
          ) : (
            <p role="alert" className="text-sm text-red-700">
              {res.message}
            </p>
          ))}
      </div>
    </Card>
  );
}

function Reconcile({ reloadKey }: { reloadKey: number }) {
  const q = useGet<Rec>(`${BASE}/reconciliation?k=${reloadKey}`);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = useAction(() => q.reload());
  return (
    <Loaded q={q}>
      {(r) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "Records checked", value: r.checked },
              { label: "Open discrepancies", value: r.open, tone: r.open ? "danger" : "ok" },
            ]}
          />
          {r.rows.length === 0 && <Empty>The live records agree with their history.</Empty>}
          <ul className="space-y-2">
            {r.rows.map((x) => (
              <li key={x.key} className="border border-line bg-white p-3 text-sm">
                <p>
                  <strong>{x.student}</strong> ({x.number}) · {words(x.kind)}{" "}
                  <Pill text={x.resolved ? "Resolved" : "Open"} tone={x.resolved ? "ok" : "warn"} />
                </p>
                <p>{x.detail}</p>
                {x.resolved ? (
                  <p className="text-xs text-ink/65">
                    {words(x.resolution ?? "")}
                    {x.resolutionNote ? ` — ${x.resolutionNote}` : ""}
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <TextBox
                      label={`Why this record is right as it is (${x.student}, ${x.kind})`}
                      value={notes[x.key] ?? ""}
                      onChange={(v) => setNotes((n) => ({ ...n, [x.key]: v }))}
                    />
                    <div className="flex flex-wrap gap-2">
                      <ActionButton
                        kind="plain"
                        onClick={() =>
                          void act.run(
                            `${BASE}/reconciliation/resolve`,
                            "POST",
                            { key: x.key, resolution: "accepted_as_is", note: notes[x.key] ?? "" },
                            "Marked as correct.",
                          )
                        }
                        busy={act.busy}
                      >
                        Accept as correct: {x.student} {words(x.kind)}
                      </ActionButton>
                      {x.kind === "unversioned_edit" && (
                        <ActionButton
                          kind="plain"
                          onClick={() =>
                            void act.run(
                              `${BASE}/reconciliation/resolve`,
                              "POST",
                              { key: x.key, resolution: "baselined", note: notes[x.key] ?? "" },
                              "Saved as a new version.",
                            )
                          }
                          busy={act.busy}
                        >
                          Save as new version: {x.student}
                        </ActionButton>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </Loaded>
  );
}

export default function RegistryControlScreen() {
  const [tab, setTab] = useState("new");
  const [k, setK] = useState(0);
  const bump = () => setK((n) => n + 1);
  const tabs = [
    { id: "new", label: "Ask for a change" },
    { id: "requests", label: "Approvals" },
    { id: "history", label: "Version history" },
    { id: "reconcile", label: "Reconciliation" },
    { id: "slip", label: "Check a slip" },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Registry change control"
        intro="Every change to a learner's record needs a reason and a second person's approval. Each approved change saves a permanent version."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Registry change control sections" />
      <TabPanel id={tab}>
        {tab === "new" && <NewRequest onDone={bump} />}
        {tab === "requests" && <Requests reloadKey={k} bump={bump} />}
        {tab === "history" && <History reloadKey={k} />}
        {tab === "reconcile" && <Reconcile reloadKey={k} />}
        {tab === "slip" && <VerifySlip />}
      </TabPanel>
    </div>
  );
}
