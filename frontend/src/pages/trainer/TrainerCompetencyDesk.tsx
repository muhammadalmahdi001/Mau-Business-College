// A56 — the assessor's competency desk: evidence waiting for review with its quality checks, recording a learner's progress element by element,
// workplace scenarios, practical sessions with their register and incidents, and moderation of other assessors' decisions.
// Real routes: GET /competency/evidence/pending, GET|POST /registry-cba/progress, GET|POST /registry-cba/scenarios (+ /publish, /book, /scenario-runs/:id/complete),
// GET /registry-cba/practical-sessions (+ /:id/register, /:id/attendance, /:id/incidents), GET /registry-cba/practical-incidents,
// GET /registry-cba/moderation/queue, POST /moderation/:id/claim, POST /moderation/:id/decide, GET /registry-cba/evidence/stale, GET /registry-cba/authorizations.
// Replaces generated forms for CBA004 scenarios, CBA007 progress, CBA009-CBA013 practical sessions and incidents, CBA018 currency, CBA021-CBA024 evidence checks and moderation.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import CompetencyChecks from "../../components/portal/CompetencyChecks";
import { AssessmentPicker, StudentPicker } from "../../components/portal/TrainerPickers";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  CourseSelect,
  Field,
  Figure,
  FigureRow,
  StatusPill,
  SubHead,
  dateIso,
  dayOnly,
  plural,
  stamp,
  useFilter,
  SearchBox,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import { Pick, type Opt } from "../../components/portal/ui52";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";
import { useEffect } from "react";

const B = "/registry-cba";
type Pending = {
  id: string;
  description: string;
  submittedAt: string;
  competencyId: string;
  competency?: { name: string };
  student?: { fullName: string; studentNumber?: string | null };
  studentId: string;
  evidenceUrl?: string | null;
  files?: { assetId: string; name: string }[];
};
type Competency = { id: string; name: string };
type Element = { id: string; text: string; status: string };
type Progress = { total: number; achieved: number; percent: number; elements: Element[] };
type Scenario = {
  id: string;
  competencyId: string;
  title: string;
  context: string;
  status: string;
  workplaceType: string;
  tasks: { text: string }[];
  safetyNotes?: string | null;
};
type Run = {
  id: string;
  scenarioId: string;
  studentId: string;
  scheduledFor: string;
  status: string;
};
type Auth = {
  id: string;
  userId: string;
  competencyId: string;
  qualificationRef?: string;
  revokedAt?: string | null;
  name?: string;
  fullName?: string;
};
type Session = {
  id: string;
  assessmentId: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  status: string;
};
type Attendance = { id?: string; studentId: string; state: string; createdAt?: string };
type Incident = {
  id: string;
  sessionId?: string;
  kind: string;
  description: string;
  danger?: boolean;
  actionTaken?: string | null;
  status?: string;
  createdAt?: string;
};
type Sample = {
  id: string;
  evidenceId: string;
  assessorId: string;
  moderatorId?: string | null;
  status: string;
  outcome?: string | null;
  createdAt?: string;
};
type Stale = {
  id: string;
  evidenceId: string;
  status: string;
  createdAt?: string;
  maxAgeMonths?: number;
};

const TABS = [
  { id: "review", label: "Evidence to review" },
  { id: "progress", label: "Record progress" },
  { id: "scenarios", label: "Scenarios" },
  { id: "practical", label: "Practical sessions" },
  { id: "moderation", label: "Moderation" },
];

/** Competencies that belong to an assessment's programme, for the pickers that need a competency. */
function useCompetencyOptions(assessmentId: string): { options: Opt[]; busy: boolean } {
  const [options, setOptions] = useState<Opt[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    if (!assessmentId) {
      setOptions([]);
      return;
    }
    setBusy(true);
    apiFetch<{ programmeId?: string }>(`/exams/assessments/${assessmentId}/programme`)
      .then((p) =>
        p.programmeId ? apiFetch<Competency[]>(`/competency/programme/${p.programmeId}`) : [],
      )
      .then((rows) => {
        if (live) setOptions(rows.map((c) => ({ id: c.id, label: c.name })));
      })
      .catch(() => {
        if (live) setOptions([]);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [assessmentId]);
  return { options, busy };
}

/* ---------- evidence to review ---------- */
function ReviewQueue() {
  const q = useGet<Pending[]>("/competency/evidence/pending");
  const stale = useGet<Stale[]>(`${B}/evidence/stale`);
  const [open, setOpen] = useState("");
  const { query, setQuery, shown } = useFilter(
    q.data ?? [],
    (r) => `${r.student?.fullName ?? ""} ${r.competency?.name ?? ""} ${r.description}`,
  );
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure
          label="Waiting for you"
          value={q.data?.length ?? "…"}
          tone={q.data?.length ? "warn" : "ok"}
        />
        <Figure
          label="Gone out of date"
          value={stale.data?.length ?? "…"}
          hint="Evidence past its currency limit"
          tone={stale.data?.length ? "danger" : "ok"}
        />
      </FigureRow>
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder="Filter by learner, competency or words"
      />
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <EmptyState
              title="No evidence waiting"
              hint="When learners submit and sign, it appears here."
            />
          ) : (
            <ul className="space-y-2">
              {shown.map((e) => (
                <li key={e.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        {e.student?.fullName ?? "Learner"}{" "}
                        <span className="font-normal text-ink/60">
                          · {e.student?.studentNumber ?? ""}
                        </span>
                      </p>
                      <p className="text-xs text-ink/60">
                        {e.competency?.name ?? "Competency"} · sent {dayOnly(e.submittedAt)}
                      </p>
                      <p className="mt-1 text-sm">{e.description}</p>
                      {(e.files ?? []).length > 0 && (
                        <p className="mt-1 text-xs text-ink/60">
                          Files: {(e.files ?? []).map((f) => f.name).join(", ")}
                        </p>
                      )}
                      {e.evidenceUrl && (
                        <a
                          className="text-xs text-navy underline"
                          href={e.evidenceUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open the learner's link
                        </a>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <button
                        type="button"
                        className="text-navy underline"
                        aria-expanded={open === e.id}
                        onClick={() => setOpen(open === e.id ? "" : e.id)}
                      >
                        {open === e.id ? "Hide checks" : "Quality checks"}
                      </button>
                      <Link className="btn-secondary" to="/trainer/evidence">
                        Accept or reject
                      </Link>
                    </div>
                  </div>
                  {open === e.id && (
                    <div className="mt-3">
                      <CompetencyChecks evidenceId={e.id} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Card title="Out-of-date evidence" tone={stale.data?.length ? "warn" : undefined}>
        <Loaded q={stale}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nothing has passed its currency limit.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between gap-2 border-b border-line py-1"
                  >
                    <span className="font-mono text-xs">{r.evidenceId.slice(-8)}</span>
                    <span className="text-xs text-ink/60">checked {stamp(r.createdAt)}</span>
                    <StatusPill status={r.status} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- record progress ---------- */
const ELEMENT_STATUS: Opt[] = [
  { id: "not_started", label: "Not started" },
  { id: "in_progress", label: "In progress" },
  { id: "achieved", label: "Achieved" },
];
function RecordProgress() {
  const pend = useGet<Pending[]>("/competency/evidence/pending");
  const [pick, setPick] = useState("");
  const chosen = (pend.data ?? []).find((p) => p.id === pick);
  const prog = useGet<Progress>(
    chosen
      ? `${B}/progress?studentId=${chosen.studentId}&competencyId=${chosen.competencyId}`
      : null,
    [pick],
  );
  const act = useAction(prog.reload);
  const opts = useMemo(
    () =>
      (pend.data ?? []).map((p) => ({
        id: p.id,
        label: `${p.student?.fullName ?? "Learner"} · ${p.competency?.name ?? "Competency"}`,
      })),
    [pend.data],
  );
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        Choose a piece of evidence to see the learner's elements for that competency, then record
        what they have shown. Marking an element “achieved” while linked to the evidence keeps a
        clear trail for moderation.
      </p>
      <div className="max-w-xl">
        <Pick
          label="Learner and competency"
          value={pick}
          onChange={setPick}
          options={opts}
          none={opts.length ? "Choose…" : "No evidence waiting"}
        />
      </div>
      {chosen && (
        <Loaded q={prog}>
          {(p) => (
            <div className="space-y-3">
              <FigureRow>
                <Figure label="Achieved" value={`${p.achieved} of ${p.total}`} />
                <Figure
                  label="Progress"
                  value={`${p.percent}%`}
                  tone={p.percent >= 100 ? "ok" : undefined}
                />
              </FigureRow>
              <ol className="space-y-2">
                {p.elements.map((e, i) => (
                  <li
                    key={e.id}
                    className="grid items-center gap-2 border border-line bg-white p-2 sm:grid-cols-[1fr_12rem_auto]"
                  >
                    <span className="text-sm">
                      <span className="text-ink/50">{i + 1}.</span> {e.text}
                    </span>
                    <label className="text-sm">
                      <span className="sr-only">Status of element {i + 1}</span>
                      <select
                        className="input w-full"
                        value={e.status}
                        disabled={act.busy}
                        onChange={(ev) =>
                          act.run(
                            `${B}/progress`,
                            "POST",
                            {
                              studentId: chosen.studentId,
                              competencyId: chosen.competencyId,
                              elementId: e.id,
                              status: ev.target.value,
                              evidenceId: chosen.id,
                            },
                            "Saved.",
                          )
                        }
                      >
                        {ELEMENT_STATUS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <StatusPill status={e.status === "achieved" ? "competent" : e.status} />
                  </li>
                ))}
              </ol>
              <Notice msg={act.msg} err={act.err} />
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

/* ---------- scenarios ---------- */
const SCENARIO_TYPES: Opt[] = [
  { id: "simulated", label: "Simulated" },
  { id: "workplace", label: "In a workplace" },
  { id: "role_play", label: "Role play" },
  { id: "case_study", label: "Case study" },
];

function NewScenario({ onDone }: { onDone: () => void }) {
  const [assessmentId, setAssessmentId] = useState("");
  const { options } = useCompetencyOptions(assessmentId);
  const [competencyId, setCompetencyId] = useState("");
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [type, setType] = useState("simulated");
  const [safety, setSafety] = useState("");
  const [tasks, setTasks] = useState<string[]>(["", ""]);
  const act = useAction(onDone);
  const clean = tasks.map((t) => t.trim()).filter(Boolean);
  const ok =
    !!competencyId && title.trim().length >= 3 && context.trim().length >= 10 && clean.length >= 1;
  return (
    <Card title="Write a scenario">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/scenarios`,
              "POST",
              {
                competencyId,
                title: title.trim(),
                context: context.trim(),
                tasks: clean.map((text) => ({ text })),
                safetyNotes: safety.trim() || null,
                workplaceType: type,
              },
              "Scenario saved as a draft.",
            )
          ) {
            setTitle("");
            setContext("");
            setSafety("");
            setTasks(["", ""]);
          }
        }}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <AssessmentPicker
            value={assessmentId}
            onChange={(v) => {
              setAssessmentId(v);
              setCompetencyId("");
            }}
            label="Assessment (to find its competencies)"
          />
          <Pick
            label="Competency"
            value={competencyId}
            onChange={setCompetencyId}
            options={options}
            none={assessmentId ? "Choose a competency…" : "Choose an assessment first"}
          />
          <Field label="Title" value={title} onChange={setTitle} max={160} />
          <Pick
            label="Kind of scenario"
            value={type}
            onChange={(v) => setType(v || "simulated")}
            options={SCENARIO_TYPES}
            none="Choose…"
          />
        </div>
        <Field
          label="The situation"
          area
          rows={3}
          value={context}
          onChange={setContext}
          max={4000}
          hint="What the candidate walks into, what equipment and people are there."
        />
        <div className="space-y-1">
          <p className="text-sm font-medium">Tasks the candidate must do</p>
          {tasks.map((t, i) => (
            <div key={i} className="flex gap-2">
              <input
                aria-label={`Task ${i + 1}`}
                className="input flex-1"
                maxLength={500}
                value={t}
                onChange={(e) => setTasks(tasks.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {tasks.length > 1 && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setTasks(tasks.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          {tasks.length < 15 && (
            <button
              type="button"
              className="text-sm text-navy underline"
              onClick={() => setTasks([...tasks, ""])}
            >
              Add a task
            </button>
          )}
        </div>
        <Field
          label="Safety notes (optional)"
          area
          rows={2}
          value={safety}
          onChange={setSafety}
          max={1000}
        />
        <button className="btn-primary disabled:opacity-50" disabled={act.busy || !ok}>
          Save scenario
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
    </Card>
  );
}

function BookScenario({ s, onDone }: { s: Scenario; onDone: () => void }) {
  const auths = useGet<Auth[]>(`${B}/authorizations`);
  const { options: courses } = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [assessorId, setAssessorId] = useState("");
  const [when, setWhen] = useState("");
  const act = useAction(onDone);
  const eligible = (auths.data ?? []).filter(
    (a) => a.competencyId === s.competencyId && !a.revokedAt,
  );
  return (
    <form
      className="mt-3 space-y-2 border-t border-line pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/scenarios/${s.id}/book`,
          "POST",
          { studentId, assessorId, scheduledFor: dateIso(when) },
          "Booked. The learner and assessor have been told.",
        );
      }}
    >
      <div className="grid gap-2 md:grid-cols-2">
        <CourseSelect
          options={courses}
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setStudentId("");
          }}
          label="Course of the candidate"
        />
        {courseId && (
          <StudentPicker
            courseId={courseId}
            value={studentId}
            onChange={setStudentId}
            by="studentId"
            label="Candidate"
          />
        )}
        <Pick
          label="Authorised assessor"
          value={assessorId}
          onChange={setAssessorId}
          options={eligible.map((a) => ({
            id: a.userId,
            label:
              a.name ??
              a.fullName ??
              `Assessor ${a.userId.slice(-6)}${a.qualificationRef ? ` (${a.qualificationRef})` : ""}`,
          }))}
          none={eligible.length ? "Choose…" : "No authorised assessor for this competency"}
        />
        <Field label="Date" type="date" value={when} onChange={setWhen} />
      </div>
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || !studentId || !assessorId || !when}
      >
        Book the candidate
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function RunComplete({
  run,
  scenario,
  onDone,
}: {
  run: Run;
  scenario?: Scenario;
  onDone: () => void;
}) {
  const tasks = scenario?.tasks ?? [];
  const [met, setMet] = useState<boolean[]>(() => tasks.map(() => true));
  const [notes, setNotes] = useState<string[]>(() => tasks.map(() => ""));
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const unmet = met.some((m) => !m);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/scenario-runs/${run.id}/complete`,
          "POST",
          {
            outcome,
            observations: tasks.map((t, i) => ({
              task: t.text,
              met: met[i],
              note: notes[i].trim() || null,
            })),
            note: note.trim() || null,
          },
          "Result recorded.",
        );
      }}
    >
      <ul className="space-y-2">
        {tasks.map((t, i) => (
          <li key={i} className="border border-line p-2">
            <Check
              label={t.text}
              checked={met[i]}
              onChange={(v) => setMet(met.map((m, j) => (j === i ? v : m)))}
              hint={met[i] ? "Candidate did this" : "Candidate did not do this"}
            />
            <input
              aria-label={`Observation for task ${i + 1}`}
              className="input mt-1 w-full text-sm"
              placeholder="What you saw (optional)"
              value={notes[i]}
              onChange={(e) => setNotes(notes.map((n, j) => (j === i ? e.target.value : n)))}
            />
          </li>
        ))}
      </ul>
      <Pick
        label="Result"
        value={outcome}
        onChange={setOutcome}
        options={[
          { id: "competent", label: "Competent" },
          { id: "not_yet_competent", label: "Not yet competent" },
        ]}
        none="Choose…"
        hint={
          unmet && outcome === "competent"
            ? "A candidate with an unmet task cannot be marked competent."
            : undefined
        }
      />
      <Field label="Overall note (optional)" value={note} onChange={setNote} max={1000} />
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || !outcome || (unmet && outcome === "competent")}
      >
        Record result
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function Scenarios() {
  const q = useGet<Scenario[]>(`${B}/scenarios`);
  const runs = useGet<Run[]>(`${B}/scenario-runs/mine`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [completing, setCompleting] = useState("");
  const byId = new Map((q.data ?? []).map((s) => [s.id, s]));
  return (
    <div className="space-y-4">
      <Card title={`Booked for you to assess (${runs.data?.length ?? 0})`}>
        <Loaded q={runs}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">No candidates are booked with you.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.id} className="border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {byId.get(r.scenarioId)?.title ?? "Scenario"}
                      </span>
                      <span className="text-xs text-ink/60">{dayOnly(r.scheduledFor)}</span>
                    </div>
                    <button
                      type="button"
                      className="mt-1 text-navy underline"
                      onClick={() => setCompleting(completing === r.id ? "" : r.id)}
                    >
                      {completing === r.id ? "Close" : "Record the result"}
                    </button>
                    {completing === r.id && (
                      <div className="mt-2">
                        <RunComplete
                          run={r}
                          scenario={byId.get(r.scenarioId)}
                          onDone={() => {
                            runs.reload();
                            setCompleting("");
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
      <NewScenario onDone={q.reload} />
      <SubHead title="All scenarios" />
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No scenarios yet"
              hint="Scenario sets assigned for your classes will appear here."
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((s) => (
                <li key={s.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{s.title}</p>
                      <p className="text-xs text-ink/60">
                        {plural(s.tasks.length, "task")} · {s.workplaceType.replace(/_/g, " ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <StatusPill status={s.status} />
                      {s.status === "draft" && (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() =>
                            act.run(
                              `${B}/scenarios/${s.id}/publish`,
                              "POST",
                              undefined,
                              "Scenario published.",
                            )
                          }
                        >
                          Publish
                        </button>
                      )}
                      {s.status === "published" && (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() => setOpen(open === s.id ? "" : s.id)}
                        >
                          {open === s.id ? "Close" : "Book a candidate"}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-sm text-ink/80">{s.context}</p>
                  {s.safetyNotes && (
                    <p className="mt-1 border-l-2 border-gold bg-gold/5 px-2 py-1 text-xs">
                      Safety: {s.safetyNotes}
                    </p>
                  )}
                  {open === s.id && <BookScenario s={s} onDone={() => setOpen("")} />}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

/* ---------- practical sessions ---------- */
const STATES: Opt[] = [
  { id: "present", label: "Present" },
  { id: "late", label: "Late" },
  { id: "absent", label: "Absent" },
  { id: "excused", label: "Excused" },
];
const KINDS: Opt[] = [
  { id: "safety", label: "Safety" },
  { id: "injury", label: "Injury" },
  { id: "equipment", label: "Equipment" },
  { id: "misconduct", label: "Misconduct" },
  { id: "other", label: "Other" },
];

function SessionDetail({ s }: { s: Session }) {
  const reg = useGet<Attendance[]>(`${B}/practical-sessions/${s.id}/register`, [s.id]);
  const { options: courses } = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [state, setState] = useState("present");
  const [kind, setKind] = useState("");
  const [desc, setDesc] = useState("");
  const [danger, setDanger] = useState(false);
  const [action, setAction] = useState("");
  const [involved, setInvolved] = useState("");
  const att = useAction(reg.reload);
  const inc = useAction();
  return (
    <div className="mt-3 grid gap-4 border-t border-line pt-3 lg:grid-cols-2">
      <div className="space-y-3">
        <SubHead title="Register" />
        <CourseSelect
          options={courses}
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setStudentId("");
          }}
          label="Course"
        />
        {courseId && (
          <StudentPicker
            courseId={courseId}
            value={studentId}
            onChange={setStudentId}
            by="studentId"
            label="Candidate"
          />
        )}
        <Pick
          label="Attendance"
          value={state}
          onChange={(v) => setState(v || "present")}
          options={STATES}
          none="Choose…"
        />
        <button
          type="button"
          className="btn-primary disabled:opacity-50"
          disabled={att.busy || !studentId}
          onClick={() =>
            att.run(
              `${B}/practical-sessions/${s.id}/attendance`,
              "POST",
              { studentId, state },
              "Attendance recorded.",
            )
          }
        >
          Record attendance
        </button>
        <Notice msg={att.msg} err={att.err} />
        <Loaded q={reg}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-xs text-ink/60">Nobody is on the register yet.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {rows.map((r, i) => (
                  <li
                    key={r.id ?? i}
                    className="flex items-center justify-between border-b border-line py-1"
                  >
                    <span className="font-mono">{r.studentId.slice(-8)}</span>
                    <StatusPill status={r.state === "present" ? "present ok" : r.state} />
                    <span className="text-ink/60">{r.state}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </div>
      <div className="space-y-3">
        <SubHead
          title="Report an incident"
          hint="Safety first: if someone is in danger, get help before filling this in."
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Pick label="What kind?" value={kind} onChange={setKind} options={KINDS} none="Choose…" />
          {courseId && (
            <StudentPicker
              courseId={courseId}
              value={involved}
              onChange={setInvolved}
              by="studentId"
              label="Who was involved?"
            />
          )}
        </div>
        <Field label="What happened?" area rows={3} value={desc} onChange={setDesc} max={2000} />
        <Check
          label="Someone was in danger"
          checked={danger}
          onChange={setDanger}
          hint="The safety officer is told straight away."
        />
        <Field label="What was done" value={action} onChange={setAction} max={1000} />
        <button
          type="button"
          className="btn-primary disabled:opacity-50"
          disabled={inc.busy || !kind || desc.trim().length < 10}
          onClick={async () => {
            if (
              await inc.run(
                `${B}/practical-sessions/${s.id}/incidents`,
                "POST",
                {
                  studentId: involved || null,
                  kind,
                  description: desc.trim(),
                  danger,
                  actionTaken: action.trim() || null,
                },
                "Incident reported.",
              )
            ) {
              setKind("");
              setDesc("");
              setDanger(false);
              setAction("");
            }
          }}
        >
          Report incident
        </button>
        <Notice msg={inc.msg} err={inc.err} />
      </div>
    </div>
  );
}

function Practical() {
  const q = useGet<Session[]>(`${B}/practical-sessions`);
  const inc = useGet<Incident[]>(`${B}/practical-incidents`);
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No practical sessions scheduled"
              hint="Sessions are scheduled by the examinations office."
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((s) => (
                <li key={s.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{s.venue}</p>
                      <p className="text-xs text-ink/60">
                        {stamp(s.startsAt)} to {stamp(s.endsAt)} · up to {s.capacity} candidates
                      </p>
                    </div>
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      aria-expanded={open === s.id}
                      onClick={() => setOpen(open === s.id ? "" : s.id)}
                    >
                      {open === s.id ? "Close" : "Register & incidents"}
                    </button>
                  </div>
                  {open === s.id && <SessionDetail s={s} />}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Card title="Incidents reported">
        <Loaded q={inc}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">No incidents.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="border-b border-line py-1.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone={r.danger ? "danger" : "neutral"}>{r.kind}</Badge>
                      {r.danger && <Badge tone="danger">Danger</Badge>}
                      <StatusPill status={r.status} />
                      <span className="text-xs text-ink/60">{stamp(r.createdAt)}</span>
                    </span>
                    <span className="block text-ink/80">{r.description}</span>
                    {r.actionTaken && (
                      <span className="block text-xs text-ink/60">Action: {r.actionTaken}</span>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- moderation ---------- */
function Moderation() {
  const q = useGet<Sample[]>(`${B}/moderation/queue`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-ink/70">
        A moderator re-checks a sample of other assessors' decisions. Claim a sample, look at the
        evidence, then say whether you agree. You cannot moderate your own decisions.
      </p>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No samples to moderate"
              hint="Submitted samples awaiting your review will appear here."
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((s) => (
                <li key={s.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      Sample <span className="font-mono text-xs">{s.id.slice(-8)}</span>{" "}
                      <span className="text-xs text-ink/60">· drawn {dayOnly(s.createdAt)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <StatusPill status={s.status} />
                      {s.status === "pending" && !s.moderatorId && (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() =>
                            act.run(`${B}/moderation/${s.id}/claim`, "POST", undefined, "Claimed.")
                          }
                        >
                          Claim
                        </button>
                      )}
                      {s.status === "pending" && (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() => setOpen(open === s.id ? "" : s.id)}
                        >
                          {open === s.id ? "Close" : "Review"}
                        </button>
                      )}
                    </span>
                  </div>
                  {open === s.id && (
                    <div className="mt-3 space-y-3">
                      <CompetencyChecks evidenceId={s.evidenceId} />
                      <form
                        className="space-y-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (
                            await act.run(
                              `${B}/moderation/${s.id}/decide`,
                              "POST",
                              { outcome, note: note.trim() || null },
                              "Moderation recorded.",
                            )
                          ) {
                            setOpen("");
                            setOutcome("");
                            setNote("");
                          }
                        }}
                      >
                        <Pick
                          label="Do you agree with the assessor?"
                          value={outcome}
                          onChange={setOutcome}
                          options={[
                            { id: "agree", label: "Agree" },
                            {
                              id: "disagree",
                              label: "Disagree (the evidence goes back for review)",
                            },
                            { id: "refer", label: "Refer to the examinations office" },
                          ]}
                          none="Choose…"
                        />
                        <Field
                          label={
                            outcome && outcome !== "agree" ? "Why? (required)" : "Note (optional)"
                          }
                          area
                          rows={2}
                          value={note}
                          onChange={setNote}
                          max={1000}
                        />
                        <button
                          className="btn-primary disabled:opacity-50"
                          disabled={
                            act.busy || !outcome || (outcome !== "agree" && note.trim().length < 5)
                          }
                        >
                          Record decision
                        </button>
                      </form>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

export default function TrainerCompetencyDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("review");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Competency desk</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Everything an assessor does on competency-based assessment in one place: check evidence,
        record progress, run scenarios and practical sessions, and moderate.
      </p>
      <div className="mt-4">
        <PortalSection title="Assess competency">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Competency desk sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "review" && <ReviewQueue />}
              {tab === "progress" && <RecordProgress />}
              {tab === "scenarios" && <Scenarios />}
              {tab === "practical" && <Practical />}
              {tab === "moderation" && <Moderation />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="trainerCompetencyDesk" />
    </PortalShell>
  );
}
