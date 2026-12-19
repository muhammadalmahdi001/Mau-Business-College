// B10 — Department head desk: delivery monitoring, timetable clashes, assessment completion, quality findings, corrective-action follow-up, exports.
// Routes called: GET /registry-b10-scope/dept/departments, /dept/delivery, /dept/clashes, /dept/assessments, /dept/findings, /dept/corrective, /dept/export/:dataset, /dept/export-log; POST /dept/corrective/:id/followup
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextArea, statusTone } from "../b9/b9ui";
import { apiFetch } from "../../../lib/api";
import { Flags, Stats, Tbl, pctTone, saveCsv } from "./b10ui";

const BASE = "/registry-b10-scope";
type Choice = { fixed: boolean; names: string[] };
type Delivery = {
  scope: string;
  byMode: Record<string, number>;
  flagged: number;
  rows: {
    course: string;
    unit: string;
    programme: string;
    mode: string;
    trainer: string;
    enrolled: number;
    timetableSlots: number;
    sessionsHeld: number;
    attendancePct: number;
    lastSession: string | null;
    issues: string[];
  }[];
};
type Clashes = {
  scope: string;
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
    published: boolean;
  }[];
};
type Findings = {
  open: number;
  rows: {
    id: string;
    title: string;
    subject: string;
    status: string;
    finding: string;
    raisedBy: string;
    raisedOn: string;
    actions: number;
  }[];
};
type Corr = {
  rows: {
    id: string;
    description: string;
    review: string;
    owner: string;
    due: string | null;
    status: string;
    overdue: boolean;
    followups: { note: string; by: string; at: string }[];
  }[];
};
type Log = { at: string; by: string; dataset: string; rows: number }[];

const DATASETS = [
  { id: "delivery", label: "Course delivery" },
  { id: "assessments", label: "Assessment completion" },
  { id: "findings", label: "Quality findings" },
  { id: "corrective", label: "Corrective actions" },
  { id: "attendance", label: "Attendance by course" },
];

function FollowUp({ id, reload, dept }: { id: string; reload: () => void; dept: string }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    reload();
  });
  return (
    <div className="mt-2 space-y-2">
      <TextArea label="Record a follow-up" value={note} onChange={setNote} rows={2} />
      <ActionButton
        onClick={() =>
          void act.run(
            `${BASE}/dept/corrective/${id}/followup${dept}`,
            "POST",
            { note },
            "Follow-up recorded.",
          )
        }
        disabled={note.trim().length < 10}
        why="Write at least 10 characters."
        busy={act.busy}
      >
        Save follow-up
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

export default function DepartmentDeskScreen() {
  const [tab, setTab] = useState("delivery");
  const choice = useGet<Choice>(`${BASE}/dept/departments`);
  const [pick, setPick] = useState("");
  const dept =
    choice.data && !choice.data.fixed
      ? `?department=${encodeURIComponent(pick || choice.data.names[0] || "")}`
      : "";
  const ready = !!choice.data && (choice.data.fixed || choice.data.names.length > 0);
  const g = (p: string) => (ready ? `${BASE}/dept/${p}${dept}` : null);
  const delivery = useGet<Delivery>(tab === "delivery" ? g("delivery") : null);
  const clashes = useGet<Clashes>(tab === "clashes" ? g("clashes") : null);
  const compl = useGet<Compl>(tab === "assessments" ? g("assessments") : null);
  const findings = useGet<Findings>(tab === "findings" ? g("findings") : null);
  const corr = useGet<Corr>(tab === "corrective" ? g("corrective") : null);
  const log = useGet<Log>(tab === "exports" ? g("export-log") : null);
  const [ds, setDs] = useState("delivery");
  const [exMsg, setExMsg] = useState("");
  const [exErr, setExErr] = useState("");
  const [exBusy, setExBusy] = useState(false);
  const doExport = async () => {
    setExBusy(true);
    setExMsg("");
    setExErr("");
    try {
      const r = await apiFetch<{ filename: string; rows: number; csv: string }>(
        `${BASE}/dept/export/${ds}${dept}`,
      );
      saveCsv(r.filename, r.csv);
      setExMsg(`Downloaded ${r.filename} (${r.rows} rows).`);
      log.reload();
    } catch (e) {
      setExErr((e as Error).message);
    } finally {
      setExBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Department desk"
        intro="Everything here is limited to your department's programmes and courses."
      />
      <Loaded q={choice}>
        {(c) =>
          c.fixed ? (
            <p className="text-sm">
              Department: <strong>{c.names[0]}</strong>
            </p>
          ) : (
            <SelectField
              label="Department"
              value={pick || c.names[0] || ""}
              onChange={setPick}
              options={c.names.map((n) => ({ id: n, label: n }))}
            />
          )
        }
      </Loaded>
      <Tabs
        label="Department desk"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "delivery", label: "Delivery" },
          { id: "clashes", label: "Timetable clashes" },
          { id: "assessments", label: "Assessment completion" },
          { id: "findings", label: "Quality findings" },
          { id: "corrective", label: "Corrective actions" },
          { id: "exports", label: "Exports" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "delivery" && (
          <Loaded q={delivery}>
            {(d) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    { label: "Courses", value: d.rows.length },
                    {
                      label: "Needing attention",
                      value: d.flagged,
                      tone: d.flagged ? "warn" : undefined,
                    },
                    ...Object.entries(d.byMode).map(([k, v]) => ({
                      label: `${words(k)} courses`,
                      value: v,
                    })),
                  ]}
                />
                <Tbl
                  caption="Course delivery"
                  empty="No courses in this department yet."
                  rows={d.rows}
                  cols={[
                    {
                      head: "Course",
                      cell: (r) => (
                        <span>
                          <strong>{r.course}</strong>
                          <br />
                          <span className="text-xs text-ink/65">
                            {r.unit} · {r.programme}
                          </span>
                        </span>
                      ),
                    },
                    { head: "Mode", cell: (r) => words(r.mode) },
                    { head: "Trainer", cell: (r) => r.trainer || "—" },
                    { head: "Enrolled", cell: (r) => r.enrolled },
                    {
                      head: "Sessions held",
                      cell: (r) => `${r.sessionsHeld} (last ${day(r.lastSession)})`,
                    },
                    {
                      head: "Attendance",
                      cell: (r) => (
                        <Pill text={`${r.attendancePct}%`} tone={pctTone(r.attendancePct)} />
                      ),
                    },
                    { head: "Status", cell: (r) => <Flags flags={r.issues} /> },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "clashes" && (
          <Loaded q={clashes}>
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
                  caption="Timetable clashes"
                  empty="No clashes: no trainer or learner group is booked twice at the same time."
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
                  empty="No assessments in this department yet."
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
                    { head: "Not handed in", cell: (r) => r.notSubmitted },
                    {
                      head: "Complete",
                      cell: (r) => (
                        <Pill text={`${r.completionPct}%`} tone={pctTone(r.completionPct)} />
                      ),
                    },
                    { head: "Results", cell: (r) => (r.published ? "Published" : "Not published") },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "findings" && (
          <Loaded q={findings}>
            {(f) => (
              <div className="space-y-3">
                <Stats
                  items={[
                    { label: "Open findings", value: f.open, tone: f.open ? "warn" : "ok" },
                    { label: "All reviews", value: f.rows.length },
                  ]}
                />
                <Tbl
                  caption="Quality findings"
                  empty="No quality reviews for this department."
                  rows={f.rows}
                  cols={[
                    {
                      head: "Review",
                      cell: (r) => (
                        <span>
                          <strong>{r.title}</strong>
                          <br />
                          <span className="text-xs text-ink/65">{r.subject}</span>
                        </span>
                      ),
                    },
                    {
                      head: "Status",
                      cell: (r) => <Pill text={words(r.status)} tone={statusTone(r.status)} />,
                    },
                    { head: "Finding", cell: (r) => r.finding || "—" },
                    { head: "Raised", cell: (r) => `${day(r.raisedOn)} by ${r.raisedBy}` },
                    { head: "Actions", cell: (r) => r.actions },
                  ]}
                />
              </div>
            )}
          </Loaded>
        )}
        {tab === "corrective" && (
          <Loaded q={corr}>
            {(c) =>
              c.rows.length === 0 ? (
                <Empty>No corrective actions for this department.</Empty>
              ) : (
                <ul className="space-y-2">
                  {c.rows.map((r) => (
                    <li key={r.id} className="border border-line bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{r.description}</p>
                          <p className="text-xs text-ink/65">
                            {r.review} · owner {r.owner} · due {day(r.due)}
                          </p>
                        </div>
                        <span className="flex gap-1">
                          <Pill text={words(r.status)} tone={statusTone(r.status)} />
                          {r.overdue && <Pill text="Overdue" tone="danger" />}
                        </span>
                      </div>
                      {r.followups.length > 0 && (
                        <ul className="mt-2 list-disc pl-5 text-sm">
                          {r.followups.map((f, i) => (
                            <li key={i}>
                              {f.note}{" "}
                              <span className="text-xs text-ink/60">
                                — {f.by}, {day(f.at)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {!["verified", "closed"].includes(r.status) && (
                        <FollowUp id={r.id} dept={dept} reload={corr.reload} />
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
        {tab === "exports" && (
          <div className="space-y-3">
            <Card title="Export department data">
              <div className="space-y-3">
                <p className="text-sm text-ink/70">
                  Exports contain only your department's records. Each export is logged.
                </p>
                <SelectField
                  label="What to export"
                  value={ds}
                  onChange={setDs}
                  options={DATASETS}
                />
                <ActionButton onClick={() => void doExport()} busy={exBusy}>
                  Download CSV
                </ActionButton>
                <Notice msg={exMsg} err={exErr} />
              </div>
            </Card>
            <Loaded q={log}>
              {(l) => (
                <Tbl
                  caption="Export log"
                  empty="No exports yet."
                  rows={l}
                  cols={[
                    { head: "When", cell: (r) => day(r.at) },
                    { head: "By", cell: (r) => r.by },
                    { head: "Data", cell: (r) => words(r.dataset) },
                    { head: "Rows", cell: (r) => r.rows },
                  ]}
                />
              )}
            </Loaded>
          </div>
        )}
      </TabPanel>
    </div>
  );
}
