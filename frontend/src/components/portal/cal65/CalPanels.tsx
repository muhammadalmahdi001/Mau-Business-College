// A65 CAL — Calendar and deadlines: a learner’s study plan and reminders, deadline pile-ups, where each calendar entry comes from, revision sessions for a whole course,
// and the health of calendar syncing with Google, Outlook and calendar feeds.
// Real routes (under /registry-cal40): GET|POST /study, POST /study/remove, GET|POST /reminders, GET /revision/mine, POST /revision/course, GET /deadline-conflicts, POST /deadline-conflicts/warn,
// GET /sources, POST /sync/runs, POST /sync/runs/:id/close, POST /sync/runs/:id/errors, POST /sync/runs/:id/retry, GET /sync/health, GET /sync/errors, POST /sync/errors/:id/resolve.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { NumBox, Section, whole } from "../ui62";
import { K } from "./calRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const iso = (v: string) => new Date(v).toISOString();
const when = (a: unknown, b: unknown) =>
  `${stamp(str(a))} to ${new Date(str(b)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
const REMIND = [
  { id: "", label: "No reminder" },
  { id: "10", label: "10 minutes before" },
  { id: "30", label: "30 minutes before" },
  { id: "60", label: "1 hour before" },
  { id: "1440", label: "1 day before" },
];

export function StudyPlannerPanel() {
  const [n, setN] = useState(0);
  const study = useGet<unknown>(K.getStudy, [n]);
  const revision = useGet<unknown>(K.getRevisionMine, [n]);
  const upcoming = useGet<unknown>(K.getReminders, [n]);
  const courses = useCourseList();
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [course, setCourse] = useState("");
  const [note, setNote] = useState("");
  const [rem, setRem] = useState("30");
  const problem =
    title.trim().length < 2
      ? "Name the study session."
      : !from || !to
        ? "Set the start and end."
        : new Date(to) <= new Date(from)
          ? "It must end after it starts."
          : "";
  const mine = rowsOf(study.data, "items");
  const rev = rowsOf(revision.data, "items");
  return (
    <div className="space-y-4">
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
      <Section title="Coming up with a reminder">
        <Loaded q={upcoming}>
          {() => {
            const r = rowsOf(upcoming.data, "items");
            return r.length === 0 ? (
              <Empty>No reminders are set.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {r.map((e) => (
                  <li key={str(e.id)} className="rounded border border-line bg-white p-2">
                    {str(e.title)} — {stamp(str(e.startsAt))}{" "}
                    <span className="text-xs text-ink/60">
                      ({num(e.reminderMinutes)} min before)
                    </span>
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      </Section>
      <Section title="My study sessions">
        <Loaded q={study}>
          {() =>
            mine.length === 0 ? (
              <Empty>You have no study sessions planned.</Empty>
            ) : (
              <ul className="space-y-2">
                {mine.map((e) => (
                  <li key={str(e.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(e.title)}</span>
                      <span className="text-xs text-ink/65">{when(e.startsAt, e.endsAt)}</span>
                    </div>
                    {str(e.note) && <p className="text-xs text-ink/70">{str(e.note)}</p>}
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Select
                        label="Reminder"
                        value={e.reminderMinutes == null ? "" : String(num(e.reminderMinutes))}
                        onChange={(v) =>
                          void act.run(
                            K.postReminders,
                            "POST",
                            { id: str(e.id), minutes: v ? Number(v) : null },
                            v ? "Reminder set." : "Reminder removed.",
                          )
                        }
                        options={REMIND.filter((r) => r.id)}
                        none="No reminder"
                      />
                      <TwoStep
                        label="Remove"
                        sure="Yes, remove"
                        danger
                        onYes={() =>
                          void act.run(
                            K.postStudyRemove,
                            "POST",
                            { id: str(e.id) },
                            "Study session removed.",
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
      {rev.length > 0 && (
        <Section title="Revision sessions I booked or was given">
          <ul className="space-y-1 text-sm">
            {rev.map((e) => (
              <li key={str(e.id)} className="rounded border border-line bg-white p-2">
                {str(e.title)} — {when(e.startsAt, e.endsAt)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <FormCard
        title="Plan a study session"
        submit="Add to my calendar"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              K.postStudy,
              "POST",
              {
                title: title.trim(),
                startsAt: iso(from),
                endsAt: iso(to),
                courseId: course || undefined,
                note: note.trim() || undefined,
                reminderMinutes: rem ? Number(rem) : undefined,
              },
              "Study session added.",
            )
          ) {
            setTitle("");
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="What will you study?" value={title} onChange={setTitle} max={200} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts" type="datetime-local" value={from} onChange={setFrom} />
          <Field label="Ends" type="datetime-local" value={to} onChange={setTo} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Course (optional)"
            value={course}
            onChange={setCourse}
            none="Not tied to a course"
            options={courses.options}
          />
          <Select
            label="Remind me"
            value={rem}
            onChange={setRem}
            options={REMIND.filter((r) => r.id)}
            none="No reminder"
          />
        </div>
        <Field label="Note (optional)" value={note} onChange={setNote} max={500} />
      </FormCard>
    </div>
  );
}

export function DeadlineAndSourcePanel() {
  const clash = useGet<Rec>(K.getDeadlineConflicts);
  const src = useGet<Rec>(`${K.getSources}?days=30`);
  const warn = useAction();
  const [only, setOnly] = useState("");
  return (
    <div className="space-y-4">
      <Panel
        title="Deadlines that pile up"
        note="Two or more deadlines or exams within 48 hours of each other."
      >
        <Loaded q={clash}>
          {(d) => {
            const cl = asArr<Rec>(d.clusters);
            return cl.length === 0 ? (
              <Banner tone="ok">
                No pile-ups in the next 45 days ({num(d.checked)} dates checked).
              </Banner>
            ) : (
              <div className="space-y-2">
                {cl.map((c, i) => (
                  <div key={i} className="rounded border border-gold-dark/40 bg-white p-3 text-sm">
                    <p className="font-medium">
                      {num(c.count)} due between {stamp(str(c.from))} and {stamp(str(c.to))}
                    </p>
                    <ul className="list-disc pl-5 text-xs">
                      {asArr<Rec>(c.items).map((x) => (
                        <li key={str(x.id)}>
                          {str(x.title)}
                          {str(x.course) && ` (${str(x.course)})`}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {warn.msg && (
                  <p role="status" className="text-sm text-green-800">
                    {warn.msg}
                  </p>
                )}
                {warn.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {warn.err}
                  </p>
                )}
                <Go
                  busy={warn.busy}
                  onClick={() =>
                    void warn.run(
                      K.postDeadlineConflictsWarn,
                      "POST",
                      {},
                      "A warning was added to your notifications.",
                    )
                  }
                >
                  Send me a warning
                </Go>
              </div>
            );
          }}
        </Loaded>
      </Panel>
      <Panel title="Where my calendar entries come from">
        <Loaded q={src}>
          {(d) => {
            const items = asArr<Rec>(d.items).filter(
              (i) => !only || str(rec(i.source).source) === only,
            );
            const counts = Object.entries(rec(d.counts));
            return (
              <div className="space-y-3">
                <Tally items={counts.map(([k, v]) => ({ k: k.replace(/_/g, " "), v: num(v) }))} />
                <Select
                  label="Show only"
                  value={only}
                  onChange={setOnly}
                  none="Everything"
                  options={counts.map(([k]) => ({ id: k, label: k.replace(/_/g, " ") }))}
                />
                {items.length === 0 ? (
                  <Empty>Nothing in the next 30 days.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {items.slice(0, 60).map((i, k) => (
                      <li
                        key={str(i.id) || k}
                        className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>{str(i.title)}</span>
                        <span className="text-xs text-ink/65">
                          {stamp(str(i.startsAt))} ·{" "}
                          {str(rec(i.source).label) || str(rec(i.source).source)}
                          {bool(i.editableByLearner) ? " · yours to change" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }}
        </Loaded>
      </Panel>
    </div>
  );
}

export function CourseRevisionPanel() {
  const courses = useCourseList();
  const act = useAction();
  const [course, setCourse] = useState("");
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const problem = !course
    ? "Choose the course."
    : title.trim().length < 3
      ? "Name the session."
      : !from || !to
        ? "Set the start and end."
        : new Date(to) <= new Date(from)
          ? "It must end after it starts."
          : new Date(from) < new Date()
            ? "It must start in the future."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        A revision session is put on the calendar of every learner enrolled on the course, and each
        of them is told about it.
      </Banner>
      <FormCard
        title="Schedule a revision session"
        submit="Schedule for the whole course"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              K.postRevisionCourse,
              "POST",
              { courseId: course, title: title.trim(), startsAt: iso(from), endsAt: iso(to) },
              "Revision session scheduled.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Scheduling is off because: {problem}</p>}
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose…"
          wide
        />
        <Field label="Session name" value={title} onChange={setTitle} max={200} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts" type="datetime-local" value={from} onChange={setFrom} />
          <Field label="Ends" type="datetime-local" value={to} onChange={setTo} />
        </div>
      </FormCard>
    </div>
  );
}

const PROVIDERS = [
  { id: "google", label: "Google Calendar" },
  { id: "outlook", label: "Outlook" },
  { id: "ics_feed", label: "Calendar feed (ICS)" },
];
export function SyncMonitorPanel({ canManage }: { canManage: boolean }) {
  const [n, setN] = useState(0);
  const health = useGet<Rec>(K.getSyncHealth, [n]);
  const errors = useGet<unknown>(canManage ? K.getSyncErrors : null, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [provider, setProvider] = useState("google");
  const [direction, setDirection] = useState("both");
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [item, setItem] = useState<Record<string, string>>({});
  const [code, setCode] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const errRows = rowsOf(errors.data, "items");
  return (
    <div className="space-y-4">
      <Banner>
        Calendar sync copies the college calendar to people’s own Google or Outlook calendars. A run
        is opened when a sync starts and closed with a count of what worked.
      </Banner>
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
      <Section title="Health by provider">
        <Loaded q={health}>
          {(d) => {
            const ps = Object.entries(rec(d.providers));
            const recent = asArr<Rec>(d.recent);
            return (
              <div className="space-y-3">
                {ps.length === 0 ? (
                  <Empty>No sync has run in the last while.</Empty>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-3">
                    {ps.map(([p, h]) => (
                      <div key={p} className="rounded border border-line bg-white p-3 text-sm">
                        <p className="font-medium">
                          {PROVIDERS.find((x) => x.id === p)?.label ?? p}
                        </p>
                        <StatusPill status={str(rec(h).state ?? rec(h).status) || "unknown"} />
                        <p className="mt-1 text-xs text-ink/65">
                          {Object.entries(rec(h))
                            .filter(([, v]) => typeof v === "number")
                            .map(
                              ([k, v]) =>
                                `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${String(v)}`,
                            )
                            .join(" · ")}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {recent.length > 0 && (
                  <ul className="space-y-2">
                    {recent.slice(0, 10).map((r) => {
                      const id = str(r.id);
                      const open = str(r.status) === "running" || str(r.status) === "open";
                      const retry = ["partial", "failed"].includes(str(r.status));
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span>
                              {PROVIDERS.find((x) => x.id === str(r.provider))?.label ??
                                str(r.provider)}{" "}
                              · {str(r.direction)}
                            </span>
                            <StatusPill status={str(r.status)} />
                          </div>
                          <p className="text-xs text-ink/60">
                            {stamp(str(r.startedAt))} · seen {num(r.itemsSeen)} · failed{" "}
                            {num(r.itemsFailed)} · attempt {num(r.attempt, 1)}
                          </p>
                          {canManage && open && (
                            <div className="mt-2 space-y-2">
                              <div className="grid gap-2 sm:grid-cols-[6rem_6rem_1fr_auto] items-end">
                                <NumBox
                                  label="Items seen"
                                  value={seen[id] ?? ""}
                                  onChange={(v) => setSeen({ ...seen, [id]: v })}
                                  min={0}
                                />
                                <NumBox
                                  label="Items failed"
                                  value={failed[id] ?? ""}
                                  onChange={(v) => setFailed({ ...failed, [id]: v })}
                                  min={0}
                                />
                                <Field
                                  label="What went wrong (if anything)"
                                  value={summary[id] ?? ""}
                                  onChange={(v) => setSummary({ ...summary, [id]: v })}
                                  max={500}
                                />
                                <Go
                                  busy={act.busy}
                                  disabled={
                                    whole(seen[id] ?? "") === null ||
                                    whole(failed[id] ?? "") === null ||
                                    (whole(failed[id] ?? "") ?? 0) > (whole(seen[id] ?? "") ?? 0)
                                  }
                                  onClick={() =>
                                    void act.run(
                                      K.postSyncRunsClose(id),
                                      "POST",
                                      {
                                        itemsSeen: whole(seen[id] ?? "") ?? 0,
                                        itemsFailed: whole(failed[id] ?? "") ?? 0,
                                        errorSummary: (summary[id] ?? "").trim() || undefined,
                                      },
                                      "Run closed.",
                                    )
                                  }
                                >
                                  Close the run
                                </Go>
                              </div>
                              <p className="text-xs text-ink/60">
                                Closing is off until both counts are filled and failed is not more
                                than seen.
                              </p>
                              <div className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto] items-end">
                                <Field
                                  label="Item that failed"
                                  value={item[id] ?? ""}
                                  onChange={(v) => setItem({ ...item, [id]: v })}
                                />
                                <Field
                                  label="Code"
                                  value={code[id] ?? ""}
                                  onChange={(v) => setCode({ ...code, [id]: v })}
                                />
                                <Field
                                  label="Message"
                                  value={msg[id] ?? ""}
                                  onChange={(v) => setMsg({ ...msg, [id]: v })}
                                />
                                <Go
                                  quiet
                                  busy={act.busy}
                                  disabled={
                                    !(item[id] ?? "").trim() ||
                                    !(code[id] ?? "").trim() ||
                                    !(msg[id] ?? "").trim()
                                  }
                                  onClick={async () => {
                                    if (
                                      await act.run(
                                        K.postSyncRunsErrors(id),
                                        "POST",
                                        {
                                          itemRef: item[id].trim(),
                                          code: code[id].trim(),
                                          message: msg[id].trim(),
                                        },
                                        "Error recorded.",
                                      )
                                    )
                                      setItem({ ...item, [id]: "" });
                                  }}
                                >
                                  Record an error
                                </Go>
                              </div>
                            </div>
                          )}
                          {canManage && retry && (
                            <div className="mt-2">
                              <Go
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    K.postSyncRunsRetry(id),
                                    "POST",
                                    {},
                                    "Retry started.",
                                  )
                                }
                              >
                                Retry this run
                              </Go>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          }}
        </Loaded>
      </Section>
      {canManage && (
        <>
          <Section title={`Open errors (${errRows.length})`}>
            <Loaded q={errors}>
              {() =>
                errRows.length === 0 ? (
                  <Empty>No unresolved sync errors.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {errRows.map((e) => (
                      <li
                        key={str(e.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          <b>{str(e.code)}</b> {clip(str(e.message), 120)}{" "}
                          <span className="text-xs text-ink/60">
                            {str(e.itemRef)} · {stamp(str(e.createdAt))}
                          </span>
                        </span>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              K.postSyncErrorsResolve(str(e.id)),
                              "POST",
                              {},
                              "Marked as resolved.",
                            )
                          }
                        >
                          Mark resolved
                        </Go>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Open a sync run"
            submit="Open the run"
            busy={act.busy}
            onSubmit={() => act.run(K.postSyncRuns, "POST", { provider, direction }, "Run opened.")}
          >
            <Select label="Provider" value={provider} onChange={setProvider} options={PROVIDERS} />
            <Segmented
              name="sync-dir"
              value={direction}
              onChange={setDirection}
              options={[
                { id: "import", label: "Bring in" },
                { id: "export", label: "Send out" },
                { id: "both", label: "Both" },
              ]}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}
