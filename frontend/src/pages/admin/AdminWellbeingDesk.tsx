// A59 WEL — the learner wellbeing desk for counsellors, registry, coordinators and heads of department: answer difficulty reports and barriers, talk privately with learners,
// set how confidential a case is, record whether support worked and when to follow up, pass hard cases up the ladder, schedule reminders, and see satisfaction and workload.
// Real routes under /registry-wel41: GET /difficulty/queue, POST /difficulty/:id/respond, GET /barriers/queue, POST /barriers/:id/move, GET /messages/inbox, GET /messages/thread, POST /messages,
// GET /confidentiality[/levels], POST /confidentiality[/clear], GET /outcomes-due, GET /outcomes/results, POST /outcomes/:id/review, GET /outcomes/:id, GET /escalation/ladder|mine,
// POST /escalation[/:id/resolve|/auto], GET /reminders/kinds|mine, POST /reminders[/:id/cancel], GET /satisfaction/summary, GET /workload, GET /audit-trail, GET|POST /guides, GET /catalogue/usage.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Field,
  Figure,
  FigureRow,
  TwoStep,
  useCall,
  plural,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  asArr,
  bool,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, PersonPicker, Timeline, useDirectory } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  idOf,
  pick,
  stampOf,
  toLines,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-wel41";
const TABS = [
  { id: "queue", label: "Reports to answer" },
  { id: "talk", label: "Private messages" },
  { id: "care", label: "Confidentiality and outcomes" },
  { id: "up", label: "Escalation" },
  { id: "remind", label: "Reminders" },
  { id: "lib", label: "Self-help guides" },
  { id: "insight", label: "Satisfaction and workload" },
];
const DIFFICULTY_WORDS: Record<string, string> = {
  comprehension: "Not understanding the material",
  workload: "Too much work",
  language: "Language",
  practical_skills: "Practical skills",
  attendance: "Attendance",
  resources: "Resources",
  assessment_anxiety: "Assessment anxiety",
  other: "Something else",
};
const BARRIER_WORDS: Record<string, string> = {
  connectivity: "No reliable internet",
  device: "No suitable device",
  health: "Health",
  financial: "Money",
  caregiving: "Caring for others",
  transport: "Transport",
  disability: "Disability",
  language: "Language",
  safety: "Safety",
  other: "Something else",
};
const RESULTS = [
  { id: "improved", label: "Things have improved" },
  { id: "no_change", label: "No change" },
  { id: "worsened", label: "Things have got worse" },
  { id: "resolved", label: "The problem is resolved" },
];
const LEVELS = [
  { id: "standard", label: "Standard — support staff and the learner’s trainers" },
  { id: "restricted", label: "Restricted — support staff only" },
  { id: "sensitive", label: "Sensitive — the handler, counsellor and principal only" },
];
const REMINDER_KINDS = [
  { id: "appointment", label: "An appointment" },
  { id: "follow_up", label: "A follow-up" },
  { id: "resource", label: "A resource to look at" },
  { id: "check_in", label: "A check-in" },
];
const LADDER_WORDS: Record<string, string> = {
  PROGRAMME_COORDINATOR: "Programme coordinator",
  DEPARTMENT_HEAD: "Head of department",
  PRINCIPAL: "Principal",
};

/* ---------- reports to answer ---------- */
function QueueTab() {
  const [status, setStatus] = useState("open");
  const diff = useGet<unknown>(`${B}/difficulty/queue?status=${status}`, [status]);
  const bar = useGet<unknown>(`${B}/barriers/queue?status=${status}`, [status]);
  const reload = () => {
    diff.reload();
    bar.reload();
  };
  const act = useAction(reload);
  const [open, setOpen] = useState("");
  const ds = asArr<Rec>(diff.data, "rows", "queue", "items");
  const bs = asArr<Rec>(bar.data, "rows", "queue", "items");
  const high = ds.filter((d) => str(d.severity) === "high");
  return (
    <div className="space-y-4">
      <Segmented
        name="Show reports that are"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "New" },
          { id: "acknowledged", label: "Acknowledged" },
          { id: "resolved", label: "Resolved" },
        ]}
      />
      <FigureRow>
        <Figure
          label="Difficulties"
          value={ds.length}
          tone={status !== "resolved" && ds.length ? "warn" : undefined}
        />
        <Figure
          label="High severity"
          value={high.length}
          tone={high.length && status !== "resolved" ? "danger" : "ok"}
        />
        <Figure
          label="Barriers"
          value={bs.length}
          tone={status !== "resolved" && bs.length ? "warn" : undefined}
        />
      </FigureRow>
      <Panel
        title="Difficulties learners reported"
        note="Acknowledge to say you have seen it. Resolve once the learner has been helped; your reply goes to the learner."
      >
        <Loaded q={diff}>
          {() => (
            <ItemList
              rows={[...ds].sort(
                (a, b) =>
                  ["high", "medium", "low"].indexOf(str(a.severity)) -
                  ["high", "medium", "low"].indexOf(str(b.severity)),
              )}
              empty="No difficulty reports here."
              tone={(r) =>
                str(r.severity) === "high"
                  ? "danger"
                  : str(r.severity) === "medium"
                    ? "warn"
                    : undefined
              }
              title={(r) =>
                `${whoIs(r, "studentName") || "Learner"} — ${DIFFICULTY_WORDS[str(r.category)] ?? label(str(r.category))}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Severity", v: label(str(r.severity)) },
                { k: "Course", v: pick(r, "courseTitle", "course") },
                { k: "Reported", v: stampOf(r.createdAt) },
              ]}
              body={(r) => (
                <>
                  <p className="whitespace-pre-wrap text-ink/85">{pick(r, "description")}</p>
                  {pick(r, "response") && (
                    <p className="mt-1 rounded bg-cream/60 p-2 text-xs">
                      Reply sent: {pick(r, "response")}
                    </p>
                  )}
                </>
              )}
              actions={(r) =>
                str(r.status) === "resolved" ? undefined : open === idOf(r) ? (
                  <div className="w-full border-t border-line pt-2">
                    <NoteBox
                      labelText="Your reply to the learner"
                      submit="Resolve and send reply"
                      min={10}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/difficulty/${idOf(r)}/respond`,
                          "POST",
                          { status: "resolved", response: t },
                          "Resolved. The learner has your reply.",
                        );
                        setOpen("");
                      }}
                    />
                  </div>
                ) : (
                  <>
                    {str(r.status) === "open" && (
                      <Go
                        quiet
                        onClick={() =>
                          void act.run(
                            `${B}/difficulty/${idOf(r)}/respond`,
                            "POST",
                            { status: "acknowledged" },
                            "Acknowledged. The learner knows you have seen it.",
                          )
                        }
                      >
                        Acknowledge
                      </Go>
                    )}
                    <Go onClick={() => setOpen(idOf(r))}>Reply and resolve</Go>
                  </>
                )
              }
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Barriers learners reported"
        note="Health, safety, money, disability and caring barriers are only shown to the people they are routed to, never to the learner’s trainers."
      >
        <Loaded q={bar}>
          {() => (
            <ItemList
              rows={bs}
              empty="No barrier reports here."
              tone={(r) =>
                str(r.barrier) === "safety" && str(r.status) !== "resolved" ? "danger" : undefined
              }
              title={(r) =>
                `${whoIs(r, "studentName") || "Learner"} — ${BARRIER_WORDS[str(r.barrier)] ?? label(str(r.barrier))}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Reported", v: stampOf(r.createdAt) },
                { k: "Routed to", v: label(pick(r, "routedTo", "toRole")) },
              ]}
              body={(r) => (
                <p className="whitespace-pre-wrap text-ink/85">{pick(r, "description")}</p>
              )}
              actions={(r) =>
                str(r.status) !== "resolved" && (
                  <>
                    {str(r.status) === "open" && (
                      <Go
                        quiet
                        onClick={() =>
                          void act.run(
                            `${B}/barriers/${idOf(r)}/move`,
                            "POST",
                            { status: "acknowledged" },
                            "Acknowledged.",
                          )
                        }
                      >
                        Acknowledge
                      </Go>
                    )}
                    <TwoStep
                      label="Mark resolved"
                      sure="Yes, it is resolved"
                      onYes={() =>
                        void act.run(
                          `${B}/barriers/${idOf(r)}/move`,
                          "POST",
                          { status: "resolved" },
                          "Resolved.",
                        )
                      }
                    />
                  </>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- private messages ---------- */
function TalkTab() {
  const inbox = useGet<unknown>(`${B}/messages/inbox`);
  const [student, setStudent] = useState("");
  const thread = useGet<unknown>(
    student ? `${B}/messages/thread?studentId=${encodeURIComponent(student)}` : null,
    [student],
  );
  const dir = useDirectory();
  const send = useAction(() => {
    thread.reload();
    inbox.reload();
  });
  const rows = asArr<Rec>(inbox.data, "rows", "threads", "inbox");
  const msgs = asArr<Rec>(thread.data, "rows", "messages", "thread");
  const unread = rows.reduce((s, r) => s + num(r.unread), 0);
  const who = rows.find((r) => str(r.studentId) === student);
  return (
    <div className="space-y-4">
      <Explain title="Private and logged">
        Messages here are between support staff and the learner. Nobody else can read them. Keep to
        facts and offers of help; if a learner may be at risk, use the escalation tab as well.
      </Explain>
      <FigureRow>
        <Figure label="Conversations" value={rows.length} />
        <Figure label="Unread" value={unread} tone={unread ? "warn" : "ok"} />
      </FigureRow>
      <Panel title="Conversations">
        <Loaded q={inbox}>
          {() => (
            <ItemList
              rows={rows}
              empty="No learner has written to you."
              title={(r) => whoIs(r, "studentName") || "Learner"}
              status={(r) => (num(r.unread) ? "unread" : "")}
              meta={(r) => [
                { k: "Last message", v: stampOf(r.lastAt ?? r.updatedAt) },
                { k: "Preview", v: pick(r, "preview", "last", "lastBody").slice(0, 100) },
              ]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() => setStudent(student === str(r.studentId) ? "" : str(r.studentId))}
                >
                  {student === str(r.studentId) ? "Close" : "Open"}
                </Go>
              )}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Start a conversation">
        <PersonPicker
          labelText="Learner"
          value={rows.some((r) => str(r.studentId) === student) ? "" : student}
          onChange={setStudent}
          people={dir.people.filter((p) => p.role === "STUDENT")}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
      </Panel>
      {student && (
        <Panel title={who ? `Conversation with ${whoIs(who, "studentName")}` : "Conversation"}>
          <Loaded q={thread}>
            {() => (
              <Timeline
                items={msgs.map((m, i) => ({
                  id: idOf(m) || String(i),
                  at: str(m.createdAt),
                  title:
                    bool(m.mine) || bool(m.fromStaff) ? "You" : whoIs(m, "senderName") || "Learner",
                  note: pick(m, "body"),
                  tone: bool(m.mine) || bool(m.fromStaff) ? "neutral" : "ok",
                }))}
                empty="No messages yet. Write the first one below."
              />
            )}
          </Loaded>
          <NoteBox
            labelText="Your message"
            submit="Send"
            min={2}
            rows={3}
            busy={send.busy}
            onSubmit={async (t) =>
              void (await send.run(
                `${B}/messages`,
                "POST",
                { studentId: student, body: t },
                "Sent.",
              ))
            }
          />
          <Notice msg={send.msg} err={send.err} />
        </Panel>
      )}
    </div>
  );
}

/* ---------- confidentiality and outcomes ---------- */
function CareTab() {
  const lv = useGet<unknown>(`${B}/confidentiality`);
  const due = useGet<unknown>(`${B}/outcomes-due`);
  const conf = useAction(lv.reload);
  const clear = useAction(lv.reload);
  const [kind, setKind] = useState("difficulty");
  const diff = useGet<unknown>(`${B}/difficulty/queue?status=acknowledged`);
  const [caseId, setCaseId] = useState("");
  const [level, setLevel] = useState("");
  const [why, setWhy] = useState("");
  const [oc, setOc] = useState("");
  const [result, setResult] = useState("");
  const [evidence, setEvidence] = useState("");
  const [follow, setFollow] = useState("");
  const history = useGet<unknown>(oc ? `${B}/outcomes/${oc}` : null, [oc]);
  const review = useAction(() => {
    due.reload();
    history.reload();
    setEvidence("");
    setResult("");
    setFollow("");
  });
  const levels = asArr<Rec>(lv.data, "rows", "levels");
  const dues = asArr<Rec>(due.data, "rows", "due", "items");
  const cases = [...asArr<Rec>(diff.data, "rows", "queue", "items")];
  const hist = asArr<Rec>(history.data, "rows", "reviews", "history");
  return (
    <div className="space-y-4">
      <Panel
        title="Confidentiality of a case"
        note="Raising the level limits who can read the case. Always give a reason; it is logged."
      >
        <Pick
          label="Kind of case"
          value={kind}
          onChange={setKind}
          options={[
            { id: "difficulty", label: "A difficulty report" },
            { id: "barrier", label: "A barrier report" },
          ]}
        />
        <Pick
          label="Case"
          value={caseId}
          onChange={setCaseId}
          options={cases.map((c) => ({
            id: idOf(c),
            label: `${whoIs(c, "studentName") || "Learner"} — ${DIFFICULTY_WORDS[str(c.category)] ?? label(str(c.category))}`,
          }))}
          none={
            kind === "difficulty"
              ? "Choose a case…"
              : "Barrier cases are changed from the queue tab"
          }
        />
        <Pick label="Level" value={level} onChange={setLevel} options={LEVELS} none="Choose…" />
        <Field
          label="Reason"
          value={why}
          onChange={setWhy}
          max={300}
          hint="At least 10 characters."
        />
        <Go
          busy={conf.busy}
          disabled={!caseId || !level || why.trim().length < 10}
          onClick={() =>
            void conf.run(
              `${B}/confidentiality`,
              "POST",
              { kind, id: caseId, level, reason: why.trim() },
              "Confidentiality set.",
            )
          }
        >
          Set level
        </Go>
        <Notice msg={conf.msg} err={conf.err} />
        <h4 className="pt-2 text-sm font-semibold">Cases with a raised level</h4>
        <Loaded q={lv}>
          {() => (
            <ItemList
              rows={levels}
              empty="No case has a raised level."
              title={(r) => `${label(str(r.subjectKind))} case`}
              status={(r) => str(r.level)}
              meta={(r) => [{ k: "Set", v: stampOf(r.createdAt) }]}
              actions={(r) => (
                <TwoStep
                  label="Back to standard"
                  sure="Yes"
                  onYes={() =>
                    void clear.run(
                      `${B}/confidentiality/clear`,
                      "POST",
                      { kind: str(r.subjectKind), id: str(r.subjectId) },
                      "Back to the standard level.",
                    )
                  }
                />
              )}
            />
          )}
        </Loaded>
        <Notice msg={clear.msg} err={clear.err} />
      </Panel>
      <Panel
        title="Follow-ups that are due"
        note="Check whether support has helped, and decide whether another check is needed."
      >
        <Loaded q={due}>
          {() => (
            <ItemList
              rows={dues}
              empty="No follow-ups are due."
              tone={(r) => ((daysUntil(r.followUpAt ?? r.dueAt) ?? 1) < 0 ? "warn" : undefined)}
              title={(r) =>
                `${whoIs(r, "studentName") || "Learner"} — ${DIFFICULTY_WORDS[str(r.category)] ?? pick(r, "title") ?? "case"}`
              }
              status={(r) => ((daysUntil(r.followUpAt ?? r.dueAt) ?? 1) < 0 ? "overdue" : "due")}
              meta={(r) => [{ k: "Due", v: dayOf(r.followUpAt ?? r.dueAt) }]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() =>
                    setOc(oc === (str(r.caseId) || idOf(r)) ? "" : str(r.caseId) || idOf(r))
                  }
                >
                  {oc === (str(r.caseId) || idOf(r)) ? "Close" : "Record the outcome"}
                </Go>
              )}
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Record an outcome"
        note="Choose a case from the list above, or pick a resolved one here."
      >
        <Pick
          label="Case"
          value={oc}
          onChange={setOc}
          options={[
            ...dues.map((r) => ({
              id: str(r.caseId) || idOf(r),
              label: `${whoIs(r, "studentName") || "Learner"} (follow-up due)`,
            })),
            ...cases.map((c) => ({
              id: idOf(c),
              label: `${whoIs(c, "studentName") || "Learner"} — ${DIFFICULTY_WORDS[str(c.category)] ?? ""}`,
            })),
          ]}
          none="Choose…"
        />
        {oc && (
          <>
            <Pick
              label="How did it go?"
              value={result}
              onChange={setResult}
              options={RESULTS}
              none="Choose…"
            />
            <Field
              label="What is your evidence?"
              value={evidence}
              onChange={setEvidence}
              area
              rows={3}
              max={1000}
              hint="At least 15 characters: what you saw or the learner said."
            />
            <Field
              label="Check again on (optional)"
              type="date"
              value={follow}
              onChange={setFollow}
            />
            <Go
              busy={review.busy}
              disabled={!result || evidence.trim().length < 15}
              onClick={() =>
                void review.run(
                  `${B}/outcomes/${oc}/review`,
                  "POST",
                  {
                    result,
                    evidence: evidence.trim(),
                    followUpAt: follow ? new Date(`${follow}T09:00:00`).toISOString() : undefined,
                  },
                  "Outcome recorded.",
                )
              }
            >
              Save outcome
            </Go>
            <Notice msg={review.msg} err={review.err} />
            {hist.length > 0 && (
              <>
                <h4 className="pt-2 text-sm font-semibold">Earlier reviews of this case</h4>
                <Timeline
                  items={hist.map((h, i) => ({
                    id: idOf(h) || String(i),
                    at: str(h.createdAt ?? h.at),
                    title:
                      RESULTS.find((r) => r.id === str(h.result))?.label ?? label(str(h.result)),
                    note: pick(h, "evidence"),
                    tone:
                      str(h.result) === "worsened"
                        ? "danger"
                        : str(h.result) === "improved" || str(h.result) === "resolved"
                          ? "ok"
                          : "neutral",
                  }))}
                />
              </>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}

/* ---------- escalation ---------- */
function UpTab() {
  const ladder = useGet<unknown>(`${B}/escalation/ladder`);
  const mine = useGet<unknown>(`${B}/escalation/mine`);
  const diff = useGet<unknown>(`${B}/difficulty/queue?status=acknowledged`);
  const act = useAction(mine.reload);
  const auto = useCall<Rec>();
  const [caseId, setCaseId] = useState("");
  const [why, setWhy] = useState("");
  const [res, setRes] = useState("");
  const [open, setOpen] = useState("");
  const steps = asArr<unknown>(ladder.data, "ladder", "levels", "rows");
  const rows = asArr<Rec>(mine.data, "rows", "escalations", "items");
  const cases = asArr<Rec>(diff.data, "rows", "queue", "items");
  return (
    <div className="space-y-4">
      <Explain title="The ladder">
        {steps.length
          ? `A case goes up one step at a time: ${steps.map((s) => LADDER_WORDS[str(typeof s === "string" ? s : rec(s).role)] ?? str(typeof s === "string" ? s : rec(s).role)).join(", then ")}.`
          : "A case goes up one step at a time, to a coordinator, then the head of department, then the principal."}{" "}
        The person it lands with must respond. A case that sits unanswered can also be moved up
        automatically.
      </Explain>
      <Panel title="Pass a case up">
        <Pick
          label="Case"
          value={caseId}
          onChange={setCaseId}
          options={cases.map((c) => ({
            id: idOf(c),
            label: `${whoIs(c, "studentName") || "Learner"} — ${DIFFICULTY_WORDS[str(c.category)] ?? ""}`,
          }))}
          none="Choose an acknowledged difficulty…"
        />
        <Field
          label="Why does it need to go higher?"
          value={why}
          onChange={setWhy}
          area
          rows={3}
          max={500}
          hint="At least 15 characters."
        />
        <Go
          busy={act.busy}
          disabled={!caseId || why.trim().length < 15}
          onClick={() =>
            void act.run(
              `${B}/escalation`,
              "POST",
              { kind: "difficulty", id: caseId, reason: why.trim() },
              "Passed up. The next person has been told.",
            )
          }
        >
          Pass it up
        </Go>
      </Panel>
      <Panel title="Cases passed to me, and by me">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="No cases have been passed up."
              tone={(r) =>
                str(r.status) === "open" && (daysUntil(r.createdAt) ?? 0) <= -3
                  ? "danger"
                  : undefined
              }
              title={(r) => `${label(str(r.subjectKind))} case — level ${num(r.level)}`}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "To", v: LADDER_WORDS[str(r.toRole)] ?? label(str(r.toRole)) },
                { k: "Passed up", v: stampOf(r.createdAt) },
                { k: "Outcome", v: pick(r, "resolution") },
              ]}
              body={(r) => <p className="text-ink/80">{pick(r, "reason")}</p>}
              actions={(r) =>
                str(r.status) === "open" &&
                (open === idOf(r) ? (
                  <div className="w-full border-t border-line pt-2">
                    <Field
                      label="What was decided or done?"
                      value={res}
                      onChange={setRes}
                      area
                      rows={3}
                      max={500}
                    />
                    <Go
                      busy={act.busy}
                      disabled={res.trim().length < 10}
                      onClick={async () => {
                        await act.run(
                          `${B}/escalation/${idOf(r)}/resolve`,
                          "POST",
                          { resolution: res.trim() },
                          "Resolved.",
                        );
                        setRes("");
                        setOpen("");
                      }}
                    >
                      Resolve
                    </Go>
                  </div>
                ) : (
                  <Go quiet onClick={() => setOpen(idOf(r))}>
                    Resolve
                  </Go>
                ))
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel
        title="Move stale cases up now"
        note="Only the principal and counsellors can do this. It passes up every open case that has waited too long."
      >
        <Go busy={auto.busy} onClick={() => void auto.call(`${B}/escalation/auto`, "POST")}>
          Check for stale cases
        </Go>
        {auto.err && (
          <p role="alert" className="text-sm text-red-700">
            {auto.err}
          </p>
        )}
        {auto.data && (
          <Banner tone="ok">
            {plural(num(auto.data.escalated, num(auto.data.moved)), "case")} moved up.
          </Banner>
        )}
      </Panel>
    </div>
  );
}

/* ---------- reminders ---------- */
function RemindTab() {
  const mine = useGet<unknown>(`${B}/reminders/mine`);
  const dir = useDirectory();
  const [student, setStudent] = useState("");
  const [kind, setKind] = useState("");
  const [title, setTitle] = useState("");
  const [msg, setMsg] = useState("");
  const [due, setDue] = useState("");
  const add = useAction(() => {
    mine.reload();
    setTitle("");
    setMsg("");
    setDue("");
  });
  const cancel = useAction(mine.reload);
  const rows = asArr<Rec>(mine.data, "rows", "reminders", "items");
  const past = due && new Date(due) <= new Date();
  return (
    <div className="space-y-4">
      <Panel
        title="Set a reminder for a learner"
        note="The learner gets a notification at the time you choose."
      >
        <PersonPicker
          labelText="Learner"
          value={student}
          onChange={setStudent}
          people={dir.people.filter((p) => p.role === "STUDENT")}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="What for"
            value={kind}
            onChange={setKind}
            options={REMINDER_KINDS}
            none="Choose…"
          />
          <Field label="When" type="datetime-local" value={due} onChange={setDue} required />
        </div>
        <Field label="Short title" value={title} onChange={setTitle} max={80} required />
        <Field
          label="Message to the learner"
          value={msg}
          onChange={setMsg}
          area
          rows={3}
          max={500}
          required
        />
        {past && <p className="text-xs text-red-700">The time must be in the future.</p>}
        <Go
          busy={add.busy}
          disabled={!student || !kind || !title.trim() || !msg.trim() || !due || !!past}
          onClick={() =>
            void add.run(
              `${B}/reminders`,
              "POST",
              {
                studentUserId: student,
                kind,
                title: title.trim(),
                message: msg.trim(),
                dueAt: new Date(due).toISOString(),
              },
              "Reminder scheduled.",
            )
          }
        >
          Schedule reminder
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
      <Panel title="My reminders">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have no reminders scheduled."
              title={(r) => `${pick(r, "title")} — ${whoIs(r, "studentName") || "learner"}`}
              status={(r) => str(r.status, "scheduled")}
              meta={(r) => [
                {
                  k: "Kind",
                  v: REMINDER_KINDS.find((k) => k.id === str(r.kind))?.label ?? label(str(r.kind)),
                },
                { k: "At", v: stampOf(r.dueAt) },
              ]}
              body={(r) => <p className="text-ink/80">{pick(r, "message")}</p>}
              actions={(r) =>
                str(r.status, "scheduled") === "scheduled" && (
                  <TwoStep
                    label="Cancel"
                    sure="Yes, cancel"
                    onYes={() =>
                      void cancel.run(
                        `${B}/reminders/${idOf(r)}/cancel`,
                        "POST",
                        undefined,
                        "Reminder cancelled.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={cancel.msg} err={cancel.err} />
      </Panel>
    </div>
  );
}

/* ---------- self-help guides ---------- */
function LibTab() {
  const guides = useGet<unknown>(`${B}/guides`);
  const use = useGet<unknown>(`${B}/catalogue/usage`);
  const [t, setT] = useState("");
  const [s, setS] = useState("");
  const [steps, setSteps] = useState("");
  const [tags, setTags] = useState("");
  const add = useAction(() => {
    guides.reload();
    setT("");
    setS("");
    setSteps("");
    setTags("");
  });
  const lines = toLines(steps);
  const rows = asArr<Rec>(guides.data, "rows", "guides", "items");
  const usage = asArr<Rec>(use.data, "rows", "usage", "items");
  return (
    <div className="space-y-4">
      <Panel
        title="Self-help guides learners can follow"
        note="Short step-by-step guides that learners tick off at their own pace."
      >
        <Loaded q={guides}>
          {() => (
            <ItemList
              rows={rows}
              empty="No guides have been published."
              title={(r) => pick(r, "title")}
              meta={(r) => [
                { k: "About", v: pick(r, "summary") },
                {
                  k: "Steps",
                  v: asArr<unknown>(r.steps).length ? String(asArr<unknown>(r.steps).length) : "",
                },
                {
                  k: "Tags",
                  v: asArr<unknown>(r.tags)
                    .map((x) => str(x))
                    .join(", "),
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Publish a guide">
        <Field label="Title" value={t} onChange={setT} max={120} required />
        <Field label="One-line summary" value={s} onChange={setS} max={240} required />
        <Field
          label="Steps (one per line)"
          value={steps}
          onChange={setSteps}
          area
          rows={6}
          required
        />
        <Field label="Tags (separate with commas)" value={tags} onChange={setTags} />
        <Go
          busy={add.busy}
          disabled={t.trim().length < 5 || !s.trim() || lines.length < 2}
          onClick={() =>
            void add.run(
              `${B}/guides`,
              "POST",
              {
                title: t.trim(),
                summary: s.trim(),
                steps: lines,
                tags: tags
                  .split(",")
                  .map((x) => x.trim().toLowerCase())
                  .filter(Boolean),
              },
              "Guide published.",
            )
          }
        >
          Publish guide
        </Go>
        {lines.length < 2 && steps && (
          <p className="text-xs text-ink/60">Add at least two steps.</p>
        )}
        <Notice msg={add.msg} err={add.err} />
      </Panel>
      {usage.length > 0 && (
        <Panel title="What learners open most">
          <BarList
            items={usage
              .slice(0, 8)
              .map((u) => ({ label: pick(u, "title", "kind"), value: num(u.opens, num(u.count)) }))}
            total={Math.max(1, ...usage.map((u) => num(u.opens, num(u.count))))}
          />
        </Panel>
      )}
    </div>
  );
}

/* ---------- satisfaction, workload, audit ---------- */
function InsightTab() {
  const [days, setDays] = useState("90");
  const sat = useGet<unknown>(`${B}/satisfaction/summary?days=${days}`, [days]);
  const load = useGet<unknown>(`${B}/workload?days=${days}`, [days]);
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const trail = useGet<unknown>(
    `${B}/audit-trail?page=${page}${action ? `&action=${encodeURIComponent(action)}` : ""}`,
    [page, action],
  );
  const s = rec(sat.data);
  const sNums = Object.entries(s).filter(([, v]) => typeof v === "number") as [string, number][];
  const sRows = asArr<Rec>(s, "byKind", "rows", "kinds");
  const lt = rec(load.data);
  const cols = asArr<string>(lt, "columns", "headers");
  const lrows = asArr<unknown>(lt, "rows");
  const events = asArr<Rec>(trail.data, "rows", "items", "entries");
  return (
    <div className="space-y-4">
      <Segmented
        name="Look back"
        value={days}
        onChange={(v) => {
          setDays(v);
          setPage(1);
        }}
        options={[
          { id: "30", label: "30 days" },
          { id: "90", label: "90 days" },
          { id: "365", label: "A year" },
        ]}
      />
      <Panel
        title="How satisfied learners are with support"
        note="Ratings are 1 to 5. Comments are only shown to the people the case is visible to."
      >
        <Loaded q={sat}>
          {() => (
            <>
              <Tally
                items={sNums
                  .slice(0, 6)
                  .map(([k, v]) => ({
                    k: label(k),
                    v: /average|mean/i.test(k) ? v.toFixed(2) : v,
                  }))}
              />
              {sRows.length > 0 && (
                <BarList
                  items={sRows.map((r) => ({
                    label: label(pick(r, "kind", "label")),
                    value: Math.round(num(r.average, num(r.avg)) * 10) / 10,
                  }))}
                  total={5}
                />
              )}
            </>
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Support workload"
        note="How many reports each handler has taken on and how fast they responded."
      >
        <Loaded q={load}>
          {() =>
            lrows.length === 0 ? (
              <p className="text-sm text-ink/60">No support work in this period.</p>
            ) : (
              <DataTable
                caption="Support workload by handler"
                rows={lrows as unknown[][]}
                rowKey={(_r, i) => String(i)}
                pageSize={12}
                columns={(cols.length ? cols : Object.keys(rec(lrows[0]))).map((c, ci) => ({
                  key: String(ci),
                  head: label(c),
                  align:
                    typeof (Array.isArray(lrows[0])
                      ? (lrows[0] as unknown[])[ci]
                      : rec(lrows[0])[c]) === "number"
                      ? ("right" as const)
                      : undefined,
                  cell: (r: unknown) => str(Array.isArray(r) ? r[ci] : rec(r)[c]),
                }))}
              />
            )
          }
        </Loaded>
      </Panel>
      <Panel
        title="Audit trail"
        note="Every time someone opened, answered or changed a support case. Used to check that cases were handled properly."
      >
        <Field
          label="Filter by action"
          value={action}
          onChange={(v) => {
            setAction(v);
            setPage(1);
          }}
          hint="For example: opened, responded, confidentiality"
        />
        <Loaded q={trail}>
          {() => (
            <Timeline
              items={events.map((e, i) => ({
                id: idOf(e) || String(i),
                at: str(e.at ?? e.createdAt),
                title: `${whoIs(e, "actorName") || "Someone"} — ${label(pick(e, "action"))}`,
                note: pick(e, "entityId", "subject"),
              }))}
              empty="No activity matches."
            />
          )}
        </Loaded>
        <div className="flex items-center gap-2">
          <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Newer
          </Go>
          <span className="text-sm text-ink/60">Page {page}</span>
          <Go quiet disabled={events.length === 0} onClick={() => setPage(page + 1)}>
            Older
          </Go>
        </div>
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminWellbeingDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.wellbeing-desk.tab", "queue");
  const open = useGet<unknown>(`${B}/difficulty/queue?status=open`);
  const unread = useGet<unknown>(`${B}/messages/unread`);
  const n = asArr<Rec>(open.data, "rows", "queue", "items");
  const highs = n.filter((r) => str(r.severity) === "high").length;
  const unreadN = num(rec(unread.data).count, num(unread.data));
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Wellbeing desk"
        intro="Answer learners who report difficulties or barriers, talk with them privately, follow up on whether support helped, and pass hard cases up."
      />
      {(highs > 0 || unreadN > 0) && (
        <div className="mt-3 space-y-2">
          {highs > 0 && (
            <Banner tone="danger">
              {plural(highs, "high-severity report")} waiting for a first response.
            </Banner>
          )}
          {unreadN > 0 && (
            <Banner tone="warn">{plural(unreadN, "unread message")} from learners.</Banner>
          )}
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Wellbeing">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Wellbeing desk sections" />
          <TabPanel id={tab}>
            {tab === "queue" && <QueueTab />}
            {tab === "talk" && <TalkTab />}
            {tab === "care" && <CareTab />}
            {tab === "up" && <UpTab />}
            {tab === "remind" && <RemindTab />}
            {tab === "lib" && <LibTab />}
            {tab === "insight" && <InsightTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
