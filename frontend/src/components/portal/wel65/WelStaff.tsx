// A65 WEL — Student support, staff side: difficulty and barrier queues, private messages with learners, escalation, confidentiality, intervention outcome reviews,
// support reminders, satisfaction summary, workload, audit trail and publishing self-help resources.
// Real routes (under /registry-wel41): GET /difficulty/queue, POST /difficulty/:id/respond, GET /barriers/queue, POST /barriers/:id/move, GET /messages/inbox, GET /messages/thread, POST /messages,
// GET /escalation/ladder, POST /escalation, GET /escalation/mine, POST /escalation/:id/resolve, POST /escalation/auto, GET /confidentiality/levels, GET|POST /confidentiality, POST /confidentiality/clear,
// GET /outcomes/results, POST /outcomes/:id/review, GET /outcomes/:id, GET /outcomes-due, GET /reminders/kinds, POST /reminders, GET /satisfaction/summary, GET /workload, GET /audit-trail,
// POST /study-skills, POST /time-management, POST /exam-preparation, POST /guides, GET /catalogue/usage.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { W } from "./welRoutes";
import { Status, nice, optsOf, rowsOf } from "./WelStudent";

const facts = (r: Rec, skip: string[] = []) =>
  Object.entries(r)
    .filter(([k, v]) => typeof v === "number" && !skip.includes(k))
    .map(([k, v]) => ({ k: k.replace(/([A-Z])/g, " $1").toLowerCase(), v: v as number }));

export function SupportQueuesPanel() {
  const [view, setView] = useState("difficulty");
  const [state, setState] = useState("open");
  const [n, setN] = useState(0);
  const dq = useGet<unknown>(
    view === "difficulty" ? `${W.getDifficultyQueue}?status=${state}` : null,
    [view, state, n],
  );
  const bq = useGet<unknown>(view === "barriers" ? `${W.getBarriersQueue}?status=${state}` : null, [
    view,
    state,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [reply, setReply] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const rows = rowsOf(view === "difficulty" ? dq.data : bq.data, "items", "reports", "queue");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="wel-q"
        value={view}
        onChange={setView}
        options={[
          { id: "difficulty", label: "Academic difficulties" },
          { id: "barriers", label: "Learning barriers" },
        ]}
      />
      <Segmented
        name="wel-q-state"
        value={state}
        onChange={setState}
        options={[
          { id: "open", label: "Waiting" },
          { id: "acknowledged", label: "Acknowledged" },
          { id: "resolved", label: "Resolved" },
        ]}
      />
      <Loaded q={view === "difficulty" ? dq : bq}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing in this list.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const id = str(r.id);
                const resp = reply[id] ?? "";
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(r.studentName ?? r.learnerName ?? "Learner")} ·{" "}
                        {nice(str(r.category ?? r.barrier))}
                      </span>
                      <span className="flex gap-1">
                        {str(r.severity) && <StatusPill status={str(r.severity)} />}
                        <StatusPill status={str(r.status)} />
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap">{str(r.description)}</p>
                    <p className="text-xs text-ink/65">
                      {stamp(str(r.createdAt))}
                      {str(r.courseTitle) ? ` · ${str(r.courseTitle)}` : ""}
                    </p>
                    {str(r.status) !== "resolved" && (
                      <div className="mt-2 space-y-2">
                        {view === "difficulty" && (
                          <Field
                            label="Reply to the learner"
                            value={resp}
                            onChange={(v) => setReply({ ...reply, [id]: v })}
                            area
                            rows={2}
                            max={1500}
                          />
                        )}
                        <div className="flex flex-wrap gap-2">
                          {str(r.status) === "open" && (
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  view === "difficulty"
                                    ? W.postDifficultyRespond(id)
                                    : W.postBarriersMove(id),
                                  "POST",
                                  view === "difficulty"
                                    ? { status: "acknowledged", response: resp.trim() || undefined }
                                    : { status: "acknowledged" },
                                  "Acknowledged.",
                                )
                              }
                            >
                              Acknowledge
                            </Go>
                          )}
                          <Go
                            busy={act.busy}
                            disabled={view === "difficulty" && resp.trim().length < 10}
                            onClick={() =>
                              void act.run(
                                view === "difficulty"
                                  ? W.postDifficultyRespond(id)
                                  : W.postBarriersMove(id),
                                "POST",
                                view === "difficulty"
                                  ? { status: "resolved", response: resp.trim() }
                                  : { status: "resolved" },
                                "Marked resolved.",
                              )
                            }
                          >
                            Mark resolved
                          </Go>
                          {view === "difficulty" && (
                            <Go
                              quiet
                              busy={act.busy}
                              disabled={(why[id] ?? "").trim().length < 10}
                              onClick={() =>
                                void act.run(
                                  W.postEscalation,
                                  "POST",
                                  { kind: "difficulty", id, reason: (why[id] ?? "").trim() },
                                  "Sent up the ladder.",
                                )
                              }
                            >
                              Escalate
                            </Go>
                          )}
                        </div>
                        {view === "difficulty" && (
                          <Field
                            label="Reason to escalate (optional)"
                            value={why[id] ?? ""}
                            onChange={(v) => setWhy({ ...why, [id]: v })}
                            max={500}
                          />
                        )}
                        {view === "difficulty" && resp.trim().length < 10 && (
                          <p className="text-xs text-ink/60">
                            Resolving is off until your reply has 10+ letters.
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

export function EscalationPanel() {
  const ladder = useGet<unknown>(W.getEscalationLadder);
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(W.getEscalationMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [res, setRes] = useState<Record<string, string>>({});
  const rungs = rowsOf(ladder.data);
  const list = rowsOf(mine.data, "items", "escalations");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        A difficulty that nobody has answered for several days moves up one level: coordinator, then
        head of department, then principal.
      </Banner>
      <Loaded q={ladder}>
        {() => (
          <ol className="flex flex-wrap gap-2 text-xs">
            {rungs.map((r) => (
              <li key={str(r.level)} className="rounded border border-line bg-white px-2 py-1">
                {num(r.level)}. {nice(str(r.role))}
              </li>
            ))}
          </ol>
        )}
      </Loaded>
      <TwoStep
        label="Move overdue difficulties up now"
        sure="Yes, escalate everything overdue"
        onYes={() =>
          void act.run(W.postEscalationAuto, "POST", {}, "Overdue difficulties escalated.")
        }
      />
      <Section title="Waiting for me">
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>Nothing has been escalated to you.</Empty>
            ) : (
              <ul className="space-y-3">
                {list.map((e) => {
                  const id = str(e.id);
                  const t = res[id] ?? "";
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">
                        Level {num(e.level)} · {nice(str(e.subjectKind ?? e.kind))}
                      </p>
                      <p>{str(e.reason)}</p>
                      <p className="text-xs text-ink/65">{stamp(str(e.createdAt))}</p>
                      <Field
                        label="How was it resolved?"
                        value={t}
                        onChange={(v) => setRes({ ...res, [id]: v })}
                        max={1000}
                      />
                      <Go
                        busy={act.busy}
                        disabled={t.trim().length < 10}
                        onClick={() =>
                          void act.run(
                            W.postEscalationResolve(id),
                            "POST",
                            { resolution: t.trim() },
                            "Resolved.",
                          )
                        }
                      >
                        Resolve
                      </Go>
                      {t.trim().length < 10 && (
                        <p className="text-xs text-ink/60">
                          Resolving is off until you describe the resolution (10+ letters).
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function LearnerMessagesPanel() {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [n, setN] = useState(0);
  const inbox = useGet<unknown>(W.getMessagesInbox, [n]);
  const thread = useGet<unknown>(
    stu ? `${W.getMessagesThread}?studentId=${encodeURIComponent(stu.id)}` : null,
    [stu?.id, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [body, setBody] = useState("");
  const waiting = rowsOf(inbox.data, "items", "threads");
  const msgs = rowsOf(thread.data, "messages", "items");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Learners waiting for a reply">
        <Loaded q={inbox}>
          {() =>
            waiting.length === 0 ? (
              <Empty>Every learner has had a reply.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {waiting.map((w, i) => (
                  <li key={i} className="rounded border border-line bg-white p-2">
                    {str(w.studentName ?? w.name ?? "Learner")} · since{" "}
                    {stamp(str(w.createdAt ?? w.since))}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <StudentFinder value={stu} onChange={setStu} label="Open a conversation with a learner" />
      {stu && (
        <>
          <Loaded q={thread}>
            {() =>
              msgs.length === 0 ? (
                <Empty>No messages with this learner.</Empty>
              ) : (
                <ul className="space-y-2">
                  {msgs.map((m) => (
                    <li
                      key={str(m.id)}
                      className={`max-w-[85%] rounded p-2 text-sm ${str(m.authorRole) === "student" ? "border border-line bg-white" : "ml-auto bg-paper"}`}
                    >
                      <p className="text-xs text-ink/60">
                        {str(m.authorRole) === "student" ? stu.name : "Support"} ·{" "}
                        {stamp(str(m.createdAt))}
                      </p>
                      <p className="whitespace-pre-wrap">{str(m.body)}</p>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <FormCard
            title={`Reply to ${stu.name}`}
            submit="Send"
            busy={act.busy}
            disabled={body.trim().length < 2}
            onSubmit={async () => {
              if (
                await act.run(
                  W.postMessages,
                  "POST",
                  { studentId: stu.id, body: body.trim() },
                  "Sent.",
                )
              )
                setBody("");
            }}
          >
            {body.trim().length < 2 && (
              <p className="text-xs text-ink/60">Sending is off until you write a message.</p>
            )}
            <Field label="Message" value={body} onChange={setBody} area rows={4} max={3000} />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function ConfidentialityPanel() {
  const levels = useGet<unknown>(W.getConfidentialityLevels);
  const [n, setN] = useState(0);
  const set = useGet<unknown>(W.getConfidentiality, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("difficulty");
  const [id, setId] = useState("");
  const [level, setLevel] = useState("restricted");
  const [why, setWhy] = useState("");
  const dq = useGet<unknown>(kind === "difficulty" ? W.getDifficultyQueue : null, [kind]);
  const bq = useGet<unknown>(kind === "barrier" ? W.getBarriersQueue : null, [kind]);
  const cases = rowsOf(kind === "difficulty" ? dq.data : bq.data, "items", "reports", "queue").map(
    (r) => ({
      id: str(r.id),
      label: `${str(r.studentName ?? r.learnerName ?? "Learner")} · ${nice(str(r.category ?? r.barrier))}`,
    }),
  );
  const list = rowsOf(set.data, "items", "levels");
  const lv = rowsOf(levels.data);
  const problem = !id
    ? "Choose the case."
    : why.trim().length < 10
      ? "Give a reason (10+ letters)."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={levels}>
        {() => (
          <ul className="space-y-1 text-xs">
            {lv.map((l) => (
              <li key={str(l.level)} className="rounded border border-line bg-white p-2">
                <span className="font-medium">{nice(str(l.level))}</span>: visible to{" "}
                {asArr<string>(l.whoCanSee).map(nice).join(", ")}{" "}
                {str(l.plus) && `and ${str(l.plus)}`}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      <Section title="Cases with a special level">
        <Loaded q={set}>
          {() =>
            list.length === 0 ? (
              <Empty>Every case uses the standard level.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {list.map((c, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {nice(str(c.subjectKind))} · {nice(str(c.level))} · since{" "}
                      {dayOnly(str(c.createdAt))}
                    </span>
                    <TwoStep
                      label="Return to standard"
                      sure="Yes, clear it"
                      danger
                      onYes={() =>
                        void act.run(
                          W.postConfidentialityClear,
                          "POST",
                          { kind: str(c.subjectKind), id: str(c.subjectId) },
                          "Back to the standard level.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Limit who can see a case"
        submit="Apply this level"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              W.postConfidentiality,
              "POST",
              { kind, id, level, reason: why.trim() },
              "Level applied.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Applying is off because: {problem}</p>}
        <Select
          label="Kind of case"
          value={kind}
          onChange={(v) => {
            setKind(v);
            setId("");
          }}
          options={[
            { id: "difficulty", label: "Academic difficulty" },
            { id: "barrier", label: "Learning barrier" },
          ]}
        />
        <Select
          label="Case"
          value={id}
          onChange={setId}
          options={cases}
          none={cases.length ? "Choose…" : "No open cases"}
        />
        <Select label="Level" value={level} onChange={setLevel} options={optsOf(levels.data)} />
        <Field label="Reason" value={why} onChange={setWhy} max={500} />
      </FormCard>
    </div>
  );
}

export function OutcomeReviewPanel() {
  const results = useGet<unknown>(W.getOutcomesResults);
  const [n, setN] = useState(0);
  const due = useGet<unknown>(W.getOutcomesDue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const hist = useGet<unknown>(open ? W.getOutcomes(open) : null, [open, n]);
  const [res, setRes] = useState("improved");
  const [ev, setEv] = useState("");
  const [next, setNext] = useState("");
  const list = rowsOf(due.data, "items", "due");
  const past = rowsOf(hist.data, "reviews", "items");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Follow-ups due within a week">
        <Loaded q={due}>
          {() =>
            list.length === 0 ? (
              <Empty>No follow-ups are due.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((r) => {
                  const id = str(r.interventionId ?? r.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">
                          {str(r.studentName ?? "Learner")} · {str(r.title ?? r.kind)}
                        </span>
                        <span className="text-xs">follow up {dayOnly(str(r.followUpAt))}</span>
                      </div>
                      <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                        {open === id ? "Close" : "Review it"}
                      </Go>
                      {open === id && (
                        <div className="mt-2 space-y-2">
                          <Loaded q={hist}>
                            {() =>
                              past.length === 0 ? (
                                <p className="text-xs">No earlier reviews.</p>
                              ) : (
                                <ul className="text-xs">
                                  {past.map((p, i) => (
                                    <li key={i}>
                                      {dayOnly(str(p.createdAt))}: {nice(str(p.result))} —{" "}
                                      {str(p.evidence)}
                                    </li>
                                  ))}
                                </ul>
                              )
                            }
                          </Loaded>
                          <Loaded q={results}>
                            {() => (
                              <Select
                                label="Result"
                                value={res}
                                onChange={setRes}
                                options={optsOf(results.data)}
                              />
                            )}
                          </Loaded>
                          <Field
                            label="Evidence for this result"
                            value={ev}
                            onChange={setEv}
                            area
                            rows={3}
                            max={1500}
                          />
                          <Field
                            label="Next follow-up (optional)"
                            type="date"
                            value={next}
                            onChange={setNext}
                          />
                          <Go
                            busy={act.busy}
                            disabled={ev.trim().length < 15}
                            onClick={async () => {
                              if (
                                await act.run(
                                  W.postOutcomesReview(id),
                                  "POST",
                                  {
                                    result: res,
                                    evidence: ev.trim(),
                                    followUpAt: next
                                      ? new Date(`${next}T09:00:00`).toISOString()
                                      : undefined,
                                  },
                                  "Review saved.",
                                )
                              ) {
                                setEv("");
                                setOpen("");
                              }
                            }}
                          >
                            Save the review
                          </Go>
                          {ev.trim().length < 15 && (
                            <p className="text-xs text-ink/60">
                              Saving is off until the evidence has 15+ letters.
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
      </Section>
    </div>
  );
}

export function SupportRemindersPanel() {
  const kinds = useGet<unknown>(W.getRemindersKinds);
  const dir = useDirectory();
  const act = useAction();
  const [user, setUser] = useState("");
  const [kind, setKind] = useState("check_in");
  const [title, setTitle] = useState("");
  const [msg, setMsg] = useState("");
  const [due, setDue] = useState("");
  const problem = !user
    ? "Choose the learner."
    : title.trim().length < 3
      ? "Give it a title."
      : msg.trim().length < 5
        ? "Write the message."
        : !due || new Date(due) <= new Date()
          ? "Choose a future time."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <FormCard
        title="Remind a learner"
        note="The learner gets this at the time you choose and can see it in their support page."
        submit="Schedule it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              W.postReminders,
              "POST",
              {
                studentUserId: user,
                kind,
                title: title.trim(),
                message: msg.trim(),
                dueAt: new Date(due).toISOString(),
              },
              "Reminder scheduled.",
            )
          ) {
            setTitle("");
            setMsg("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Scheduling is off because: {problem}</p>}
        <PersonPicker
          labelText="Learner"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <Loaded q={kinds}>
          {() => (
            <Select label="Kind" value={kind} onChange={setKind} options={optsOf(kinds.data)} />
          )}
        </Loaded>
        <Field label="Title" value={title} onChange={setTitle} max={120} />
        <Field label="Message" value={msg} onChange={setMsg} area rows={3} max={600} />
        <Field label="When" type="datetime-local" value={due} onChange={setDue} />
      </FormCard>
    </div>
  );
}

export function SupportInsightPanel() {
  const [days, setDays] = useState("90");
  const sat = useGet<Rec>(`${W.getSatisfactionSummary}?days=${days}`, [days]);
  const load = useGet<Rec>(W.getWorkload);
  const usage = useGet<unknown>(W.getCatalogueUsage);
  const trail = useGet<unknown>(W.getAuditTrail);
  const use = rowsOf(usage.data, "items", "resources");
  const events = rowsOf(trail.data, "items", "events", "rows");
  return (
    <div className="space-y-4">
      <Section title="How learners rate the help">
        <Segmented
          name="wel-sat"
          value={days}
          onChange={setDays}
          options={[
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
            { id: "365", label: "A year" },
          ]}
        />
        <Loaded q={sat}>
          {(s) => (
            <>
              <Tally items={facts(s).slice(0, 6)} />
              {asArr<Rec>(s.byKind ?? s.kinds).map((k, i) => (
                <p key={i} className="text-xs">
                  {nice(str(k.kind))}: {str(k.average ?? k.avg)} from {num(k.count ?? k.n)} ratings
                </p>
              ))}
            </>
          )}
        </Loaded>
      </Section>
      <Section title="Support workload">
        <Loaded q={load}>{(w) => <Tally items={facts(w).slice(0, 8)} />}</Loaded>
      </Section>
      <Section title="Most used resources">
        <Loaded q={usage}>
          {() =>
            use.length === 0 ? (
              <Empty>No resource has been opened yet.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {use.map((u, i) => (
                  <li
                    key={str(u.resourceId ?? u.id, String(i))}
                    className="flex justify-between rounded border border-line bg-white p-2"
                  >
                    <span>{str(u.title ?? "Resource")}</span>
                    <span className="text-xs">{num(u.views ?? u.count)} views</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Who looked at support records">
        <Loaded q={trail}>
          {() =>
            events.length === 0 ? (
              <Empty>The audit trail is empty.</Empty>
            ) : (
              <ul className="space-y-1 text-xs">
                {events.slice(0, 50).map((e, i) => (
                  <li
                    key={str(e.id, String(i))}
                    className="rounded border border-line bg-white p-2"
                  >
                    {stamp(str(e.createdAt ?? e.at))} · {str(e.action)} ·{" "}
                    {str(e.actorName ?? e.userId)}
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

export function PublishResourcePanel() {
  const act = useAction();
  const [kind, setKind] = useState("study");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [aud, setAud] = useState("all");
  const [tags, setTags] = useState("");
  const [steps, setSteps] = useState<string[]>([""]);
  const path =
    kind === "study"
      ? W.postStudySkills
      : kind === "time"
        ? W.postTimeManagement
        : kind === "exam"
          ? W.postExamPreparation
          : W.postGuides;
  const guide = kind === "guide";
  const cleanSteps = steps.map((s) => s.trim()).filter(Boolean);
  const tagList = tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const problem =
    title.trim().length < 3
      ? "Give it a title."
      : summary.trim().length < 10
        ? "Write a summary (10+ letters)."
        : guide && cleanSteps.length < 3
          ? "A guide needs at least 3 steps."
          : !guide && !body.trim() && !url.trim()
            ? "Add the text or a link."
            : url.trim() && !/^https?:\/\//.test(url.trim())
              ? "A link must start with http:// or https://."
              : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <FormCard
        title="Publish a self-help resource"
        submit="Publish"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              path,
              "POST",
              guide
                ? { title: title.trim(), summary: summary.trim(), steps: cleanSteps, tags: tagList }
                : {
                    title: title.trim(),
                    summary: summary.trim(),
                    body: body.trim() || undefined,
                    url: url.trim() || undefined,
                    tags: tagList,
                    audience: aud,
                  },
              "Published.",
            )
          ) {
            setTitle("");
            setSummary("");
            setBody("");
            setUrl("");
            setSteps([""]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Publishing is off because: {problem}</p>}
        <Select
          label="What kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "study", label: "Study skills" },
            { id: "time", label: "Time management" },
            { id: "exam", label: "Exam preparation" },
            { id: "guide", label: "Step-by-step guide" },
          ]}
        />
        <Field label="Title" value={title} onChange={setTitle} max={120} />
        <Field label="Short summary" value={summary} onChange={setSummary} max={300} />
        {guide ? (
          <LineList
            label="Steps"
            items={steps}
            onChange={setSteps}
            max={30}
            addLabel="Add a step"
            placeholder="Describe one step"
          />
        ) : (
          <>
            <Field label="Text" value={body} onChange={setBody} area rows={6} max={10000} />
            <Field label="Link (optional)" value={url} onChange={setUrl} max={500} />
            <Select
              label="Who can see it"
              value={aud}
              onChange={setAud}
              options={[
                { id: "all", label: "Everyone" },
                { id: "students", label: "Learners" },
                { id: "staff", label: "Staff only" },
              ]}
            />
          </>
        )}
        <Field label="Tags, separated by commas" value={tags} onChange={setTags} />
      </FormCard>
    </div>
  );
}
