// A65 UX — Usability and user experience: reports about the portal, triage of those reports, checks of the interface’s own consistency (unsaved-change guards, keyboard focus, status words,
// terminology), the search bar, date and time display, saved-draft rules, and usability test sessions.
// Real routes (under /registry-ux40): GET /feedback/mine, GET /feedback/queue, POST /feedback/:id/triage, GET /unsaved-guard, GET /keyboard-map/audit, GET /status-vocabulary, GET /status-vocabulary/audit,
// GET /terminology/rules, GET /terminology/scan, GET /search/surfaces, GET /search/parse, POST /date-time/format, GET /draft-policy, POST /draft-policy/check,
// GET|POST /usability, POST /usability/:id/status, POST /usability/tasks/:id, GET /usability/:id/results.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp, dateIso } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Section, NumBox, useResult, whole } from "../ui62";
import { X } from "./uxRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const words = (k: string) =>
  k
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
const CATS: Record<string, string> = {
  bug: "Something is broken",
  confusing: "Something is confusing",
  idea: "An idea",
  praise: "Praise",
  accessibility: "Hard to use (access)",
  other: "Other",
};
const FLOW: Record<string, string[]> = {
  new: ["triaged", "declined"],
  triaged: ["planned", "done", "declined"],
  planned: ["done", "declined"],
  done: [],
  declined: ["triaged"],
};
const FLOW_LABEL: Record<string, string> = {
  triaged: "Accept for review",
  planned: "Plan the fix",
  done: "Mark done",
  declined: "Decline",
};

/** Shows a loosely shaped record as plain facts, and its arrays as short lists. */
export function Facts({ d, skip = [] }: { d: Rec; skip?: string[] }) {
  const simple = Object.entries(d).filter(
    ([k, v]) => !skip.includes(k) && v !== null && typeof v !== "object",
  );
  const lists = Object.entries(d).filter(
    ([k, v]) => !skip.includes(k) && Array.isArray(v) && (v as unknown[]).length > 0,
  );
  return (
    <div className="space-y-3">
      {simple.length > 0 && (
        <Tally
          items={simple.slice(0, 8).map(([k, v]) => ({
            k: words(k),
            v: typeof v === "boolean" ? (v ? "Yes" : "No") : String(v),
          }))}
        />
      )}
      {lists.map(([k, v]) => (
        <Section key={k} title={`${words(k)} (${(v as unknown[]).length})`}>
          <ul className="space-y-1 text-sm">
            {(v as unknown[]).slice(0, 30).map((x, i) => (
              <li key={i} className="rounded border border-line bg-white p-2">
                {typeof x === "object" && x
                  ? Object.entries(x as Rec)
                      .filter(([, y]) => typeof y !== "object")
                      .map(([a, y]) => `${a}: ${String(y)}`)
                      .join(" · ")
                  : String(x)}
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  );
}

export function MyReportsPanel() {
  const mine = useGet<unknown>(X.getFeedbackMine);
  const rows = rowsOf(mine.data, "items", "feedback");
  return (
    <Loaded q={mine}>
      {() =>
        rows.length === 0 ? (
          <Empty>You have not sent any reports about the portal.</Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {CATS[str(r.category)] ?? str(r.category)} · {str(r.route)}
                  </span>
                  <StatusPill status={str(r.status)} />
                </div>
                <p className="mt-1">{str(r.message)}</p>
                <p className="text-xs text-ink/60">{stamp(str(r.createdAt))}</p>
                {str(r.note) && (
                  <p className="mt-1 rounded bg-sand p-2 text-xs">
                    <b>Reply:</b> {str(r.note)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

export function TriagePanel() {
  const [status, setStatus] = useState("new");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${X.getFeedbackQueue}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [notes, setNotes] = useState<Record<string, string>>({});
  const rows = rowsOf(q.data, "items", "feedback");
  const counts = rowsOf(rec(q.data).counts);
  return (
    <div className="space-y-4">
      <Segmented
        name="ux-status"
        value={status}
        onChange={setStatus}
        options={["new", "triaged", "planned", "done", "declined"].map((s) => ({
          id: s,
          label: words(s),
        }))}
      />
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
      {counts.length > 0 && (
        <Tally items={counts.map((c) => ({ k: words(str(c.status)), v: num(c.count) }))} />
      )}
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No reports in this stage.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                const next = FLOW[str(r.status)] ?? [];
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {CATS[str(r.category)] ?? str(r.category)} · {str(r.route)}
                      </span>
                      {r.rating != null && <span className="text-xs">Rated {num(r.rating)}/5</span>}
                    </div>
                    <p className="mt-1">{str(r.message)}</p>
                    <p className="text-xs text-ink/60">{stamp(str(r.createdAt))}</p>
                    {next.length > 0 && (
                      <div className="mt-2 space-y-2">
                        <Field
                          label="Note to the person who reported it"
                          value={notes[id] ?? ""}
                          onChange={(v) => setNotes({ ...notes, [id]: v })}
                          max={500}
                        />
                        <div className="flex flex-wrap gap-2">
                          {next.map((s) =>
                            s === "declined" ? (
                              <TwoStep
                                key={s}
                                label={FLOW_LABEL[s]}
                                sure="Yes, decline"
                                danger
                                disabled={(notes[id] ?? "").trim().length < 3}
                                onYes={() =>
                                  void act.run(
                                    X.postFeedbackTriage(id),
                                    "POST",
                                    { status: s, note: (notes[id] ?? "").trim() },
                                    "Report declined.",
                                  )
                                }
                              />
                            ) : (
                              <Go
                                key={s}
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    X.postFeedbackTriage(id),
                                    "POST",
                                    { status: s, note: (notes[id] ?? "").trim() || undefined },
                                    `Moved to ${s}.`,
                                  )
                                }
                              >
                                {FLOW_LABEL[s]}
                              </Go>
                            ),
                          )}
                        </div>
                        {next.includes("declined") && (notes[id] ?? "").trim().length < 3 && (
                          <p className="text-xs text-ink/60">
                            Declining is off until you give a short reason.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function InterfaceAuditPanel() {
  const [part, setPart] = useState<"unsaved" | "keyboard" | "status" | "terms">("unsaved");
  const guard = useGet<Rec>(part === "unsaved" ? X.getUnsavedGuard : null);
  const kb = useGet<Rec>(part === "keyboard" ? X.getKeyboardMapAudit : null);
  const vocab = useGet<Rec>(part === "status" ? X.getStatusVocabulary : null);
  const vAudit = useGet<Rec>(part === "status" ? X.getStatusVocabularyAudit : null);
  const rules = useGet<Rec>(part === "terms" ? X.getTerminologyRules : null);
  const scan = useGet<Rec>(part === "terms" ? X.getTerminologyScan : null);
  return (
    <div className="space-y-4">
      <Banner>
        These checks read the portal’s own source to find places where it is inconsistent. They show
        what to fix; they change nothing.
      </Banner>
      <Segmented
        name="ux-audit"
        value={part}
        onChange={setPart}
        options={[
          { id: "unsaved", label: "Unsaved changes" },
          { id: "keyboard", label: "Keyboard focus" },
          { id: "status", label: "Status words" },
          { id: "terms", label: "Wording rules" },
        ]}
      />
      {part === "unsaved" && (
        <Loaded q={guard}>
          {(d) => (
            <>
              <p className="text-sm">
                Forms that warn a person before they leave with unsaved work.
              </p>
              <Facts d={d} />
            </>
          )}
        </Loaded>
      )}
      {part === "keyboard" && (
        <Loaded q={kb}>
          {(d) => (
            <>
              <p className="text-sm">
                Pop-ups and panels are checked for a keyboard trap and for returning focus.
              </p>
              <Facts d={d} />
            </>
          )}
        </Loaded>
      )}
      {part === "status" && (
        <div className="space-y-3">
          <Loaded q={vAudit}>
            {(d) => (
              <Panel title="Where statuses are written inconsistently">
                <Facts d={d} />
              </Panel>
            )}
          </Loaded>
          <Loaded q={vocab}>
            {(d) => (
              <Panel title="Approved status words">
                <Facts d={d} />
              </Panel>
            )}
          </Loaded>
        </div>
      )}
      {part === "terms" && (
        <div className="space-y-3">
          <Loaded q={scan}>
            {(d) => (
              <Panel title="Words found in the portal that the rules forbid">
                <Facts d={d} />
              </Panel>
            )}
          </Loaded>
          <Loaded q={rules}>
            {(d) => (
              <Panel title="The wording rules">
                <Facts d={d} />
              </Panel>
            )}
          </Loaded>
        </div>
      )}
    </div>
  );
}

export function SearchBarTester() {
  const surfaces = useGet<unknown>(X.getSearchSurfaces);
  const list = rowsOf(surfaces.data, "items", "surfaces");
  const [surface, setSurface] = useState("");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ s: string; q: string } | null>(null);
  const parsed = useGet<Rec>(
    asked
      ? `${X.getSearchParse}?surface=${encodeURIComponent(asked.s)}&q=${encodeURIComponent(asked.q)}`
      : null,
    [asked?.s, asked?.q],
  );
  return (
    <div className="space-y-4">
      <Banner>
        Try what a person types in a search box and see how the portal understands it: which words
        become filters and which stay as plain search text.
      </Banner>
      <Select
        label="Which search box?"
        value={surface}
        onChange={setSurface}
        none={surfaces.busy ? "Loading…" : "Choose…"}
        options={list.map((s) => ({
          id: str(s.id ?? s.key ?? s.surface ?? s),
          label: str(s.label ?? s.title ?? s.id ?? s.key ?? s.surface ?? s),
        }))}
      />
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field
          label="What someone types"
          value={text}
          onChange={setText}
          placeholder="e.g. status:open overdue"
        />
        <Go
          disabled={!surface || !text.trim()}
          onClick={() => setAsked({ s: surface, q: text.trim() })}
        >
          Show how it is read
        </Go>
      </div>
      {asked && <Loaded q={parsed}>{(d) => <Facts d={d} />}</Loaded>}
    </div>
  );
}

export function DisplayRulesPanel() {
  const fmt = useResult<Rec>();
  const [withTime, setWithTime] = useState(true);
  const [when, setWhen] = useState("");
  const [form, setForm] = useState("assignment");
  const policy = useGet<Rec>(`${X.getDraftPolicy}?form=${encodeURIComponent(form)}`, [form]);
  const check = useResult<Rec>();
  const [fields, setFields] = useState("");
  return (
    <div className="space-y-4">
      <FormCard
        title="How a date shows for you"
        submit="Show me"
        busy={fmt.busy}
        err={fmt.err}
        disabled={!when}
        onSubmit={() =>
          fmt.run(X.postDateTimeFormat, "POST", {
            instants: [new Date(when).toISOString()],
            withTime,
          })
        }
      >
        <Field label="A date and time" type="datetime-local" value={when} onChange={setWhen} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={withTime}
            onChange={(e) => setWithTime(e.target.checked)}
          />{" "}
          Include the time
        </label>
        {fmt.data && (
          <Banner tone="ok" title="Shown as">
            {asArr<unknown>(fmt.data.formatted ?? fmt.data.items ?? fmt.data.results)
              .map((x) => (typeof x === "string" ? x : str(rec(x).text) || JSON.stringify(x)))
              .join(" · ") || JSON.stringify(fmt.data)}
          </Banner>
        )}
      </FormCard>
      <Panel
        title="Saved drafts"
        note="Which forms keep a draft while you type, and what will not be kept."
      >
        <Select
          label="Form"
          value={form}
          onChange={setForm}
          options={[
            { id: "assignment", label: "Assignment answer" },
            { id: "forum", label: "Forum post" },
            { id: "message", label: "Message" },
            { id: "application", label: "Application" },
            { id: "survey", label: "Survey answers" },
          ]}
        />
        <Loaded q={policy}>{(d) => <Facts d={d} />}</Loaded>
        <Field
          label="Try some field names to see what would be kept (one per line)"
          value={fields}
          onChange={setFields}
          area
          rows={3}
          placeholder={"title\npassword\nidNumber"}
        />
        <Go
          busy={check.busy}
          disabled={!fields.trim()}
          onClick={() =>
            void check.run(X.postDraftPolicyCheck, "POST", {
              form,
              fields: Object.fromEntries(
                fields
                  .split("\n")
                  .map((f) => f.trim())
                  .filter(Boolean)
                  .map((f) => [f, "sample"]),
              ),
            })
          }
        >
          Check them
        </Go>
        {check.err && <Banner tone="warn">{check.err}</Banner>}
        {check.data && <Facts d={check.data} />}
      </Panel>
    </div>
  );
}

export function UsabilityStudiesPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(X.getUsability, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("STUDENT");
  const [at, setAt] = useState("");
  const [tasks, setTasks] = useState<string[]>([""]);
  const rows = rowsOf(list.data, "items", "sessions");
  const problem =
    title.trim().length < 5
      ? "Give the session a title (5+ letters)."
      : !at
        ? "Set when it takes place."
        : tasks.filter((t) => t.trim()).length === 0
          ? "Add at least one task."
          : "";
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
      <Section title="Sessions">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No usability sessions yet. Plan one below.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((s) => {
                  const id = str(s.id);
                  const next: Record<string, string[]> = {
                    planned: ["running", "cancelled"],
                    running: ["done", "cancelled"],
                  };
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(s.title)}</span>
                        <StatusPill status={str(s.status)} />
                      </div>
                      <p className="text-xs text-ink/65">
                        {words(str(s.participantRole).toLowerCase())} · {stamp(str(s.scheduledAt))}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(next[str(s.status)] ?? []).map((st) =>
                          st === "cancelled" ? (
                            <TwoStep
                              key={st}
                              label="Cancel the session"
                              sure="Yes, cancel"
                              danger
                              onYes={() =>
                                void act.run(
                                  X.postUsabilityStatus(id),
                                  "POST",
                                  { status: st },
                                  "Session cancelled.",
                                )
                              }
                            />
                          ) : (
                            <Go
                              key={st}
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  X.postUsabilityStatus(id),
                                  "POST",
                                  { status: st },
                                  st === "running" ? "Session started." : "Session closed.",
                                )
                              }
                            >
                              {st === "running" ? "Start the session" : "Finish the session"}
                            </Go>
                          ),
                        )}
                        <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                          {open === id ? "Hide" : "Tasks and results"}
                        </Go>
                      </div>
                      {open === id && (
                        <SessionResults
                          id={id}
                          reload={() => setN((x) => x + 1)}
                          running={str(s.status) === "running"}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Plan a session"
        submit="Plan it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              X.postUsability,
              "POST",
              {
                title: title.trim(),
                participantRole: role,
                scheduledAt: dateIso(at.slice(0, 10)) ? new Date(at).toISOString() : "",
                tasks: tasks.map((t) => t.trim()).filter(Boolean),
              },
              "Session planned.",
            )
          ) {
            setTitle("");
            setTasks([""]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Planning is off because: {problem}</p>}
        <Field label="Title" value={title} onChange={setTitle} max={200} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Who will test it?"
            value={role}
            onChange={setRole}
            options={[
              "STUDENT",
              "TRAINER",
              "REGISTRAR",
              "FINANCE_OFFICER",
              "LIBRARIAN",
              "PARENT",
            ].map((r) => ({ id: r, label: words(r.toLowerCase()) }))}
          />
          <Field label="When" type="datetime-local" value={at} onChange={setAt} />
        </div>
        <Section title="Tasks the participant will try">
          {tasks.map((t, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <Field
                  label={`Task ${i + 1}`}
                  value={t}
                  onChange={(v) => setTasks(tasks.map((x, k) => (k === i ? v : x)))}
                  max={200}
                />
              </div>
              {tasks.length > 1 && (
                <Go quiet onClick={() => setTasks(tasks.filter((_, k) => k !== i))}>
                  Remove
                </Go>
              )}
            </div>
          ))}
          <Go quiet onClick={() => setTasks([...tasks, ""])}>
            Add a task
          </Go>
        </Section>
      </FormCard>
    </div>
  );
}

function SessionResults({
  id,
  reload,
  running,
}: {
  id: string;
  reload: () => void;
  running: boolean;
}) {
  const r = useGet<Rec>(X.getUsabilityResults(id), [id]);
  const act = useAction(() => {
    r.reload();
    reload();
  });
  const [secs, setSecs] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  return (
    <Loaded q={r}>
      {(d) => {
        const m = rec(d.metrics);
        const tasks = asArr<Rec>(d.tasks);
        const verdict: Record<string, string> = {
          usable: "Usable",
          needs_work: "Needs work",
          failing: "Failing",
          no_data: "No data yet",
        };
        return (
          <div className="mt-3 space-y-3 rounded border border-line bg-sand/40 p-3">
            <Tally
              items={[
                { k: "Tasks done", v: `${num(m.completionRatePct)}%` },
                {
                  k: "Median time",
                  v: m.medianSeconds == null ? "—" : `${num(m.medianSeconds)} s`,
                },
                { k: "Errors per task", v: num(m.errorsPerTask) },
                {
                  k: "Verdict",
                  v: verdict[str(m.verdict)] ?? str(m.verdict),
                  tone:
                    str(m.verdict) === "usable"
                      ? "ok"
                      : str(m.verdict) === "failing"
                        ? "danger"
                        : "warn",
                },
              ]}
            />
            {act.err && (
              <p role="alert" className="text-sm text-red-700">
                {act.err}
              </p>
            )}
            <ul className="space-y-2">
              {tasks.map((t) => {
                const tid = str(t.id);
                return (
                  <li key={tid} className="rounded border border-line bg-white p-2 text-sm">
                    <div className="flex justify-between gap-2">
                      <span>{str(t.prompt ?? t.title ?? t.description)}</span>
                      {t.completed !== null &&
                        t.completed !== undefined &&
                        (num(t.seconds) > 0 ||
                          bool(t.completed) ||
                          num(t.errors) > 0 ||
                          str(t.note)) && (
                          <StatusPill status={bool(t.completed) ? "done" : "failed"} />
                        )}
                    </div>
                    {running && (
                      <div className="mt-2 grid items-end gap-2 sm:grid-cols-[6rem_6rem_1fr_auto_auto]">
                        <NumBox
                          label="Seconds"
                          value={secs[tid] ?? ""}
                          onChange={(v) => setSecs({ ...secs, [tid]: v })}
                          min={0}
                        />
                        <NumBox
                          label="Errors"
                          value={errs[tid] ?? ""}
                          onChange={(v) => setErrs({ ...errs, [tid]: v })}
                          min={0}
                        />
                        <Field
                          label="Note"
                          value={notes[tid] ?? ""}
                          onChange={(v) => setNotes({ ...notes, [tid]: v })}
                          max={300}
                        />
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              X.postUsabilityTasks(tid),
                              "POST",
                              {
                                completed: true,
                                seconds: whole(secs[tid] ?? "") ?? undefined,
                                errors: whole(errs[tid] ?? "") ?? undefined,
                                note: (notes[tid] ?? "").trim() || undefined,
                              },
                              "Task recorded as done.",
                            )
                          }
                        >
                          Completed
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              X.postUsabilityTasks(tid),
                              "POST",
                              {
                                completed: false,
                                seconds: whole(secs[tid] ?? "") ?? undefined,
                                errors: whole(errs[tid] ?? "") ?? undefined,
                                note: (notes[tid] ?? "").trim() || undefined,
                              },
                              "Task recorded as not completed.",
                            )
                          }
                        >
                          Not completed
                        </Go>
                      </div>
                    )}
                    {str(t.note) && <p className="text-xs text-ink/65">{clip(str(t.note), 200)}</p>}
                  </li>
                );
              })}
            </ul>
            {!running && str(rec(d.session).status) === "planned" && (
              <p className="text-xs text-ink/60">Start the session to record how each task went.</p>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}
