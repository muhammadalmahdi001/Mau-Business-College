// A64 ATT — what happens in class: warnings to learners with low attendance, kinds of session, marking attendance from an assessment, and participation points.
// Real routes (under /attendance-ops): POST /warnings/run/:courseId, GET /warnings/:courseId, GET /sessions/:courseId, POST /sessions,
// POST /assessment-sync/:assessmentId, GET /participation/:courseId, GET /participation/:courseId/mine, POST /participation.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useAssessmentOptions } from "../ui61";
import { Section, Stat, Stats, useResult, whole } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { CoursePick } from "./RecordPanels";
import { T } from "./attRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const today = () => new Date().toISOString().slice(0, 10);

export function WarningsPanel() {
  const [courseId, setCourseId] = useState("");
  const hist = useGet<unknown>(courseId ? T.getWarnings(courseId) : null, [courseId]);
  const run = useResult<Rec>();
  const rows = rowsOf(hist.data, "items", "warnings");
  const r = rec(run.data);
  return (
    <div className="space-y-4">
      <Banner>
        Learners whose attendance falls below the “low” level get a kind message with what to do.
        The system sends them on its own; run it now to catch up. A learner is not warned again
        until the waiting time has passed.
      </Banner>
      <CoursePick
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          run.clear();
        }}
      />
      {courseId && (
        <>
          <Go
            busy={run.busy}
            onClick={async () => {
              await run.run(T.postWarningsRun(courseId), "POST");
              hist.reload();
            }}
          >
            Send warnings now
          </Go>
          {run.err && <State tone="danger">{run.err}</State>}
          {run.data && (
            <Tally
              items={[
                { k: "Warned", v: num(r.warned ?? r.sent), tone: "ok" },
                { k: "Skipped, warned recently", v: num(r.skipped ?? r.cooldown) },
                { k: "Checked", v: num(r.checked) },
              ]}
            />
          )}
          <Section title="Warnings sent">
            <Loaded q={hist}>
              {() => (
                <AutoTable
                  caption="Warning history"
                  rows={rows.map((w) => ({
                    When: stamp(str(w.createdAt ?? w.sentAt)),
                    Learner: str(w.studentName ?? w.studentNumber),
                    Level: str(w.band ?? w.level),
                    Attendance: w.rate !== undefined ? `${Math.round(num(w.rate))}%` : "",
                  }))}
                  empty="No warnings have been sent for this course."
                />
              )}
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

const KINDS = [
  { id: "lecture", label: "Lecture" },
  { id: "practical", label: "Practical" },
  { id: "assessment", label: "Assessment" },
  { id: "workplace", label: "Workplace" },
  { id: "field_trip", label: "Field trip" },
];

export function SessionsPanel() {
  const [courseId, setCourseId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(courseId ? T.getSessions(courseId) : null, [courseId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const assessments = useAssessmentOptions();
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState("lecture");
  const [aid, setAid] = useState("");
  const [title, setTitle] = useState("");
  const sync = useResult<Rec>();
  const [syncId, setSyncId] = useState("");
  const d = rec(q.data);
  const tags = asArr<Rec>(d.tags);
  const breakdown = Object.entries(rec(d.breakdown)).concat(
    asArr<Rec>(d.breakdown).map(
      (b) => [str(b.kind), num(b.count ?? b.sessions)] as [string, number],
    ),
  );
  const problem = !courseId
    ? "Choose the course."
    : !date
      ? "Give the date."
      : kind === "assessment" && !aid
        ? "Choose the assessment this session is for."
        : title.length > 120
          ? "The title is at most 120 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Say what kind of session each day was. A practical, an assessment and a lecture can be told
        apart in reports, and an assessment day can mark everyone who sat it as present.
      </Banner>
      <CoursePick value={courseId} onChange={setCourseId} />
      <FormCard
        title="Label a session"
        submit="Save the label"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            T.postSessions,
            "POST",
            {
              courseId,
              sessionDate: date,
              kind,
              assessmentId: kind === "assessment" ? aid : null,
              title: title.trim() || null,
            },
            "Saved.",
          );
          if (ok) setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <label className="block text-sm font-medium">
          Date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
        <Select label="Kind of session" value={kind} onChange={setKind} options={KINDS} />
        {kind === "assessment" && (
          <Choose1
            label="Which assessment?"
            value={aid}
            onChange={setAid}
            options={assessments.options}
            none="Choose…"
            wide
          />
        )}
        <Field label="Title (optional)" value={title} onChange={setTitle} max={120} />
      </FormCard>
      {courseId && (
        <Section title="Labelled sessions">
          <Loaded q={q}>
            {() => (
              <div className="space-y-3">
                {breakdown.length > 0 && (
                  <Stats>
                    {breakdown.slice(0, 5).map(([k, v]) => (
                      <Stat
                        key={k}
                        label={KINDS.find((x) => x.id === k)?.label ?? k}
                        value={String(v)}
                      />
                    ))}
                  </Stats>
                )}
                <AutoTable
                  caption="Sessions"
                  rows={tags.map((t) => ({
                    Date: str(t.sessionDate).slice(0, 10),
                    Kind: KINDS.find((x) => x.id === str(t.kind))?.label ?? str(t.kind),
                    Title: str(t.title),
                  }))}
                  empty="No sessions are labelled yet."
                />
              </div>
            )}
          </Loaded>
        </Section>
      )}
      <Panel
        title="Mark attendance from an assessment"
        note="Everyone who handed in or sat the assessment is marked present for its day. Nobody is marked absent by this."
      >
        <Choose1
          label="Assessment"
          value={syncId}
          onChange={(v) => {
            setSyncId(v);
            sync.clear();
          }}
          options={assessments.options}
          none="Choose…"
          wide
        />
        <Go
          busy={sync.busy}
          disabled={!syncId}
          onClick={() => void sync.run(T.postAssessmentSync(syncId), "POST")}
        >
          Mark them present
        </Go>
        {!syncId && <p className="text-xs text-ink/60">Choose an assessment first.</p>}
        {sync.err && <State tone="danger">{sync.err}</State>}
        {sync.data && (
          <State tone="ok">
            Done. {num(rec(sync.data).marked ?? rec(sync.data).created)} record(s) were added.
          </State>
        )}
      </Panel>
    </div>
  );
}

const PKINDS = [
  { id: "question", label: "Asked a question" },
  { id: "discussion", label: "Took part in a discussion" },
  { id: "hand_raise", label: "Answered when asked" },
  { id: "group_work", label: "Contributed to group work" },
  { id: "lab_work", label: "Practical or lab work" },
  { id: "presentation", label: "Gave a presentation" },
];

export function ParticipationPanel() {
  const [courseId, setCourseId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(courseId ? T.getParticipation(courseId) : null, [courseId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [kind, setKind] = useState("question");
  const [points, setPoints] = useState("1");
  const [note, setNote] = useState("");
  const pt = whole(points);
  const rows = rowsOf(q.data, "items", "students", "summary");
  const problem = !courseId
    ? "Choose the course."
    : !student
      ? "Find the learner."
      : pt === null || pt < 1 || pt > 5
        ? "Points are whole numbers from 1 to 5."
        : note.length > 300
          ? "Keep the note under 300 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Record good participation as it happens: one to five points for each contribution. Learners
        see their own total, and can see nobody else’s.
      </Banner>
      <CoursePick value={courseId} onChange={setCourseId} />
      {courseId && (
        <FormCard
          title="Record participation"
          submit="Record it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              T.postParticipation,
              "POST",
              { studentId: student?.id, courseId, kind, points: pt, note: note.trim() || null },
              "Recorded.",
            );
            if (ok) {
              setNote("");
              setPoints("1");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
          <StudentFinder value={student} onChange={setStudent} />
          <Select label="What did they do?" value={kind} onChange={setKind} options={PKINDS} />
          <Select
            label="Points"
            value={points}
            onChange={setPoints}
            options={["1", "2", "3", "4", "5"].map((p) => ({
              id: p,
              label: `${p} point${p === "1" ? "" : "s"}`,
            }))}
          />
          <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
        </FormCard>
      )}
      {courseId && (
        <Section title="Participation in this course">
          <Loaded q={q}>
            {() => (
              <AutoTable
                caption="Participation"
                rows={rows.map((r) => ({
                  Learner: str(r.studentName ?? r.studentNumber ?? r.studentId).slice(0, 30),
                  Contributions: num(r.events),
                  Points: num(r.points),
                }))}
                empty="No participation recorded yet."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function MyParticipationPanel() {
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? T.getParticipationMine(courseId) : null, [courseId]);
  const m = rec(q.data);
  const kinds = Object.entries(rec(m.kinds));
  return (
    <div className="space-y-4">
      <Banner>
        The points your trainers recorded for taking part in class. Only you can see them.
      </Banner>
      <CoursePick value={courseId} onChange={setCourseId} />
      {courseId && (
        <Loaded q={q}>
          {() =>
            num(m.events) === 0 && num(m.points) === 0 ? (
              <Empty>No participation has been recorded for you in this course yet.</Empty>
            ) : (
              <div className="space-y-3">
                <Stats>
                  <Stat label="Contributions" value={num(m.events)} />
                  <Stat label="Points" value={num(m.points)} tone="ok" />
                </Stats>
                {kinds.length > 0 && (
                  <AutoTable
                    caption="By kind"
                    rows={kinds.map(([k, v]) => ({
                      Kind: PKINDS.find((p) => p.id === k)?.label ?? k,
                      Times: String(v),
                    }))}
                  />
                )}
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
