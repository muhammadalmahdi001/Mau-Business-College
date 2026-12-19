// B4 DPR-042 — data-subject notification assessment: is a breach likely to harm people enough that they must be told, and has the ODPC 72-hour clock been met.
// Routes called: GET /registry-b4-dpr/notification-assessments[/incidents|/:id]; POST /notification-assessments, /:id/{reassess,decide,odpc,subjects-notified,close}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, toIso, when, words } from "../ui51";
import { Card, Check, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, NumberBox, SelectField } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b4-dpr";
type Factors = {
  encrypted: boolean;
  exfiltrated: boolean;
  sensitive: boolean;
  childrenInvolved: boolean;
  publiclyExposed: boolean;
  malicious: boolean;
  mitigated: boolean;
  recoverable: boolean;
};
type Group = { group: string; count: number };
type Clock = { hoursLeft: number; state: "met" | "overdue" | "due_soon" | "open" };
type NA = {
  id: string;
  code: string;
  title: string;
  summary: string;
  incidentRef: string | null;
  discoveredAt: string;
  containedAt: string | null;
  dataCategories: string[];
  subjectGroups: Group[];
  totalSubjects: number;
  factors: Factors;
  score: number;
  recommendation: string;
  reasons: string[];
  decision: string;
  decisionRationale: string | null;
  decidedBy: string;
  odpcDeadline: string;
  odpcNotifiedAt: string | null;
  odpcReference: string | null;
  clock: Clock;
  subjectsNotifiedAt: string | null;
  subjectsNotice: string | null;
  status: string;
  createdBy: string;
};
type Detail = NA & {
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
  categoryOptions: string[];
};
type Incident = {
  id: string;
  ref: string;
  title: string;
  description: string;
  detectedAt: string;
  containedAt: string | null;
  assessed: boolean;
};
const REC: Record<string, string> = {
  notify_subjects: "Tell the people affected, and the ODPC",
  notify_odpc_only: "Tell the ODPC only",
  no_notification: "No notification needed",
  need_more_information: "More information needed",
  pending: "Pending",
};
const FACTOR_LABEL: [keyof Factors, string][] = [
  ["encrypted", "The data was encrypted"],
  ["exfiltrated", "The data left our control (copied or taken)"],
  ["sensitive", "Sensitive data is involved"],
  ["childrenInvolved", "Children's data is involved"],
  ["publiclyExposed", "The data was publicly exposed"],
  ["malicious", "The cause was deliberate or malicious"],
  ["mitigated", "The risk has been reduced (passwords reset, copies recovered)"],
  ["recoverable", "The data can be recovered"],
];
const NO_FACTORS: Factors = {
  encrypted: false,
  exfiltrated: false,
  sensitive: false,
  childrenInvolved: false,
  publiclyExposed: false,
  malicious: false,
  mitigated: false,
  recoverable: false,
};
const CATS = [
  "contact",
  "identity",
  "academic",
  "financial",
  "health",
  "children",
  "employment",
  "disciplinary",
  "biometric",
  "login",
];
const clockText = (c: Clock) =>
  c.state === "met"
    ? "ODPC told in time"
    : c.state === "overdue"
      ? `ODPC deadline passed ${Math.abs(c.hoursLeft)} hours ago`
      : `${c.hoursLeft} hours left to tell the ODPC`;
const clockTone = (c: Clock) =>
  (c.state === "overdue"
    ? "danger"
    : c.state === "due_soon"
      ? "warn"
      : c.state === "met"
        ? "ok"
        : "neutral") as "ok";

export default function NotificationAssessmentScreen() {
  const [tab, setTab] = useState("list");
  const [open, setOpen] = useState<string | null>(null);
  const list = useGet<{
    items: NA[];
    tally: { open: number; awaitingDecision: number; odpcOverdue: number; dueSoon: number };
  }>(`${BASE}/notification-assessments`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data-subject notification"
        intro="When personal data is lost or exposed, the Data Protection Act expects the ODPC to be told within 72 hours of becoming aware, and the people affected to be told without unreasonable delay when the risk to them is high. This desk scores each incident from what happened and records the decision and the notices. The scoring is a guide: the Principal makes the decision."
      />
      <Loaded q={list}>
        {(d) => (
          <FigureRow>
            <Figure label="Open assessments" value={d.tally.open} />
            <Figure
              label="Waiting for a decision"
              value={d.tally.awaitingDecision}
              tone={d.tally.awaitingDecision ? "warn" : "ok"}
            />
            <Figure
              label="ODPC deadline due within 24 hours"
              value={d.tally.dueSoon}
              tone={d.tally.dueSoon ? "warn" : "ok"}
            />
            <Figure
              label="ODPC deadline missed"
              value={d.tally.odpcOverdue}
              tone={d.tally.odpcOverdue ? "danger" : "ok"}
            />
          </FigureRow>
        )}
      </Loaded>
      <Tabs
        label="Notification assessments"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "list", label: "Assessments" },
          { id: "new", label: "Assess an incident" },
        ]}
      />
      {tab === "list" && (
        <TabPanel id="list">
          <Loaded q={list} empty={<Empty>None yet.</Empty>}>
            {(d) =>
              d.items.length === 0 ? (
                <Empty>No incident has been assessed yet.</Empty>
              ) : (
                <Table rows={d.items} onOpen={setOpen} />
              )
            }
          </Loaded>
          {open && (
            <AssessmentDetail
              key={open}
              id={open}
              onClose={() => setOpen(null)}
              onChanged={list.reload}
            />
          )}
        </TabPanel>
      )}
      {tab === "new" && (
        <TabPanel id="new">
          <AssessmentForm
            onDone={(id) => {
              list.reload();
              setTab("list");
              setOpen(id);
            }}
          />
        </TabPanel>
      )}
    </div>
  );
}

function Table({ rows, onOpen }: { rows: NA[]; onOpen: (id: string) => void }) {
  const cols: Column<NA>[] = [
    {
      key: "code",
      head: "Reference",
      cell: (a) => (
        <button type="button" className="underline" onClick={() => onOpen(a.id)}>
          {a.code}
        </button>
      ),
      sort: (a) => a.code,
    },
    { key: "title", head: "Incident", cell: (a) => a.title },
    {
      key: "people",
      head: "People",
      cell: (a) => a.totalSubjects.toLocaleString(),
      sort: (a) => a.totalSubjects,
      align: "right",
    },
    { key: "score", head: "Score", cell: (a) => a.score, sort: (a) => a.score, align: "right" },
    {
      key: "rec",
      head: "Recommended",
      cell: (a) => REC[a.recommendation] ?? words(a.recommendation),
    },
    {
      key: "clock",
      head: "ODPC clock",
      cell: (a) => <ToneBadge text={clockText(a.clock)} tone={clockTone(a.clock)} />,
    },
    { key: "status", head: "Stage", cell: (a) => words(a.status), sort: (a) => a.status },
  ];
  return (
    <DataTable caption="Notification assessments" columns={cols} rows={rows} rowKey={(a) => a.id} />
  );
}

type FormState = {
  title: string;
  summary: string;
  incidentId: string;
  discovered: string;
  contained: string;
  cats: string[];
  groups: { group: string; count: string }[];
  factors: Factors;
};
const blank = (): FormState => ({
  title: "",
  summary: "",
  incidentId: "",
  discovered: "",
  contained: "",
  cats: [],
  groups: [{ group: "", count: "" }],
  factors: { ...NO_FACTORS },
});
const bodyOf = (f: FormState) => ({
  title: f.title,
  summary: f.summary,
  incidentId: f.incidentId || null,
  discoveredAt: toIso(f.discovered),
  containedAt: f.contained ? toIso(f.contained) : null,
  dataCategories: f.cats,
  subjectGroups: f.groups
    .filter((g) => g.group.trim())
    .map((g) => ({ group: g.group.trim(), count: Math.max(0, Math.floor(Number(g.count) || 0)) })),
  factors: f.factors,
});
const problem = (f: FormState) =>
  f.title.trim().length < 5
    ? "Give a short title."
    : f.summary.trim().length < 20
      ? "Describe what happened (at least 20 characters)."
      : !f.discovered
        ? "Say when it was discovered."
        : !f.cats.length
          ? "Tick the kinds of data involved."
          : !f.groups.some((g) => g.group.trim() && Number(g.count) > 0)
            ? "Add at least one group of people with a number."
            : "";
const local = (iso: string | null) =>
  iso
    ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";

function Form({
  f,
  setF,
  incidents,
}: {
  f: FormState;
  setF: (f: FormState) => void;
  incidents?: Incident[];
}) {
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF({ ...f, [k]: v });
  return (
    <div className="max-w-3xl space-y-3">
      {incidents && (
        <SelectField
          label="Security incident (optional)"
          value={f.incidentId}
          blank="Not linked to a logged incident"
          hint="Incidents marked as affecting personal data."
          onChange={(id) => {
            const i = incidents.find((x) => x.id === id);
            setF({
              ...f,
              incidentId: id,
              title: i && !f.title ? i.title : f.title,
              summary: i && !f.summary ? i.description.slice(0, 1000) : f.summary,
              discovered: i && !f.discovered ? local(i.detectedAt) : f.discovered,
              contained: i?.containedAt && !f.contained ? local(i.containedAt) : f.contained,
            });
          }}
          options={incidents
            .filter((i) => !i.assessed)
            .map((i) => ({ id: i.id, label: `${i.ref}: ${i.title}` }))}
        />
      )}
      <Field label="Title" value={f.title} onChange={(v) => set("title", v)} max={200} />
      <Field
        label="What happened"
        value={f.summary}
        onChange={(v) => set("summary", v)}
        area
        max={4000}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Discovered at"
          type="datetime-local"
          value={f.discovered}
          onChange={(v) => set("discovered", v)}
          hint="The 72-hour clock starts here."
        />
        <Field
          label="Contained at (if it is)"
          type="datetime-local"
          value={f.contained}
          onChange={(v) => set("contained", v)}
        />
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Kinds of data involved</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-3">
          {CATS.map((c) => (
            <Check
              key={c}
              label={words(c)}
              checked={f.cats.includes(c)}
              onChange={(on) => set("cats", on ? [...f.cats, c] : f.cats.filter((x) => x !== c))}
            />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium">Who is affected</legend>
        {f.groups.map((g, i) => (
          <div key={i} className="mt-2 flex flex-wrap items-end gap-3">
            <Field
              label={`Group ${i + 1}`}
              value={g.group}
              onChange={(v) =>
                set(
                  "groups",
                  f.groups.map((x, j) => (j === i ? { ...x, group: v } : x)),
                )
              }
              placeholder="Applicants, students, staff…"
            />
            <NumberBox
              label="Number of people"
              value={g.count}
              onChange={(v) =>
                set(
                  "groups",
                  f.groups.map((x, j) => (j === i ? { ...x, count: v } : x)),
                )
              }
            />
            {f.groups.length > 1 && (
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() =>
                  set(
                    "groups",
                    f.groups.filter((_, j) => j !== i),
                  )
                }
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="mt-2 min-h-[44px] text-sm underline"
          onClick={() => set("groups", [...f.groups, { group: "", count: "" }])}
        >
          Add another group
        </button>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium">What we know</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {FACTOR_LABEL.map(([k, label]) => (
            <Check
              key={k}
              label={label}
              checked={f.factors[k]}
              onChange={(on) => set("factors", { ...f.factors, [k]: on })}
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function AssessmentForm({ onDone }: { onDone: (id: string) => void }) {
  const incidents = useGet<Incident[]>(`${BASE}/notification-assessments/incidents`);
  const [f, setF] = useState<FormState>(blank());
  const [saved, setSaved] = useState<{ id: string; score: number; recommendation: string } | null>(
    null,
  );
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const why = problem(f);
  async function save() {
    setBusy(true);
    setErr("");
    try {
      setSaved(
        await apiFetch<{ id: string; score: number; recommendation: string }>(
          `${BASE}/notification-assessments`,
          { method: "POST", body: JSON.stringify(bodyOf(f)) },
        ),
      );
    } catch (e) {
      setErr((e as Error).message || "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  if (saved)
    return (
      <Card title="Assessment saved" tone="ok">
        <p className="text-sm">
          Score {saved.score}. Recommendation: <strong>{REC[saved.recommendation]}</strong>. The
          Principal has been told it needs a decision.
        </p>
        <div className="mt-3">
          <ActionButton onClick={() => onDone(saved.id)}>Open it</ActionButton>
        </div>
      </Card>
    );
  return (
    <div className="space-y-3">
      <Loaded q={incidents}>{(inc) => <Form f={f} setF={setF} incidents={inc} />}</Loaded>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton busy={busy} disabled={!!why} why={why} onClick={() => void save()}>
          Score and save
        </ActionButton>
        <Notice err={err} />
      </div>
    </div>
  );
}

// B8 DPR-041: the notice the ODPC must receive within 72 hours, arranged from this assessment, with what is still missing.
type OdpcDraft = {
  subject: string;
  text: string;
  missing: string[];
  late: boolean;
  hoursLate: number;
};
function OdpcNoticeBox({ id }: { id: string }) {
  const [d, setD] = useState<OdpcDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  async function prepare() {
    setBusy(true);
    setErr("");
    setCopied(false);
    try {
      setD(await apiFetch<OdpcDraft>(`${BASE}/notification-assessments/${id}/odpc-draft`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not prepare the notice.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(d.text);
      setCopied(true);
    } catch {
      setErr("Could not copy. Select the text and copy it by hand.");
    }
  }
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <ActionButton kind="plain" busy={busy} onClick={() => void prepare()}>
        {d ? "Refresh the ODPC notice" : "Prepare the ODPC notice"}
      </ActionButton>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {d && (
        <div className="space-y-2">
          {d.missing.length > 0 ? (
            <Banner
              tone="warn"
              title={`${d.missing.length} thing${d.missing.length === 1 ? "" : "s"} to complete before you send it`}
            >
              <ul className="list-disc pl-5 text-sm">
                {d.missing.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </Banner>
          ) : (
            <Banner tone="ok" title="Nothing is missing from this notice">
              Read it through before you send it.
            </Banner>
          )}
          <label className="block text-sm font-medium" htmlFor={`odpc-${id}`}>
            Notice to the ODPC (read only; copy it into the ODPC's reporting form or email)
          </label>
          <textarea
            id={`odpc-${id}`}
            readOnly
            rows={16}
            className="input w-full font-mono text-xs"
            value={d.text}
          />
          <ActionButton kind="plain" onClick={() => void copy()}>
            Copy the notice
          </ActionButton>
          {copied && (
            <span role="status" className="ml-2 text-sm">
              Copied.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
function AssessmentDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<Detail>(`${BASE}/notification-assessments/${id}`);
  const [decision, setDecision] = useState("");
  const [why, setWhy] = useState("");
  const [ref, setRef] = useState("");
  const [at, setAt] = useState("");
  const [notice, setNotice] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [edit, setEdit] = useState<FormState | null>(null);
  const act = useAction(() => {
    setEdit(null);
    q.reload();
    onChanged();
  });
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/notification-assessments/${id}/${p}`, "POST", body, ok);
  return (
    <Loaded q={q}>
      {(a) => (
        <Card
          title={`${a.code}: ${a.title}`}
          action={
            <button type="button" className="text-sm underline" onClick={onClose}>
              Close
            </button>
          }
        >
          <Banner
            tone={clockTone(a.clock) === "ok" ? "ok" : clockTone(a.clock)}
            title={clockText(a.clock)}
          >
            Deadline {when(a.odpcDeadline)}
            {a.odpcReference ? ` · ODPC reference ${a.odpcReference}` : ""}
          </Banner>
          <p className="mt-2 text-sm">{a.summary}</p>
          <p className="mt-1 text-sm text-ink/70">
            {a.totalSubjects.toLocaleString()} people (
            {a.subjectGroups.map((g) => `${g.group}: ${g.count}`).join(", ")}) · data:{" "}
            {a.dataCategories.map(words).join(", ")}
          </p>
          <div className="mt-3 border p-3">
            <p className="text-sm font-medium">
              Score {a.score} · {REC[a.recommendation]}
            </p>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {a.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
          {a.decision !== "pending" && (
            <p className="mt-2 text-sm">
              Decision: <strong>{REC[a.decision]}</strong> by {a.decidedBy}. {a.decisionRationale}
            </p>
          )}
          {["draft", "assessed"].includes(a.status) && (
            <div className="mt-3 space-y-3 border-t pt-3">
              {!edit ? (
                <ActionButton
                  kind="plain"
                  onClick={() =>
                    setEdit({
                      title: a.title,
                      summary: a.summary,
                      incidentId: a.incidentRef ?? "",
                      discovered: local(a.discoveredAt),
                      contained: local(a.containedAt),
                      cats: a.dataCategories,
                      groups: a.subjectGroups.map((g) => ({
                        group: g.group,
                        count: String(g.count),
                      })),
                      factors: a.factors,
                    })
                  }
                >
                  Change the facts and re-score
                </ActionButton>
              ) : (
                <>
                  <Form f={edit} setF={setEdit} />
                  <ActionButton
                    busy={act.busy}
                    disabled={!!problem(edit)}
                    why={problem(edit)}
                    onClick={() => post("reassess", bodyOf(edit), "Re-scored.")}
                  >
                    Save and re-score
                  </ActionButton>
                </>
              )}
            </div>
          )}
          {a.status === "assessed" && (
            <div className="mt-3 space-y-3 border-t pt-3">
              <SelectField
                label="Decision (Principal or Deputy Principal)"
                value={decision}
                onChange={setDecision}
                blank="Choose…"
                options={[
                  { id: "notify_subjects", label: REC.notify_subjects },
                  { id: "notify_odpc_only", label: REC.notify_odpc_only },
                  { id: "no_notification", label: REC.no_notification },
                ]}
              />
              <Field
                label="Rationale"
                value={why}
                onChange={setWhy}
                area
                rows={2}
                max={2000}
                hint={
                  decision && decision !== a.recommendation
                    ? "You are choosing something other than the recommendation. Explain why."
                    : undefined
                }
              />
              <ActionButton
                busy={act.busy}
                disabled={!decision || why.trim().length < 15}
                why="Choose an outcome and give a rationale."
                onClick={() => post("decide", { decision, rationale: why }, "Decision recorded.")}
              >
                Record decision
              </ActionButton>
            </div>
          )}
          {a.status === "decided" && a.decision !== "no_notification" && !a.odpcNotifiedAt && (
            <div className="mt-3 space-y-3 border-t pt-3">
              <Field
                label="ODPC acknowledgement reference"
                value={ref}
                onChange={setRef}
                max={100}
              />
              <Field
                label="Time the ODPC was told"
                type="datetime-local"
                value={at}
                onChange={setAt}
              />
              <ActionButton
                busy={act.busy}
                disabled={ref.trim().length < 3 || !at}
                why="Enter the reference and time."
                onClick={() =>
                  post(
                    "odpc",
                    { reference: ref, notifiedAt: toIso(at) },
                    "ODPC notification recorded.",
                  )
                }
              >
                Record ODPC notification
              </ActionButton>
            </div>
          )}
          {a.decision === "notify_subjects" && a.odpcNotifiedAt && !a.subjectsNotifiedAt && (
            <div className="mt-3 space-y-3 border-t pt-3">
              <Field
                label="Notice to the people affected (edit before sending)"
                value={notice || a.subjectsNotice || ""}
                onChange={setNotice}
                area
                rows={8}
                max={8000}
              />
              <ActionButton
                busy={act.busy}
                disabled={(notice || a.subjectsNotice || "").trim().length < 50}
                why="The notice needs at least 50 characters."
                onClick={() =>
                  post(
                    "subjects-notified",
                    { notice: notice || a.subjectsNotice },
                    "Recorded as sent to the people affected.",
                  )
                }
              >
                Record that people were told
              </ActionButton>
              <Hint>
                This records that you sent the notice. Send it through the usual notice channels.
              </Hint>
            </div>
          )}
          {a.status !== "draft" && <OdpcNoticeBox id={a.id} />}
          {a.status !== "closed" && a.status !== "draft" && a.status !== "assessed" && (
            <div className="mt-3 space-y-3 border-t pt-3">
              <Field
                label="Closing note (Principal)"
                value={closeNote}
                onChange={setCloseNote}
                max={1000}
              />
              <ActionButton
                busy={act.busy}
                disabled={closeNote.trim().length < 10}
                why="Write a closing note."
                onClick={() => post("close", { note: closeNote }, "Closed.")}
              >
                Close assessment
              </ActionButton>
            </div>
          )}
          <Notice msg={act.msg} err={act.err} />
          <ol className="mt-3 space-y-1 text-sm" aria-label="History">
            {a.events.map((x) => (
              <li key={x.id}>
                {when(x.at)} · {words(x.action)} · {x.by}
                {x.note ? ` — ${x.note}` : ""}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </Loaded>
  );
}
