// A62 ADM — keeping the system running: backups, failed jobs, scheduled tasks, maintenance windows and feature flags.
// Real routes (under /registry-adm39): GET /backup-dashboard, GET /failed-jobs, POST /failed-jobs/act, POST /failed-jobs/retry-media, GET /failed-jobs/history,
// GET /scheduled-tasks, POST /scheduled-tasks/state, GET /scheduled-tasks/runs, GET /maintenance-dashboard, POST /maintenance-dashboard/:id/cancel,
// GET /flag-admin, POST /flag-admin/explain, POST /flag-admin/advance, POST /flag-admin/pause.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, Meter, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  usePolling,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, plain } from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";

const B = "/registry-adm39";

/* ---------- backups ---------- */

export function BackupPanel() {
  const q = useGet<unknown>(`${B}/backup-dashboard`);
  usePolling(q.reload, 60000);
  return (
    <Loaded q={q}>
      {(raw) => {
        const d = rec(raw);
        const attention = asArr<string>(d.attention).map((x) => str(x));
        const parts = Object.entries(d).filter(
          ([k, v]) => k !== "attention" && v && typeof v === "object",
        );
        return (
          <div className="space-y-4">
            {attention.length ? (
              <Banner
                tone="warn"
                title={`${attention.length} thing${attention.length === 1 ? "" : "s"} need attention`}
              >
                <ul className="list-disc pl-5">
                  {attention.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </Banner>
            ) : (
              <Banner tone="ok" title="Backups look healthy">
                Nothing needs attention right now. This page refreshes every minute.
              </Banner>
            )}
            {parts.map(([k, v]) => {
              const p = rec(v);
              return (
                <Section key={k} title={words(k)} tone={p.ok === false ? "danger" : undefined}>
                  {p.ok === false ? (
                    <p role="alert" className="text-sm text-red-700">
                      Could not be read: {str(p.error)}
                    </p>
                  ) : (
                    <ResultView data={p.data ?? v} caption={words(k)} max={5} />
                  )}
                </Section>
              );
            })}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- failed jobs ---------- */

export function FailedJobsPanel() {
  const [days, setDays] = useState("14");
  const q = useGet<unknown>(`${B}/failed-jobs?days=${days}`, [days]);
  const hist = useGet<unknown>(`${B}/failed-jobs/history`);
  const [open, setOpen] = useState("");
  const [action, setAction] = useState<"retried" | "dismissed" | "escalated">("dismissed");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    hist.reload();
    setOpen("");
    setNote("");
  });
  const retry = useAction(q.reload);
  const d = rec(q.data);
  const jobs = asArr<Rec>(d.jobs);
  const by = rec(d.bySource);
  const key = (j: Rec) => `${str(j.source)}:${str(j.jobRef)}`;
  const needNote = action !== "retried";
  return (
    <div className="space-y-4">
      <Section
        title="Jobs that failed and nobody has dealt with"
        action={
          <Segmented
            name="Look back"
            value={days}
            onChange={setDays}
            options={[
              { id: "3", label: "3 days" },
              { id: "14", label: "14 days" },
              { id: "60", label: "60 days" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <>
              <Stats>
                <Stat label="Waiting" value={num(d.count)} tone={num(d.count) ? "warn" : "ok"} />
                <Stat label="Media jobs" value={num(by.media)} />
                <Stat label="Scheduled tasks" value={num(by.scheduled)} />
              </Stats>
              {num(by.media) > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <TwoStep
                    label="Retry every failed media job (up to 50)"
                    sure="Yes, retry them"
                    onYes={() =>
                      void retry.run(
                        `${B}/failed-jobs/retry-media`,
                        "POST",
                        undefined,
                        "Media jobs queued again.",
                      )
                    }
                  />
                  {retry.msg && (
                    <span role="status" className="text-xs text-forest">
                      {retry.msg}
                    </span>
                  )}
                  {retry.err && (
                    <span role="alert" className="text-xs text-red-700">
                      {retry.err}
                    </span>
                  )}
                </div>
              )}
              <ItemList
                rows={jobs}
                empty="Nothing has failed in this period."
                title={(r) => `${words(str(r.name))} (${str(r.source)})`}
                meta={(r) => [
                  { k: "Failed", v: when(str(r.failedAt)) },
                  { k: "Tries", v: String(num(r.attempts)) },
                  { k: "Error", v: str(r.error) },
                ]}
                tone={() => "warn"}
                body={(r) =>
                  open === key(r) ? (
                    <div className="mt-2 space-y-2 border-t border-line pt-2">
                      <Segmented
                        name="What will you do"
                        value={action}
                        onChange={setAction}
                        options={[
                          ...(str(r.source) === "media"
                            ? [{ id: "retried" as const, label: "Try again" }]
                            : []),
                          { id: "dismissed" as const, label: "Dismiss" },
                          { id: "escalated" as const, label: "Escalate" },
                        ]}
                      />
                      {needNote && (
                        <Field
                          label="Why"
                          value={note}
                          onChange={setNote}
                          max={300}
                          hint="At least 5 characters."
                        />
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <Go
                          busy={act.busy}
                          disabled={needNote && note.trim().length < 5}
                          onClick={() =>
                            void act.run(
                              `${B}/failed-jobs/act`,
                              "POST",
                              {
                                source: str(r.source),
                                jobRef: str(r.jobRef),
                                action:
                                  str(r.source) !== "media" && action === "retried"
                                    ? "dismissed"
                                    : action,
                                ...(note.trim() ? { note: note.trim() } : {}),
                              },
                              "Recorded.",
                            )
                          }
                        >
                          Record it
                        </Go>
                        {act.err && (
                          <span role="alert" className="text-xs text-red-700">
                            {act.err}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : null
                }
                actions={(r) => (
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    aria-expanded={open === key(r)}
                    onClick={() => {
                      setOpen(open === key(r) ? "" : key(r));
                      setAction(str(r.source) === "media" ? "retried" : "dismissed");
                    }}
                  >
                    {open === key(r) ? "Close" : "Deal with it"}
                  </button>
                )}
              />
            </>
          )}
        </Loaded>
      </Section>
      <Section title="What has been done about past failures">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Handled failures"
              rows={asArr<Rec>(hist.data).map((h) => ({ ...h, when: when(str(h.createdAt)) }))}
              only={["when", "source", "action", "note"]}
              empty="Nothing has been handled yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- scheduled tasks ---------- */

export function ScheduledTasksPanel() {
  const [age, setAge] = useState("36");
  const q = useGet<unknown>(`${B}/scheduled-tasks?maxAgeHours=${age}`, [age]);
  const [name, setName] = useState("");
  const runs = useGet<unknown>(
    name ? `${B}/scheduled-tasks/runs?name=${encodeURIComponent(name)}` : null,
    [name],
  );
  const [why, setWhy] = useState("");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data);
  const bad = rows.filter((r) => !/(ok|healthy|paused)/i.test(str(r.health))).length;
  return (
    <div className="space-y-4">
      <Section
        title="Scheduled tasks"
        action={
          <Segmented
            name="Counts as late after"
            value={age}
            onChange={setAge}
            options={[
              { id: "12", label: "12 h" },
              { id: "36", label: "36 h" },
              { id: "72", label: "3 days" },
            ]}
          />
        }
      >
        <Field label="Reason (needed to pause a task)" value={why} onChange={setWhy} max={300} />
        <Loaded q={q}>
          {() => (
            <>
              <Stats>
                <Stat label="Tasks" value={rows.length} />
                <Stat label="Need a look" value={bad} tone={bad ? "warn" : "ok"} />
                <Stat label="Paused" value={rows.filter((r) => r.paused === true).length} />
              </Stats>
              <ItemList
                rows={rows}
                empty="No scheduled tasks have run yet."
                title={(r) => words(str(r.name))}
                status={(r) => (r.paused === true ? "paused" : str(r.health))}
                tone={(r) => (/(late|fail|stale|bad)/i.test(str(r.health)) ? "warn" : undefined)}
                meta={(r) => [
                  { k: "Last run", v: r.lastRunAt ? when(str(r.lastRunAt)) : "never" },
                  { k: "Result", v: r.lastOk === null ? "" : r.lastOk ? "worked" : "failed" },
                  { k: "Runs", v: String(num(r.runs)) },
                  { k: "Error", v: str(r.lastError) },
                  { k: "Note", v: str(r.note) },
                ]}
                actions={(r) => (
                  <span className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="min-h-[44px] text-sm text-navy underline"
                      onClick={() => setName(str(r.name))}
                    >
                      See runs
                    </button>
                    {r.paused === true ? (
                      <TwoStep
                        label="Resume"
                        sure="Yes, resume"
                        onYes={() =>
                          void act.run(
                            `${B}/scheduled-tasks/state`,
                            "POST",
                            { name: str(r.name), enabled: true },
                            "Task resumed.",
                          )
                        }
                      />
                    ) : (
                      <TwoStep
                        label="Pause"
                        danger
                        sure="Yes, pause"
                        disabled={why.trim().length < 5}
                        onYes={() =>
                          void act.run(
                            `${B}/scheduled-tasks/state`,
                            "POST",
                            { name: str(r.name), enabled: false, note: why.trim() },
                            "Task paused.",
                          )
                        }
                      />
                    )}
                  </span>
                )}
              />
              {act.msg && (
                <p role="status" className="text-sm text-forest">
                  {act.msg}
                </p>
              )}
              {act.err && (
                <p role="alert" className="text-sm text-red-700">
                  {act.err}
                </p>
              )}
            </>
          )}
        </Loaded>
      </Section>
      {name && (
        <Section title={`Recent runs of ${words(name)}`}>
          <Loaded q={runs}>
            {() => (
              <AutoTable
                caption="Runs"
                rows={asArr<Rec>(runs.data).map((r) => ({
                  ...r,
                  started: when(str(r.startedAt)),
                  finished: r.finishedAt ? when(str(r.finishedAt)) : "running",
                }))}
                only={["started", "finished", "ok", "error"]}
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

/* ---------- maintenance ---------- */

export function MaintenancePanel() {
  const [days, setDays] = useState("90");
  const q = useGet<unknown>(`${B}/maintenance-dashboard?days=${days}`, [days]);
  const act = useAction(q.reload);
  const d = rec(q.data);
  const now = d.now ? rec(d.now) : null;
  const up = asArr<Rec>(d.upcoming);
  const hist = asArr<Rec>(d.history);
  const t = rec(d.totals);
  const row = (r: Rec, cancel: boolean) => ({ key: r.id, r, cancel });
  void row;
  return (
    <div className="space-y-4">
      <Section
        title="Maintenance windows"
        note="Times when the system is limited for work. Windows are scheduled elsewhere; here you can see them and cancel one that has not finished."
        action={
          <Segmented
            name="Look back"
            value={days}
            onChange={setDays}
            options={[
              { id: "30", label: "30 days" },
              { id: "90", label: "90 days" },
              { id: "365", label: "A year" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <>
              {now ? (
                <Banner tone="warn" title="A maintenance window is running now">
                  {str(now.message)} Ends {when(str(now.endsAt))}.
                </Banner>
              ) : (
                <Banner tone="ok" title="No maintenance is running">
                  The system is fully available.
                </Banner>
              )}
              <Stats>
                <Stat label="Windows finished" value={num(t.windows)} />
                <Stat label="Total time" value={`${num(t.minutes)} min`} />
                <Stat label="Longest" value={`${num(t.longest)} min`} />
              </Stats>
            </>
          )}
        </Loaded>
      </Section>
      <Section title="Coming up">
        <ItemList
          rows={up}
          empty="Nothing is scheduled."
          title={(r) => `${when(str(r.startsAt))} to ${when(str(r.endsAt))}`}
          meta={(r) => [
            { k: "Message", v: str(r.message) },
            { k: "Length", v: `${num(r.minutes)} min` },
            {
              k: "Still allowed in",
              v: asArr<string>(r.allowRoles)
                .map((x) => words(str(x)))
                .join(", "),
            },
            { k: "Set by", v: str(r.setBy) },
          ]}
          actions={(r) => (
            <TwoStep
              label="Cancel this window"
              danger
              sure="Yes, cancel"
              onYes={() =>
                void act.run(
                  `${B}/maintenance-dashboard/${str(r.id)}/cancel`,
                  "POST",
                  undefined,
                  "Window cancelled.",
                )
              }
            />
          )}
        />
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <Section title="Past windows">
        <AutoTable
          caption="Past windows"
          rows={hist.map((r) => ({ ...r, from: when(str(r.startsAt)), to: when(str(r.endsAt)) }))}
          only={["from", "to", "state", "minutes", "message", "setBy"]}
          empty="No past windows in this period."
        />
      </Section>
    </div>
  );
}

/* ---------- feature flags ---------- */

export function FlagsPanel() {
  const q = useGet<unknown>(`${B}/flag-admin`);
  const dir = useDirectory();
  const [key, setKey] = useState("");
  const [who, setWho] = useState<string[]>([]);
  const [pick, setPick] = useState("");
  const act = useAction(q.reload);
  const why = useResult<unknown>();
  const rows = asArr<Rec>(q.data);
  const cur = rows.find((r) => str(r.key) === key);
  const answers = asArr<Rec>(why.data);
  return (
    <div className="space-y-4">
      <Section
        title="Feature flags"
        note="A flag turns a new feature on step by step: nobody, a few, then everyone. “Advance” moves it to the next step; “Pause” turns it off without losing its settings."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No flags exist."
              title={(r) => str(r.key)}
              status={(r) => str(r.stage)}
              tone={(r) =>
                str(r.stage) === "off"
                  ? undefined
                  : str(r.stage) === "everyone"
                    ? undefined
                    : "warn"
              }
              body={(r) => (
                <>
                  <p className="text-ink/80">{str(r.description)}</p>
                  {r.enabled === true && (
                    <Meter
                      label={`${str(r.key)} is on for ${num(r.percent)} percent`}
                      value={num(r.percent)}
                      max={100}
                    />
                  )}
                </>
              )}
              meta={(r) => [
                {
                  k: "Roles",
                  v: asArr<string>(r.roles)
                    .map((x) => words(str(x)))
                    .join(", "),
                },
                { k: "Named people", v: num(r.namedUsers) ? String(num(r.namedUsers)) : "" },
                { k: "Changed", v: when(str(r.lastChangedAt)) },
              ]}
              actions={(r) => (
                <span className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() => {
                      setKey(str(r.key));
                      why.clear();
                    }}
                  >
                    Explain for people
                  </button>
                  {str(r.stage) !== "everyone" && (
                    <TwoStep
                      label="Advance a step"
                      sure="Yes, advance"
                      onYes={() =>
                        void act.run(
                          `${B}/flag-admin/advance`,
                          "POST",
                          { key: str(r.key) },
                          `${str(r.key)} advanced.`,
                        )
                      }
                    />
                  )}
                  {r.enabled === true && (
                    <TwoStep
                      label="Pause"
                      danger
                      sure="Yes, pause"
                      onYes={() =>
                        void act.run(
                          `${B}/flag-admin/pause`,
                          "POST",
                          { key: str(r.key) },
                          `${str(r.key)} paused.`,
                        )
                      }
                    />
                  )}
                </span>
              )}
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      {cur && (
        <FormCard
          title={`Who sees “${key}”?`}
          note="Pick up to 50 people and see whether this flag is on for each."
          submit="Explain"
          busy={why.busy}
          err={why.err}
          disabled={!who.length}
          onSubmit={() => void why.run(`${B}/flag-admin/explain`, "POST", { key, userIds: who })}
        >
          <Select
            label="Flag"
            value={key}
            onChange={(v) => {
              setKey(v);
              why.clear();
            }}
            options={rows.map((r) => ({ id: str(r.key), label: str(r.key) }))}
          />
          <PersonPicker
            labelText="Add a person"
            value={pick}
            onChange={(id) => {
              if (id && !who.includes(id) && who.length < 50) setWho([...who, id]);
              setPick("");
            }}
            people={dir.people}
            ok={dir.ok}
          />
          <ul className="flex flex-wrap gap-2">
            {who.map((id) => (
              <li key={id} className="border border-line px-2 py-1 text-sm">
                {dir.people.find((p) => p.id === id)?.label ?? id}{" "}
                <button
                  type="button"
                  aria-label="Remove"
                  className="ml-1 text-red-700"
                  onClick={() => setWho(who.filter((x) => x !== id))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {answers.length > 0 && (
            <ul className="space-y-1 text-sm">
              {answers.map((a) => (
                <li key={str(a.userId)} className="flex justify-between border border-line p-2">
                  <span>
                    {dir.people.find((p) => p.id === str(a.userId))?.label ?? str(a.userId)}
                  </span>
                  <span className={a.on === true ? "text-forest" : "text-ink/60"}>
                    {a.on === true ? "Sees it" : "Does not see it"}{" "}
                    {typeof a.on === "object" ? plain(a.on) : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </FormCard>
      )}
    </div>
  );
}
