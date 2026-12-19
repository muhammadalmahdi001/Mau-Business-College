// B3 ADS-005 — entry rules per programme, applicant facts, evaluation and release of results.
// Routes called: GET /registry-b3-applicant/staff/eligibility/{queue,programmes/:id/rules,applications/:id}, /staff/checklists; POST /staff/eligibility/programmes/:id/rules, /rules/:id/remove, /applications/:id/{facts,evaluate}, /results/:id/release
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-applicant";
const GRADES = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"].map((g) => ({
  id: g,
  label: g,
}));
const KINDS = [
  { id: "min_mean_grade", label: "Minimum mean grade" },
  { id: "min_cluster_grade", label: "Minimum grade in named subjects" },
  { id: "min_age", label: "Minimum age" },
  { id: "prior_qualification", label: "Prior qualification level" },
  { id: "intake_window", label: "Application window" },
];
type Programme = { id: string; name: string };
type Rule = {
  id: string;
  kind: string;
  label: string;
  config: Record<string, unknown>;
  severity: string;
};
type QItem = {
  id: string;
  refNumber: string;
  name: string;
  programme: string;
  hasRules: boolean;
  outcome: string | null;
  released: boolean;
  appliedAt: string;
};
type Reason = { ruleId: string; label: string; result: string; text: string };
type Result = {
  id: string;
  outcome: string;
  outcomeText: string;
  reasons: Reason[];
  rulesChecked: number;
  evaluatedBy?: string;
  at?: string;
  released?: boolean;
  releasedBy?: string;
  applicantNote?: string | null;
};
type Facts = {
  applicant: string;
  refNumber: string;
  programme: string;
  kcseGrade: string | null;
  facts: {
    dateOfBirth: string;
    priorQualification: string;
    priorQualificationLevel: number | null;
    subjectGrades: Record<string, string>;
    note: string;
  } | null;
};
const OUT_TONE: Record<string, "ok" | "warn" | "danger"> = {
  pass: "ok",
  refer: "warn",
  fail: "danger",
};

export default function EligibilityScreen() {
  const [tab, setTab] = useState("queue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Entry-requirement checks"
        intro="Set the entry rules for each programme, record an applicant's grades, run the check and release the result to the applicant. The check never rejects anyone by itself: a person releases it."
      />
      <Tabs
        label="Eligibility"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "queue", label: "Applications" },
          { id: "rules", label: "Programme rules" },
        ]}
      />
      {tab === "queue" && (
        <TabPanel id="queue">
          <Queue />
        </TabPanel>
      )}
      {tab === "rules" && (
        <TabPanel id="rules">
          <Rules />
        </TabPanel>
      )}
    </div>
  );
}

function Queue() {
  const [open, setOpen] = useState("");
  const q = useGet<QItem[]>(`${BASE}/staff/eligibility/queue`);
  return (
    <Loaded q={q} empty={<Empty>No applications are waiting.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No applications are waiting.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((a) => (
              <li key={a.id}>
                <Card title={`${a.name} · ${a.refNumber}`}>
                  <p className="text-sm">
                    {a.programme} · applied {when(a.appliedAt)}{" "}
                    {a.outcome ? (
                      <ToneBadge text={words(a.outcome)} tone={OUT_TONE[a.outcome] ?? "neutral"} />
                    ) : (
                      <ToneBadge text="Not checked" tone="neutral" />
                    )}{" "}
                    {a.released && <ToneBadge text="Released" tone="ok" />}
                  </p>
                  {!a.hasRules && (
                    <Hint>
                      This programme has no entry rules yet. Add some on the Programme rules tab.
                    </Hint>
                  )}
                  <ActionButton kind="plain" onClick={() => setOpen(open === a.id ? "" : a.id)}>
                    {open === a.id ? "Close" : "Open check"}
                  </ActionButton>
                  {open === a.id && <Case applicationId={a.id} onChange={q.reload} />}
                </Card>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function Case({ applicationId, onChange }: { applicationId: string; onChange: () => void }) {
  const q = useGet<{ facts: Facts; result: Result | null }>(
    `${BASE}/staff/eligibility/applications/${applicationId}`,
    [applicationId],
  );
  const reload = () => {
    q.reload();
    onChange();
  };
  return (
    <Loaded q={q}>
      {(d) => (
        <FactsForm
          key={d.result?.id ?? "none"}
          d={d}
          applicationId={applicationId}
          onDone={reload}
        />
      )}
    </Loaded>
  );
}

function FactsForm({
  d,
  applicationId,
  onDone,
}: {
  d: { facts: Facts; result: Result | null };
  applicationId: string;
  onDone: () => void;
}) {
  const f = d.facts.facts;
  const [dob, setDob] = useState(f?.dateOfBirth ?? "");
  const [prior, setPrior] = useState(f?.priorQualification ?? "");
  const [level, setLevel] = useState(
    f?.priorQualificationLevel ? String(f.priorQualificationLevel) : "",
  );
  const [note, setNote] = useState(f?.note ?? "");
  const [grades, setGrades] = useState<{ subject: string; grade: string }[]>(
    Object.entries(f?.subjectGrades ?? {}).map(([subject, grade]) => ({ subject, grade })),
  );
  const [applicantNote, setApplicantNote] = useState("");
  const save = useAction(onDone);
  const run = useAction(onDone);
  const rel = useAction(onDone);
  const body = () => ({
    dateOfBirth: dob || null,
    priorQualification: prior.trim() || null,
    priorQualificationLevel: level ? Number(level) : null,
    subjectGrades: Object.fromEntries(
      grades.filter((g) => g.subject.trim() && g.grade).map((g) => [g.subject.trim(), g.grade]),
    ),
    note,
  });
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <p className="text-sm">
        KCSE grade on the application: <strong>{d.facts.kcseGrade ?? "not given"}</strong>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <DateBox label="Date of birth" value={dob} onChange={setDob} />
        <Field label="Prior qualification" value={prior} onChange={setPrior} max={200} />
        <NumberBox
          label="Prior qualification level (1 to 10)"
          value={level}
          onChange={setLevel}
          min={1}
          max={10}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Subject grades from the certificate</legend>
        {grades.map((g, n) => (
          <div key={n} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
            <Field
              label="Subject"
              value={g.subject}
              onChange={(v) =>
                setGrades((a) => a.map((x, i) => (i === n ? { ...x, subject: v } : x)))
              }
              max={40}
            />
            <SelectField
              label="Grade"
              value={g.grade}
              onChange={(v) =>
                setGrades((a) => a.map((x, i) => (i === n ? { ...x, grade: v } : x)))
              }
              blank="—"
              options={GRADES}
            />
            <TwoStep
              label="Remove"
              danger
              onYes={() => setGrades((a) => a.filter((_, i) => i !== n))}
            />
          </div>
        ))}
        {grades.length < 12 && (
          <ActionButton
            kind="plain"
            onClick={() => setGrades((a) => [...a, { subject: "", grade: "" }])}
          >
            Add a subject
          </ActionButton>
        )}
      </fieldset>
      <Field label="Note for the file" value={note} onChange={setNote} area rows={2} max={500} />
      <div className="flex flex-wrap gap-2">
        <ActionButton
          kind="plain"
          busy={save.busy}
          onClick={() =>
            void save.run(
              `${BASE}/staff/eligibility/applications/${applicationId}/facts`,
              "POST",
              body(),
              "Facts saved.",
            )
          }
        >
          Save facts
        </ActionButton>
        <ActionButton
          busy={run.busy}
          onClick={() =>
            void run.run(
              `${BASE}/staff/eligibility/applications/${applicationId}/evaluate`,
              "POST",
              undefined,
              "Check run.",
            )
          }
        >
          Save and run the check
        </ActionButton>
      </div>
      <Notice msg={save.msg || run.msg} err={save.err || run.err} />
      {d.result && (
        <Card title="Latest result" tone={d.result.outcome === "fail" ? "danger" : "neutral"}>
          <p className="text-sm">
            <ToneBadge text={d.result.outcomeText} tone={OUT_TONE[d.result.outcome] ?? "neutral"} />{" "}
            {d.result.rulesChecked} rules · {d.result.at ? when(d.result.at) : ""}{" "}
            {d.result.evaluatedBy ? `by ${d.result.evaluatedBy}` : ""}
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {d.result.reasons.map((r) => (
              <li key={r.ruleId}>
                <ToneBadge text={r.result} tone={OUT_TONE[r.result] ?? "neutral"} /> {r.label}:{" "}
                {r.text}
              </li>
            ))}
          </ul>
          {d.result.released ? (
            <Banner tone="ok" title="Released to the applicant">
              By {d.result.releasedBy}.
            </Banner>
          ) : (
            <div className="mt-2 space-y-2">
              <Field
                label="Words for the applicant (optional)"
                value={applicantNote}
                onChange={setApplicantNote}
                area
                rows={2}
                max={500}
                hint="Added to the standard wording. Rule details are never shown to the applicant."
              />
              <ActionButton
                busy={rel.busy}
                onClick={() =>
                  void rel.run(
                    `${BASE}/staff/eligibility/results/${d.result?.id}/release`,
                    "POST",
                    { applicantNote },
                    "Released to the applicant.",
                  )
                }
              >
                Release to applicant
              </ActionButton>
              <Notice msg={rel.msg} err={rel.err} />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function Rules() {
  const programmes = useGet<Programme[]>(`${BASE}/staff/checklists`);
  const [pid, setPid] = useState("");
  return (
    <Loaded q={programmes} empty={<Empty>No programmes.</Empty>}>
      {(rows) => (
        <>
          <SelectField
            label="Programme"
            value={pid}
            onChange={setPid}
            blank="Choose a programme…"
            options={rows.map((p) => ({ id: p.id, label: p.name }))}
          />
          {pid && <RuleList key={pid} programmeId={pid} />}
        </>
      )}
    </Loaded>
  );
}

const describe = (r: Rule) => {
  const c = r.config;
  if (r.kind === "min_mean_grade") return `Mean grade of at least ${String(c.minPoints)} points`;
  if (r.kind === "min_cluster_grade")
    return `${(c.subjects as string[] | undefined)?.join(", ")} at ${String(c.minGrade)} or better`;
  if (r.kind === "min_age") return `At least ${String(c.years)} years old`;
  if (r.kind === "prior_qualification")
    return `Prior qualification level ${String(c.minLevel)} or higher`;
  return `Apply between ${String(c.opensOn ?? "any time")} and ${String(c.closesOn ?? "any time")}`;
};

function RuleList({ programmeId }: { programmeId: string }) {
  const q = useGet<Rule[]>(`${BASE}/staff/eligibility/programmes/${programmeId}/rules`, [
    programmeId,
  ]);
  const rm = useAction(q.reload);
  return (
    <div className="space-y-3">
      <Loaded q={q} empty={<Empty>No rules yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>This programme has no entry rules yet.</Empty>
          ) : (
            <DataTable
              caption="Entry rules"
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                { key: "l", head: "Rule", cell: (r) => r.label },
                { key: "d", head: "Test", cell: (r) => describe(r) },
                {
                  key: "s",
                  head: "If not met",
                  cell: (r) =>
                    r.severity === "refer" ? "Ask a person to decide" : "Does not meet",
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Remove"
                      danger
                      onYes={() =>
                        void rm.run(
                          `${BASE}/staff/eligibility/rules/${r.id}/remove`,
                          "POST",
                          undefined,
                          "Rule removed.",
                        )
                      }
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      <Notice msg={rm.msg} err={rm.err} />
      <AddRule programmeId={programmeId} onDone={q.reload} />
    </div>
  );
}

function AddRule({ programmeId, onDone }: { programmeId: string; onDone: () => void }) {
  const [kind, setKind] = useState("min_mean_grade");
  const [label, setLabel] = useState("");
  const [severity, setSeverity] = useState("fail");
  const [points, setPoints] = useState("6");
  const [subjects, setSubjects] = useState("");
  const [minGrade, setMinGrade] = useState("C");
  const [years, setYears] = useState("17");
  const [level, setLevel] = useState("4");
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const act = useAction(() => {
    setLabel("");
    onDone();
  });
  const config =
    kind === "min_mean_grade"
      ? { minPoints: Number(points) }
      : kind === "min_cluster_grade"
        ? {
            subjects: subjects
              .split(",")
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
            minGrade,
          }
        : kind === "min_age"
          ? { years: Number(years) }
          : kind === "prior_qualification"
            ? { minLevel: Number(level) }
            : { opensOn: opens, closesOn: closes };
  const why =
    label.trim().length < 3
      ? "Give the rule a name."
      : kind === "min_cluster_grade" && !subjects.trim()
        ? "Name at least one subject."
        : "";
  return (
    <Card title="Add a rule">
      <div className="space-y-3">
        <SelectField label="Kind of rule" value={kind} onChange={setKind} options={KINDS} />
        <Field
          label="Name"
          value={label}
          onChange={setLabel}
          max={120}
          hint="Staff see this on the result."
        />
        {kind === "min_mean_grade" && (
          <NumberBox
            label="Lowest mean, in points (12 = A, 1 = E)"
            value={points}
            onChange={setPoints}
            min={1}
            max={12}
          />
        )}
        {kind === "min_cluster_grade" && (
          <>
            <Field
              label="Subjects"
              value={subjects}
              onChange={setSubjects}
              hint="Separate with commas, for example MATHEMATICS, ENGLISH"
            />
            <SelectField
              label="Lowest grade"
              value={minGrade}
              onChange={setMinGrade}
              options={GRADES}
            />
          </>
        )}
        {kind === "min_age" && (
          <NumberBox
            label="Minimum age in years"
            value={years}
            onChange={setYears}
            min={14}
            max={60}
          />
        )}
        {kind === "prior_qualification" && (
          <NumberBox
            label="Lowest qualification level (1 to 10)"
            value={level}
            onChange={setLevel}
            min={1}
            max={10}
          />
        )}
        {kind === "intake_window" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <DateBox label="Opens on" value={opens} onChange={setOpens} />
            <DateBox label="Closes on" value={closes} onChange={setCloses} />
          </div>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="If the rule is not met">
          <Chip on={severity === "fail"} onClick={() => setSeverity("fail")}>
            Not met means fails
          </Chip>
          <Chip on={severity === "refer"} onClick={() => setSeverity("refer")}>
            Not met means ask a person
          </Chip>
        </div>
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/staff/eligibility/programmes/${programmeId}/rules`,
              "POST",
              { kind, label, severity, config },
              "Rule added.",
            )
          }
        >
          Add rule
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
