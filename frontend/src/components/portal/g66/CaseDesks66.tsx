// A66 — Case and review desks. Real routes called here:
//   GET  /integrity/cases              cases the signed-in person may see
//   POST /integrity/cases              open a case (trainer, examiner)
//   GET  /simulation/sessions          ended simulation sessions (add ?unscored=true for the queue)
//   GET  /viva/sessions                ended viva sessions (add ?unscored=true for the queue)
//   GET  /support/tickets              the staff ticket queue
//   GET  /office-hours/trainer         a trainer's consultation bookings
//   PATCH /office-hours/:id/outcome    record completed or no-show
//   GET  /scorm/lesson/:lessonId       the SCORM package of a lesson
//   GET  /scorm/attempts/:packageId/all   every learner's attempt at a package
//   GET  /portfolio-review/pending     portfolio items waiting for review
//   GET  /portfolio-review/items/:id/verifications   who verified an item, and when
//   GET  /curriculum-reports/units/:id/coverage      unit coverage report
//   GET  /feedback/courses-with-feedback             courses that have learner feedback
//   GET  /ai/feedback-sessions/submission/:submissionId   AI feedback a learner asked for on one submission
//   GET  /assignments/:id/submissions  submissions to pick from
//   GET  /content/course/:id/outline   lessons of a course
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, PageHeader, bool, label, num, str, type Rec } from "../ui57";
import { AssignmentPick, Go, ItemList, Panel, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList, useUnitOptions } from "../ui61";
import {
  FindOne,
  Strip,
  countOf,
  nameFrom,
  newestFirst,
  rowsFrom,
  useStudentOptions,
} from "./kit66";

const INT = "/integrity";
const SIM = "/simulation";
const VIVA = "/viva";
const SUP = "/support";
const OFH = "/office-hours";
const SCO = "/scorm";
const POR = "/portfolio-review";
const CUR = "/curriculum-reports";
const FBK = "/feedback";
const AI = "/ai";
const ASG = "/assignments";
const CNT = "/content";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

/* ---------------------------------------------------------- integrity */

const RAISED = [
  { id: "TRAINER", label: "I noticed it while teaching or marking" },
  { id: "EXAMINER", label: "I noticed it while examining" },
  { id: "AI_FLAG", label: "An automatic check flagged it" },
];

function IntegrityPanel() {
  const cases = useGet<unknown>(`${INT}/cases`);
  const students = useStudentOptions();
  const [studentId, setStudentId] = useState("");
  const [raisedBy, setRaisedBy] = useState("TRAINER");
  const [description, setDescription] = useState("");
  const act = useAction(cases.reload);
  const rows = useMemo(
    () => newestFirst(rowsFrom(cases.data, "cases", "items"), "openedAt", "createdAt"),
    [cases.data],
  );
  const why = !studentId
    ? "Choose the student."
    : description.trim().length < 5
      ? "Describe what happened in at least five characters."
      : "";
  const open = async () => {
    const ok = await act.run(
      `${INT}/cases`,
      "POST",
      { studentId, raisedBy, description: description.trim() },
      "Case opened. A human reviews it; nothing is decided yet.",
    );
    if (ok) {
      setStudentId("");
      setDescription("");
    }
  };
  const openCount = rows.filter(
    (r) => !/closed|dismissed|upheld|resolved/i.test(str(r.status)),
  ).length;
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Opening a case is not a finding">
        A case only asks a person to look. No sanction is applied by opening one.
      </Banner>
      <FormCard
        title="Open an academic integrity case"
        submit="Open case"
        onSubmit={open}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <FindOne
          labelText="Student"
          options={students.options}
          value={studentId}
          onChange={setStudentId}
        />
        <Select
          label="How did you come to know?"
          value={raisedBy}
          onChange={setRaisedBy}
          options={RAISED}
        />
        <Field
          label="What happened"
          value={description}
          onChange={setDescription}
          area
          rows={4}
          required
          hint="Say what you saw, where, and when. Stick to facts."
        />
        {why && <p className="text-xs text-ink/60">Open is off: {why}</p>}
      </FormCard>
      <Loaded q={cases}>
        {() => (
          <Panel title="Cases you can see">
            <Strip
              items={[
                { k: "Cases", v: rows.length },
                { k: "Still open", v: openCount, tone: openCount ? "warn" : "ok" },
              ]}
            />
            <ItemList
              rows={rows}
              empty="No cases are visible to you."
              title={(r) =>
                nameFrom(r, "studentName", "student", "fullName") ||
                nameFrom(r, "caseNumber", "reference") ||
                "Case"
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Opened", v: when(str(r.openedAt) || str(r.createdAt)) },
                { k: "Raised by", v: label(str(r.raisedBy)) },
                { k: "Summary", v: nameFrom(r, "description", "summary") },
              ]}
            />
          </Panel>
        )}
      </Loaded>
    </div>
  );
}

/* ------------------------------------------------- viva and simulation */

function SessionQueue({ kind, title }: { kind: "viva" | "simulation"; title: string }) {
  const listPath = kind === "viva" ? `${VIVA}/sessions` : `${SIM}/sessions`;
  const detailPath = (id: string) =>
    kind === "viva" ? `${VIVA}/sessions/${id}` : `${SIM}/sessions/${id}`;
  const [unscored, setUnscored] = useState(true);
  const q = useGet<unknown>(`${listPath}${unscored ? "?unscored=true" : ""}`, [unscored]);
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? detailPath(open) : null);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "sessions", "items"), "endedAt", "createdAt"),
    [q.data],
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={unscored}
            onChange={(e) => setUnscored(e.target.checked)}
          />
          Only sessions that still need a score
        </label>
      </div>
      <Loaded q={q}>
        {() => (
          <Panel title={title} note={countOf(rows.length, "session")}>
            <ItemList
              rows={rows}
              empty={unscored ? "Nothing is waiting for a score." : "No sessions have ended yet."}
              title={(r) =>
                nameFrom(r, "studentName", "fullName", "student") ||
                nameFrom(r, "topic", "scenario", "title") ||
                "Session"
              }
              status={(r) => (r.score === null || r.score === undefined ? "needs_score" : "scored")}
              meta={(r) => [
                { k: "Topic", v: nameFrom(r, "topic", "scenario", "unitTitle") },
                { k: "Ended", v: when(str(r.endedAt)) },
                {
                  k: "Score",
                  v: r.score === null || r.score === undefined ? "" : String(num(r.score)),
                },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                  {open === str(r.id) ? "Close transcript" : "Read transcript"}
                </Go>
              )}
            />
          </Panel>
        )}
      </Loaded>
      {open && (
        <Panel title="Session transcript">
          <Loaded q={one}>{(d) => <Transcript d={d} />}</Loaded>
        </Panel>
      )}
    </div>
  );
}

function Transcript({ d }: { d: unknown }) {
  const s = rec0(d);
  const turns = rowsFrom(s.turns ?? s.transcript ?? s.messages, "turns");
  if (!turns.length) return <FactList data={s} skip={["turns", "transcript", "messages"]} />;
  return (
    <ol className="space-y-2 text-sm" aria-label="Transcript">
      {turns.map((t, i) => {
        const role = nameFrom(t, "role", "speaker");
        const learner = /student|user|learner/i.test(role);
        return (
          <li
            key={i}
            className={`border p-2 ${learner ? "border-navy/30 bg-white" : "border-line bg-cream/60"}`}
          >
            <p className="text-xs uppercase tracking-wide text-ink/55">
              {learner ? "Learner" : "Examiner (AI)"}
            </p>
            <p className="whitespace-pre-wrap">{nameFrom(t, "content", "text", "message")}</p>
          </li>
        );
      })}
    </ol>
  );
}

/* -------------------------------------------------------------- support */

function TicketQueue() {
  const q = useGet<unknown>(`${SUP}/tickets`);
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "tickets", "items"), "updatedAt", "createdAt"),
    [q.data],
  );
  const statuses = useMemo(
    () => [...new Set(rows.map((r) => str(r.status)).filter(Boolean))],
    [rows],
  );
  const shown = rows.filter(
    (r) =>
      (!status || str(r.status) === status) &&
      (!text.trim() ||
        `${str(r.subject)} ${nameFrom(r, "studentName", "requesterName")}`
          .toLowerCase()
          .includes(text.trim().toLowerCase())),
  );
  const urgent = rows.filter(
    (r) => /urgent|high/i.test(str(r.priority)) && !/closed|resolved/i.test(str(r.status)),
  ).length;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Strip
            items={[
              { k: "Tickets", v: rows.length },
              { k: "Urgent or high, still open", v: urgent, tone: urgent ? "danger" : "ok" },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Status"
              value={status}
              onChange={setStatus}
              none="All statuses"
              options={statuses.map((s) => ({ id: s, label: label(s) }))}
            />
            <Field label="Search" value={text} onChange={setText} placeholder="Subject or name" />
          </div>
          <ItemList
            rows={shown}
            empty="No tickets match."
            title={(r) => nameFrom(r, "subject") || "Ticket"}
            status={(r) => str(r.status)}
            tone={(r) =>
              /urgent/i.test(str(r.priority))
                ? "danger"
                : /high/i.test(str(r.priority))
                  ? "warn"
                  : undefined
            }
            meta={(r) => [
              { k: "From", v: nameFrom(r, "studentName", "requesterName", "fullName") },
              { k: "Priority", v: label(str(r.priority)) },
              { k: "Category", v: label(str(r.category)) },
              { k: "Updated", v: when(str(r.updatedAt) || str(r.createdAt)) },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}

/* --------------------------------------------------------- office hours */

function OfficeHourPanel() {
  const q = useGet<unknown>(`${OFH}/trainer`);
  const act = useAction(q.reload);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "bookings", "items"), "startsAt", "slotStart", "createdAt"),
    [q.data],
  );
  const waiting = rows.filter((r) => /booked|confirmed|scheduled/i.test(str(r.status)));
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Strip
            items={[
              { k: "Bookings", v: rows.length },
              {
                k: "Waiting for an outcome",
                v: waiting.length,
                tone: waiting.length ? "warn" : "ok",
              },
            ]}
          />
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          <ItemList
            rows={rows}
            empty="Nobody has booked a consultation with you."
            title={(r) => nameFrom(r, "studentName", "fullName", "student") || "Learner"}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "When", v: when(str(r.startsAt) || str(r.slotStart) || str(r.at)) },
              { k: "Topic", v: nameFrom(r, "topic", "reason", "note") },
            ]}
            actions={(r) =>
              /booked|confirmed|scheduled/i.test(str(r.status)) ? (
                <>
                  <Go
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${OFH}/${str(r.id)}/outcome`,
                        "PATCH",
                        { status: "completed" },
                        "Marked as held.",
                      )
                    }
                  >
                    Held
                  </Go>
                  <TwoStep
                    label="Learner did not come"
                    sure="Yes, no-show"
                    danger
                    onYes={() =>
                      void act.run(
                        `${OFH}/${str(r.id)}/outcome`,
                        "PATCH",
                        { status: "no_show" },
                        "Marked as a no-show.",
                      )
                    }
                  />
                </>
              ) : null
            }
          />
        </div>
      )}
    </Loaded>
  );
}

/* ---------------------------------------------------------------- scorm */

type LessonOpt = { id: string; label: string };

function ScormPanel() {
  const t = useTeachingCourses();
  const [courseId, setCourseId] = useState("");
  const outline = useGet<unknown>(courseId ? `${CNT}/course/${courseId}/outline` : null);
  const [lessonId, setLessonId] = useState("");
  const pkg = useGet<unknown>(lessonId ? `${SCO}/lesson/${lessonId}` : null);
  const pkgId = str(rec0(rec0(pkg.data).package ?? pkg.data).id);
  const all = useGet<unknown>(pkgId ? `${SCO}/attempts/${pkgId}/all` : null);
  const lessons = useMemo<LessonOpt[]>(() => {
    const out: LessonOpt[] = [];
    const root = rec0(outline.data);
    for (const m of rowsFrom(root.modules ?? outline.data, "modules")) {
      for (const l of rowsFrom(m.lessons)) {
        if (str(l.id))
          out.push({
            id: str(l.id),
            label: `${nameFrom(m, "title") || "Module"} · ${nameFrom(l, "title") || "Lesson"}`,
          });
      }
    }
    return out;
  }, [outline.data]);
  const attempts = useMemo(() => rowsFrom(all.data, "attempts", "items"), [all.data]);
  const done = attempts.filter((a) =>
    /complete|passed/i.test(`${str(a.completionStatus)} ${str(a.successStatus)} ${str(a.status)}`),
  ).length;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setLessonId("");
          }}
          none="Choose a course…"
          options={t.options}
        />
        <Select
          label="Lesson"
          value={lessonId}
          onChange={setLessonId}
          none={courseId ? "Choose a lesson…" : "Choose a course first"}
          options={lessons}
        />
      </div>
      {lessonId && (
        <Loaded
          q={pkg}
          empty={<p className="text-sm text-ink/60">This lesson has no SCORM package.</p>}
        >
          {() =>
            !pkgId ? (
              <Banner tone="neutral" title="No SCORM package">
                This lesson does not hold a SCORM package, so there are no attempts to show.
              </Banner>
            ) : (
              <Loaded q={all}>
                {() => (
                  <Panel title="Learner attempts">
                    <Strip
                      items={[
                        { k: "Attempts", v: attempts.length },
                        { k: "Completed or passed", v: done, tone: done ? "ok" : "neutral" },
                      ]}
                    />
                    <AutoTable
                      rows={attempts.map((a) => ({
                        ...a,
                        learner: nameFrom(rec0(a.student), "fullName"),
                        number: nameFrom(rec0(a.student), "studentNumber"),
                      }))}
                      caption="SCORM attempts"
                      only={[
                        "learner",
                        "number",
                        "completionStatus",
                        "successStatus",
                        "scoreRaw",
                        "totalTime",
                        "updatedAt",
                      ]}
                      heads={{
                        scoreRaw: "Score",
                        totalTime: "Time spent",
                        completionStatus: "Completion",
                        successStatus: "Result",
                        updatedAt: "Last activity",
                      }}
                      empty="No learner has opened this package yet."
                    />
                  </Panel>
                )}
              </Loaded>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ portfolio */

function PortfolioPanel() {
  const pending = useGet<unknown>(`${POR}/pending`);
  const rows = useMemo(() => rowsFrom(pending.data, "items", "pending"), [pending.data]);
  const [open, setOpen] = useState("");
  const history = useGet<unknown>(open ? `${POR}/items/${open}/verifications` : null);
  const list = useMemo(
    () => newestFirst(rowsFrom(history.data, "verifications", "items"), "verifiedAt", "createdAt"),
    [history.data],
  );
  return (
    <div className="space-y-4">
      <Loaded q={pending}>
        {() => (
          <Panel title="Items waiting for review" note={countOf(rows.length, "item")}>
            <ItemList
              rows={rows}
              empty="No portfolio items are waiting."
              title={(r) => nameFrom(r, "title", "name") || "Portfolio item"}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Learner", v: nameFrom(r, "studentName", "fullName") },
                { k: "Submitted", v: when(str(r.submittedAt) || str(r.createdAt)) },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                  {open === str(r.id) ? "Hide verification history" : "Verification history"}
                </Go>
              )}
            />
          </Panel>
        )}
      </Loaded>
      {open && (
        <Panel title="Who has verified this item">
          <Loaded q={history}>
            {() => (
              <ItemList
                rows={list}
                empty="No one has verified this item yet."
                title={(r) =>
                  nameFrom(r, "verifierName", "verifiedByName", "verifier", "name") || "Verifier"
                }
                status={(r) =>
                  str(r.outcome) || str(r.status) || (bool(r.verified) ? "verified" : "")
                }
                meta={(r) => [
                  { k: "When", v: when(str(r.verifiedAt) || str(r.createdAt)) },
                  { k: "Relationship", v: label(str(r.relationship)) },
                  { k: "Note", v: nameFrom(r, "comment", "note") },
                ]}
              />
            )}
          </Loaded>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ curriculum */

function CoveragePanel() {
  const units = useUnitOptions();
  const [unitId, setUnitId] = useState("");
  const q = useGet<unknown>(unitId ? `${CUR}/units/${unitId}/coverage` : null);
  return (
    <div className="space-y-4">
      <Select
        label="Unit"
        value={unitId}
        onChange={setUnitId}
        none={units.busy ? "Loading units…" : "Choose a unit…"}
        options={units.options}
      />
      {unitId && (
        <Loaded q={q}>
          {(d) => {
            const r = rec0(d);
            const rows = rowsFrom(r.outcomes ?? r.rows ?? r.items, "outcomes", "rows", "items");
            const covered = rows.filter(
              (x) => num(x.questionCount ?? x.assessmentCount ?? x.count) > 0,
            ).length;
            return (
              <div className="space-y-3">
                <Strip
                  items={[
                    { k: "Outcomes", v: rows.length },
                    {
                      k: "Covered by an assessment",
                      v: covered,
                      tone: covered === rows.length && rows.length ? "ok" : "warn",
                    },
                    {
                      k: "Not covered",
                      v: rows.length - covered,
                      tone: rows.length - covered ? "warn" : "ok",
                    },
                  ]}
                />
                {rows.length ? (
                  <AutoTable rows={rows} caption="Outcome coverage" max={6} />
                ) : (
                  <FactList data={r} />
                )}
              </div>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- feedback */

function FeedbackCoursesPanel() {
  const q = useGet<unknown>(`${FBK}/courses-with-feedback`);
  const rows = useMemo(() => rowsFrom(q.data, "courses", "items"), [q.data]);
  return (
    <Loaded q={q}>
      {() => (
        <ItemList
          rows={rows}
          empty="No course has received learner feedback yet."
          title={(r) => nameFrom(r, "title", "courseTitle", "name") || "Course"}
          meta={(r) => [
            { k: "Feedback entries", v: String(num(r.total ?? r.count)) },
            { k: "Mid-course", v: String(num(r.midCourse ?? r.mid)) },
            { k: "End of course", v: String(num(r.endOfCourse ?? r.end)) },
          ]}
        />
      )}
    </Loaded>
  );
}

/* --------------------------------------------------- ai feedback sessions */

function AiFeedbackPanel() {
  const t = useTeachingCourses();
  const [courseId, setCourseId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const subs = useGet<unknown>(assignmentId ? `${ASG}/${assignmentId}/submissions` : null);
  const [sub, setSub] = useState("");
  const sessions = useGet<unknown>(sub ? `${AI}/feedback-sessions/submission/${sub}` : null);
  const rows = useMemo(
    () =>
      rowsFrom(rec0(subs.data).rows ?? subs.data, "rows", "items").filter((r) =>
        str(r.submissionId),
      ),
    [subs.data],
  );
  const list = useMemo(
    () => newestFirst(rowsFrom(sessions.data, "sessions", "items"), "createdAt"),
    [sessions.data],
  );
  return (
    <div className="space-y-4">
      <AssignmentPick
        courses={t.courses}
        courseId={courseId}
        setCourseId={setCourseId}
        assignmentId={assignmentId}
        setAssignmentId={(v) => {
          setAssignmentId(v);
          setSub("");
        }}
      />
      {assignmentId && (
        <Loaded q={subs}>
          {() => (
            <Select
              label="Submission"
              value={sub}
              onChange={setSub}
              none="Choose a learner's submission…"
              options={rows.map((r) => ({
                id: str(r.submissionId),
                label: `${nameFrom(r, "fullName") || "Learner"}${str(r.studentNumber) ? ` (${str(r.studentNumber)})` : ""}`,
              }))}
            />
          )}
        </Loaded>
      )}
      {sub && (
        <Loaded q={sessions}>
          {() => (
            <Panel
              title="AI feedback the learner asked for"
              note="This is what the learner saw before handing in. It is not a mark."
            >
              <ItemList
                rows={list}
                empty="The learner did not ask the AI for feedback on this work."
                title={(r) => `Feedback round ${list.length - list.indexOf(r)}`}
                meta={(r) => [{ k: "Asked", v: when(str(r.createdAt)) }]}
                body={(r) => (
                  <p className="whitespace-pre-wrap text-sm">
                    {nameFrom(r, "feedback", "response", "reply", "content")}
                  </p>
                )}
              />
            </Panel>
          )}
        </Loaded>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- desks */

export function IntegrityDesk66() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Integrity cases"
        intro="Open a case when you suspect misconduct and follow the ones you may see."
      />
      <IntegrityPanel />
    </div>
  );
}

export function OralReviewDesk66() {
  const [tab, setTab] = useState("viva");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Viva and simulation review"
        intro="Read what the learner and the AI examiner said and see which sessions still need a score."
      />
      <Tabs
        label="Review sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "viva", label: "Viva sessions" },
          { id: "sim", label: "Simulations" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "viva" ? (
          <SessionQueue kind="viva" title="Viva sessions" />
        ) : (
          <SessionQueue kind="simulation" title="Simulation sessions" />
        )}
      </TabPanel>
    </div>
  );
}

export function TeachingChecksDesk66() {
  const [tab, setTab] = useState("hours");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Teaching checks"
        intro="Close off consultations, check SCORM attempts, portfolio verification, unit coverage and AI feedback."
      />
      <Tabs
        label="Teaching check sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "hours", label: "Consultations" },
          { id: "scorm", label: "SCORM attempts" },
          { id: "port", label: "Portfolio" },
          { id: "cov", label: "Unit coverage" },
          { id: "ai", label: "AI feedback" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "hours" ? (
          <OfficeHourPanel />
        ) : tab === "scorm" ? (
          <ScormPanel />
        ) : tab === "port" ? (
          <PortfolioPanel />
        ) : tab === "cov" ? (
          <CoveragePanel />
        ) : (
          <AiFeedbackPanel />
        )}
      </TabPanel>
    </div>
  );
}

export function SupportQueueDesk66() {
  const [tab, setTab] = useState("tickets");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Support queue and feedback"
        intro="See every open ticket and which courses have learner feedback."
      />
      <Tabs
        label="Support sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "tickets", label: "Tickets" },
          { id: "fb", label: "Courses with feedback" },
        ]}
      />
      <TabPanel id={tab}>{tab === "tickets" ? <TicketQueue /> : <FeedbackCoursesPanel />}</TabPanel>
    </div>
  );
}
