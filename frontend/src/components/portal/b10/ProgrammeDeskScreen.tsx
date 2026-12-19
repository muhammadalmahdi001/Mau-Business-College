// B10 — Programme coordinator desk: attendance roll-up, at-risk referrals, attachment coordination, assessment completion, timetable clashes, coordinator assignments.
// Routes called: GET /registry-b10-scope/prog/mine, /prog/attendance, /prog/referrals, /prog/assessments, /prog/clashes, /prog/attachments, /assignments, /assignments/coordinators; POST /prog/attachments/:id/visit, /assignments, /assignments/:id/remove
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card, TwoStep } from "../ui56";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, statusTone, toDayIso } from "../b9/b9ui";
import { getRole } from "../../../lib/api";
import { Flags, Stats, Tbl, pctTone } from "./b10ui";

const BASE = "/registry-b10-scope";
type Prog = { id: string; name: string }[];
type Att = {
  programmes: { programme: string; records: number; presentPct: number }[];
  courses: { course: string; sessions: number; records: number; presentPct: number }[];
  belowThreshold: { student: string; pct: number; records: number }[];
};
type Ref = {
  open: number;
  urgent: number;
  programmes: { programme: string; open: number; closed: number }[];
  rows: {
    id: string;
    student: string;
    programme: string;
    category: string;
    reason: string;
    urgency: string;
    status: string;
    ageDays: number;
  }[];
};
type Place = {
  byStatus: Record<string, number>;
  needAttention: number;
  rows: {
    id: string;
    student: string;
    employer: string;
    supervisor: string;
    end: string;
    status: string;
    daysLeft: number;
    flags: string[];
    visits: { on: string; kind: string; outcome: string; note: string }[];
  }[];
};
type Compl = {
  overallPct: number;
  rows: {
    assessment: string;
    course: string;
    enrolled: number;
    submitted: number;
    graded: number;
    awaitingMarking: number;
    notSubmitted: number;
    completionPct: number;
  }[];
};
type Clashes = {
  checked: number;
  clashes: {
    kind: string;
    day: string;
    who: string;
    detail: string;
    a: { course: string; start: string; end: string };
    b: { course: string; start: string; end: string };
  }[];
};
type Asg = { id: string; coordinator: string; email: string; programme: string }[];

function VisitForm({ id, q, reload }: { id: string; q: string; reload: () => void }) {
  const [on, setOn] = useState("");
  const [kind, setKind] = useState("site_visit");
  const [outcome, setOutcome] = useState("satisfactory");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setOn("");
    setNote("");
    reload();
  });
  const bad = !on
    ? "Enter the visit date."
    : outcome !== "satisfactory" && note.trim().length < 10
      ? "Describe the concern (10+ characters)."
      : "";
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2">
      <DateBox label="Date of visit" value={on} onChange={setOn} />
      <SelectField
        label="How"
        value={kind}
        onChange={setKind}
        options={[
          { id: "site_visit", label: "Site visit" },
          { id: "phone_call", label: "Phone call" },
          { id: "online_meeting", label: "Online meeting" },
        ]}
      />
      <SelectField
        label="Outcome"
        value={outcome}
        onChange={setOutcome}
        options={[
          { id: "satisfactory", label: "Satisfactory" },
          { id: "concerns", label: "Concerns" },
          { id: "escalate", label: "Escalate to attachment office" },
        ]}
      />
      <TextArea label="Notes" value={note} onChange={setNote} rows={2} />
      <ActionButton
        onClick={() =>
          void act.run(
            `${BASE}/prog/attachments/${id}/visit${q}`,
            "POST",
            { visitedOn: toDayIso(on), kind, outcome, note },
            "Visit recorded.",
          )
        }
        disabled={!!bad}
        why={bad}
        busy={act.busy}
      >
        Record visit
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function Assignments() {
  const list = useGet<Asg>(`${BASE}/assignments`);
  const people = useGet<{ id: string; name: string; email: string }[]>(
    `${BASE}/assignments/coordinators`,
  );
  const progs = useGet<Prog>(`${BASE}/prog/mine`);
  const [who, setWho] = useState("");
  const [pr, setPr] = useState("");
  const act = useAction(() => list.reload());
  return (
    <div className="space-y-3">
      <Card title="Assign a programme to a coordinator">
        <div className="space-y-3">
          <Loaded q={people}>
            {(p) => (
              <SelectField
                label="Coordinator"
                value={who}
                onChange={setWho}
                blank="Choose…"
                options={p.map((x) => ({ id: x.id, label: `${x.name} (${x.email})` }))}
              />
            )}
          </Loaded>
          <Loaded q={progs}>
            {(p) => (
              <SelectField
                label="Programme"
                value={pr}
                onChange={setPr}
                blank="Choose…"
                options={p.map((x) => ({ id: x.id, label: x.name }))}
              />
            )}
          </Loaded>
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/assignments`,
                "POST",
                { userId: who, programmeId: pr },
                "Programme assigned.",
              )
            }
            disabled={!who || !pr}
            why="Choose a coordinator and a programme."
            busy={act.busy}
          >
            Assign
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={list}>
        {(a) => (
          <Tbl
            caption="Coordinator assignments"
            empty="No assignments yet."
            rows={a}
            cols={[
              {
                head: "Coordinator",
                cell: (r) => (
                  <span>
                    {r.coordinator}
                    <br />
                    <span className="text-xs text-ink/65">{r.email}</span>
                  </span>
                ),
              },
              { head: "Programme", cell: (r) => r.programme },
              {
                head: "",
                cell: (r) => (
                  <TwoStep
                    label="Remove"
                    sure="Yes, remove"
                    onYes={() =>
                      void act.run(
                        `${BASE}/assignments/${r.id}/remove`,
                        "POST",
                        {},
                        "Assignment removed.",
                      )
                    }
                  />
                ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}

export default function ProgrammeDeskScreen() {
  const office = !["PROGRAMME_COORDINATOR"].includes(getRole() ?? "");
  const [tab, setTab] = useState(office ? "assignments" : "attendance");
  const mine = useGet<Prog>(`${BASE}/prog/mine`);
  const [pick, setPick] = useState("");
  const chosen = pick || (office ? (mine.data?.[0]?.id ?? "") : "");
  const q = chosen ? `?programmeId=${encodeURIComponent(chosen)}` : "";
  const ready = !!mine.data && mine.data.length > 0 && (!office || !!chosen);
  const g = (p: string, t: string) => (ready && tab === t ? `${BASE}/prog/${p}${q}` : null);
  const att = useGet<Att>(g("attendance", "attendance"));
  const ref = useGet<Ref>(g("referrals", "referrals"));
  const place = useGet<Place>(g("attachments", "attachments"));
  const compl = useGet<Compl>(g("assessments", "assessments"));
  const clash = useGet<Clashes>(g("clashes", "clashes"));
  const tabs = [
    { id: "attendance", label: "Attendance" },
    { id: "referrals", label: "At-risk referrals" },
    { id: "attachments", label: "Attachments" },
    { id: "assessments", label: "Assessment completion" },
    { id: "clashes", label: "Timetable clashes" },
    ...(office ? [{ id: "assignments", label: "Coordinator assignments" }] : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Programme desk"
        intro="Roll-ups for the programmes you coordinate. Nothing outside them is shown."
      />
      <Loaded q={mine} empty={<Empty>No programmes.</Empty>}>
        {(p) =>
          p.length === 0 ? (
            <Empty>
              You have not been assigned any programmes yet. The registrar can assign them.
            </Empty>
          ) : office ? (
            <SelectField
              label="Programme"
              value={chosen}
              onChange={setPick}
              options={p.map((x) => ({ id: x.id, label: x.name }))}
            />
          ) : (
            <p className="text-sm">
              Your programmes: <strong>{p.map((x) => x.name).join(", ")}</strong>
            </p>
          )
        }
      </Loaded>
      <Tabs label="Programme desk" value={tab} onChange={setTab} tabs={tabs} />
      <TabPanel id={tab}>
        {tab === "attendance" && (
          <Loaded q={att}>
            {(a) => (
              <div className="space-y-3">
                <Stats
                  items={a.programmes.map((p) => ({
                    label: p.programme,
                    value: `${p.presentPct}% present`,
                    tone: p.presentPct >= 75 ? "ok" : "warn",
                  }))}
                />
                <Tbl
                  caption="Attendance by course"
                  empty="No attendance recorded."
                  rows={a.courses}
                  cols={[
                    { head: "Course", cell: (r) => r.course },
                    { head: "Sessions", cell: (r) => r.sessions },
                    { head: "Records", cell: (r) => r.records },
                    {
                      head: "Present",
                      cell: (r) => <Pill text={`${r.presentPct}%`} tone={pctTone(r.presentPct)} />,
                    },
                  ]}
                />
                <h3 className="text-sm font-semibold">Learners below 75% attendance</h3>
                <Tbl
                  caption="Learners below threshold"
                  empty="Nobody is below 75%."
                  rows={a.belowThreshold}
                  cols={[
                    { head: "Learner", cell: (r) => r.student },
                    {
                      head: "Attendance",
                      cell: (r) => <Pill text={`${r.pct}%`} tone={pctTone(r.pct)} />,
                    },
                    { head: "Sessions counted", cell: (r) => r.records },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "referrals" && (
          <Loaded q={ref}>
            {(r) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    { label: "Open referrals", value: r.open, tone: r.open ? "warn" : "ok" },
                    { label: "Urgent", value: r.urgent, tone: r.urgent ? "danger" : "ok" },
                    ...r.programmes.map((p) => ({
                      label: `${p.programme}: open / closed`,
                      value: `${p.open} / ${p.closed}`,
                    })),
                  ]}
                />
                <Tbl
                  caption="At-risk referrals"
                  empty="No referrals for these programmes."
                  rows={r.rows}
                  cols={[
                    {
                      head: "Learner",
                      cell: (x) => (
                        <span>
                          {x.student}
                          <br />
                          <span className="text-xs text-ink/65">{x.programme}</span>
                        </span>
                      ),
                    },
                    { head: "Reason", cell: (x) => `${words(x.category)}: ${x.reason}` },
                    {
                      head: "Urgency",
                      cell: (x) => (
                        <Pill
                          text={words(x.urgency)}
                          tone={x.urgency === "normal" ? "neutral" : "danger"}
                        />
                      ),
                    },
                    {
                      head: "Status",
                      cell: (x) => <Pill text={words(x.status)} tone={statusTone(x.status)} />,
                    },
                    { head: "Age", cell: (x) => `${x.ageDays} days` },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "attachments" && (
          <Loaded q={place}>
            {(p) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    {
                      label: "Needing attention",
                      value: p.needAttention,
                      tone: p.needAttention ? "warn" : "ok",
                    },
                    ...Object.entries(p.byStatus).map(([k, v]) => ({ label: words(k), value: v })),
                  ]}
                />
                {p.rows.length === 0 ? (
                  <Empty>No attachment placements for these programmes.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {p.rows.map((r) => (
                      <li key={r.id} className="border border-line bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-medium">
                              {r.student} at {r.employer}
                            </p>
                            <p className="text-xs text-ink/65">
                              Supervisor: {r.supervisor || "not named"} · ends {day(r.end)}
                            </p>
                          </div>
                          <span className="flex gap-1">
                            <Pill text={words(r.status)} tone={statusTone(r.status)} />
                            <Flags flags={r.flags} />
                          </span>
                        </div>
                        {r.visits.length > 0 && (
                          <ul className="mt-2 list-disc pl-5 text-sm">
                            {r.visits.map((v, i) => (
                              <li key={i}>
                                {day(v.on)} — {words(v.kind)}: {words(v.outcome)}
                                {v.note ? ` (${v.note})` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                        <VisitForm id={r.id} q={q} reload={place.reload} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Loaded>
        )}
        {tab === "assessments" && (
          <Loaded q={compl}>
            {(c) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    {
                      label: "Learners with a marked result",
                      value: `${c.overallPct}%`,
                      tone: c.overallPct >= 75 ? "ok" : "warn",
                    },
                  ]}
                />
                <Tbl
                  caption="Assessment completion"
                  empty="No assessments."
                  rows={c.rows}
                  cols={[
                    {
                      head: "Assessment",
                      cell: (r) => (
                        <span>
                          <strong>{r.assessment}</strong>
                          <br />
                          <span className="text-xs text-ink/65">{r.course}</span>
                        </span>
                      ),
                    },
                    { head: "Enrolled", cell: (r) => r.enrolled },
                    { head: "Handed in", cell: (r) => r.submitted },
                    { head: "Marked", cell: (r) => r.graded },
                    { head: "Awaiting marking", cell: (r) => r.awaitingMarking },
                    {
                      head: "Complete",
                      cell: (r) => (
                        <Pill text={`${r.completionPct}%`} tone={pctTone(r.completionPct)} />
                      ),
                    },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "clashes" && (
          <Loaded q={clash}>
            {(c) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    { label: "Timetable slots checked", value: c.checked },
                    {
                      label: "Clashes found",
                      value: c.clashes.length,
                      tone: c.clashes.length ? "danger" : "ok",
                    },
                  ]}
                />
                <Tbl
                  caption="Programme timetable clashes"
                  empty="No clashes in these programmes."
                  rows={c.clashes}
                  cols={[
                    {
                      head: "Clash",
                      cell: (r) => (
                        <Pill text={r.kind === "trainer" ? "Trainer" : "Learners"} tone="danger" />
                      ),
                    },
                    { head: "Day", cell: (r) => r.day },
                    { head: "Who", cell: (r) => r.who },
                    {
                      head: "Courses",
                      cell: (r) => (
                        <span>
                          {r.a.course} {r.a.start}–{r.a.end}
                          <br />
                          {r.b.course} {r.b.start}–{r.b.end}
                        </span>
                      ),
                    },
                    { head: "Why", cell: (r) => r.detail },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "assignments" && <Assignments />}
      </TabPanel>
    </div>
  );
}
