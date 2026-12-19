// A59 TRN015, TRN021, TRN024 — the trainer's grading desk: grade many submissions at once with a preview, ask for a grade to be changed after release,
// and keep reusable marking guides that can be scaled to any assignment.
// Real routes: GET /assignments/:id/submissions (existing), POST /registry-trn/assignments/:id/bulk-grade/preview|bulk-grade,
// POST|GET /registry-trn/grade-changes, GET /registry-trn/grade-changes/mine, POST /registry-trn/grade-changes/:id/withdraw,
// GET|POST /registry-trn/marking-guide-templates, POST /registry-trn/marking-guide-templates/:id/apply, DELETE /registry-trn/marking-guide-templates/:id,
// POST /registry-trn/assignments/:id/guide-template. The server decides who may act and re-checks every rule.
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Check,
  Field,
  Figure,
  FigureRow,
  TwoStep,
  useCall,
  useFilter,
  SearchBox,
  plural,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain } from "../../components/portal/ui58";
import {
  AssignmentPick,
  Go,
  ItemList,
  Panel,
  Tally,
  daysUntil,
  idOf,
  num0,
  pick,
  stampOf,
  useTeachingCourses,
  type CourseOpt,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-trn";
const TABS = [
  { id: "bulk", label: "Grade many at once" },
  { id: "change", label: "Change a released grade" },
  { id: "guides", label: "Marking guides" },
];
const REASONS = [
  { id: "marking_error", label: "I made a marking error" },
  { id: "missed_evidence", label: "I missed evidence in the work" },
  { id: "moderation_outcome", label: "Moderation changed the mark" },
  { id: "appeal_outcome", label: "An appeal changed the mark" },
  { id: "late_penalty_waived", label: "The late penalty is waived" },
  { id: "other", label: "Another reason" },
];

type Sub = {
  submissionId: string;
  studentUserId: string;
  fullName: string;
  studentNumber: string;
  status: string;
  submittedAt: string;
  isLate: boolean;
  score: number | null;
  fileCount: number;
  groupId: string;
};
const toSub = (r: Rec): Sub => ({
  submissionId: str(r.submissionId),
  studentUserId: str(r.studentUserId),
  fullName: str(r.fullName, "Student"),
  studentNumber: str(r.studentNumber),
  status: str(r.status),
  submittedAt: str(r.submittedAt),
  isLate: bool(r.isLate),
  score: typeof r.score === "number" ? r.score : null,
  fileCount: num(r.fileCount),
  groupId: str(r.groupId),
});
function useSubmissions(assignmentId: string) {
  const q = useGet<unknown>(assignmentId ? `/assignments/${assignmentId}/submissions` : null, [
    assignmentId,
  ]);
  const rows = useMemo(
    () =>
      asArr<Rec>(q.data, "rows")
        .map(toSub)
        .filter((s) => s.submissionId),
    [q.data],
  );
  return { q, rows };
}
const marksOf = (courses: CourseOpt[], assignmentId: string) =>
  courses.flatMap((c) => c.assignments).find((a) => a.id === assignmentId)?.totalMarks ?? 0;

/* ---------- grade many at once ---------- */
type PlanRow = {
  id: string;
  studentUserId: string;
  before: number | null;
  after: number | null;
  penaltyPct: number;
  action: string;
  reason: string;
};
function BulkTab({ courses }: { courses: CourseOpt[] }) {
  const [courseId, setCourseId] = usePersisted("a59.grade.course", "");
  const [assignmentId, setAssignmentId] = useState("");
  const { q, rows } = useSubmissions(assignmentId);
  const total = marksOf(courses, assignmentId);
  const [filter, setFilter] = useState<"all" | "ungraded" | "late">("ungraded");
  const [ticked, setTicked] = useState<string[]>([]);
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [waive, setWaive] = useState(false);
  const preview = useCall<Rec>();
  const apply = useCall<Rec>();
  const search = useFilter(rows, (r) => `${r.fullName} ${r.studentNumber}`);
  const shown = search.shown.filter((r) =>
    filter === "ungraded" ? r.score === null : filter === "late" ? r.isLate : true,
  );
  useEffect(() => {
    setTicked([]);
    preview.setData(null);
    apply.setData(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.submissionId, r])), [rows]);
  const scoreNum = num0(score, NaN);
  const scoreBad = !Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > total;
  const body = () => ({
    submissionIds: ticked,
    score: scoreNum,
    feedback: feedback.trim() || null,
    overwrite,
    waiveLatePenalty: waive,
  });
  const toggle = (id: string) => {
    preview.setData(null);
    setTicked(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);
  };
  const plan = preview.data;
  const planRows = asArr<Rec>(plan, "rows").map<PlanRow>((r) => ({
    id: str(r.id),
    studentUserId: str(r.studentUserId),
    before: typeof r.before === "number" ? r.before : null,
    after: typeof r.after === "number" ? r.after : null,
    penaltyPct: num(r.penaltyPct),
    action: str(r.action),
    reason: str(r.reason),
  }));
  const done = apply.data;
  return (
    <div className="space-y-4">
      <Explain title="How this works">
        Pick an assignment, tick the submissions that should get the same mark, and look at the
        preview before anything is saved. Work that is not submitted, already graded (unless you
        allow overwriting) or part of a group that is already covered is skipped and the preview
        tells you why.
      </Explain>
      <Panel title="Which assignment?">
        <AssignmentPick
          courses={courses}
          courseId={courseId}
          setCourseId={setCourseId}
          assignmentId={assignmentId}
          setAssignmentId={setAssignmentId}
        />
      </Panel>
      {assignmentId && (
        <Loaded q={q}>
          {() => (
            <>
              <FigureRow>
                <Figure label="Submissions" value={rows.length} />
                <Figure
                  label="Not yet graded"
                  value={rows.filter((r) => r.score === null).length}
                  tone={rows.some((r) => r.score === null) ? "warn" : "ok"}
                />
                <Figure label="Late" value={rows.filter((r) => r.isLate).length} />
                <Figure label="Ticked" value={ticked.length} />
              </FigureRow>
              <Panel title="Choose submissions">
                <div className="flex flex-wrap items-center gap-3">
                  <SearchBox
                    value={search.query}
                    onChange={search.setQuery}
                    label="Find a student"
                    placeholder="Name or number"
                  />
                  <Segmented
                    name="Show"
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { id: "ungraded", label: "Not graded" },
                      { id: "late", label: "Late" },
                      { id: "all", label: "All" },
                    ]}
                  />
                  <Go
                    quiet
                    onClick={() => {
                      preview.setData(null);
                      setTicked(
                        Array.from(new Set([...ticked, ...shown.map((r) => r.submissionId)])),
                      );
                    }}
                  >
                    Tick all shown ({shown.length})
                  </Go>
                  <Go
                    quiet
                    disabled={!ticked.length}
                    onClick={() => {
                      preview.setData(null);
                      setTicked([]);
                    }}
                  >
                    Clear
                  </Go>
                </div>
                {ticked.length > 300 && (
                  <Banner tone="danger">
                    The server takes at most 300 submissions in one go. Untick some.
                  </Banner>
                )}
                <DataTable
                  caption="Submissions for this assignment"
                  rows={shown}
                  rowKey={(r) => r.submissionId}
                  pageSize={12}
                  empty="No submissions match."
                  columns={[
                    {
                      key: "tick",
                      head: "Grade",
                      width: "4rem",
                      cell: (r) => (
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.fullName}`}
                          checked={ticked.includes(r.submissionId)}
                          onChange={() => toggle(r.submissionId)}
                        />
                      ),
                    },
                    {
                      key: "name",
                      head: "Student",
                      sort: (r) => r.fullName,
                      cell: (r) => (
                        <span>
                          {r.fullName}
                          <span className="block text-xs text-ink/55">{r.studentNumber}</span>
                        </span>
                      ),
                    },
                    { key: "status", head: "Status", cell: (r) => <ToneBadge text={r.status} /> },
                    {
                      key: "late",
                      head: "Late",
                      cell: (r) => (r.isLate ? <ToneBadge text="late" tone="warn" /> : "—"),
                    },
                    {
                      key: "score",
                      head: "Mark",
                      align: "right",
                      sort: (r) => r.score ?? -1,
                      cell: (r) => (r.score === null ? "—" : `${r.score}/${total}`),
                    },
                    {
                      key: "at",
                      head: "Handed in",
                      sort: (r) => r.submittedAt,
                      cell: (r) => stampOf(r.submittedAt),
                    },
                  ]}
                />
              </Panel>
              <Panel
                title="The mark to give"
                note={`Out of ${total}. Everyone you ticked gets this mark (less any late penalty the assignment applies).`}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label={`Mark (0 to ${total})`}
                    type="number"
                    value={score}
                    onChange={(v) => {
                      setScore(v);
                      preview.setData(null);
                    }}
                    required
                  />
                  <div className="space-y-2 pt-6">
                    <Check
                      label="Allow overwriting marks already given"
                      checked={overwrite}
                      onChange={(v) => {
                        setOverwrite(v);
                        preview.setData(null);
                      }}
                    />
                    <Check
                      label="Waive the late penalty"
                      checked={waive}
                      onChange={(v) => {
                        setWaive(v);
                        preview.setData(null);
                      }}
                    />
                  </div>
                </div>
                <Field
                  label="Feedback for these students (optional)"
                  value={feedback}
                  onChange={setFeedback}
                  area
                  rows={3}
                  max={4000}
                />
                {scoreBad && score !== "" && (
                  <p role="alert" className="text-sm text-red-700">
                    The mark must be between 0 and {total}.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Go
                    busy={preview.busy}
                    disabled={!ticked.length || scoreBad || ticked.length > 300}
                    onClick={() =>
                      void preview.call(
                        `${B}/assignments/${assignmentId}/bulk-grade/preview`,
                        "POST",
                        body(),
                      )
                    }
                  >
                    Preview {plural(ticked.length, "submission")}
                  </Go>
                  {preview.err && (
                    <span role="alert" className="text-sm text-red-700">
                      {preview.err}
                    </span>
                  )}
                </div>
              </Panel>
              {plan && (
                <Panel title="Preview — nothing is saved yet">
                  <Tally
                    items={[
                      { k: "Will be graded", v: num(rec(plan).willGrade), tone: "ok" },
                      {
                        k: "Skipped",
                        v: num(rec(plan).willSkip),
                        tone: num(rec(plan).willSkip) ? "warn" : undefined,
                      },
                      {
                        k: "Overwriting",
                        v: num(rec(plan).overwriting),
                        tone: num(rec(plan).overwriting) ? "warn" : undefined,
                      },
                      {
                        k: "Lowest result",
                        v: rec(plan).lowest === null ? "—" : str(rec(plan).lowest, "—"),
                      },
                      {
                        k: "Highest result",
                        v: rec(plan).highest === null ? "—" : str(rec(plan).highest, "—"),
                      },
                    ]}
                  />
                  <DataTable
                    caption="What would happen to each submission"
                    rows={planRows}
                    rowKey={(r) => r.id}
                    pageSize={10}
                    columns={[
                      {
                        key: "who",
                        head: "Student",
                        cell: (r) => byId.get(r.id)?.fullName ?? "Student",
                      },
                      {
                        key: "act",
                        head: "Result",
                        cell: (r) =>
                          r.action === "grade" ? (
                            <ToneBadge text="will grade" tone="ok" />
                          ) : (
                            <ToneBadge text={`skip: ${r.reason}`} tone="warn" />
                          ),
                      },
                      {
                        key: "before",
                        head: "Now",
                        align: "right",
                        cell: (r) => (r.before === null ? "—" : r.before),
                      },
                      {
                        key: "after",
                        head: "After",
                        align: "right",
                        cell: (r) => (r.after === null ? "—" : r.after),
                      },
                      {
                        key: "pen",
                        head: "Late penalty",
                        align: "right",
                        cell: (r) => (r.penaltyPct ? `${r.penaltyPct}%` : "—"),
                      },
                    ]}
                  />
                  {num(rec(plan).overwriting) > 0 && (
                    <Banner tone="warn">
                      {plural(num(rec(plan).overwriting), "mark")} that students may already see
                      will be replaced.
                    </Banner>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <Go
                      busy={apply.busy}
                      disabled={num(rec(plan).willGrade) === 0}
                      onClick={async () => {
                        const out = await apply.call(
                          `${B}/assignments/${assignmentId}/bulk-grade`,
                          "POST",
                          body(),
                        );
                        if (out) {
                          preview.setData(null);
                          setTicked([]);
                          q.reload();
                        }
                      }}
                    >
                      Save {plural(num(rec(plan).willGrade), "mark")}
                    </Go>
                    {apply.err && (
                      <span role="alert" className="text-sm text-red-700">
                        {apply.err}
                      </span>
                    )}
                  </div>
                </Panel>
              )}
              {done && (
                <Banner tone="ok" title="Marks saved">
                  {plural(num(done.graded), "submission")} graded, {num(done.skipped)} skipped
                  {num(done.notified)
                    ? `, ${plural(num(done.notified), "student")} told their mark is ready`
                    : ""}
                  .
                  {asArr<Rec>(done, "skippedReasons").length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-xs">
                      {asArr<Rec>(done, "skippedReasons")
                        .slice(0, 8)
                        .map((s, i) => (
                          <li key={i}>
                            {byId.get(str(s.id))?.fullName ?? "A student"} — {str(s.reason)}
                          </li>
                        ))}
                    </ul>
                  )}
                </Banner>
              )}
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}

/* ---------- change a released grade ---------- */
function ChangeTab({ courses }: { courses: CourseOpt[] }) {
  const mine = useGet<unknown>(`${B}/grade-changes/mine`);
  const withdraw = useAction(mine.reload);
  const [courseId, setCourseId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const { rows } = useSubmissions(assignmentId);
  const total = marksOf(courses, assignmentId);
  const graded = rows.filter((r) => r.score !== null);
  const [subId, setSubId] = useState("");
  const sub = graded.find((r) => r.submissionId === subId);
  const [score, setScore] = useState("");
  const [cat, setCat] = useState("");
  const [why, setWhy] = useState("");
  const send = useAction(() => {
    mine.reload();
    setSubId("");
    setScore("");
    setCat("");
    setWhy("");
  });
  const scoreNum = num0(score, NaN);
  const problem = !sub
    ? "Choose a graded submission."
    : !Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > total
      ? `The new mark must be between 0 and ${total}.`
      : sub.score === scoreNum
        ? "The new mark is the same as the current one."
        : !cat
          ? "Choose a reason."
          : why.trim().length < 20
            ? "Explain the change in at least 20 characters."
            : "";
  const list = asArr<Rec>(mine.data, "rows", "requests");
  const pending = list.filter((r) => str(r.status) === "pending");
  return (
    <div className="space-y-4">
      <Explain title="Why a request, not an edit">
        Once marks are released, changing one needs a second person to agree. Your request goes to
        the examinations office with your reason; the student sees the change only if it is
        approved.
      </Explain>
      <FigureRow>
        <Figure
          label="Waiting for a decision"
          value={pending.length}
          tone={pending.length ? "warn" : "ok"}
        />
        <Figure
          label="Approved"
          value={list.filter((r) => str(r.status) === "approved").length}
          tone="ok"
        />
        <Figure
          label="Declined"
          value={
            list.filter((r) => str(r.status) === "rejected" || str(r.status) === "declined").length
          }
        />
        <Figure label="All requests" value={list.length} />
      </FigureRow>
      <Panel title="Ask for a change">
        <AssignmentPick
          courses={courses}
          courseId={courseId}
          setCourseId={setCourseId}
          assignmentId={assignmentId}
          setAssignmentId={(v) => {
            setAssignmentId(v);
            setSubId("");
          }}
        />
        {assignmentId && (
          <Pick
            label="Submission"
            value={subId}
            onChange={setSubId}
            options={graded.map((r) => ({
              id: r.submissionId,
              label: `${r.fullName} (${r.studentNumber}) — now ${r.score}/${total}`,
            }))}
            none={graded.length ? "Choose a graded submission…" : "Nothing has been graded yet"}
          />
        )}
        {sub && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={`New mark (now ${sub.score}, out of ${total})`}
                type="number"
                value={score}
                onChange={setScore}
                required
              />
              <Pick
                label="Reason"
                value={cat}
                onChange={setCat}
                options={REASONS}
                none="Choose a reason…"
                required
              />
            </div>
            <Field
              label="Explain the change"
              value={why}
              onChange={setWhy}
              area
              rows={4}
              max={1000}
              hint="At least 20 characters. The approver reads this."
              required
            />
            {problem && (score !== "" || why !== "") && (
              <p className="text-xs text-ink/60">{problem}</p>
            )}
            <Go
              busy={send.busy}
              disabled={!!problem}
              onClick={() =>
                void send.run(
                  `${B}/grade-changes`,
                  "POST",
                  {
                    submissionId: subId,
                    newScore: scoreNum,
                    reasonCategory: cat,
                    reason: why.trim(),
                  },
                  "Request sent for approval.",
                )
              }
            >
              Send request
            </Go>
            <Notice msg={send.msg} err={send.err} />
          </>
        )}
      </Panel>
      <Panel title="My requests">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={list}
              empty="You have not asked for any grade changes."
              title={(r) =>
                `${pick(r, "studentName", "studentFullName", "student") || "Student"} — ${pick(r, "assignmentTitle", "assessmentTitle", "title")}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "From", v: str(r.oldScore) },
                { k: "To", v: str(r.newScore) },
                { k: "Asked", v: stampOf(r.createdAt) },
                { k: "Decided", v: stampOf(r.decidedAt) },
              ]}
              body={(r) => (
                <>
                  <p className="text-ink/80">{pick(r, "reason")}</p>
                  {pick(r, "decisionNote", "note") && (
                    <p className="mt-1 text-xs text-ink/70">
                      Reply: {pick(r, "decisionNote", "note")}
                    </p>
                  )}
                </>
              )}
              actions={(r) =>
                str(r.status) === "pending" && (
                  <TwoStep
                    label="Withdraw this request"
                    sure="Yes, withdraw"
                    onYes={() =>
                      void withdraw.run(
                        `${B}/grade-changes/${idOf(r)}/withdraw`,
                        "POST",
                        undefined,
                        "Request withdrawn.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={withdraw.msg} err={withdraw.err} />
      </Panel>
    </div>
  );
}

/* ---------- marking guides ---------- */
type GuideItem = { text: string; guidance: string; marks: string };
const blankItem = (): GuideItem => ({ text: "", guidance: "", marks: "" });

function ItemsEditor({
  items,
  onChange,
}: {
  items: GuideItem[];
  onChange: (v: GuideItem[]) => void;
}) {
  const set = (i: number, patch: Partial<GuideItem>) =>
    onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const sum = items.reduce((s, x) => s + num0(x.marks), 0);
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {items.map((x, i) => (
          <li key={i} className="border border-line bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Criterion {i + 1}</p>
              <span className="flex gap-2 text-sm">
                <button
                  type="button"
                  className="underline disabled:opacity-40"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={`Move criterion ${i + 1} up`}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="underline disabled:opacity-40"
                  disabled={i === items.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Move criterion ${i + 1} down`}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="text-red-700 underline disabled:opacity-40"
                  disabled={items.length <= 1}
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </span>
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_8rem]">
              <Field
                label="What the student must show"
                value={x.text}
                onChange={(v) => set(i, { text: v })}
                max={500}
                required
              />
              <Field
                label="Marks"
                type="number"
                value={x.marks}
                onChange={(v) => set(i, { marks: v })}
                required
              />
            </div>
            <Field
              label="Guidance for the marker (optional)"
              value={x.guidance}
              onChange={(v) => set(i, { guidance: v })}
              area
              rows={2}
              max={1000}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Go quiet disabled={items.length >= 60} onClick={() => onChange([...items, blankItem()])}>
          Add a criterion
        </Go>
        <p className="text-sm">
          Total: <strong>{sum}</strong> marks
        </p>
      </div>
    </div>
  );
}

function GuidesTab({ courses }: { courses: CourseOpt[] }) {
  const [filterCourse, setFilterCourse] = useState("");
  const list = useGet<unknown>(
    `${B}/marking-guide-templates${filterCourse ? `?courseId=${encodeURIComponent(filterCourse)}` : ""}`,
    [filterCourse],
  );
  const act = useAction(list.reload);
  const [name, setName] = useState("");
  const [shareCourse, setShareCourse] = useState("");
  const [items, setItems] = useState<GuideItem[]>([blankItem()]);
  const create = useAction(() => {
    list.reload();
    setName("");
    setItems([blankItem()]);
  });
  const valid =
    name.trim().length > 0 &&
    items.every((x) => x.text.trim() && num0(x.marks, -1) >= 0 && x.marks.trim() !== "");
  const [fromCourse, setFromCourse] = useState("");
  const [fromAssignment, setFromAssignment] = useState("");
  const [fromName, setFromName] = useState("");
  const [fromShare, setFromShare] = useState(false);
  const save = useAction(() => {
    list.reload();
    setFromName("");
  });
  const [applyId, setApplyId] = useState("");
  const [applyCourse, setApplyCourse] = useState("");
  const [applyAssignment, setApplyAssignment] = useState("");
  const apply = useAction();
  const templates = asArr<Rec>(list.data, "rows", "templates");
  return (
    <div className="space-y-4">
      <Panel title="My guides and guides shared with a course" action={undefined}>
        <Pick
          label="Show guides for"
          value={filterCourse}
          onChange={setFilterCourse}
          options={courses.map((c) => ({ id: c.id, label: c.title }))}
          none="All my guides"
        />
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={templates}
              empty="No marking guides yet. Build one below or save one from an assignment."
              title={(r) => pick(r, "name")}
              status={(r) => (bool(r.mine) ? "mine" : "shared")}
              meta={(r) => [
                { k: "Criteria", v: str(r.items) },
                { k: "Total marks", v: str(r.marks) },
                {
                  k: "Shared with",
                  v:
                    courses.find((c) => c.id === str(r.courseId))?.title ??
                    (str(r.courseId) ? "a course" : "only me"),
                },
              ]}
              actions={(r) => (
                <>
                  <Go
                    quiet
                    onClick={() => {
                      setApplyId(applyId === idOf(r) ? "" : idOf(r));
                      setApplyCourse("");
                      setApplyAssignment("");
                    }}
                  >
                    {applyId === idOf(r) ? "Close" : "Use on an assignment"}
                  </Go>
                  {bool(r.mine) && (
                    <TwoStep
                      danger
                      label="Archive"
                      sure="Yes, archive"
                      onYes={() =>
                        void act.run(
                          `${B}/marking-guide-templates/${idOf(r)}`,
                          "DELETE",
                          undefined,
                          "Guide archived.",
                        )
                      }
                    />
                  )}
                  {applyId === idOf(r) && (
                    <div className="w-full space-y-2 border-t border-line pt-2">
                      <AssignmentPick
                        courses={courses}
                        courseId={applyCourse}
                        setCourseId={setApplyCourse}
                        assignmentId={applyAssignment}
                        setAssignmentId={setApplyAssignment}
                      />
                      <p className="text-xs text-ink/60">
                        The criteria are scaled so that they add up to the assignment’s total marks.
                        This replaces the assignment’s current guide.
                      </p>
                      <Go
                        busy={apply.busy}
                        disabled={!applyAssignment}
                        onClick={() =>
                          void apply.run(
                            `${B}/marking-guide-templates/${idOf(r)}/apply`,
                            "POST",
                            { assignmentId: applyAssignment },
                            "Guide applied to the assignment.",
                          )
                        }
                      >
                        Apply guide
                      </Go>
                      <Notice msg={apply.msg} err={apply.err} />
                    </div>
                  )}
                </>
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel
        title="Build a new guide"
        note="Each criterion is something the student must show, with the marks it is worth."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name of the guide" value={name} onChange={setName} max={80} required />
          <Pick
            label="Share with a course (optional)"
            value={shareCourse}
            onChange={setShareCourse}
            options={courses.map((c) => ({ id: c.id, label: c.title }))}
            none="Only me"
            hint="Trainers of that course can then use it."
          />
        </div>
        <ItemsEditor items={items} onChange={setItems} />
        <Go
          busy={create.busy}
          disabled={!valid}
          onClick={() =>
            void create.run(
              `${B}/marking-guide-templates`,
              "POST",
              {
                name: name.trim(),
                courseId: shareCourse || null,
                items: items.map((x) => ({
                  text: x.text.trim(),
                  guidance: x.guidance.trim() || null,
                  marks: num0(x.marks),
                })),
              },
              "Guide saved.",
            )
          }
        >
          Save guide
        </Go>
        <Notice msg={create.msg} err={create.err} />
      </Panel>
      <Panel
        title="Save an assignment’s guide for reuse"
        note="Turns the marking guide already on an assignment into a template."
      >
        <AssignmentPick
          courses={courses}
          courseId={fromCourse}
          setCourseId={setFromCourse}
          assignmentId={fromAssignment}
          setAssignmentId={setFromAssignment}
        />
        <Field label="Name for the template" value={fromName} onChange={setFromName} max={80} />
        <Check
          label="Share it with everyone who teaches this course"
          checked={fromShare}
          onChange={setFromShare}
        />
        <Go
          busy={save.busy}
          disabled={!fromAssignment || !fromName.trim()}
          onClick={() =>
            void save.run(
              `${B}/assignments/${fromAssignment}/guide-template`,
              "POST",
              { name: fromName.trim(), shareWithCourse: fromShare },
              "Template saved.",
            )
          }
        >
          Save as template
        </Go>
        <Notice msg={save.msg} err={save.err} />
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function TrainerGradingDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.grading.tab", "bulk");
  const { courses, busy, err } = useTeachingCourses();
  const open = useGet<unknown>(`${B}/grade-changes/mine`);
  const waiting = asArr<Rec>(open.data, "rows", "requests").filter(
    (r) => str(r.status) === "pending",
  );
  const oldest = waiting
    .map((r) => daysUntil(r.createdAt))
    .filter((d): d is number => d !== null)
    .sort((a, b) => a - b)[0];
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Grading desk"
        intro="Give the same mark to many submissions with a preview, ask for a released grade to be changed, and keep marking guides you can reuse."
      />
      {err && <Banner tone="danger">{err}</Banner>}
      {waiting.length > 0 && (
        <div className="mt-3">
          <Banner
            tone="warn"
            title={`${plural(waiting.length, "grade-change request")} waiting for a decision`}
          >
            {oldest !== undefined && oldest < 0
              ? `The oldest was sent ${Math.abs(oldest)} days ago.`
              : "Sent recently."}
          </Banner>
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Grading">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Grading desk sections" />
          <TabPanel id={tab}>
            {busy && courses.length === 0 ? (
              <p className="text-sm text-ink/60">Loading your courses…</p>
            ) : courses.length === 0 ? (
              <p className="text-sm text-ink/70">
                No courses are assigned to you yet, so there is nothing to grade.
              </p>
            ) : (
              <>
                {tab === "bulk" && <BulkTab courses={courses} />}
                {tab === "change" && <ChangeTab courses={courses} />}
                {tab === "guides" && <GuidesTab courses={courses} />}
              </>
            )}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
