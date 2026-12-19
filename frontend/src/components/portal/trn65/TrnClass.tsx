// A65 TRN — Trainer desk, part 1: my classes and workload, grade changes, bulk marking, marking-guide templates, learner referrals.
// Real routes (under /registry-trn): GET /my-classes, GET /workload, GET /calendar, GET /calendar.ics, POST /grade-changes, GET /grade-changes/mine, POST /grade-changes/:id/withdraw,
// POST /assignments/:id/bulk-grade/preview, POST /assignments/:id/bulk-grade, POST|GET /marking-guide-templates, POST /marking-guide-templates/:id/apply, DELETE /marking-guide-templates/:id,
// POST /assignments/:id/guide-template, POST /referrals, GET /referrals/mine.
// Reads GET /assignments/:id/submissions (to list who can be changed or marked) and GET /trainer-self/course-options (courses and assignments).
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Field, StatusPill, TwoStep, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, Panel, Tally, AssignmentPick, useTeachingCourses } from "../ui59";
import { FormCard, RowGrid, Select } from "../ui60";
import { Section } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { T } from "./trnRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const SUBS = (assignmentId: string) => `/assignments/${assignmentId}/submissions`;

export function MyClassesPanel() {
  const classes = useGet<unknown>(T.getMyClasses);
  const load = useGet<Rec>(T.getWorkload);
  const [days, setDays] = useState("14");
  const cal = useGet<unknown>(`${T.getCalendar}?days=${days}`, [days]);
  const [dl, setDl] = useState("");
  const list = rowsOf(classes.data, "classes", "items");
  const agenda = rowsOf(cal.data, "events", "items", "agenda");
  return (
    <div className="space-y-4">
      <Section title="My workload">
        <Loaded q={load}>
          {(w) => (
            <Tally
              items={Object.entries(w)
                .filter(([, v]) => typeof v === "number")
                .slice(0, 6)
                .map(([k, v]) => ({
                  k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                  v: v as number,
                }))}
            />
          )}
        </Loaded>
      </Section>
      <Section title="My classes">
        <Loaded q={classes}>
          {() =>
            list.length === 0 ? (
              <Empty>No classes are assigned to you.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((c, i) => (
                  <li
                    key={str(c.id ?? c.courseId, String(i))}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <p className="font-medium">{str(c.title ?? c.courseTitle ?? c.name)}</p>
                    <p className="text-xs text-ink/65">
                      {str(c.unitCode)} {str(c.intake)}{" "}
                      {c.learners != null || c.students != null
                        ? `· ${num(c.learners ?? c.students)} learners`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="My timetable">
        <Segmented
          name="trn-cal"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "Week" },
            { id: "14", label: "2 weeks" },
            { id: "30", label: "Month" },
          ]}
        />
        <Loaded q={cal}>
          {() =>
            agenda.length === 0 ? (
              <Empty>Nothing is scheduled.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {agenda.map((e, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(e.title)} <span className="text-xs text-ink/60">{str(e.kind)}</span>
                    </span>
                    <span className="text-xs">{stamp(str(e.startsAt))}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        {dl && (
          <p role="alert" className="text-sm text-red-700">
            {dl}
          </p>
        )}
        <Go
          quiet
          onClick={() => {
            setDl("");
            downloadFrom(T.getCalendarIcs, "trainer-calendar.ics").catch((e) =>
              setDl((e as Error).message || "The download failed."),
            );
          }}
        >
          Download for my phone calendar (.ics)
        </Go>
      </Section>
    </div>
  );
}

function useSubs(assignmentId: string) {
  const q = useGet<unknown>(assignmentId ? SUBS(assignmentId) : null, [assignmentId]);
  const rows = rowsOf(q.data, "rows", "submissions", "items").filter((r) => str(r.submissionId));
  return { q, rows };
}

const REASONS = [
  { id: "marking_error", label: "I made a marking error" },
  { id: "missed_evidence", label: "I missed some of the evidence" },
  { id: "moderation_outcome", label: "Moderation changed the mark" },
  { id: "appeal_outcome", label: "An appeal changed the mark" },
  { id: "late_penalty_waived", label: "A late penalty was waived" },
  { id: "other", label: "Another reason" },
];
export function GradeChangePanel() {
  const t = useTeachingCourses();
  const [course, setCourse] = useState("");
  const [asg, setAsg] = useState("");
  const { q, rows } = useSubs(asg);
  const [sub, setSub] = useState("");
  const [score, setScore] = useState("");
  const [cat, setCat] = useState("marking_error");
  const [why, setWhy] = useState("");
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(T.getGradeChangesMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const chosen = rows.find((r) => str(r.submissionId) === sub);
  const total = num(
    t.courses.find((c) => c.id === course)?.assignments.find((a) => a.id === asg)?.totalMarks,
  );
  const problem = !sub
    ? "Choose the learner."
    : score === "" || Number.isNaN(Number(score))
      ? "Enter the new mark."
      : Number(score) < 0 || (total && Number(score) > total)
        ? `The mark must be between 0 and ${total}.`
        : chosen && Number(score) === num(chosen.score)
          ? "That is the mark already recorded."
          : why.trim().length < 15
            ? "Explain the change (at least 15 letters)."
            : "";
  const list = rowsOf(mine.data, "items", "changes");
  return (
    <div className="space-y-4">
      <Banner>
        A mark that has been released cannot be edited directly. Ask for a change here; an
        examinations officer or head of department decides.
      </Banner>
      <Status act={act} />
      <Section title="My requests">
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>You have not asked for any grade changes.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((c) => (
                  <li key={str(c.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {str(c.learnerName ?? c.studentName ?? "Learner")} · {str(c.oldScore)} →{" "}
                        {str(c.newScore)}
                      </span>
                      <StatusPill status={str(c.status)} />
                    </div>
                    <p className="text-xs text-ink/65">{str(c.reason)}</p>
                    {str(c.status) === "pending" && (
                      <TwoStep
                        label="Withdraw"
                        sure="Yes, withdraw"
                        danger
                        onYes={() =>
                          void act.run(
                            T.postGradeChangesWithdraw(str(c.id)),
                            "POST",
                            {},
                            "Request withdrawn.",
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Ask for a mark change"
        submit="Send for a decision"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postGradeChanges,
              "POST",
              {
                submissionId: sub,
                newScore: Number(score),
                reasonCategory: cat,
                reason: why.trim(),
              },
              "Request sent.",
            )
          ) {
            setWhy("");
            setScore("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <AssignmentPick
          courses={t.courses}
          courseId={course}
          setCourseId={(v) => {
            setCourse(v);
            setSub("");
          }}
          assignmentId={asg}
          setAssignmentId={(v) => {
            setAsg(v);
            setSub("");
          }}
        />
        {asg && (
          <Loaded q={q}>
            {() => (
              <Select
                label="Learner"
                value={sub}
                onChange={setSub}
                options={rows.map((r) => ({
                  id: str(r.submissionId),
                  label: `${str(r.fullName)} (${r.score == null ? "not marked" : `now ${num(r.score)}`})`,
                }))}
                none={rows.length ? "Choose a learner…" : "No submissions yet"}
              />
            )}
          </Loaded>
        )}
        <Field
          label={`New mark${total ? ` (out of ${total})` : ""}`}
          type="number"
          value={score}
          onChange={setScore}
        />
        <Select label="Why" value={cat} onChange={setCat} options={REASONS} />
        <Field label="Explain" value={why} onChange={setWhy} area rows={3} max={1000} />
      </FormCard>
    </div>
  );
}

export function BulkMarkPanel() {
  const t = useTeachingCourses();
  const [course, setCourse] = useState("");
  const [asg, setAsg] = useState("");
  const { q, rows } = useSubs(asg);
  const [picked, setPicked] = useState<string[]>([]);
  const [score, setScore] = useState("");
  const [fb, setFb] = useState("");
  const [over, setOver] = useState(false);
  const [waive, setWaive] = useState(false);
  const [preview, setPreview] = useState<Rec | null>(null);
  const act = useAction(() => {
    setPreview(null);
    setPicked([]);
  });
  const [pvErr, setPvErr] = useState("");
  const total = num(
    t.courses.find((c) => c.id === course)?.assignments.find((a) => a.id === asg)?.totalMarks,
  );
  const body = {
    submissionIds: picked,
    score: Number(score),
    feedback: fb.trim() || null,
    overwrite: over,
    waiveLatePenalty: waive,
  };
  const problem = !asg
    ? "Choose an assignment."
    : picked.length === 0
      ? "Tick at least one submission."
      : score === "" || Number.isNaN(Number(score))
        ? "Enter the mark to give."
        : Number(score) < 0 || (total && Number(score) > total)
          ? `The mark must be between 0 and ${total}.`
          : "";
  async function runPreview() {
    setPvErr("");
    try {
      setPreview(
        await apiFetch<Rec>(T.postAssignmentsBulkGradePreview(asg), {
          method: "POST",
          body: JSON.stringify(body),
        }),
      );
    } catch (e) {
      setPreview(null);
      setPvErr((e as Error).message || "The preview failed.");
    }
  }
  const eligible = rows.filter((r) =>
    ["AWAITING_GRADING", "RESUBMITTED", "GRADED"].includes(str(r.status)),
  );
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Give the same mark to many submissions at once, for example full marks for a completion
        task. Always preview first.
      </Banner>
      <Status act={act} />
      <AssignmentPick
        courses={t.courses}
        courseId={course}
        setCourseId={(v) => {
          setCourse(v);
          setPicked([]);
        }}
        assignmentId={asg}
        setAssignmentId={(v) => {
          setAsg(v);
          setPicked([]);
          setPreview(null);
        }}
      />
      {asg && (
        <Loaded q={q}>
          {() =>
            eligible.length === 0 ? (
              <Empty>No submissions are waiting to be marked.</Empty>
            ) : (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Go
                    quiet
                    onClick={() =>
                      setPicked(
                        eligible
                          .filter((r) => over || r.score == null)
                          .map((r) => str(r.submissionId)),
                      )
                    }
                  >
                    Tick everyone not yet marked
                  </Go>
                  <Go quiet onClick={() => setPicked([])}>
                    Clear
                  </Go>
                </div>
                <ul className="space-y-1">
                  {eligible.map((r) => (
                    <li key={str(r.submissionId)}>
                      <label className="flex min-h-[44px] items-center gap-2 rounded border border-line bg-white px-3 text-sm">
                        <input
                          type="checkbox"
                          checked={picked.includes(str(r.submissionId))}
                          onChange={(e) =>
                            setPicked(
                              e.target.checked
                                ? [...picked, str(r.submissionId)]
                                : picked.filter((x) => x !== str(r.submissionId)),
                            )
                          }
                        />
                        {str(r.fullName)}{" "}
                        <span className="text-xs text-ink/60">
                          {r.score == null ? "not marked" : `has ${num(r.score)}`}
                          {bool(r.isLate) ? " · late" : ""}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )
          }
        </Loaded>
      )}
      <Panel title="The mark to give">
        <Field
          label={`Mark${total ? ` (out of ${total})` : ""}`}
          type="number"
          value={score}
          onChange={setScore}
        />
        <Field
          label="Feedback for all of them (optional)"
          value={fb}
          onChange={setFb}
          area
          rows={3}
          max={4000}
        />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} />{" "}
          Replace marks that are already given
        </label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} /> Do
          not apply late penalties
        </label>
        {problem && <p className="text-xs text-ink/60">Preview is off because: {problem}</p>}
        <Go quiet disabled={!!problem} onClick={() => void runPreview()}>
          Preview what will change
        </Go>
        {pvErr && (
          <p role="alert" className="text-sm text-red-700">
            {pvErr}
          </p>
        )}
        {preview && (
          <div role="status" className="rounded border border-line bg-paper p-3 text-sm">
            <p className="font-medium">Preview</p>
            <ul className="text-xs">
              {Object.entries(preview)
                .filter(([, v]) => typeof v === "number" || typeof v === "string")
                .map(([k, v]) => (
                  <li key={k}>
                    {k.replace(/([A-Z])/g, " $1").toLowerCase()}: {String(v)}
                  </li>
                ))}
            </ul>
            <div className="mt-2">
              <TwoStep
                label={`Apply to ${picked.length} submission${picked.length === 1 ? "" : "s"}`}
                sure="Yes, give these marks"
                disabled={!!problem}
                onYes={() =>
                  void act.run(T.postAssignmentsBulkGrade(asg), "POST", body, "Marks applied.")
                }
              />
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

export function GuideTemplatesPanel() {
  const t = useTeachingCourses();
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.getMarkingGuideTemplates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [course, setCourse] = useState("");
  const [items, setItems] = useState<Record<string, string>[]>([
    { text: "", guidance: "", marks: "" },
  ]);
  const [applyTo, setApplyTo] = useState<Record<string, string>>({});
  const [fromAsg, setFromAsg] = useState("");
  const [fromName, setFromName] = useState("");
  const [share, setShare] = useState(false);
  const list = rowsOf(q.data, "templates", "items");
  const clean = items.filter((i) => i.text.trim());
  const problem =
    name.trim().length < 3
      ? "Name the template."
      : clean.length === 0
        ? "Add at least one marking point."
        : clean.some((i) => !(Number(i.marks) > 0))
          ? "Every point needs marks above zero."
          : "";
  const asgOpts = t.courses.flatMap((c) =>
    c.assignments.map((a) => ({ id: a.id, label: `${c.title}: ${a.title}` })),
  );
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="My templates">
        <Loaded q={q}>
          {() =>
            list.length === 0 ? (
              <Empty>You have no templates yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((g) => (
                  <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(g.name)}</span>
                      <span className="text-xs">
                        {asArr(g.items).length} points ·{" "}
                        {num(
                          g.totalMarks ?? asArr<Rec>(g.items).reduce((s, i) => s + num(i.marks), 0),
                        )}{" "}
                        marks
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Select
                        label="Use on assignment"
                        value={applyTo[str(g.id)] ?? ""}
                        onChange={(v) => setApplyTo({ ...applyTo, [str(g.id)]: v })}
                        options={asgOpts}
                        none="Choose…"
                      />
                      <Go
                        busy={act.busy}
                        disabled={!applyTo[str(g.id)]}
                        onClick={() =>
                          void act.run(
                            T.postMarkingGuideTemplatesApply(str(g.id)),
                            "POST",
                            { assignmentId: applyTo[str(g.id)] },
                            "Template applied to the assignment.",
                          )
                        }
                      >
                        Apply
                      </Go>
                      <TwoStep
                        label="Delete"
                        sure="Yes, delete"
                        danger
                        onYes={() =>
                          void act.run(
                            T.deleteMarkingGuideTemplates(str(g.id)),
                            "DELETE",
                            undefined,
                            "Template deleted.",
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="New template"
        submit="Save template"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postMarkingGuideTemplates,
              "POST",
              {
                name: name.trim(),
                courseId: course || null,
                items: clean.map((i) => ({
                  text: i.text.trim(),
                  guidance: i.guidance.trim() || null,
                  marks: Number(i.marks),
                })),
              },
              "Template saved.",
            )
          ) {
            setName("");
            setItems([{ text: "", guidance: "", marks: "" }]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Field label="Template name" value={name} onChange={setName} max={80} />
        <Select
          label="Only for one course (optional)"
          value={course}
          onChange={setCourse}
          options={t.options}
          none="All my courses"
        />
        <RowGrid
          label="What earns marks"
          columns={[
            { key: "text", head: "Marking point" },
            { key: "guidance", head: "Guidance for the marker" },
            { key: "marks", head: "Marks", type: "number", width: "6rem" },
          ]}
          rows={items}
          onChange={setItems}
          blank={{ text: "", guidance: "", marks: "" }}
          max={60}
          addLabel="Add a point"
        />
      </FormCard>
      <FormCard
        title="Make a template from an assignment I already marked"
        submit="Create template"
        busy={act.busy}
        disabled={!fromAsg || fromName.trim().length < 3}
        onSubmit={async () => {
          if (
            await act.run(
              T.postAssignmentsGuideTemplate(fromAsg),
              "POST",
              { name: fromName.trim(), shareWithCourse: share },
              "Template created.",
            )
          )
            setFromName("");
        }}
      >
        {(!fromAsg || fromName.trim().length < 3) && (
          <p className="text-xs text-ink/60">
            Creating is off until an assignment and a name (3+ letters) are given.
          </p>
        )}
        <Select
          label="Assignment"
          value={fromAsg}
          onChange={setFromAsg}
          options={asgOpts}
          none="Choose…"
        />
        <Field label="Name" value={fromName} onChange={setFromName} max={80} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Let
          other trainers on the course use it
        </label>
      </FormCard>
    </div>
  );
}

const CATS = [
  { id: "literacy_numeracy", label: "Reading, writing or numbers" },
  { id: "attendance_engagement", label: "Attendance or engagement" },
  { id: "disability_access", label: "Disability or access" },
  { id: "wellbeing", label: "Wellbeing" },
  { id: "language", label: "Language" },
  { id: "study_skills", label: "Study skills" },
  { id: "other", label: "Something else" },
];
export function ReferralsPanel() {
  const t = useTeachingCourses();
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(T.getReferralsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [course, setCourse] = useState("");
  const [cat, setCat] = useState("study_skills");
  const [why, setWhy] = useState("");
  const [urgent, setUrgent] = useState(false);
  const list = rowsOf(mine.data, "items", "referrals");
  const problem = !stu
    ? "Find the learner."
    : why.trim().length < 20
      ? "Describe the concern (at least 20 letters)."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Referrals I made">
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>You have not referred anyone.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">
                        {str(r.studentName ?? r.learnerName ?? "Learner")} ·{" "}
                        {CATS.find((c) => c.id === str(r.category))?.label ?? str(r.category)}
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    {str(r.outcome) && (
                      <p className="text-xs text-ink/70">Outcome: {str(r.outcome)}</p>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Refer a learner for support"
        note="The support team sees this and tells you the outcome."
        submit="Send the referral"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postReferrals,
              "POST",
              {
                studentId: stu!.id,
                courseId: course || null,
                category: cat,
                reason: why.trim(),
                urgency: urgent ? "urgent" : "normal",
              },
              "Referral sent.",
            )
          ) {
            setWhy("");
            setStu(null);
            setUrgent(false);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <StudentFinder value={stu} onChange={setStu} />
        <Select
          label="Course it relates to (optional)"
          value={course}
          onChange={setCourse}
          options={t.options}
          none="Not about one course"
        />
        <Select label="Kind of support" value={cat} onChange={setCat} options={CATS} />
        <Field
          label="What have you noticed?"
          value={why}
          onChange={setWhy}
          area
          rows={4}
          max={2000}
        />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />{" "}
          This is urgent
        </label>
      </FormCard>
    </div>
  );
}
