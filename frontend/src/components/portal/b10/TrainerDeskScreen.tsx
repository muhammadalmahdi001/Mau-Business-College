// B10 — Trainer desk: qualification status, peer quality-review tasks, learner records with access history, attachment coordination for own learners.
// Routes called: GET /registry-b10-trainer/qualification, /tasks, /students, /access-history, /placements; POST /students/:id/open, /placements/:id/visit; POST /quality-reviews/:id/action
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, statusTone, toDayIso } from "../b9/b9ui";
import { apiFetch } from "../../../lib/api";
import { Stats, Tbl } from "./b10ui";

const BASE = "/registry-b10-trainer";
type Qual = {
  name: string;
  department: string;
  courses: number;
  good: boolean;
  summary: string;
  items: { key: string; label: string; status: string; detail: string }[];
};
type Tasks = {
  open: number;
  rows: {
    id: string;
    title: string;
    subject: string;
    status: string;
    due: string | null;
    overdue: boolean;
    conflict: boolean;
    evidence: number;
    decisionNote: string;
  }[];
};
type Stu = { id: string; name: string; number: string; courses: string[] }[];
type Hist = {
  total: number;
  refused: number;
  rows: { id: string; at: string; student: string; number: string; purpose: string }[];
};
type Place = {
  needAttention: number;
  rows: {
    id: string;
    student: string;
    employer: string;
    supervisor: string;
    end: string;
    status: string;
    flags: string[];
    visits: { on: string; kind: string; outcome: string; note: string }[];
  }[];
};
const tone = (s: string) =>
  (s === "ok" ? "ok" : s === "due_soon" ? "warn" : "danger") as "ok" | "warn" | "danger";
const label = (s: string) =>
  ({ ok: "OK", due_soon: "Due soon", expired: "Expired", missing: "Action needed" })[s] ?? s;

function TaskCard({ t, reload }: { t: Tasks["rows"][number]; reload: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    reload();
  });
  const run = (action: string, ok: string) =>
    void act.run(`/quality-reviews/${t.id}/action`, "POST", { action, note }, ok);
  const needNote = note.trim().length < 10;
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{t.title}</p>
          <p className="text-xs text-ink/65">
            {t.subject} · due {day(t.due)}
          </p>
        </div>
        <span className="flex gap-1">
          <Pill text={words(t.status)} tone={statusTone(t.status)} />
          {t.overdue && <Pill text="Overdue" tone="danger" />}
          {t.conflict && <Pill text="You teach this course" tone="warn" />}
        </span>
      </div>
      {t.conflict ? (
        <p className="mt-2 text-sm">
          You cannot review a course you teach. Ask the quality office to reassign this task.
        </p>
      ) : (
        ["requested", "in_review", "changes_requested"].includes(t.status) && (
          <div className="mt-2 space-y-2">
            {t.status === "requested" && (
              <ActionButton
                onClick={() => run("start", "Review started.")}
                busy={act.busy}
              >{`Start review: ${t.subject}`}</ActionButton>
            )}
            {t.status === "in_review" && (
              <>
                <TextArea
                  label={`Your finding for ${t.subject}`}
                  value={note}
                  onChange={setNote}
                  rows={2}
                />
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    onClick={() => run("approve", "Review approved.")}
                    disabled={needNote}
                    why="Write at least 10 characters."
                    busy={act.busy}
                  >{`Approve ${t.subject}`}</ActionButton>
                  <ActionButton
                    kind="plain"
                    onClick={() => run("request_changes", "Changes requested.")}
                    disabled={needNote}
                    why="Write at least 10 characters."
                    busy={act.busy}
                  >{`Request changes to ${t.subject}`}</ActionButton>
                </div>
              </>
            )}
            <Notice msg={act.msg} err={act.err} />
          </div>
        )
      )}
      {t.decisionNote && <p className="mt-2 text-sm">Decision note: {t.decisionNote}</p>}
    </li>
  );
}

function Records() {
  const stu = useGet<Stu>(`${BASE}/students`);
  const [id, setId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [rec, setRec] = useState<null | {
    name: string;
    number: string;
    programme: string;
    status: string;
    intake: string;
    courses: string[];
    attendancePct: number | null;
  }>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    setErr("");
    setRec(null);
    try {
      setRec(
        await apiFetch(`${BASE}/students/${id}/open`, {
          method: "POST",
          body: JSON.stringify({ purpose }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <Card title="Open a learner's record">
        <div className="space-y-3">
          <p className="text-sm text-ink/70">
            Only learners on your courses are available. Every time you open a record it is logged
            with your reason.
          </p>
          <Loaded q={stu}>
            {(s) => (
              <SelectField
                label="Learner"
                value={id}
                onChange={setId}
                blank="Choose…"
                options={s.map((x) => ({ id: x.id, label: `${x.name} (${x.number})` }))}
              />
            )}
          </Loaded>
          <TextArea
            label="Why are you opening this record?"
            value={purpose}
            onChange={setPurpose}
            rows={2}
          />
          <ActionButton
            onClick={() => void open()}
            disabled={!id || purpose.trim().length < 10}
            why="Choose a learner and give a reason (10+ characters)."
            busy={busy}
          >
            Open record
          </ActionButton>
          <Notice msg="" err={err} />
        </div>
      </Card>
      {rec && (
        <Card title={rec.name}>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>Number</dt>
            <dd>{rec.number}</dd>
            <dt>Programme</dt>
            <dd>{rec.programme}</dd>
            <dt>Status</dt>
            <dd>{words(rec.status)}</dd>
            <dt>Intake</dt>
            <dd>{rec.intake}</dd>
            <dt>Your courses</dt>
            <dd>{rec.courses.join(", ")}</dd>
            <dt>Attendance in your courses</dt>
            <dd>{rec.attendancePct == null ? "none recorded" : `${rec.attendancePct}%`}</dd>
          </dl>
        </Card>
      )}
    </div>
  );
}

function History() {
  const hist = useGet<Hist>(`${BASE}/access-history`); // fetched fresh each time the tab opens
  return (
    <Loaded q={hist}>
      {(h) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "Records you opened", value: h.total },
              { label: "Attempts refused", value: h.refused, tone: h.refused ? "warn" : "ok" },
            ]}
          />
          <Tbl
            caption="Record access history"
            empty="You have not opened any learner records."
            rows={h.rows}
            cols={[
              { head: "When", cell: (r) => day(r.at) },
              { head: "Learner", cell: (r) => `${r.student} (${r.number})` },
              { head: "Reason you gave", cell: (r) => r.purpose },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}

function LmsHandoff() {
  const q = useGet<{ configured: boolean; url: string | null }>("/registry-b12/lms-link");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    setErr("");
    try {
      const { apiFetch } = await import("../../../lib/api");
      const r = await apiFetch<{ url: string }>("/registry-b12/lms-handoff", {
        method: "POST",
        body: "{}",
      });
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Loaded q={q}>
      {(l) => (
        <div className="space-y-3">
          <p className="text-sm">
            Open your courses in the LMS without signing in again. The link works once and only for
            a minute.
          </p>
          {!l.configured && (
            <p role="alert" className="text-sm text-red-700">
              The LMS address has not been set. Ask the ICT office (Service assurance, LMS link).
            </p>
          )}
          <button
            type="button"
            disabled={!l.configured || busy}
            onClick={() => void go()}
            className="min-h-[44px] bg-navy px-3 text-sm text-white disabled:opacity-50"
          >
            {busy ? "Opening…" : "Open my LMS courses"}
          </button>
          {err && (
            <p role="alert" className="text-sm text-red-700">
              {err}
            </p>
          )}
        </div>
      )}
    </Loaded>
  );
}

export default function TrainerDeskScreen() {
  const [tab, setTab] = useState("qual");
  const qual = useGet<Qual>(tab === "qual" ? `${BASE}/qualification` : null);
  const tasks = useGet<Tasks>(tab === "tasks" ? `${BASE}/tasks` : null);
  const place = useGet<Place>(tab === "attach" ? `${BASE}/placements` : null);
  const [vis, setVis] = useState<Record<string, { on: string; outcome: string; note: string }>>({});
  const vAct = useAction(() => place.reload());
  return (
    <div className="space-y-4">
      <PageHeader
        title="Trainer desk"
        intro="Your standing, your review tasks, your learners' records and attachments."
      />
      <Tabs
        label="Trainer desk"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "qual", label: "My qualification" },
          { id: "tasks", label: "Review tasks" },
          { id: "records", label: "Learner records" },
          { id: "history", label: "Record access history" },
          { id: "attach", label: "Attachments" },
          { id: "lms", label: "Open the LMS" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "qual" && (
          <Loaded q={qual}>
            {(q) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    { label: "Standing", value: q.summary, tone: q.good ? "ok" : "warn" },
                    { label: "Courses you teach", value: q.courses },
                  ]}
                />
                <Tbl
                  caption="Qualification checklist"
                  empty="Nothing on file."
                  rows={q.items}
                  cols={[
                    { head: "Requirement", cell: (r) => r.label },
                    {
                      head: "Status",
                      cell: (r) => <Pill text={label(r.status)} tone={tone(r.status)} />,
                    },
                    { head: "Detail", cell: (r) => r.detail },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "tasks" && (
          <Loaded q={tasks}>
            {(t) =>
              t.rows.length === 0 ? (
                <Empty>No review tasks are assigned to you.</Empty>
              ) : (
                <div className="space-y-3">
                  <Stats items={[{ label: "Open tasks", value: t.open }]} />
                  <ul className="space-y-2">
                    {t.rows.map((r) => (
                      <TaskCard key={r.id} t={r} reload={tasks.reload} />
                    ))}
                  </ul>
                </div>
              )
            }
          </Loaded>
        )}
        {tab === "records" && <Records />}
        {tab === "history" && <History />}
        {tab === "lms" && <LmsHandoff />}
        {tab === "attach" && (
          <Loaded q={place}>
            {(p) =>
              p.rows.length === 0 ? (
                <Empty>None of your learners are on attachment.</Empty>
              ) : (
                <ul className="space-y-2">
                  {p.rows.map((r) => {
                    const v = vis[r.id] ?? { on: "", outcome: "satisfactory", note: "" };
                    const set = (k: string) => (x: string) =>
                      setVis((s) => ({ ...s, [r.id]: { ...v, [k]: x } }));
                    const bad = !v.on
                      ? "Enter the visit date."
                      : v.outcome !== "satisfactory" && v.note.trim().length < 10
                        ? "Describe the concern (10+ characters)."
                        : "";
                    return (
                      <li key={r.id} className="border border-line bg-white p-3">
                        <p className="font-medium">
                          {r.student} at {r.employer}{" "}
                          <Pill text={words(r.status)} tone={statusTone(r.status)} />
                        </p>
                        <p className="text-xs text-ink/65">
                          Supervisor: {r.supervisor || "not named"} · ends {day(r.end)}
                        </p>
                        {r.visits.length > 0 && (
                          <ul className="mt-1 list-disc pl-5 text-sm">
                            {r.visits.map((x, i) => (
                              <li key={i}>
                                {day(x.on)} — {words(x.kind)}: {words(x.outcome)}
                                {x.note ? ` (${x.note})` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-2 space-y-2 border-t border-line pt-2">
                          <DateBox
                            label={`Visit date for ${r.student}`}
                            value={v.on}
                            onChange={set("on")}
                          />
                          <SelectField
                            label={`Outcome for ${r.student}`}
                            value={v.outcome}
                            onChange={set("outcome")}
                            options={[
                              { id: "satisfactory", label: "Satisfactory" },
                              { id: "concerns", label: "Concerns" },
                              { id: "escalate", label: "Escalate to attachment office" },
                            ]}
                          />
                          <TextArea
                            label={`Notes for ${r.student}`}
                            value={v.note}
                            onChange={set("note")}
                            rows={2}
                          />
                          <ActionButton
                            onClick={() =>
                              void vAct.run(
                                `${BASE}/placements/${r.id}/visit`,
                                "POST",
                                {
                                  visitedOn: toDayIso(v.on),
                                  kind: "site_visit",
                                  outcome: v.outcome,
                                  note: v.note,
                                },
                                "Visit recorded.",
                              )
                            }
                            disabled={!!bad}
                            why={bad}
                            busy={vAct.busy}
                          >{`Record visit for ${r.student}`}</ActionButton>
                        </div>
                      </li>
                    );
                  })}
                  <Notice msg={vAct.msg} err={vAct.err} />
                </ul>
              )
            }
          </Loaded>
        )}
      </TabPanel>
    </div>
  );
}
