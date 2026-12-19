// A63 ACC — adjustments for learners: exam arrangements, other ways to be assessed, and who has looked at a learner's private details.
// Real routes (under /registry-acc42): POST /exams/:id/arrangements/:studentUserId, POST /arrangements/:id/decide, GET /exams/:id/my-arrangements, GET /exams/:id/arrangement-roster,
// POST /assessments/:id/alternative-format, POST /alternative-format/:id/decide, GET /assessments/:id/alternative-format, GET /alternative-format/pending,
// GET /accommodations/who-saw-mine, GET /accommodations/access-log, GET /accommodations/access-summary.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AssessmentScope, AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { A } from "./accRoutes";

const PAPER = [
  { id: "", label: "Normal paper" },
  { id: "large-print", label: "Large print" },
  { id: "braille", label: "Braille" },
  { id: "coloured", label: "Coloured paper" },
  { id: "digital", label: "On screen" },
];
const FORMATS = [
  { id: "oral", label: "Spoken (oral) answers" },
  { id: "recorded", label: "Recorded answers" },
  { id: "written", label: "Written answers" },
  { id: "practical", label: "Show it in practice" },
  { id: "portfolio", label: "Portfolio of work" },
  { id: "extended_deadline", label: "Longer to finish" },
  { id: "split_sittings", label: "Split over several sittings" },
];
const BARRIERS = [
  { id: "visual", label: "Seeing" },
  { id: "hearing", label: "Hearing" },
  { id: "motor", label: "Using hands or moving" },
  { id: "cognitive", label: "Reading, memory or focus" },
  { id: "speech", label: "Speaking" },
  { id: "medical", label: "A medical condition" },
  { id: "other", label: "Something else" },
];
const DECISIONS = [
  { id: "approved", label: "Approve" },
  { id: "applied", label: "Mark as in place" },
  { id: "declined", label: "Decline" },
];

/* ---------- staff: arrangements for one exam ---------- */

function RequestArrangement({ examId, onDone }: { examId: string; onDone: (made: Rec) => void }) {
  const dir = useDirectory();
  const [student, setStudent] = useState("");
  const [rest, setRest] = useState("0");
  const [reader, setReader] = useState(false);
  const [scribe, setScribe] = useState(false);
  const [room, setRoom] = useState(false);
  const [tech, setTech] = useState<string[]>([]);
  const [paper, setPaper] = useState("");
  const act = useResult<unknown>();
  const r = whole(rest);
  const problem = !student
    ? "Choose the learner."
    : r === null || r < 0 || r > 120
      ? "Rest breaks are 0 to 120 minutes."
      : !reader && !scribe && !room && !tech.length && !paper && !r
        ? "Choose at least one arrangement."
        : "";
  return (
    <FormCard
      title="Ask for an arrangement for a learner"
      note="The registry or counselling office decides. Reasons stay private to them."
      submit="Send the request"
      busy={act.busy}
      msg={act.data ? "Request sent." : ""}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = { restBreakMinutes: r ?? 0, reader, scribe, separateRoom: room };
        if (tech.length) body.assistiveTech = tech;
        if (paper) body.paperFormat = paper;
        const made = await act.run(A.arrange(examId, student), "POST", body);
        if (made) {
          onDone(rec(made));
          setStudent("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
      <PersonPicker
        labelText="Learner"
        value={student}
        onChange={setStudent}
        people={dir.people}
        ok={dir.ok}
        roles={["STUDENT"]}
      />
      <NumBox
        label="Rest breaks"
        value={rest}
        onChange={setRest}
        min={0}
        max={120}
        suffix="minutes"
        hint="Time added for breaks."
      />
      <Check label="A reader reads the questions aloud" checked={reader} onChange={setReader} />
      <Check label="A scribe writes the answers" checked={scribe} onChange={setScribe} />
      <Check label="A separate, quiet room" checked={room} onChange={setRoom} />
      <Select label="Paper" value={paper} onChange={setPaper} options={PAPER} />
      <LineList
        label="Assistive technology"
        items={tech}
        onChange={setTech}
        max={10}
        placeholder="Screen reader, magnifier, speech-to-text…"
        addLabel="Add a tool"
      />
    </FormCard>
  );
}

function Decider({ id, onDone }: { id: string; onDone: () => void }) {
  const act = useAction(onDone);
  const [pick, setPick] = useState("approved");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Select label="Decision" value={pick} onChange={setPick} options={DECISIONS} />
      <Go
        busy={act.busy}
        onClick={() =>
          void act.run(A.decideArrangement(id), "POST", { status: pick }, "Decision recorded.")
        }
      >
        Record
      </Go>
      {act.err && (
        <span role="alert" className="text-sm text-red-700">
          {act.err}
        </span>
      )}
      {act.msg && (
        <span role="status" className="text-sm text-green-800">
          {act.msg}
        </span>
      )}
    </div>
  );
}

export function ArrangementsPanel() {
  const [exam, setExam] = useState("");
  const [n, setN] = useState(0);
  const [made, setMade] = useState<Rec | null>(null);
  return (
    <div className="space-y-4">
      <Banner>
        Extra time is only part of it. Here you arrange rest breaks, readers, scribes, a quiet room,
        special paper and assistive tools for one sitting.
      </Banner>
      <AssessmentScope value={exam} onChange={setExam}>
        {(id) => (
          <RosterAndRequest
            id={id}
            n={n}
            made={made}
            setMade={setMade}
            bump={() => setN((x) => x + 1)}
          />
        )}
      </AssessmentScope>
    </div>
  );
}

function RosterAndRequest({
  id,
  n,
  made,
  setMade,
  bump,
}: {
  id: string;
  n: number;
  made: Rec | null;
  setMade: (r: Rec | null) => void;
  bump: () => void;
}) {
  const q = useGet<unknown>(A.roster(id), [n]);
  const rows = asArr<Rec>(rec(q.data).roster ?? rec(q.data).arrangements ?? q.data);
  return (
    <div className="space-y-4">
      <Section
        title="Arrangements in place for this sitting"
        note="Approved and in-place arrangements only. Invigilators use this as their checklist."
      >
        <Loaded q={q}>
          {(d) => (
            <div className="space-y-2">
              <ItemList
                rows={rows}
                empty="No arrangements have been approved for this sitting."
                title={(r) => str(r.studentName ?? r.name ?? r.student) || "A learner"}
                status={(r) => str(r.status)}
                meta={(r) => [
                  {
                    k: "Rest breaks",
                    v: r.restBreakMinutes ? `${num(r.restBreakMinutes)} min` : "",
                  },
                  { k: "Reader", v: r.reader ? "Yes" : "" },
                  { k: "Scribe", v: r.scribe ? "Yes" : "" },
                  { k: "Quiet room", v: r.separateRoom ? "Yes" : "" },
                  { k: "Paper", v: words(str(r.paperFormat)) },
                  { k: "Tools", v: asArr<string>(r.assistiveTech).join(", ") },
                  { k: "Finishes", v: str(r.adjustedEnd) ? when(str(r.adjustedEnd)) : "" },
                ]}
              />
              <FactList data={rec(d)} skip={["roster", "arrangements"]} />
            </div>
          )}
        </Loaded>
      </Section>
      {made && (
        <Section
          title="Your request was sent"
          tone="ok"
          note="If you are in the registry or counselling office you can decide it now."
        >
          <FactList data={made} />
          {str(made.id) && (
            <Decider
              id={str(made.id)}
              onDone={() => {
                setMade(null);
                bump();
              }}
            />
          )}
        </Section>
      )}
      <RequestArrangement
        examId={id}
        onDone={(m) => {
          setMade(m);
          bump();
        }}
      />
    </div>
  );
}

/* ---------- learner: my arrangements ---------- */

export function MyArrangementsPanel() {
  const [exam, setExam] = useState("");
  return (
    <AssessmentScope
      value={exam}
      onChange={setExam}
      note="The adjustments agreed for you in this sitting."
    >
      {(id) => <Mine id={id} />}
    </AssessmentScope>
  );
}

function Mine({ id }: { id: string }) {
  const q = useGet<unknown>(A.myArrangements(id));
  return (
    <Section title="What has been arranged for me">
      <Loaded q={q}>
        {(d) => {
          const o = rec(d);
          const arr = rec(o.arrangement ?? o.arrangements);
          return (
            <div className="space-y-3">
              <Stats>
                <Stat label="Exam" value={str(o.title ?? o.assessment) || "—"} />
                <Stat
                  label="Normal length"
                  value={o.durationMinutes ? `${num(o.durationMinutes)} min` : "—"}
                />
                <Stat
                  label="My length"
                  value={
                    o.adjustedMinutes
                      ? `${num(o.adjustedMinutes)} min`
                      : o.totalMinutes
                        ? `${num(o.totalMinutes)} min`
                        : "—"
                  }
                />
              </Stats>
              {Object.keys(arr).length === 0 && !o.timing ? (
                <p className="text-sm text-ink/60">Nothing has been arranged for this sitting.</p>
              ) : null}
              <ResultView data={d} />
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}

/* ---------- other ways to be assessed ---------- */

export function FormatQueue() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(A.altFormatPending, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).requests ?? rec(q.data).pending ?? q.data);
  return (
    <Section
      title="Waiting for a decision"
      note="A learner or teacher has asked for a different way to show what they know. Declining needs a written reason."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing is waiting."
            title={(r) =>
              `${words(str(r.format))} for ${str(r.assessmentTitle ?? r.assessment) || "an assessment"}`
            }
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Learner", v: str(r.studentName ?? r.student) },
              { k: "Barrier", v: words(str(r.barrier)) },
              { k: "Asked", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
            ]}
            body={(r) => (r.reason ? <p className="whitespace-pre-line">{str(r.reason)}</p> : null)}
            actions={(r) => (
              <div className="flex flex-wrap items-start gap-2">
                <Go
                  onClick={() =>
                    void act.run(
                      A.decideFormat(str(r.id)),
                      "POST",
                      { status: "approved" },
                      "Approved.",
                    )
                  }
                >
                  Approve
                </Go>
                <NoteBox
                  labelText="Why it is declined"
                  submit="Decline"
                  min={10}
                  danger
                  onSubmit={async (note) => {
                    await act.run(
                      A.decideFormat(str(r.id)),
                      "POST",
                      { status: "declined", note },
                      "Declined.",
                    );
                  }}
                />
              </div>
            )}
          />
        )}
      </Loaded>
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
    </Section>
  );
}

function AskFormat({
  assessmentId,
  mine,
  onDone,
}: {
  assessmentId: string;
  mine: boolean;
  onDone: () => void;
}) {
  const dir = useDirectory();
  const [format, setFormat] = useState("oral");
  const [barrier, setBarrier] = useState("visual");
  const [reason, setReason] = useState("");
  const [student, setStudent] = useState("");
  const act = useAction(onDone);
  const problem =
    reason.trim().length < 10
      ? "Explain in at least 10 letters."
      : !mine && !student
        ? "Choose the learner."
        : "";
  return (
    <FormCard
      title={mine ? "Ask to be assessed another way" : "Ask for another way on a learner's behalf"}
      note="Say what makes the usual format hard. Only the registry and counselling office read this."
      submit="Send the request"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = { format, barrier, reason: reason.trim() };
        if (!mine) body.studentUserId = student;
        if (
          await act.run(
            A.askFormat(assessmentId),
            "POST",
            body,
            "Request sent. You will be told the decision.",
          )
        )
          setReason("");
      }}
    >
      {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
      {!mine && (
        <PersonPicker
          labelText="Learner"
          value={student}
          onChange={setStudent}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
      )}
      <Select
        label="What would work better"
        value={format}
        onChange={setFormat}
        options={FORMATS}
      />
      <Select
        label="What makes the usual way hard"
        value={barrier}
        onChange={setBarrier}
        options={BARRIERS}
      />
      <Field
        label="In your own words"
        value={reason}
        onChange={setReason}
        area
        rows={4}
        max={1000}
        required
      />
    </FormCard>
  );
}

export function FormatsPanel({ mine = false }: { mine?: boolean }) {
  const [a, setA] = useState("");
  const [n, setN] = useState(0);
  return (
    <div className="space-y-4">
      {!mine && <FormatQueue />}
      <AssessmentScope value={a} onChange={setA}>
        {(id) => (
          <div className="space-y-4">
            <FormatsFor id={id} n={n} />
            <AskFormat assessmentId={id} mine={mine} onDone={() => setN((x) => x + 1)} />
          </div>
        )}
      </AssessmentScope>
    </div>
  );
}

function FormatsFor({ id, n }: { id: string; n: number }) {
  const q = useGet<unknown>(A.formatFor(id), [n, id]);
  const rows = asArr<Rec>(rec(q.data).alternatives ?? rec(q.data).formats ?? q.data);
  return (
    <Section title="Other ways already agreed or asked for on this assessment">
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="None yet."
            title={(r) => words(str(r.format))}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Barrier", v: words(str(r.barrier)) },
              { k: "Decided", v: str(r.decidedAt) ? when(str(r.decidedAt)) : "" },
              { k: "Note", v: str(r.decisionNote ?? r.note) },
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}

/* ---------- who has looked at private details ---------- */

export function WhoSawPanel() {
  const q = useGet<unknown>(A.whoSaw);
  const rows = asArr<Rec>(rec(q.data).views ?? rec(q.data).access ?? q.data);
  return (
    <Section
      title="Who has looked at my adjustments"
      note="Staff who open your accommodation details are recorded here, with the reason they gave."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nobody has opened your details."
            title={(r) => words(str(r.role)) || "Staff member"}
            meta={(r) => [
              { k: "When", v: when(str(r.at)) },
              { k: "Why", v: str(r.purpose) },
              { k: "What", v: asArr<string>(r.fields).map(words).join(", ") },
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}

export function AccessAuditPanel() {
  const dir = useDirectory();
  const [subject, setSubject] = useState("");
  const [days, setDays] = useState("30");
  const log = useGet<unknown>(`${A.accessLog}${subject ? `?subject=${subject}` : ""}`);
  const sum = useGet<unknown>(`${A.accessSummary}?days=${whole(days) ?? 30}`);
  const rows = asArr<Rec>(rec(log.data).log ?? rec(log.data).access ?? log.data);
  const byWho = asArr<Rec>(rec(sum.data).byRole ?? rec(sum.data).byActor ?? rec(sum.data).rows);
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Private information">
        This log is for the principal, the auditor and administrators. It shows who opened learners'
        adjustment details.
      </Banner>
      <Section title="Summary">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        <Loaded q={sum}>
          {(d) => (
            <div className="space-y-2">
              <FactList data={rec(d)} skip={["byRole", "byActor", "rows"]} />
              {byWho.length > 0 && (
                <AutoTable rows={byWho} caption="Views by person or role" max={12} />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Every view">
        <PersonPicker
          labelText="Only views of this learner (optional)"
          value={subject}
          onChange={setSubject}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <Loaded q={log}>
          {() =>
            rows.length ? (
              <AutoTable rows={rows} caption="Access log" max={20} />
            ) : (
              <p className="text-sm text-ink/60">No views recorded.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
