// A61 EXM — the people in the exam room: who invigilates, who has had their identity checked, blind marking codes, and temporary access for guests and previewers.
// Real routes (under /registry-exams): POST|GET /assessments/:id/invigilators, POST /assessments/:id/invigilators/:userId/release, GET /invigilation/mine,
// POST|GET /assessments/:id/identity, POST /assessments/:id/blind/assign|reveal, POST|GET /temporary-access, POST /temporary-access/:id/revoke.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, DateTimeField, num, rec, str } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, Tally, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { Choose1, iso, rowsIn, tx, useCourseList } from "../ui61";

import { EX } from "./ExPapers";

const ROLES = [
  { id: "chief", label: "Chief invigilator" },
  { id: "invigilator", label: "Invigilator" },
  { id: "reader", label: "Reader" },
  { id: "scribe", label: "Scribe" },
];
const STAFF_ROLES = [
  "TRAINER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "SAFETY_OFFICER",
];

function Invigilators({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/assessments/${id}/invigilators`, [id]);
  const mine = useGet<unknown>(`${EX}/invigilation/mine`);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [role, setRole] = useState("invigilator");
  const [venue, setVenue] = useState("");
  const act = useAction(() => {
    q.reload();
    mine.reload();
  });
  const d = rec(q.data);
  const rows = rowsIn(q.data, "invigilators", "assigned", "items");
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A colleague";
  return (
    <div className="space-y-4">
      <Panel
        title="Invigilation cover"
        note="An exam needs a chief invigilator and enough invigilators for the number of candidates."
      >
        <Loaded q={q}>
          {() => (
            <>
              <Tally
                items={[
                  { k: "Candidates", v: String(num(d.candidates ?? d.registered)) },
                  { k: "Invigilators", v: String(rows.length) },
                  { k: "Needed", v: String(num(d.required ?? d.needed) || "—") },
                  {
                    k: "Cover",
                    v:
                      str(d.covered) === "true" || d.covered === true || d.ok === true
                        ? "Enough"
                        : "Not enough",
                    tone: d.covered === true || d.ok === true ? "ok" : "warn",
                  },
                ]}
              />
              <ItemList
                rows={rows}
                empty="Nobody is assigned yet."
                title={(r) => nameOf(str(r.userId))}
                status={() => ""}
                meta={(r) => [
                  { k: "Role", v: tx(r, "role") },
                  { k: "Venue", v: tx(r, "venue") },
                ]}
                actions={(r) => (
                  <TwoStep
                    danger
                    label="Release"
                    sure="Yes, release"
                    onYes={() =>
                      act.run(
                        `${EX}/assessments/${id}/invigilators/${str(r.userId)}/release`,
                        "POST",
                        undefined,
                        "Released.",
                      )
                    }
                  />
                )}
              />
            </>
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
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Assign an invigilator"
          submit="Assign"
          busy={act.busy}
          disabled={!who}
          onSubmit={async () => {
            if (
              await act.run(
                `${EX}/assessments/${id}/invigilators`,
                "POST",
                { userId: who, role, venue: venue.trim() || null },
                "Assigned.",
              )
            ) {
              setWho("");
              setVenue("");
            }
          }}
        >
          <PersonPicker
            labelText="Person"
            value={who}
            onChange={setWho}
            people={dir.people}
            ok={dir.ok}
            roles={STAFF_ROLES}
          />
          <Select label="Role in the room" value={role} onChange={setRole} options={ROLES} />
          <Field label="Venue (optional)" value={venue} onChange={setVenue} max={120} />
        </FormCard>
        <Panel title="My invigilation duties">
          <Loaded q={mine}>
            {() => (
              <ItemList
                rows={rowsIn(mine.data, "duties", "items", "assignments")}
                empty="You have no invigilation duties."
                title={(r) => tx(r, "assessmentTitle", "title")}
                status={() => ""}
                meta={(r) => [
                  { k: "Role", v: tx(r, "role") },
                  { k: "When", v: stampOf(r.startsAt ?? r.scheduledAt) },
                  { k: "Venue", v: tx(r, "venue") },
                ]}
              />
            )}
          </Loaded>
        </Panel>
      </div>
    </div>
  );
}

const METHODS = [
  { id: "id_card", label: "National ID card" },
  { id: "passport", label: "Passport" },
  { id: "student_card", label: "Student card" },
  { id: "biometric", label: "Biometric" },
  { id: "invigilator_known", label: "Known to the invigilator" },
];
const RESULTS = [
  { id: "verified", label: "Identity confirmed" },
  { id: "mismatch", label: "Does not match" },
  { id: "unable", label: "Could not be checked" },
];
function Identity({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/assessments/${id}/identity`, [id]);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [method, setMethod] = useState("student_card");
  const [result, setResult] = useState("verified");
  const [note, setNote] = useState("");
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "roll", "candidates", "items");
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A candidate";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Identity roll"
        note="Every candidate's identity should be checked before they start."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No identity checks yet."
              title={(r) => nameOf(str(r.studentId)) || tx(r, "name")}
              status={(r) => tx(r, "result", "status")}
              meta={(r) => [
                { k: "Method", v: tx(r, "method") },
                { k: "Checked", v: stampOf(r.createdAt) },
                { k: "Note", v: tx(r, "note") },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <FormCard
        title="Record an identity check"
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!who || (result !== "verified" && note.trim().length < 5)}
        onSubmit={async () => {
          if (
            await act.run(
              `${EX}/assessments/${id}/identity`,
              "POST",
              { studentId: who, method, result, note: note.trim() || null },
              "Check recorded.",
            )
          ) {
            setWho("");
            setNote("");
          }
        }}
      >
        <PersonPicker
          labelText="Candidate"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <Select label="How it was checked" value={method} onChange={setMethod} options={METHODS} />
        <Select label="Result" value={result} onChange={setResult} options={RESULTS} />
        <Field
          label="Note"
          value={note}
          onChange={setNote}
          max={500}
          hint={result !== "verified" ? "Say what you saw (at least 5 characters)." : undefined}
        />
      </FormCard>
    </div>
  );
}

function Blind({ id }: { id: string }) {
  const assign = useAction();
  const reveal = useAction();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Blind marking"
        note="Scripts are marked under anonymous codes so a marker cannot be swayed by who wrote them."
      >
        <Aside>
          Give out codes before marking starts. Reveal them only after every script has been marked;
          revealing is recorded and cannot be taken back.
        </Aside>
        <Go
          busy={assign.busy}
          onClick={() =>
            assign.run(`${EX}/assessments/${id}/blind/assign`, "POST", undefined, "Codes assigned.")
          }
        >
          Give every script a code
        </Go>
        {assign.msg && (
          <p role="status" className="text-sm text-green-800">
            {assign.msg}
          </p>
        )}
        {assign.err && (
          <p role="alert" className="text-sm text-red-700">
            {assign.err}
          </p>
        )}
      </Panel>
      <Panel title="After marking">
        <p className="text-sm text-ink/70">
          Revealing connects each code back to its candidate so marks can be recorded against names.
        </p>
        <TwoStep
          danger
          label="Reveal the candidates"
          sure="Yes, reveal them"
          onYes={() =>
            reveal.run(
              `${EX}/assessments/${id}/blind/reveal`,
              "POST",
              undefined,
              "Candidates revealed.",
            )
          }
        />
        {reveal.msg && <Banner tone="ok">{reveal.msg}</Banner>}
        {reveal.err && (
          <p role="alert" className="text-sm text-red-700">
            {reveal.err}
          </p>
        )}
      </Panel>
    </div>
  );
}

function TempAccess() {
  const courses = useCourseList();
  const dir = useDirectory();
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(
    `${EX}/temporary-access?active=1${course ? `&courseId=${course}` : ""}`,
    [course],
  );
  const [who, setWho] = useState("");
  const [kind, setKind] = useState("guest");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const act = useAction(q.reload);
  const bad = from && to && new Date(to) <= new Date(from);
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A person";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Temporary access in force">
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="All courses"
          wide
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rowsIn(q.data, "grants", "items", "access")}
              empty="No temporary access is active."
              title={(r) => nameOf(str(r.userId))}
              status={(r) => tx(r, "kind")}
              meta={(r) => [
                { k: "From", v: stampOf(r.startsAt) },
                { k: "Until", v: stampOf(r.endsAt) },
              ]}
              actions={(r) => (
                <TwoStep
                  danger
                  label="Withdraw"
                  sure="Yes, withdraw"
                  onYes={() =>
                    act.run(
                      `${EX}/temporary-access/${idOf(r)}/revoke`,
                      "POST",
                      undefined,
                      "Access withdrawn.",
                    )
                  }
                />
              )}
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Panel>
      <FormCard
        title="Give temporary access"
        note="Lets a guest observe a course, or a colleague preview it, for a fixed time only."
        submit="Grant access"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!who || !course || !from || !to || !!bad}
        onSubmit={() =>
          act.run(
            `${EX}/temporary-access`,
            "POST",
            { userId: who, courseId: course, kind, startsAt: iso(from), endsAt: iso(to) },
            "Access granted.",
          )
        }
      >
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          wide
        />
        <PersonPicker
          labelText="Person"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="Kind of access"
          value={kind}
          onChange={setKind}
          options={[
            { id: "guest", label: "Guest — may observe" },
            { id: "preview", label: "Preview — may see the course as a learner would" },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateTimeField label="From" value={from} onChange={setFrom} />
          <DateTimeField label="Until" value={to} onChange={setTo} />
        </div>
        {bad && <p className="text-xs text-red-700">The end must be after the start.</p>}
      </FormCard>
    </div>
  );
}

export default function ExPeople({ assessmentId }: { assessmentId: string }) {
  const [part, setPart] = useState("invigilators");
  return (
    <div className="space-y-5">
      <Select
        label="Work on"
        value={part}
        onChange={setPart}
        options={[
          { id: "invigilators", label: "Invigilators" },
          { id: "identity", label: "Identity checks" },
          { id: "blind", label: "Blind marking" },
          { id: "temp", label: "Temporary access" },
        ]}
      />
      {part === "invigilators" && <Invigilators id={assessmentId} />}
      {part === "identity" && <Identity id={assessmentId} />}
      {part === "blind" && <Blind id={assessmentId} />}
      {part === "temp" && <TempAccess />}
    </div>
  );
}
