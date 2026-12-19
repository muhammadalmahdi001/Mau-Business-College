// A65 STU — Student hub, part 1: where to pick up, goals, study plan and reminders, calendar feeds.
// Real routes (under /student-hub): GET /resume, GET /courses/:id/resume, GET /completion, GET /courses/:id/completion, GET /outstanding,
// POST|GET /goals, PUT /goals/:id/progress, POST /goals/:id/drop, POST|GET /plan, GET /plan/suggestions, POST /plan/suggestions/accept, POST /plan/:id/done, DELETE /plan/:id,
// GET /calendar/assignments, GET /calendar/live-classes, GET /calendar/assignments.ics, GET /calendar/live-classes.ics, POST|GET /reminders, POST /reminders/:id/cancel.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Empty, Segmented, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { U } from "./stuRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const iso = (v: string) => (v ? new Date(v).toISOString() : "");
const dayIso = (v: string) => (v ? new Date(`${v}T00:00:00`).toISOString() : null);
const todayStr = () => new Date().toISOString().slice(0, 10);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

export function PickUpPanel() {
  const resume = useGet<Rec>(U.getResume);
  const done = useGet<unknown>(U.getCompletion);
  const todo = useGet<unknown>(U.getOutstanding);
  const tasks = rowsOf(todo.data, "tasks");
  const courses = rowsOf(done.data, "courses");
  return (
    <div className="space-y-4">
      <Section title="Where you stopped">
        <Loaded q={resume}>
          {(r) =>
            !str(r.courseId) ? (
              <Empty>{str(r.message, "Nothing to resume yet.")}</Empty>
            ) : (
              <div className="rounded border border-line bg-white p-3 text-sm">
                <p className="font-medium">{str(r.title)}</p>
                {str(r.lessonTitle ?? r.lesson) && <p>Next: {str(r.lessonTitle ?? r.lesson)}</p>}
                {str(r.message) && <p className="text-ink/70">{str(r.message)}</p>}
              </div>
            )
          }
        </Loaded>
      </Section>
      <Section title="Still to do">
        <Loaded q={todo}>
          {() =>
            tasks.length === 0 ? (
              <Empty>You have nothing outstanding. Well done.</Empty>
            ) : (
              <div className="space-y-2">
                <Tally
                  items={[
                    { k: "Tasks", v: tasks.length },
                    {
                      k: "Late",
                      v: tasks.filter((t) => bool(t.overdue) || str(t.urgency) === "overdue")
                        .length,
                      tone: "warn",
                    },
                  ]}
                />
                <ul className="space-y-2">
                  {tasks.map((t, i) => (
                    <li
                      key={str(t.id, String(i))}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{str(t.title)}</span>
                        {str(t.course) && <span className="text-ink/65"> · {str(t.course)}</span>}
                      </span>
                      <span className="text-xs">
                        {str(t.dueAt) ? `due ${stamp(str(t.dueAt))}` : str(t.kind)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          }
        </Loaded>
      </Section>
      <Section title="Progress in each course">
        <Loaded q={done}>
          {() =>
            courses.length === 0 ? (
              <Empty>You are not enrolled in a course yet.</Empty>
            ) : (
              <ul className="space-y-3">
                {courses.map((c) => (
                  <li
                    key={str(c.courseId)}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(c.title)}</span>
                      <span className="text-xs">Certificate: {str(c.certificate, "none")}</span>
                    </div>
                    <Meter
                      value={
                        num(c.lessonsTotal)
                          ? Math.round((num(c.lessonsDone) / num(c.lessonsTotal)) * 100)
                          : 0
                      }
                      label={`${num(c.lessonsDone)} of ${num(c.lessonsTotal)} lessons`}
                    />
                    <p className="text-xs text-ink/70">
                      Assignments marked {num(c.assignmentsGraded)}/{num(c.assignmentsTotal)} ·
                      assessments {num(c.assessmentsDone)}/{num(c.assessmentsTotal)}
                      {c.averagePercent != null ? ` · average ${num(c.averagePercent)}%` : ""}
                      {c.attendancePercent != null
                        ? ` · attendance ${num(c.attendancePercent)}%`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function GoalsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(U.getGoals, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const courses = useCourseList();
  const [title, setTitle] = useState("");
  const [course, setCourse] = useState("");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [pct, setPct] = useState<Record<string, string>>({});
  const goals = rowsOf(q.data, "goals");
  const problem =
    title.trim().length < 3
      ? "Name the goal (at least 3 letters)."
      : date && date < todayStr()
        ? "The target date has passed."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          goals.length === 0 ? (
            <Empty>You have not set a goal yet. Add one below.</Empty>
          ) : (
            <ul className="space-y-3">
              {goals.map((g) => {
                const id = str(g.id);
                const p = num(g.progress);
                const open = str(g.status) === "active";
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(g.title)}</span>
                      <span className="flex gap-1">
                        <StatusPill status={str(g.status)} />
                        {str(g.health) && str(g.health) !== "on_track" && (
                          <StatusPill status={str(g.health)} />
                        )}
                      </span>
                    </div>
                    <Meter value={p} label={`${p}% done`} />
                    {str(g.targetDate) && (
                      <p className="text-xs text-ink/65">Target: {dayOnly(str(g.targetDate))}</p>
                    )}
                    {open && (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div className="w-32">
                          <Field
                            label="Progress %"
                            type="number"
                            value={pct[id] ?? String(p)}
                            onChange={(v) => setPct({ ...pct, [id]: v })}
                          />
                        </div>
                        <Go
                          busy={act.busy}
                          disabled={!(Number(pct[id] ?? p) >= 0 && Number(pct[id] ?? p) <= 100)}
                          onClick={() =>
                            void act.run(
                              U.putGoalsProgress(id),
                              "PUT",
                              { progress: Math.round(Number(pct[id] ?? p)) },
                              "Progress saved.",
                            )
                          }
                        >
                          Save progress
                        </Go>
                        <TwoStep
                          label="Drop this goal"
                          sure="Yes, drop it"
                          danger
                          onYes={() =>
                            void act.run(U.postGoalsDrop(id), "POST", {}, "Goal dropped.")
                          }
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Set a goal"
        submit="Add the goal"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              U.postGoals,
              "POST",
              {
                title: title.trim(),
                courseId: course || null,
                targetDate: dayIso(date),
                note: note.trim() || null,
              },
              "Goal added.",
            )
          ) {
            setTitle("");
            setNote("");
            setDate("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="What do you want to achieve?" value={title} onChange={setTitle} max={140} />
        <Choose1
          label="For which course (optional)"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Not tied to a course"
          wide
        />
        <Field label="Target date (optional)" type="date" value={date} onChange={setDate} />
        <Field label="Note (optional)" value={note} onChange={setNote} max={500} />
      </FormCard>
    </div>
  );
}

const KINDS = [
  { id: "study", label: "Study" },
  { id: "revision", label: "Revision" },
  { id: "assignment", label: "Assignment work" },
  { id: "reading", label: "Reading" },
];
export function PlanPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(U.getPlan, [n]);
  const sug = useGet<unknown>(U.getPlanSuggestions, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const courses = useCourseList();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("study");
  const [course, setCourse] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const items = rowsOf(q.data, "items");
  const proposals = rowsOf(sug.data, "suggestions", "items");
  const problem =
    title.trim().length < 2
      ? "Name the session."
      : !from || !to
        ? "Set when it starts and ends."
        : new Date(to) <= new Date(from)
          ? "It must end after it starts."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Suggested sessions">
        <Loaded q={sug}>
          {() =>
            proposals.length === 0 ? (
              <Empty>No suggestions right now.</Empty>
            ) : (
              <div className="space-y-2">
                <ul className="space-y-1 text-sm">
                  {proposals.map((s, i) => (
                    <li key={i} className="rounded border border-line bg-white p-2">
                      {str(s.title)} · {stamp(str(s.startsAt))}
                    </li>
                  ))}
                </ul>
                <Go
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      U.postPlanSuggestionsAccept,
                      "POST",
                      {},
                      "Suggested sessions added to your plan.",
                    )
                  }
                >
                  Add all to my plan
                </Go>
              </div>
            )
          }
        </Loaded>
      </Section>
      <Section title="My plan">
        <Loaded q={q}>
          {() =>
            items.length === 0 ? (
              <Empty>Your plan is empty.</Empty>
            ) : (
              <ul className="space-y-2">
                {items.map((it) => (
                  <li key={str(it.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(it.title)}</span>
                      <span className="text-xs">{stamp(str(it.startsAt))}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {str(it.status) === "done" ? (
                        <StatusPill status="done" />
                      ) : (
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(U.postPlanDone(str(it.id)), "POST", {}, "Marked done.")
                          }
                        >
                          Mark done
                        </Go>
                      )}
                      <TwoStep
                        label="Remove"
                        sure="Yes, remove"
                        danger
                        onYes={() =>
                          void act.run(
                            U.deletePlan(str(it.id)),
                            "DELETE",
                            undefined,
                            "Removed from your plan.",
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Add a session"
        submit="Add to plan"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              U.postPlan,
              "POST",
              {
                title: title.trim(),
                kind,
                courseId: course || null,
                startsAt: iso(from),
                endsAt: iso(to),
              },
              "Added to your plan.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="What will you do?" value={title} onChange={setTitle} max={120} />
        <Select label="Kind" value={kind} onChange={setKind} options={KINDS} />
        <Choose1
          label="Course (optional)"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Not tied to a course"
          wide
        />
        <Field label="Starts" type="datetime-local" value={from} onChange={setFrom} />
        <Field label="Ends" type="datetime-local" value={to} onChange={setTo} />
      </FormCard>
    </div>
  );
}

export function CalendarRemindersPanel() {
  const [view, setView] = useState("assignments");
  const [days, setDays] = useState("30");
  const cal = useGet<unknown>(
    `${view === "assignments" ? U.getCalendarAssignments : U.getCalendarLiveClasses}?days=${days}`,
    [view, days],
  );
  const [n, setN] = useState(0);
  const rem = useGet<unknown>(U.getReminders, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [at, setAt] = useState("");
  const [repeat, setRepeat] = useState("none");
  const [dl, setDl] = useState("");
  const entries = rowsOf(cal.data, "items", "entries", "events");
  const mine = rowsOf(rem.data, "reminders", "items");
  const problem =
    title.trim().length < 2
      ? "Say what to remind you about."
      : !at
        ? "Choose when."
        : new Date(at) <= new Date()
          ? "Choose a time in the future."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {dl && (
        <p role="alert" className="text-sm text-red-700">
          {dl}
        </p>
      )}
      <Segmented
        name="stu-cal"
        value={view}
        onChange={setView}
        options={[
          { id: "assignments", label: "Deadlines" },
          { id: "live", label: "Live classes" },
        ]}
      />
      <Segmented
        name="stu-cal-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "14", label: "2 weeks" },
          { id: "30", label: "30 days" },
          { id: "60", label: "60 days" },
        ]}
      />
      <Loaded q={cal}>
        {() =>
          entries.length === 0 ? (
            <Empty>Nothing is scheduled in this time.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {entries.map((e, i) => (
                <li
                  key={str(e.id, String(i))}
                  className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    {str(e.title ?? e.name)}
                    {str(e.course ?? e.courseTitle) && (
                      <span className="text-ink/65"> · {str(e.course ?? e.courseTitle)}</span>
                    )}
                  </span>
                  <span className="text-xs">{stamp(str(e.dueAt ?? e.startsAt ?? e.start))}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Go
        quiet
        onClick={() => {
          setDl("");
          downloadFrom(
            view === "assignments" ? U.getCalendarAssignmentsIcs : U.getCalendarLiveClassesIcs,
            `${view}.ics`,
          ).catch((e) => setDl((e as Error).message || "The download failed."));
        }}
      >
        Download for my phone calendar (.ics)
      </Go>
      <Section title="My reminders">
        <Loaded q={rem}>
          {() =>
            mine.length === 0 ? (
              <Empty>You have no reminders.</Empty>
            ) : (
              <ul className="space-y-2">
                {mine.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {str(r.title)} · {stamp(str(r.remindAt))}
                      {str(r.repeat) && str(r.repeat) !== "none" ? ` · ${str(r.repeat)}` : ""}
                    </span>
                    {str(r.status) !== "cancelled" && (
                      <TwoStep
                        label="Cancel"
                        sure="Yes, cancel it"
                        danger
                        onYes={() =>
                          void act.run(
                            U.postRemindersCancel(str(r.id)),
                            "POST",
                            {},
                            "Reminder cancelled.",
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Remind me"
        submit="Set the reminder"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              U.postReminders,
              "POST",
              { title: title.trim(), remindAt: iso(at), repeat },
              "Reminder set.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Setting it is off because: {problem}</p>}
        <Field label="About" value={title} onChange={setTitle} max={120} />
        <Field label="When" type="datetime-local" value={at} onChange={setAt} />
        <Select
          label="Repeat"
          value={repeat}
          onChange={setRepeat}
          options={[
            { id: "none", label: "Just once" },
            { id: "daily", label: "Every day" },
            { id: "weekly", label: "Every week" },
          ]}
        />
      </FormCard>
    </div>
  );
}
