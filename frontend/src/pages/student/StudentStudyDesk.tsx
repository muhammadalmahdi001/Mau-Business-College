// A51 — the student's daily screen: what to do now, goals and plan, calendar and reminders, feedback to read, progress per course, study preferences.
// Every call is a real /student-hub route (STU006-STU049). Nothing here asks the student for an ID or for JSON.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection, StatCard } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  day,
  toIso,
  useAction,
  useGet,
  when,
  words,
} from "../../components/portal/ui51";
import RelatedTools from "../../components/portal/RelatedTools";
import { apiFetchBlob, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const H = "/student-hub";
type Resume = {
  courseId: string | null;
  title?: string;
  message?: string;
  percent?: number;
  total?: number;
  completed?: number;
  next?: { id: string; title: string } | null;
  last?: { title: string; completedAt: string } | null;
  skippedBefore?: number;
  finished?: boolean;
};
type Task = {
  id?: string;
  title: string;
  kind?: string;
  dueAt?: string | null;
  urgency: string;
  course?: string | null;
};
type Outstanding = {
  total: number;
  overdue: number;
  today: number;
  thisWeek: number;
  later: number;
  tasks: Task[];
};
type Goal = {
  id: string;
  title: string;
  progress: number;
  status: string;
  health: string;
  targetDate: string | null;
  note: string | null;
};
type Goals = { goals: Goal[]; active: number; achieved: number; needAttention: number };
type PlanItem = {
  id: string;
  title: string;
  kind: string;
  startsAt: string;
  endsAt: string;
  doneAt: string | null;
};
type Plan = {
  items: PlanItem[];
  summary: {
    upcomingThisWeek: number;
    plannedHoursThisWeek: number;
    missed: number;
    completedHours: number;
  };
};
type Suggest = { suggestions: { title: string; startsAt: string; endsAt: string }[] };
type CalAsg = {
  counts: { open: number; overdue: number; draft: number; submitted: number };
  weeks: {
    weekStarting: string;
    items: {
      id: string;
      title: string;
      course: string;
      dueAt: string;
      totalMarks: number;
      state: string;
      score: number | null;
    }[];
  }[];
};
type CalLive = {
  next: { title: string; course: string; scheduledAt: string; state: string } | null;
  classes: {
    id: string;
    title: string;
    course: string;
    scheduledAt: string;
    endsAt: string;
    state: string;
  }[];
};
type Reminder = { id: string; title: string; remindAt: string; repeat: string; kind: string };
type Waiting = { id: string; title?: string; gradedAt: string; waitingDays: number }[];
type Completion = {
  courses: {
    courseId: string;
    title: string;
    lessonsDone: number;
    lessonsTotal: number;
    assignmentsGraded: number;
    assignmentsTotal: number;
    assessmentsDone: number;
    assessmentsTotal: number;
    attendancePercent: number | null;
    averagePercent: number | null;
    complete?: boolean;
  }[];
  complete: number;
};
type Prefs = {
  language: string;
  pace: string;
  format: string;
  studyDays: number[];
  studyStartHour: number | null;
  dailyGoalMinutes: number | null;
  remindersOn: boolean;
};
type Reflections = {
  prompts: string[];
  entries: { id: string; prompt: string; body: string; createdAt: string }[];
  nudge: string | null;
};

const TABS = [
  { id: "today", label: "Today" },
  { id: "goals", label: "Goals and plan" },
  { id: "calendar", label: "Calendar and reminders" },
  { id: "feedback", label: "Feedback and reflection" },
  { id: "progress", label: "Course progress" },
  { id: "prefs", label: "How I study" },
];
const urgencyTone = (u: string): "ok" | "warn" | "danger" | "neutral" =>
  u === "overdue" ? "danger" : u === "today" || u === "this_week" ? "warn" : "neutral";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Today() {
  const resume = useGet<Resume>(`${H}/resume`);
  const out = useGet<Outstanding>(`${H}/outstanding`);
  const live = useGet<CalLive>(`${H}/calendar/live-classes?days=7`);
  return (
    <>
      <PortalSection title="Pick up where you left off">
        <Loaded q={resume}>
          {(r) =>
            !r.courseId ? (
              <p className="text-sm text-ink/70">{r.message}</p>
            ) : (
              <div className="space-y-2 text-sm">
                <p className="font-display text-lg">{r.title}</p>
                <div
                  className="h-2 w-full bg-cream"
                  role="progressbar"
                  aria-valuenow={r.percent ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Course progress"
                >
                  <div className="h-2 bg-navy" style={{ width: `${r.percent ?? 0}%` }} />
                </div>
                <p>
                  {r.completed} of {r.total} lessons done ({r.percent}%).
                  {r.last && <> Last finished: {r.last.title}.</>}
                </p>
                {r.skippedBefore ? (
                  <p className="text-amber-800">
                    You skipped {r.skippedBefore} earlier lesson{r.skippedBefore === 1 ? "" : "s"}.
                  </p>
                ) : null}
                {r.next ? (
                  <p>
                    Next up: <strong>{r.next.title}</strong>
                  </p>
                ) : (
                  <p>You have finished every lesson in this course.</p>
                )}
                <Link
                  to={`/student/courses?course=${r.courseId}`}
                  className="btn-primary inline-block"
                >
                  {r.next ? "Continue learning" : "Open the course"}
                </Link>
              </div>
            )
          }
        </Loaded>
      </PortalSection>
      <PortalSection title="What needs doing">
        <Loaded q={out}>
          {(o) => (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <StatCard label="Overdue" value={String(o.overdue)} />
                <StatCard label="Due today" value={String(o.today)} />
                <StatCard label="This week" value={String(o.thisWeek)} />
                <StatCard label="Later" value={String(o.later)} />
              </div>
              {o.tasks.length === 0 ? (
                <EmptyState title="Nothing outstanding" hint="You are up to date." />
              ) : (
                <ul className="mt-3 divide-y divide-line border border-line">
                  {o.tasks.slice(0, 12).map((t, i) => (
                    <li
                      key={t.id ?? i}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{t.title}</span>
                        {t.course && <span className="block text-xs text-ink/60">{t.course}</span>}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-ink/60">
                          {t.dueAt ? when(t.dueAt) : "No date"}
                        </span>
                        <Badge tone={urgencyTone(t.urgency)}>{words(t.urgency)}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Loaded>
      </PortalSection>
      <PortalSection title="Next live class">
        <Loaded q={live}>
          {(l) =>
            l.next ? (
              <p className="text-sm">
                <strong>{l.next.title}</strong> · {l.next.course}
                <br />
                {when(l.next.scheduledAt)}{" "}
                <Badge
                  tone={l.next.state === "live" || l.next.state === "joinable" ? "ok" : "neutral"}
                >
                  {words(l.next.state)}
                </Badge>{" "}
                <Link to="/student/learning" className="ml-2 text-navy underline">
                  Open live classes
                </Link>
              </p>
            ) : (
              <p className="text-sm text-ink/70">No live class in the next 7 days.</p>
            )
          }
        </Loaded>
      </PortalSection>
    </>
  );
}

function GoalsAndPlan() {
  const goals = useGet<Goals>(`${H}/goals`);
  const plan = useGet<Plan>(`${H}/plan`);
  const sug = useGet<Suggest>(`${H}/plan/suggestions`);
  const refresh = () => {
    goals.reload();
    plan.reload();
    sug.reload();
  };
  const act = useAction(refresh);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [bt, setBt] = useState("");
  const [bs, setBs] = useState("");
  const [be, setBe] = useState("");
  const addGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      await act.run(
        `${H}/goals`,
        "POST",
        { title, ...(target ? { targetDate: toIso(target) } : {}), ...(note ? { note } : {}) },
        "Goal added.",
      )
    ) {
      setTitle("");
      setTarget("");
      setNote("");
    }
  };
  const addBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      await act.run(
        `${H}/plan`,
        "POST",
        { title: bt, startsAt: toIso(bs), endsAt: toIso(be) },
        "Study time added.",
      )
    ) {
      setBt("");
      setBs("");
      setBe("");
    }
  };
  return (
    <>
      <PortalSection title="My goals">
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={goals}>
          {(g) => (
            <>
              <p className="mb-2 text-sm text-ink/70">
                {g.active} active · {g.achieved} achieved
                {g.needAttention ? ` · ${g.needAttention} need attention` : ""}
              </p>
              {g.goals.length === 0 ? (
                <EmptyState
                  title="No goals yet"
                  hint="Add one below. Small, dated goals work best."
                />
              ) : (
                <ul className="space-y-2">
                  {g.goals.map((x) => (
                    <li key={x.id} className="border border-line p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{x.title}</span>
                        <Badge
                          tone={
                            x.health === "behind" || x.health === "overdue"
                              ? "danger"
                              : x.health === "achieved"
                                ? "ok"
                                : "neutral"
                          }
                        >
                          {words(x.health)}
                        </Badge>
                      </div>
                      {x.targetDate && (
                        <p className="text-xs text-ink/60">Target {day(x.targetDate)}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-2">
                          <span className="text-xs">Progress {x.progress}%</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            defaultValue={x.progress}
                            aria-label={`Progress for ${x.title}`}
                            disabled={x.status !== "active"}
                            onMouseUp={(e) =>
                              void act.run(
                                `${H}/goals/${x.id}/progress`,
                                "PUT",
                                { progress: Number((e.target as HTMLInputElement).value) },
                                "Progress saved.",
                              )
                            }
                            onKeyUp={(e) =>
                              void act.run(
                                `${H}/goals/${x.id}/progress`,
                                "PUT",
                                { progress: Number((e.target as HTMLInputElement).value) },
                                "Progress saved.",
                              )
                            }
                          />
                        </label>
                        {x.status === "active" && (
                          <button
                            type="button"
                            className="text-sm text-red-800 underline"
                            onClick={async () =>
                              (await confirmAction("Drop this goal?")) &&
                              void act.run(
                                `${H}/goals/${x.id}/drop`,
                                "POST",
                                undefined,
                                "Goal dropped.",
                              )
                            }
                          >
                            Drop
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Loaded>
        <form
          onSubmit={addGoal}
          className="mt-4 space-y-3 border-t border-line pt-3"
          aria-label="Add a goal"
        >
          <Row label="What do you want to achieve?" hint="5 to 140 characters.">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                required
                minLength={5}
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Row>
          <div className="grid gap-3 sm:grid-cols-2">
            <Row label="Target date (optional)">
              {(id) => (
                <input
                  id={id}
                  type="datetime-local"
                  className="input w-full"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              )}
            </Row>
            <Row label="Note (optional)">
              {(id) => (
                <input
                  id={id}
                  className="input w-full"
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Row>
          </div>
          <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
            Add goal
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My study plan">
        <Loaded q={plan}>
          {(p) => (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <StatCard label="Blocks this week" value={String(p.summary.upcomingThisWeek)} />
                <StatCard label="Planned hours" value={String(p.summary.plannedHoursThisWeek)} />
                <StatCard label="Missed" value={String(p.summary.missed)} />
                <StatCard label="Hours done" value={String(p.summary.completedHours)} />
              </div>
              {p.items.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Your plan is empty"
                    hint="Accept the suggestions below or add your own study time."
                  />
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-line border border-line">
                  {p.items.map((i) => (
                    <li
                      key={i.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                    >
                      <span className={i.doneAt ? "text-ink/50 line-through" : ""}>
                        {i.title}
                        <span className="block text-xs text-ink/60">
                          {when(i.startsAt)} to {when(i.endsAt)}
                        </span>
                      </span>
                      <span className="flex gap-3">
                        {!i.doneAt && (
                          <button
                            type="button"
                            className="text-navy underline"
                            onClick={() =>
                              void act.run(
                                `${H}/plan/${i.id}/done`,
                                "POST",
                                undefined,
                                "Marked done.",
                              )
                            }
                          >
                            Done
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-red-800 underline"
                          onClick={() =>
                            void act.run(`${H}/plan/${i.id}`, "DELETE", undefined, "Removed.")
                          }
                        >
                          Remove
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Loaded>
        <Loaded q={sug}>
          {(s) =>
            s.suggestions.length > 0 && (
              <div className="mt-4 border-t border-line pt-3 text-sm">
                <p className="font-medium">Suggested study times for your upcoming assignments</p>
                <ul className="mt-1 list-disc pl-5">
                  {s.suggestions.slice(0, 6).map((x, i) => (
                    <li key={i}>
                      {x.title}: {when(x.startsAt)}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="btn-secondary mt-2"
                  onClick={() =>
                    void act.run(
                      `${H}/plan/suggestions/accept`,
                      "POST",
                      undefined,
                      "Suggestions added to your plan.",
                    )
                  }
                >
                  Add these to my plan
                </button>
              </div>
            )
          }
        </Loaded>
        <form
          onSubmit={addBlock}
          className="mt-4 grid gap-3 border-t border-line pt-3 sm:grid-cols-3"
          aria-label="Add study time"
        >
          <Row label="Study time for">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                required
                maxLength={120}
                value={bt}
                onChange={(e) => setBt(e.target.value)}
              />
            )}
          </Row>
          <Row label="Starts">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                required
                className="input w-full"
                value={bs}
                onChange={(e) => setBs(e.target.value)}
              />
            )}
          </Row>
          <Row label="Ends">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                required
                className="input w-full"
                value={be}
                onChange={(e) => setBe(e.target.value)}
              />
            )}
          </Row>
          <div className="sm:col-span-3">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
              Add to plan
            </button>
          </div>
        </form>
      </PortalSection>
    </>
  );
}

function CalendarAndReminders() {
  const asg = useGet<CalAsg>(`${H}/calendar/assignments?days=60`);
  const live = useGet<CalLive>(`${H}/calendar/live-classes?days=45`);
  const rem = useGet<Reminder[]>(`${H}/reminders`);
  const act = useAction(rem.reload);
  const [t, setT] = useState("");
  const [at, setAt] = useState("");
  const [rep, setRep] = useState("none");
  const [dl, setDl] = useState("");
  const download = async (kind: "assignments" | "live-classes") => {
    setDl("");
    try {
      const b = await apiFetchBlob(`${H}/calendar/${kind}.ics`);
      openOrDownloadBlob(b.blob, b.filename ?? `${kind}.ics`);
      setDl(
        "Your calendar file is downloading. Open it to add the dates to your phone or computer calendar.",
      );
    } catch (e) {
      setDl((e as Error).message);
    }
  };
  return (
    <>
      <PortalSection
        title="Assignments by week"
        action={
          <button
            type="button"
            className="text-sm text-navy underline"
            onClick={() => void download("assignments")}
          >
            Add to my phone calendar
          </button>
        }
      >
        <Loaded q={asg}>
          {(c) => (
            <>
              <p className="mb-2 text-sm text-ink/70">
                {c.counts.open} open · {c.counts.overdue} overdue · {c.counts.draft} drafts ·{" "}
                {c.counts.submitted} submitted
              </p>
              {c.weeks.length === 0 ? (
                <EmptyState
                  title="No assignments in the next 60 days"
                  hint="When a trainer sets work with a due date, it will show here by week."
                />
              ) : (
                c.weeks.map((w) => (
                  <div key={w.weekStarting} className="mb-3">
                    <h4 className="text-xs uppercase tracking-wide text-ink/55">
                      Week of {day(w.weekStarting)}
                    </h4>
                    <ul className="divide-y divide-line border border-line">
                      {w.items.map((i) => (
                        <li
                          key={i.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                        >
                          <span>
                            {i.title}
                            <span className="block text-xs text-ink/60">
                              {i.course} · due {when(i.dueAt)}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            {i.score !== null && (
                              <span>
                                {i.score}/{i.totalMarks}
                              </span>
                            )}
                            <Badge
                              tone={
                                i.state === "overdue"
                                  ? "danger"
                                  : i.state === "graded" || i.state === "submitted"
                                    ? "ok"
                                    : "neutral"
                              }
                            >
                              {words(i.state)}
                            </Badge>
                            {(i.state === "open" ||
                              i.state === "draft" ||
                              i.state === "overdue") && (
                              <Link to="/student/assignments" className="text-navy underline">
                                Open
                              </Link>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </>
          )}
        </Loaded>
        {dl && (
          <p role="status" className="text-sm text-ink/70">
            {dl}
          </p>
        )}
      </PortalSection>
      <PortalSection
        title="Live classes"
        action={
          <button
            type="button"
            className="text-sm text-navy underline"
            onClick={() => void download("live-classes")}
          >
            Add to my phone calendar
          </button>
        }
      >
        <Loaded q={live}>
          {(l) =>
            l.classes.length === 0 ? (
              <EmptyState
                title="No live classes scheduled"
                hint="Classes your trainers schedule for your courses will be listed here."
              />
            ) : (
              <ul className="divide-y divide-line border border-line">
                {l.classes.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  >
                    <span>
                      {c.title}
                      <span className="block text-xs text-ink/60">
                        {c.course} · {when(c.scheduledAt)}
                      </span>
                    </span>
                    <Badge
                      tone={
                        c.state === "live" || c.state === "joinable"
                          ? "ok"
                          : c.state === "cancelled"
                            ? "danger"
                            : "neutral"
                      }
                    >
                      {words(c.state)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </PortalSection>
      <PortalSection title="My reminders">
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={rem}>
          {(r) =>
            r.length === 0 ? (
              <EmptyState
                title="No reminders"
                hint="Reminders you add for yourself show up here."
              />
            ) : (
              <ul className="divide-y divide-line border border-line">
                {r.map((x) => (
                  <li
                    key={x.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  >
                    <span>
                      {x.title}
                      <span className="block text-xs text-ink/60">
                        {when(x.remindAt)}
                        {x.repeat !== "none" ? ` · repeats ${x.repeat}` : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="text-red-800 underline"
                      onClick={() =>
                        void act.run(
                          `${H}/reminders/${x.id}/cancel`,
                          "POST",
                          undefined,
                          "Reminder cancelled.",
                        )
                      }
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <form
          className="mt-4 grid gap-3 border-t border-line pt-3 sm:grid-cols-3"
          aria-label="Add a reminder"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${H}/reminders`,
                "POST",
                { title: t, remindAt: toIso(at), repeat: rep },
                "Reminder added.",
              )
            ) {
              setT("");
              setAt("");
              setRep("none");
            }
          }}
        >
          <Row label="Remind me to">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                required
                maxLength={120}
                value={t}
                onChange={(e) => setT(e.target.value)}
              />
            )}
          </Row>
          <Row label="When">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                required
                className="input w-full"
                value={at}
                onChange={(e) => setAt(e.target.value)}
              />
            )}
          </Row>
          <Row label="Repeat">
            {(id) => (
              <select
                id={id}
                className="input w-full"
                value={rep}
                onChange={(e) => setRep(e.target.value)}
              >
                <option value="none">Once</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
              </select>
            )}
          </Row>
          <div className="sm:col-span-3">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
              Add reminder
            </button>
          </div>
        </form>
      </PortalSection>
    </>
  );
}

function FeedbackAndReflection() {
  const wait = useGet<Waiting>(`${H}/feedback/waiting`);
  const refl = useGet<Reflections>(`${H}/reflections`);
  const act = useAction(() => {
    wait.reload();
    refl.reload();
  });
  const [q, setQ] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState("");
  const [body, setBody] = useState("");
  return (
    <>
      <PortalSection title="Feedback waiting for you">
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={wait}>
          {(w) =>
            w.length === 0 ? (
              <EmptyState
                title="You have read all your feedback"
                hint="New trainer feedback on your work will appear here."
              />
            ) : (
              <ul className="space-y-3">
                {w.map((f) => (
                  <li key={f.id} className="border border-line p-3 text-sm">
                    <p className="font-medium">{f.title ?? "Marked work"}</p>
                    <p className="text-xs text-ink/60">
                      Marked {day(f.gradedAt)} · waiting {f.waitingDays} day
                      {f.waitingDays === 1 ? "" : "s"}
                    </p>
                    <label className="mt-2 block text-xs">
                      Question for your trainer (optional)
                      <textarea
                        className="input mt-1 w-full"
                        rows={2}
                        maxLength={1000}
                        value={q[f.id] ?? ""}
                        onChange={(e) => setQ({ ...q, [f.id]: e.target.value })}
                      />
                    </label>
                    <div className="mt-2 flex gap-3">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() =>
                          void act.run(
                            `${H}/feedback/${f.id}/acknowledge`,
                            "POST",
                            { understood: true },
                            "Thanks. Marked as understood.",
                          )
                        }
                      >
                        I understand it
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={!(q[f.id] ?? "").trim()}
                        onClick={() =>
                          void act.run(
                            `${H}/feedback/${f.id}/acknowledge`,
                            "POST",
                            { understood: false, question: q[f.id] },
                            "Your question was sent to your trainer.",
                          )
                        }
                      >
                        I have a question
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </PortalSection>
      <PortalSection title="My reflections">
        <Loaded q={refl}>
          {(r) => (
            <>
              {r.nudge && <p className="mb-2 text-sm text-amber-800">{r.nudge}</p>}
              {r.entries.length === 0 ? (
                <EmptyState
                  title="No reflections yet"
                  hint="Write a short reflection after a lesson or assignment to keep a learning journal."
                />
              ) : (
                <ul className="space-y-2">
                  {r.entries.slice(0, 10).map((e) => (
                    <li key={e.id} className="border border-line p-3 text-sm">
                      <p className="font-medium">{e.prompt}</p>
                      <p className="mt-1 whitespace-pre-wrap">{e.body}</p>
                      <p className="mt-1 text-xs text-ink/60">
                        {when(e.createdAt)}{" "}
                        <button
                          type="button"
                          className="ml-2 text-red-800 underline"
                          onClick={async () =>
                            (await confirmAction("Delete this reflection?")) &&
                            void act.run(
                              `${H}/reflections/${e.id}`,
                              "DELETE",
                              undefined,
                              "Deleted.",
                            )
                          }
                        >
                          Delete
                        </button>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-4 space-y-3 border-t border-line pt-3"
                aria-label="Write a reflection"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    await act.run(`${H}/reflections`, "POST", { prompt, body }, "Reflection saved.")
                  ) {
                    setBody("");
                  }
                }}
              >
                <Row label="Reflect on">
                  {(id) => (
                    <select
                      id={id}
                      className="input w-full"
                      required
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    >
                      <option value="">Choose a question…</option>
                      {r.prompts.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </Row>
                <Row label="Your thoughts">
                  {(id) => (
                    <textarea
                      id={id}
                      className="input w-full"
                      rows={4}
                      required
                      maxLength={5000}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                    />
                  )}
                </Row>
                <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
                  Save reflection
                </button>
              </form>
            </>
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Progress() {
  const c = useGet<Completion>(`${H}/completion`);
  return (
    <PortalSection title="Progress in each course">
      <Loaded q={c}>
        {(d) =>
          d.courses.length === 0 ? (
            <EmptyState
              title="You are not enrolled in a course yet"
              hint="Once you are on a class list, your courses will appear here."
            />
          ) : (
            <ul className="space-y-3">
              {d.courses.map((x) => {
                const pct = x.lessonsTotal ? Math.round((x.lessonsDone / x.lessonsTotal) * 100) : 0;
                return (
                  <li key={x.courseId} className="border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-base">{x.title}</span>
                      {x.complete && <Badge tone="ok">Complete</Badge>}
                    </div>
                    <div
                      className="my-2 h-2 w-full bg-cream"
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Lessons done in ${x.title}`}
                    >
                      <div className="h-2 bg-navy" style={{ width: `${pct}%` }} />
                    </div>
                    <dl className="grid gap-2 sm:grid-cols-4">
                      <div>
                        <dt className="text-xs text-ink/55">Lessons</dt>
                        <dd>
                          {x.lessonsDone} of {x.lessonsTotal}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink/55">Assignments marked</dt>
                        <dd>
                          {x.assignmentsGraded} of {x.assignmentsTotal}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink/55">Assessments done</dt>
                        <dd>
                          {x.assessmentsDone} of {x.assessmentsTotal}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink/55">Attendance · average mark</dt>
                        <dd>
                          {x.attendancePercent ?? "—"}% · {x.averagePercent ?? "—"}%
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </PortalSection>
  );
}

function Preferences() {
  const p = useGet<Prefs>(`${H}/preferences`);
  const lang = useGet<{ language: string; supported: string[] }>(`${H}/language`);
  const act = useAction(() => {
    p.reload();
    lang.reload();
  });
  const [draft, setDraft] = useState<Prefs | null>(null);
  const v = draft ?? p.data;
  const set = (patch: Partial<Prefs>) => v && setDraft({ ...v, ...patch });
  const LANG: Record<string, string> = { en: "English", sw: "Kiswahili", fr: "Français" };
  return (
    <PortalSection title="How I like to study">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={p}>
        {() =>
          v && (
            <form
              className="space-y-4"
              aria-label="Study preferences"
              onSubmit={async (e) => {
                e.preventDefault();
                await act.run(
                  `${H}/preferences`,
                  "PUT",
                  {
                    pace: v.pace,
                    format: v.format,
                    studyDays: v.studyDays,
                    studyStartHour: v.studyStartHour,
                    dailyGoalMinutes: v.dailyGoalMinutes,
                    remindersOn: v.remindersOn,
                  },
                  "Preferences saved.",
                );
                setDraft(null);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Row label="Pace">
                  {(id) => (
                    <select
                      id={id}
                      className="input w-full"
                      value={v.pace}
                      onChange={(e) => set({ pace: e.target.value })}
                    >
                      <option value="relaxed">Relaxed</option>
                      <option value="steady">Steady</option>
                      <option value="intensive">Intensive</option>
                    </select>
                  )}
                </Row>
                <Row label="Preferred format">
                  {(id) => (
                    <select
                      id={id}
                      className="input w-full"
                      value={v.format}
                      onChange={(e) => set({ format: e.target.value })}
                    >
                      <option value="video">Video</option>
                      <option value="text">Reading</option>
                      <option value="audio">Audio</option>
                      <option value="mixed">A mix</option>
                    </select>
                  )}
                </Row>
                <Row label="Start studying at (hour, 5 to 21)">
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      min={5}
                      max={21}
                      className="input w-full"
                      value={v.studyStartHour ?? ""}
                      onChange={(e) =>
                        set({
                          studyStartHour: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  )}
                </Row>
                <Row label="Daily goal (minutes, 10 to 480)">
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      min={10}
                      max={480}
                      className="input w-full"
                      value={v.dailyGoalMinutes ?? ""}
                      onChange={(e) =>
                        set({
                          dailyGoalMinutes: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  )}
                </Row>
              </div>
              <fieldset>
                <legend className="text-sm font-medium">Days I study</legend>
                <div className="mt-1 flex flex-wrap gap-3">
                  {DAYS.map((d, i) => (
                    <label key={d} className="flex items-center gap-1 text-sm">
                      <input
                        type="checkbox"
                        checked={v.studyDays.includes(i)}
                        onChange={(e) =>
                          set({
                            studyDays: e.target.checked
                              ? [...v.studyDays, i].sort()
                              : v.studyDays.filter((x) => x !== i),
                          })
                        }
                      />
                      {d}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={v.remindersOn}
                  onChange={(e) => set({ remindersOn: e.target.checked })}
                />{" "}
                Send me study reminders
              </label>
              <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
                Save preferences
              </button>
            </form>
          )
        }
      </Loaded>
      <Loaded q={lang}>
        {(l) => (
          <div className="mt-5 border-t border-line pt-3">
            <Row label="Language for messages and reminders">
              {(id) => (
                <select
                  id={id}
                  className="input w-full max-w-xs"
                  value={l.language}
                  onChange={(e) =>
                    void act.run(
                      `${H}/language`,
                      "PUT",
                      { language: e.target.value },
                      "Language saved.",
                    )
                  }
                >
                  {l.supported.map((c) => (
                    <option key={c} value={c}>
                      {LANG[c] ?? c}
                    </option>
                  ))}
                </select>
              )}
            </Row>
          </div>
        )}
      </Loaded>
    </PortalSection>
  );
}

export default function StudentStudyDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("today");
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Study desk</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Your day in one place: what to do next, your goals and plan, your calendar, feedback to read
        and how you study best.
      </p>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Study desk" />
      </div>
      <TabPanel id={tab}>
        {tab === "today" && <Today />}
        {tab === "goals" && <GoalsAndPlan />}
        {tab === "calendar" && <CalendarAndReminders />}
        {tab === "feedback" && <FeedbackAndReflection />}
        {tab === "progress" && <Progress />}
        {tab === "prefs" && <Preferences />}
      </TabPanel>
      <RelatedTools area="study" />
    </PortalShell>
  );
}
