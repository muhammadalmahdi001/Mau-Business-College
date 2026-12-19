// Routes called: GET /registry-b7-qa/policy-reviews, /policy-reviews/people; POST /policy-reviews/sweep, /policy-reviews/policies/:id/cycle, /policy-reviews/policies/:id/open, /policy-reviews/:id/complete, /policy-reviews/:id/decide
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, Ticks, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Review = {
  id: string;
  reviewer: string;
  reviewerId: string;
  dueAt: string;
  status: string;
  outcome: string | null;
  summary?: string | null;
  revisionPlan?: string | null;
};
type Policy = {
  id: string;
  title: string;
  category: string;
  version: number;
  effectiveDate: string | null;
  cycle: {
    intervalMonths: number;
    owner: string;
    ownerId: string;
    nextReviewAt: string;
    lastReviewedAt: string | null;
    status: string;
    state: string;
  } | null;
  suggestedMonths: number;
  open: Review | null;
  history: {
    outcome: string | null;
    completedAt: string | null;
    reviewer?: string;
    summary?: string | null;
  }[];
};
type Board = {
  items: Policy[];
  outcomes: { id: string; label: string }[];
  consultees: { id: string; label: string }[];
  canManage: boolean;
  tally: { withoutCycle: number; overdue: number; dueSoon: number; inReview: number };
};
type People = { items: { id: string; label: string }[] };

export default function PolicyReviewsPanel() {
  const q = useGet<Board>(`${BASE}/policy-reviews`);
  const people = useGet<People>(`${BASE}/policy-reviews/people`);
  const act = useDo(q.reload);
  const [filter, setFilter] = useState("attention");
  return (
    <Loaded q={q}>
      {(d) => {
        const items = d.items.filter((p) =>
          filter === "all"
            ? true
            : filter === "attention"
              ? !p.cycle || p.cycle.state !== "on_track" || !!p.open
              : filter === "nocycle"
                ? !p.cycle
                : !!p.open,
        );
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure
                label="No review cycle yet"
                value={d.tally.withoutCycle}
                tone={d.tally.withoutCycle ? "warn" : undefined}
              />
              <Figure
                label="Overdue"
                value={d.tally.overdue}
                tone={d.tally.overdue ? "danger" : undefined}
              />
              <Figure label="Due within 60 days" value={d.tally.dueSoon} />
              <Figure label="Being reviewed" value={d.tally.inReview} />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                label="Show"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: "attention", label: "Needs attention" },
                  { id: "nocycle", label: "No review cycle" },
                  { id: "inreview", label: "Being reviewed" },
                  { id: "all", label: "All policies" },
                ]}
              />
              {d.canManage && (
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/policy-reviews/sweep`,
                      "POST",
                      {},
                      "Reviews opened for overdue policies.",
                    )
                  }
                >
                  Open reviews for everything overdue
                </ActionButton>
              )}
            </div>
            {items.length === 0 && <Empty>No policies in this view.</Empty>}
            {items.map((p) => (
              <PolicyCard
                key={p.id}
                p={p}
                d={d}
                people={asList<{ id: string; label: string }>(people.data?.items)}
                reload={q.reload}
              />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function PolicyCard({
  p,
  d,
  people,
  reload,
}: {
  p: Policy;
  d: Board;
  people: { id: string; label: string }[];
  reload: () => void;
}) {
  const [mode, setMode] = useState<"" | "cycle" | "open">("");
  const done = () => {
    setMode("");
    reload();
  };
  return (
    <Item
      title={`${p.title} (version ${p.version})`}
      sub={`${p.category}${p.effectiveDate ? ` · in force since ${day(p.effectiveDate)}` : ""}`}
      badges={
        <>
          {p.cycle ? (
            <Status
              s={p.cycle.state}
              text={
                p.cycle.state === "overdue"
                  ? `Review overdue since ${day(p.cycle.nextReviewAt)}`
                  : `Next review ${day(p.cycle.nextReviewAt)}`
              }
            />
          ) : (
            <Status s="unassessed" text="No review cycle" />
          )}
          {p.open && (
            <Status s={p.open.status} text={`Review ${p.open.status.replace(/_/g, " ")}`} />
          )}
        </>
      }
      actions={
        d.canManage ? (
          <>
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setMode(mode === "cycle" ? "" : "cycle")}
            >
              {p.cycle ? "Change the cycle" : "Set a review cycle"}
            </button>
            {p.cycle && !p.open && (
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setMode(mode === "open" ? "" : "open")}
              >
                Start a review
              </button>
            )}
          </>
        ) : undefined
      }
    >
      {p.cycle && (
        <p>
          Reviewed every {p.cycle.intervalMonths} months. Owner: {p.cycle.owner}.{" "}
          {p.cycle.lastReviewedAt
            ? `Last reviewed ${day(p.cycle.lastReviewedAt)}.`
            : "Never reviewed here."}
        </p>
      )}
      {mode === "cycle" && <CycleForm p={p} people={people} done={done} />}
      {mode === "open" && (
        <OpenForm p={p} people={people} owner={p.cycle?.ownerId ?? ""} done={done} />
      )}
      {p.open && <ReviewWork p={p} r={p.open} d={d} reload={reload} />}
      {p.history.length > 0 && (
        <details>
          <summary className="min-h-[44px] cursor-pointer text-sm underline">Past reviews</summary>
          <ul className="mt-1 space-y-1">
            {p.history.map((h, i) => (
              <li key={i} className="text-sm">
                {day(h.completedAt)} — {h.outcome ?? "recorded"} {h.summary ? `: ${h.summary}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Item>
  );
}

function CycleForm({
  p,
  people,
  done,
}: {
  p: Policy;
  people: { id: string; label: string }[];
  done: () => void;
}) {
  const act = useDo(done);
  const [m, setM] = useState(String(p.cycle?.intervalMonths ?? p.suggestedMonths));
  const [owner, setOwner] = useState(p.cycle?.ownerId ?? "");
  const [first, setFirst] = useState("");
  const why = firstProblem([
    [Number(m) < 6 || Number(m) > 60, "Choose between 6 and 60 months."],
    [!owner, "Choose who owns this policy."],
  ]);
  return (
    <Card title="Review cycle">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberBox
          label="Review every (months)"
          value={m}
          min={6}
          max={60}
          hint={`Suggested for this kind of policy: ${p.suggestedMonths}`}
          onChange={setM}
        />
        <SelectField
          label="Policy owner"
          blank="Choose"
          value={owner}
          options={people}
          onChange={setOwner}
        />
        <DateBox label="First review (optional)" value={first} onChange={setFirst} />
      </div>
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/policy-reviews/policies/${p.id}/cycle`,
              "POST",
              {
                intervalMonths: Number(m),
                ownerId: owner,
                firstReviewAt: first ? new Date(`${first}T12:00:00`).toISOString() : null,
              },
              "Review cycle saved.",
            )
          }
        >
          Save cycle
        </ActionButton>
      </div>
    </Card>
  );
}

function OpenForm({
  p,
  people,
  owner,
  done,
}: {
  p: Policy;
  people: { id: string; label: string }[];
  owner: string;
  done: () => void;
}) {
  const act = useDo(done);
  const [rev, setRev] = useState("");
  const [due, setDue] = useState(inputDate(30));
  const why = firstProblem([
    [!rev, "Choose the reviewer."],
    [rev === owner, "The reviewer must be someone other than the policy owner."],
  ]);
  return (
    <Card title="Start a review">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Reviewer (not the owner)"
          blank="Choose"
          value={rev}
          options={people.filter((x) => x.id !== owner)}
          onChange={setRev}
        />
        <DateBox label="Finish by (within 120 days)" value={due} onChange={setDue} />
      </div>
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/policy-reviews/policies/${p.id}/open`,
              "POST",
              { reviewerId: rev, dueAt: new Date(`${due}T12:00:00`).toISOString() },
              "Review started. The reviewer was told.",
            )
          }
        >
          Start review
        </ActionButton>
      </div>
    </Card>
  );
}

function ReviewWork({ p, r, d, reload }: { p: Policy; r: Review; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [outcome, setOutcome] = useState("reaffirm");
  const [summary, setSummary] = useState("");
  const [consulted, setConsulted] = useState<string[]>([]);
  const [plan, setPlan] = useState("");
  const [due, setDue] = useState(inputDate(60));
  const [note, setNote] = useState("");
  const revising = outcome !== "reaffirm";
  if (r.status === "awaiting_approval")
    return (
      <Card title={`Waiting for approval — ${r.outcome}`}>
        {act.view}
        <p className="text-sm">{r.summary}</p>
        {r.revisionPlan && <p className="text-sm">Plan: {r.revisionPlan}</p>}
        <Field
          label="Note (needed to send back)"
          area
          rows={2}
          max={800}
          value={note}
          onChange={setNote}
        />
        <div className="mt-2 flex flex-wrap gap-3">
          <ActionButton
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/policy-reviews/${r.id}/decide`,
                "POST",
                { decision: "approve", note: note.trim() },
                "Approved.",
              )
            }
          >
            Approve
          </ActionButton>
          <ActionButton
            kind="warn"
            busy={act.busy}
            disabled={note.trim().length < 10}
            why="Say what must change (10+ characters)."
            onClick={() =>
              void act.run(
                `${BASE}/policy-reviews/${r.id}/decide`,
                "POST",
                { decision: "return", note: note.trim() },
                "Sent back to the reviewer.",
              )
            }
          >
            Send back
          </ActionButton>
        </div>
        <p className="mt-1 text-xs text-ink/60">
          Only the Principal or Deputy Principal can approve a revision or retirement.
        </p>
      </Card>
    );
  const why = firstProblem([
    [summary.trim().length < 50, "Summarise what you checked in at least 50 characters."],
    [consulted.length === 0, "Tick at least one group you consulted."],
    [revising && plan.trim().length < 30, "Describe the revision plan (30+ characters)."],
  ]);
  return (
    <Card title={`Review by ${r.reviewer}, due ${day(r.dueAt)}`}>
      {act.view}
      <p className="text-xs text-ink/60">
        Only the named reviewer can complete this. Policy: {p.title}.
      </p>
      <div className="mt-2 space-y-3">
        <SelectField label="Outcome" value={outcome} options={d.outcomes} onChange={setOutcome} />
        <Field
          label="What you checked and found"
          area
          rows={3}
          max={2000}
          value={summary}
          onChange={setSummary}
        />
        <Ticks
          label="Who was consulted"
          options={d.consultees}
          value={consulted}
          onChange={setConsulted}
        />
        {revising && (
          <>
            <Field label="Revision plan" area rows={2} max={2000} value={plan} onChange={setPlan} />
            <DateBox label="Revision finished by" value={due} onChange={setDue} />
          </>
        )}
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/policy-reviews/${r.id}/complete`,
              "POST",
              {
                outcome,
                summary: summary.trim(),
                consulted,
                revisionPlan: revising ? plan.trim() : null,
                revisionDue: revising ? new Date(`${due}T12:00:00`).toISOString() : null,
              },
              revising ? "Sent for approval." : "Review recorded.",
            )
          }
        >
          Complete review
        </ActionButton>
      </div>
    </Card>
  );
}
