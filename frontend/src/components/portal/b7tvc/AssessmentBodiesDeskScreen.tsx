// Assessment bodies desk (TVC-017). Routes called: GET /registry-b7-tvc/assessment-bodies, /assessment-bodies/students, /assessment-bodies/people, /assessment-bodies/export; POST /assessment-bodies/candidates, /assessment-bodies/candidates/:id/status, /assessment-bodies/assessors, /assessment-bodies/assessors/:id/suspend, /assessment-bodies/assignments, /assessment-bodies/assignments/:id/held
import { useState } from "react";
import { Tabs, TabPanel, Loaded, useGet, day } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, TagInput } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";
import AssessorWatchPanel from "./AssessorWatchPanel";

const BASE = "/registry-b7-tvc";
type Cand = {
  id: string;
  bodyCode: string;
  regNo: string;
  name: string;
  studentNumber: string;
  qualification: string;
  level: number;
  registeredOn: string;
  status: string;
  assigned: number;
};
type Assr = {
  id: string;
  name: string;
  bodyCode: string;
  licenceNo: string;
  expiresAt: string;
  expiry: string;
  units: string[];
  status: string;
  upcoming: number;
};
type Asg = {
  id: string;
  candidate: string;
  candidateName: string;
  assessor: string;
  sessionDate: string;
  venue: string;
  unitCode: string;
  status: string;
};
type Board = {
  bodies: { id: string; label: string }[];
  statuses: string[];
  maxPerDay: number;
  canWork: boolean;
  candidates: Cand[];
  assessors: Assr[];
  assignments: Asg[];
  tally: { registered: number; expired: number; expiring: number };
};
const CAND_STATUS: Record<string, string> = {
  registered: "Registered",
  assessed: "Assessed",
  withdrawn: "Withdrawn",
  certified: "Certified",
};

export default function AssessmentBodiesDeskScreen() {
  const [body, setBody] = useState("");
  const [tab, setTab] = useState("candidates");
  const q = useGet<Board>(`${BASE}/assessment-bodies${body ? `?body=${body}` : ""}`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assessment bodies desk"
        intro="Register learners with external assessment bodies, keep assessor licences current, and plan sessions so the assessor is never the candidate's own trainer."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Candidates registered" value={d.tally.registered} />
              <Figure
                label="Assessor licences expired"
                value={d.tally.expired}
                tone={d.tally.expired ? "danger" : undefined}
              />
              <Figure
                label="Licences expiring in 60 days"
                value={d.tally.expiring}
                tone={d.tally.expiring ? "warn" : undefined}
              />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                label="Assessment body"
                blank="All bodies"
                value={body}
                onChange={setBody}
                options={d.bodies}
              />
              <Export body={body} />
            </div>
            <Tabs
              label="Assessment bodies"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "candidates", label: "Candidates" },
                { id: "assessors", label: "Assessors" },
                { id: "sessions", label: "Sessions" },
                { id: "watch", label: "Licence watch" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "candidates" ? (
                <Candidates d={d} reload={q.reload} />
              ) : tab === "assessors" ? (
                <Assessors d={d} reload={q.reload} />
              ) : tab === "sessions" ? (
                <Sessions d={d} reload={q.reload} />
              ) : (
                <AssessorWatchPanel />
              )}
            </TabPanel>
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Export({ body }: { body: string }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <ActionButton
        kind="plain"
        busy={busy}
        disabled={!body}
        why="Choose one assessment body first; each body has its own list."
        onClick={() => {
          setBusy(true);
          setErr("");
          apiFetch<{ csv: string; filename: string; problems: string[]; rows: number }>(
            `${BASE}/assessment-bodies/export?body=${body}`,
          )
            .then((r) => {
              const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = r.filename;
              a.click();
              URL.revokeObjectURL(url);
              if (r.problems.length)
                setErr(`Downloaded ${r.rows} rows. Fix before sending: ${r.problems.join("; ")}`);
            })
            .catch((e) => setErr((e as Error).message))
            .finally(() => setBusy(false));
        }}
      >
        Download registration list (CSV)
      </ActionButton>
      {err && (
        <p role="alert" className="text-xs text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

function Candidates({ d, reload }: { d: Board; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const act = useDo(reload);
  return (
    <div className="space-y-3">
      {act.view}
      {d.canWork && (
        <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
          {adding ? "Close" : "Register a candidate"}
        </ActionButton>
      )}
      {adding && (
        <CandForm
          d={d}
          done={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {d.candidates.length === 0 && <Empty>No candidates registered.</Empty>}
      {d.candidates.map((c) => (
        <Item
          key={c.id}
          title={`${c.name} (${c.studentNumber})`}
          sub={`${c.bodyCode} · ${c.regNo} · ${c.qualification} (level ${c.level}) · registered ${day(c.registeredOn)}`}
          badges={
            <Status
              s={
                c.status === "withdrawn"
                  ? "rejected"
                  : c.status === "registered"
                    ? "pending"
                    : "approved"
              }
              text={CAND_STATUS[c.status] ?? c.status}
            />
          }
          actions={
            d.canWork && c.status === "registered" ? (
              <ReasonAction
                label="Withdraw this candidate"
                min={0}
                busy={act.busy}
                placeholder="Reason (optional)"
                onGo={() =>
                  void act.run(
                    `${BASE}/assessment-bodies/candidates/${c.id}/status`,
                    "POST",
                    { status: "withdrawn" },
                    "Candidate withdrawn.",
                  )
                }
              />
            ) : undefined
          }
        >
          <p className="text-xs text-ink/70">{c.assigned} session(s) planned or held.</p>
        </Item>
      ))}
    </div>
  );
}

function CandForm({ d, done }: { d: Board; done: () => void }) {
  const stu = useGet<{ items: { id: string; label: string }[] }>(
    `${BASE}/assessment-bodies/students`,
  );
  const act = useDo(done);
  const [f, setF] = useState({
    student: "",
    body: d.bodies[0]?.id ?? "",
    reg: "",
    qual: "",
    level: "5",
    date: inputDate(0),
  });
  const why = firstProblem([
    [!f.student, "Choose the student."],
    [!f.body, "Choose the assessment body."],
    [f.reg.trim().length < 5, "Enter the registration number issued by the body."],
    [f.qual.trim().length < 5, "Enter the qualification name."],
    [Number(f.level) < 1 || Number(f.level) > 8, "Level must be between 1 and 8."],
  ]);
  return (
    <Card title="Register a candidate">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Loaded q={stu}>
          {(s) => (
            <SelectField
              label="Student"
              blank="Choose"
              value={f.student}
              onChange={(v) => setF({ ...f, student: v })}
              options={asList<{ id: string; label: string }>(s.items)}
            />
          )}
        </Loaded>
        <SelectField
          label="Assessment body"
          value={f.body}
          onChange={(v) => setF({ ...f, body: v })}
          options={d.bodies}
        />
        <Field
          label="Registration number"
          value={f.reg}
          max={60}
          onChange={(v) => setF({ ...f, reg: v })}
        />
        <Field
          label="Qualification"
          value={f.qual}
          max={160}
          onChange={(v) => setF({ ...f, qual: v })}
        />
        <NumberBox
          label="Level"
          value={f.level}
          min={1}
          max={8}
          onChange={(v) => setF({ ...f, level: v })}
        />
        <DateBox label="Registered on" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/assessment-bodies/candidates`,
              "POST",
              {
                studentId: f.student,
                bodyCode: f.body,
                regNo: f.reg.trim(),
                qualification: f.qual.trim(),
                level: Number(f.level),
                registeredOn: new Date(`${f.date}T12:00:00`).toISOString(),
              },
              "Candidate registered.",
            )
          }
        >
          Register
        </ActionButton>
      </div>
    </Card>
  );
}

function Assessors({ d, reload }: { d: Board; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const act = useDo(reload);
  return (
    <div className="space-y-3">
      {act.view}
      {d.canWork && (
        <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
          {adding ? "Close" : "Add an assessor licence"}
        </ActionButton>
      )}
      {adding && (
        <AssessorForm
          d={d}
          done={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {d.assessors.length === 0 && <Empty>No assessors recorded.</Empty>}
      {d.assessors.map((a) => (
        <Item
          key={a.id}
          title={a.name}
          sub={`${a.bodyCode} · licence ${a.licenceNo} · units ${a.units.join(", ") || "none"}`}
          badges={
            <>
              <Status s={a.status === "suspended" ? "rejected" : "approved"} text={a.status} />
              <Status
                s={
                  a.expiry === "ok" ? "approved" : a.expiry === "expiring" ? "due_soon" : "overdue"
                }
                text={`Licence ${a.expiry === "ok" ? "valid" : a.expiry} (${day(a.expiresAt)})`}
              />
            </>
          }
          actions={
            d.canWork ? (
              a.status === "suspended" ? (
                <ActionButton
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/assessment-bodies/assessors/${a.id}/suspend`,
                      "POST",
                      { reinstate: true },
                      "Assessor reinstated.",
                    )
                  }
                >
                  Reinstate
                </ActionButton>
              ) : (
                <ReasonAction
                  label="Suspend"
                  min={0}
                  busy={act.busy}
                  placeholder="Reason (optional)"
                  onGo={() =>
                    void act.run(
                      `${BASE}/assessment-bodies/assessors/${a.id}/suspend`,
                      "POST",
                      { reinstate: false },
                      "Assessor suspended. Planned sessions were cancelled.",
                    )
                  }
                />
              )
            ) : undefined
          }
        >
          <p className="text-xs text-ink/70">{a.upcoming} upcoming session(s).</p>
        </Item>
      ))}
    </div>
  );
}

function AssessorForm({ d, done }: { d: Board; done: () => void }) {
  const ppl = useGet<{ items: { id: string; label: string }[] }>(
    `${BASE}/assessment-bodies/people`,
  );
  const act = useDo(done);
  const [f, setF] = useState({
    user: "",
    body: d.bodies[0]?.id ?? "",
    lic: "",
    exp: inputDate(365),
  });
  const [units, setUnits] = useState<string[]>([]);
  const why = firstProblem([
    [!f.user, "Choose the staff member."],
    [f.lic.trim().length < 4, "Enter the licence number."],
    [new Date(f.exp) <= new Date(), "The licence must not already be expired."],
    [units.length === 0, "Add at least one unit code the assessor is licensed for."],
  ]);
  return (
    <Card title="Add an assessor licence">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Loaded q={ppl}>
          {(p) => (
            <SelectField
              label="Staff member"
              blank="Choose"
              value={f.user}
              onChange={(v) => setF({ ...f, user: v })}
              options={asList<{ id: string; label: string }>(p.items)}
            />
          )}
        </Loaded>
        <SelectField
          label="Assessment body"
          value={f.body}
          onChange={(v) => setF({ ...f, body: v })}
          options={d.bodies}
        />
        <Field
          label="Licence number"
          value={f.lic}
          max={60}
          onChange={(v) => setF({ ...f, lic: v })}
        />
        <DateBox label="Licence expires" value={f.exp} onChange={(v) => setF({ ...f, exp: v })} />
      </div>
      <div className="mt-3">
        <TagInput
          label="Unit codes licensed"
          tags={units}
          onChange={setUnits}
          hint="Type a code and press Enter."
        />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/assessment-bodies/assessors`,
              "POST",
              {
                userId: f.user,
                bodyCode: f.body,
                licenceNo: f.lic.trim(),
                expiresAt: new Date(`${f.exp}T12:00:00`).toISOString(),
                units,
              },
              "Assessor added.",
            )
          }
        >
          Save assessor
        </ActionButton>
      </div>
    </Card>
  );
}

function Sessions({ d, reload }: { d: Board; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const act = useDo(reload);
  return (
    <div className="space-y-3">
      {act.view}
      <Banner tone="neutral" title="Rules enforced when you plan a session">
        The assessor must be licensed for the unit and must not be the candidate's trainer, and no
        assessor takes more than {d.maxPerDay} candidates in a day.
      </Banner>
      {d.canWork && (
        <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
          {adding ? "Close" : "Plan a session"}
        </ActionButton>
      )}
      {adding && (
        <SessionForm
          d={d}
          done={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {d.assignments.length === 0 && <Empty>No sessions planned.</Empty>}
      {d.assignments.map((a) => {
        const past = new Date(a.sessionDate).getTime() < Date.now();
        return (
          <Item
            key={a.id}
            title={`${a.candidateName} — ${a.unitCode}`}
            sub={`${a.candidate} · ${day(a.sessionDate)} · ${a.venue} · assessor ${a.assessor}`}
            badges={<Status s={a.status === "cancelled" ? "rejected" : a.status} />}
            actions={
              d.canWork && a.status === "planned" && past ? (
                <>
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/assessment-bodies/assignments/${a.id}/held`,
                        "POST",
                        { held: true },
                        "Marked as held.",
                      )
                    }
                  >
                    It took place
                  </ActionButton>
                  <ActionButton
                    kind="warn"
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/assessment-bodies/assignments/${a.id}/held`,
                        "POST",
                        { held: false },
                        "Marked as not held.",
                      )
                    }
                  >
                    It did not take place
                  </ActionButton>
                </>
              ) : undefined
            }
          />
        );
      })}
    </div>
  );
}

function SessionForm({ d, done }: { d: Board; done: () => void }) {
  const act = useDo(done);
  const active = d.candidates.filter((c) => c.status === "registered");
  const [f, setF] = useState({ cand: "", assr: "", date: inputDate(14), venue: "", unit: "" });
  const assr = d.assessors.find((a) => a.id === f.assr);
  const why = firstProblem([
    [!f.cand, "Choose the candidate."],
    [!f.assr, "Choose the assessor."],
    [!!assr && assr.status === "suspended", "That assessor is suspended."],
    [
      !!assr && !!f.unit && !assr.units.includes(f.unit),
      "That assessor is not licensed for this unit.",
    ],
    [f.venue.trim().length < 3, "Enter the venue."],
    [!f.unit, "Choose the unit."],
  ]);
  return (
    <Card title="Plan a session">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Candidate"
          blank="Choose"
          value={f.cand}
          onChange={(v) => setF({ ...f, cand: v })}
          options={active.map((c) => ({ id: c.id, label: `${c.name} (${c.bodyCode})` }))}
        />
        <SelectField
          label="Assessor"
          blank="Choose"
          value={f.assr}
          onChange={(v) => setF({ ...f, assr: v, unit: "" })}
          options={d.assessors.map((a) => ({ id: a.id, label: `${a.name} (${a.bodyCode})` }))}
        />
        <SelectField
          label="Unit"
          blank="Choose"
          value={f.unit}
          onChange={(v) => setF({ ...f, unit: v })}
          options={(assr?.units ?? []).map((u) => ({ id: u, label: u }))}
        />
        <DateBox label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
        <Field label="Venue" value={f.venue} max={120} onChange={(v) => setF({ ...f, venue: v })} />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/assessment-bodies/assignments`,
              "POST",
              {
                candidateId: f.cand,
                assessorId: f.assr,
                sessionDate: new Date(`${f.date}T09:00:00`).toISOString(),
                venue: f.venue.trim(),
                unitCode: f.unit,
              },
              "Session planned.",
            )
          }
        >
          Plan session
        </ActionButton>
      </div>
    </Card>
  );
}
