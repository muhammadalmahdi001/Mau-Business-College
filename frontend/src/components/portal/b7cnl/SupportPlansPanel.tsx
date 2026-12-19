// Routes called: GET /registry-b7-cnl/support-plans, /support-plans/students; POST /support-plans, /support-plans/:id/edit|offer|review
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, Ticks, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-cnl";
type Goal = { id: string; goal: string; measure: string; targetDate: string; state: string };
type Adj = { id: string; area: string; arrangement: string; shareWith: string[] };
type Plan = {
  id: string;
  code: string;
  student: string;
  status: string;
  startsOn: string;
  reviewOn: string;
  review: string;
  goals: Goal[];
  adjustments: Adj[];
  studentAgreed: boolean;
  offered?: boolean;
  consentRoles?: string[];
};
type Board = {
  areas: { id: string; label: string }[];
  shareRoles: { id: string; label: string }[];
  decisions: { id: string; label: string }[];
  maxWeeks: number;
  tally: { active: number; drafts: number; overdue: number; finished: number };
  items: Plan[];
};
type NewGoal = { goal: string; measure: string; targetDate: string };
type NewAdj = { area: string; arrangement: string; shareWith: string[] };
const GOAL_STATES = [
  { id: "not_started", label: "Not started" },
  { id: "on_track", label: "On track" },
  { id: "off_track", label: "Off track" },
  { id: "met", label: "Met" },
  { id: "dropped", label: "Dropped" },
];

export default function SupportPlansPanel() {
  const q = useGet<Board>(`${BASE}/support-plans`);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <Banner tone="neutral" title="Keep reasons out of shared adjustments">
            Staff outside counselling only see what to do, never why. A student must agree before
            any adjustment is shared with a role.
          </Banner>
          <FigureRow>
            <Figure label="Active plans" value={d.tally.active} />
            <Figure label="Drafts" value={d.tally.drafts} />
            <Figure
              label="Reviews overdue"
              value={d.tally.overdue}
              tone={d.tally.overdue ? "danger" : undefined}
            />
            <Figure label="Finished" value={d.tally.finished} />
          </FigureRow>
          <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
            {adding ? "Close" : "Start a support plan"}
          </ActionButton>
          {adding && (
            <PlanForm
              d={d}
              existing={null}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No plans in progress.</Empty>}
          {d.items.map((p) => (
            <PlanCard key={p.id} p={p} d={d} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function PlanCard({ p, d, reload }: { p: Plan; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [mode, setMode] = useState<"" | "edit" | "review">("");
  const done = () => {
    setMode("");
    reload();
  };
  const role = (id: string) => d.shareRoles.find((r) => r.id === id)?.label ?? id;
  return (
    <Item
      title={`${p.code} — ${p.student}`}
      sub={`${day(p.startsOn)} to ${day(p.reviewOn)}`}
      badges={
        <>
          <Status s={p.status} />
          {p.review === "overdue" && <Status s="overdue" text="Review overdue" />}
          {p.status === "active" && (
            <Status
              s={p.studentAgreed ? "approved" : "pending"}
              text={p.studentAgreed ? "Student agreed" : "Student not agreed"}
            />
          )}
        </>
      }
      actions={
        <>
          {act.view}
          {p.status === "draft" && (
            <>
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setMode(mode === "edit" ? "" : "edit")}
              >
                Edit
              </button>
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/support-plans/${p.id}/offer`,
                    "POST",
                    {},
                    "The student can now see the plan.",
                  )
                }
              >
                Offer to the student
              </ActionButton>
            </>
          )}
          {p.status === "active" && (
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setMode(mode === "review" ? "" : "review")}
            >
              Review the plan
            </button>
          )}
        </>
      }
    >
      <div>
        <p className="font-medium">Goals</p>
        <ul className="list-disc pl-5">
          {p.goals.map((g) => (
            <li key={g.id}>
              {g.goal}{" "}
              <span className="text-ink/70">
                — measured by {g.measure}, by {day(g.targetDate)}
              </span>{" "}
              <Status s={g.state} />
            </li>
          ))}
        </ul>
      </div>
      {p.adjustments.length > 0 && (
        <div>
          <p className="font-medium">Adjustments</p>
          <ul className="list-disc pl-5">
            {p.adjustments.map((a) => (
              <li key={a.id}>
                {d.areas.find((x) => x.id === a.area)?.label}: {a.arrangement}{" "}
                <span className="text-xs text-ink/70">
                  {a.shareWith.length
                    ? `(shared with ${a.shareWith.map(role).join(", ")})`
                    : "(not shared)"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {mode === "edit" && <PlanForm d={d} existing={p} done={done} />}
      {mode === "review" && <ReviewForm p={p} d={d} done={done} />}
    </Item>
  );
}

function PlanForm({ d, existing, done }: { d: Board; existing: Plan | null; done: () => void }) {
  const stu = useGet<{ items: { id: string; label: string; programme: string }[] }>(
    existing ? null : `${BASE}/support-plans/students`,
  );
  const act = useDo(done);
  const [student, setStudent] = useState("");
  const [start, setStart] = useState(inputDate(0));
  const [review, setReview] = useState(inputDate(42));
  const [goals, setGoals] = useState<NewGoal[]>(
    existing
      ? existing.goals.map((g) => ({
          goal: g.goal,
          measure: g.measure,
          targetDate: g.targetDate.slice(0, 10),
        }))
      : [{ goal: "", measure: "", targetDate: inputDate(40) }],
  );
  const [adjs, setAdjs] = useState<NewAdj[]>(
    existing
      ? existing.adjustments.map((a) => ({
          area: a.area,
          arrangement: a.arrangement,
          shareWith: a.shareWith,
        }))
      : [],
  );
  const weeks = (new Date(review).getTime() - new Date(start).getTime()) / (7 * 86_400_000);
  const why = firstProblem([
    [!existing && !student, "Choose the student."],
    [new Date(review) <= new Date(start), "The review date must be after the start date."],
    [weeks > d.maxWeeks, `A plan can run at most ${d.maxWeeks} weeks before review.`],
    [goals.length === 0, "Add at least one goal."],
    [
      goals.some((g) => g.goal.trim().length < 10),
      "Each goal needs a statement of 10+ characters.",
    ],
    [
      goals.some((g) => g.measure.trim().length < 10),
      "Each goal needs a way of measuring it (10+ characters).",
    ],
    [
      adjs.some((a) => a.arrangement.trim().length < 10),
      "Describe each adjustment in 10+ characters.",
    ],
  ]);
  const goalBody = goals.map((g) => ({
    ...g,
    goal: g.goal.trim(),
    measure: g.measure.trim(),
    targetDate: new Date(`${g.targetDate}T12:00:00`).toISOString(),
  }));
  const adjBody = adjs.map((a) => ({ ...a, arrangement: a.arrangement.trim() }));
  return (
    <Card title={existing ? `Edit ${existing.code}` : "New support plan"}>
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        {!existing && (
          <Loaded q={stu}>
            {(s) => (
              <SelectField
                label="Student"
                blank="Choose a student"
                value={student}
                onChange={setStudent}
                options={asList<{ id: string; label: string }>(s.items)}
              />
            )}
          </Loaded>
        )}
        {!existing && (
          <>
            <DateBox label="Starts" value={start} onChange={setStart} />
            <DateBox
              label={`First review (within ${d.maxWeeks} weeks)`}
              value={review}
              onChange={setReview}
            />
          </>
        )}
      </div>
      <h4 className="mt-4 text-sm font-semibold">Goals</h4>
      {goals.map((g, i) => (
        <div key={i} className="mt-2 grid gap-2 border border-line p-2 sm:grid-cols-3">
          <Field
            label="Goal"
            value={g.goal}
            max={400}
            onChange={(v) => setGoals(goals.map((x, j) => (j === i ? { ...x, goal: v } : x)))}
          />
          <Field
            label="How we will measure it"
            value={g.measure}
            max={400}
            onChange={(v) => setGoals(goals.map((x, j) => (j === i ? { ...x, measure: v } : x)))}
          />
          <DateBox
            label="Target date"
            value={g.targetDate}
            onChange={(v) => setGoals(goals.map((x, j) => (j === i ? { ...x, targetDate: v } : x)))}
          />
          {goals.length > 1 && (
            <button
              type="button"
              className="min-h-[44px] text-left text-sm underline"
              onClick={() => setGoals(goals.filter((_, j) => j !== i))}
            >
              Remove this goal
            </button>
          )}
        </div>
      ))}
      {goals.length < 6 && (
        <button
          type="button"
          className="mt-2 min-h-[44px] text-sm underline"
          onClick={() => setGoals([...goals, { goal: "", measure: "", targetDate: inputDate(40) }])}
        >
          Add a goal
        </button>
      )}
      <h4 className="mt-4 text-sm font-semibold">Adjustments staff should make</h4>
      <p className="text-xs text-ink/60">Say what staff should do, not why.</p>
      {adjs.map((a, i) => (
        <div key={i} className="mt-2 space-y-2 border border-line p-2">
          <SelectField
            label="Area"
            value={a.area}
            options={d.areas}
            onChange={(v) => setAdjs(adjs.map((x, j) => (j === i ? { ...x, area: v } : x)))}
          />
          <Field
            label="What staff should do"
            area
            rows={2}
            max={500}
            value={a.arrangement}
            onChange={(v) => setAdjs(adjs.map((x, j) => (j === i ? { ...x, arrangement: v } : x)))}
          />
          <Ticks
            label="Share with (needs the student's agreement)"
            options={d.shareRoles}
            value={a.shareWith}
            onChange={(v) => setAdjs(adjs.map((x, j) => (j === i ? { ...x, shareWith: v } : x)))}
          />
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setAdjs(adjs.filter((_, j) => j !== i))}
          >
            Remove this adjustment
          </button>
        </div>
      ))}
      {adjs.length < 12 && (
        <button
          type="button"
          className="mt-2 min-h-[44px] text-sm underline"
          onClick={() =>
            setAdjs([
              ...adjs,
              { area: d.areas[0]?.id ?? "attendance", arrangement: "", shareWith: [] },
            ])
          }
        >
          Add an adjustment
        </button>
      )}
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            existing
              ? void act.run(
                  `${BASE}/support-plans/${existing.id}/edit`,
                  "POST",
                  { goals: goalBody, adjustments: adjBody },
                  "Plan updated.",
                )
              : void act.run(
                  `${BASE}/support-plans`,
                  "POST",
                  {
                    studentId: student,
                    startsOn: new Date(`${start}T12:00:00`).toISOString(),
                    reviewOn: new Date(`${review}T12:00:00`).toISOString(),
                    goals: goalBody,
                    adjustments: adjBody,
                  },
                  "Saved as a draft. Offer it to the student when ready.",
                )
          }
        >
          {existing ? "Save changes" : "Save draft"}
        </ActionButton>
      </div>
    </Card>
  );
}

function ReviewForm({ p, d, done }: { p: Plan; d: Board; done: () => void }) {
  const act = useDo(done);
  const [progress, setProgress] = useState<Record<string, string>>(
    Object.fromEntries(p.goals.map((g) => [g.id, g.state])),
  );
  const [decision, setDecision] = useState("continue");
  const [next, setNext] = useState(inputDate(42));
  const continuing = decision === "continue" || decision === "adjust";
  return (
    <Card title="Review this plan">
      {act.view}
      <div className="space-y-3">
        {p.goals.map((g) => (
          <SelectField
            key={g.id}
            label={g.goal}
            value={progress[g.id]}
            options={GOAL_STATES}
            onChange={(v) => setProgress({ ...progress, [g.id]: v })}
          />
        ))}
        <SelectField
          label="Decision"
          value={decision}
          options={d.decisions}
          onChange={setDecision}
        />
        {continuing && <DateBox label="Next review" value={next} onChange={setNext} />}
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${BASE}/support-plans/${p.id}/review`,
              "POST",
              {
                progress,
                decision,
                nextReviewOn: continuing ? new Date(`${next}T12:00:00`).toISOString() : null,
              },
              "Review recorded.",
            )
          }
        >
          Record the review
        </ActionButton>
      </div>
    </Card>
  );
}
