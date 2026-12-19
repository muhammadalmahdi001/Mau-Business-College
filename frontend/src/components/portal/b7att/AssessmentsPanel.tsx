// Routes called: GET /registry-b7-att/assessments, /assessments/placements; POST /assessments, /assessments/:id/confirm|reschedule|cancel|record, /assessments/sweep-missed
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-att";
type A = {
  id: string;
  placementId: string;
  kind: string;
  student: string;
  employer: string;
  assessor: string;
  mine: boolean;
  scheduledAt: string;
  durationMin: number;
  mode: string;
  status: string;
  confirmed: boolean;
  rescheduleCount: number;
  outcome: string | null;
  score: number | null;
  note: string | null;
};
type Board = {
  kinds: { id: string; label: string }[];
  modes: { id: string; label: string }[];
  limits: { maxReschedules: number; noticeDays: number };
  items: A[];
  tally: { upcoming: number; unconfirmed: number; missed: number; done: number };
};
const OUTCOMES = [
  { id: "competent", label: "Competent" },
  { id: "not_yet_competent", label: "Not yet competent" },
  { id: "deferred", label: "Could not be completed" },
];

export default function AssessmentsPanel({ mineOnly = false }: { mineOnly?: boolean }) {
  const q = useGet<Board>(`${BASE}/assessments`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState("upcoming");
  return (
    <Loaded q={q}>
      {(d) => {
        const list = d.items.filter((a) => {
          if (mineOnly && !a.mine) return false;
          if (view === "all") return true;
          if (view === "upcoming") return ["planned", "confirmed"].includes(a.status);
          return a.status === view;
        });
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Upcoming" value={d.tally.upcoming} />
              <Figure
                label="Not yet confirmed"
                value={d.tally.unconfirmed}
                tone={d.tally.unconfirmed ? "warn" : undefined}
              />
              <Figure
                label="Missed"
                value={d.tally.missed}
                tone={d.tally.missed ? "danger" : undefined}
              />
              <Figure label="Done" value={d.tally.done} />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                label="Show"
                value={view}
                onChange={setView}
                options={[
                  { id: "upcoming", label: "Upcoming" },
                  { id: "missed", label: "Missed" },
                  { id: "done", label: "Done" },
                  { id: "cancelled", label: "Cancelled" },
                  { id: "all", label: "Everything" },
                ]}
              />
              <ActionButton kind="primary" onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Schedule an assessment"}
              </ActionButton>
              {!mineOnly && (
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/assessments/sweep-missed`,
                      "POST",
                      {},
                      "Past sessions with no record were marked missed.",
                    )
                  }
                >
                  Mark past sessions with no result as missed
                </ActionButton>
              )}
            </div>
            {adding && (
              <ScheduleForm
                d={d}
                done={() => {
                  setAdding(false);
                  q.reload();
                }}
              />
            )}
            {list.length === 0 && <Empty>No assessments in this view.</Empty>}
            {list.map((a) => (
              <AssessmentCard key={a.id} a={a} d={d} reload={q.reload} />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function ScheduleForm({ d, done }: { d: Board; done: () => void }) {
  const pl = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/assessments/placements`);
  const act = useDo(done);
  const [f, setF] = useState({
    placement: "",
    kind: d.kinds[0]?.id ?? "mid",
    date: inputDate(d.limits.noticeDays + 2),
    time: "10:00",
    mode: d.modes[0]?.id ?? "on_site",
    mins: "60",
  });
  const early =
    new Date(`${f.date}T${f.time}:00`).getTime() < Date.now() + d.limits.noticeDays * 86_400_000;
  const why = firstProblem([
    [!f.placement, "Choose the placement."],
    [early, `Give at least ${d.limits.noticeDays} days notice.`],
    [Number(f.mins) < 15, "Allow at least 15 minutes."],
  ]);
  return (
    <Card title="Schedule an assessment">
      {act.view}
      <p className="mb-2 text-xs text-ink/60">
        You must hold a current assessor authorisation. Mid-placement reviews fall in the middle of
        the placement; final assessments need enough logbook entries and supervisor feedback.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Loaded q={pl}>
          {(p) => (
            <SelectField
              label="Placement"
              blank="Choose"
              value={f.placement}
              onChange={(v) => setF({ ...f, placement: v })}
              options={asList<{ id: string; label: string }>(p.items)}
            />
          )}
        </Loaded>
        <SelectField
          label="Type"
          value={f.kind}
          onChange={(v) => setF({ ...f, kind: v })}
          options={d.kinds}
        />
        <SelectField
          label="Where"
          value={f.mode}
          onChange={(v) => setF({ ...f, mode: v })}
          options={d.modes}
        />
        <DateBox label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
        <Field label="Time" type="time" value={f.time} onChange={(v) => setF({ ...f, time: v })} />
        <NumberBox
          label="Minutes"
          value={f.mins}
          min={15}
          max={240}
          onChange={(v) => setF({ ...f, mins: v })}
        />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/assessments`,
              "POST",
              {
                placementId: f.placement,
                kind: f.kind,
                at: new Date(`${f.date}T${f.time}:00`).toISOString(),
                mode: f.mode,
                durationMin: Number(f.mins),
              },
              "Assessment scheduled.",
            )
          }
        >
          Schedule
        </ActionButton>
      </div>
    </Card>
  );
}

function AssessmentCard({ a, d, reload }: { a: A; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [mode, setMode] = useState<"" | "resched" | "record">("");
  const open = ["planned", "confirmed"].includes(a.status);
  const past = new Date(a.scheduledAt).getTime() < Date.now();
  return (
    <Item
      title={`${d.kinds.find((k) => k.id === a.kind)?.label ?? a.kind} — ${a.student}`}
      sub={`${a.employer} · ${when(a.scheduledAt)} · ${a.durationMin} min · assessor ${a.assessor}`}
      badges={
        <>
          <Status s={a.status} />
          {open && !a.confirmed && <Status s="pending" text="Employer not confirmed" />}
          {a.outcome && (
            <Status
              s={a.outcome === "competent" ? "approved" : "medium"}
              text={OUTCOMES.find((o) => o.id === a.outcome)?.label ?? a.outcome}
            />
          )}
        </>
      }
      actions={
        open && a.mine ? (
          <>
            {act.view}
            {!a.confirmed && (
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/assessments/${a.id}/confirm`, "POST", {}, "Confirmed.")
                }
              >
                Mark confirmed
              </ActionButton>
            )}
            {!past && (
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setMode(mode === "resched" ? "" : "resched")}
              >
                Reschedule ({d.limits.maxReschedules - a.rescheduleCount} left)
              </button>
            )}
            {past && (
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setMode(mode === "record" ? "" : "record")}
              >
                Record the result
              </button>
            )}
            <ReasonAction
              label="Cancel"
              min={10}
              busy={act.busy}
              placeholder="Why is it cancelled?"
              onGo={(reason) =>
                void act.run(`${BASE}/assessments/${a.id}/cancel`, "POST", { reason }, "Cancelled.")
              }
            />
          </>
        ) : undefined
      }
    >
      {a.note && (
        <p>
          {a.score !== null && <span className="font-medium">{a.score}% — </span>}
          {a.note}
        </p>
      )}
      {mode === "resched" && (
        <Resched
          a={a}
          d={d}
          done={() => {
            setMode("");
            reload();
          }}
        />
      )}
      {mode === "record" && (
        <Record
          a={a}
          done={() => {
            setMode("");
            reload();
          }}
        />
      )}
    </Item>
  );
}

function Resched({ a, d, done }: { a: A; d: Board; done: () => void }) {
  const act = useDo(done);
  const [date, setDate] = useState(inputDate(d.limits.noticeDays + 3));
  const [reason, setReason] = useState("");
  const why = firstProblem([[reason.trim().length < 10, "Give the reason (10+ characters)."]]);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <DateBox label="New date" value={date} onChange={setDate} />
      <Field label="Reason" value={reason} max={300} onChange={setReason} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/assessments/${a.id}/reschedule`,
            "POST",
            {
              at: new Date(
                `${date}T${new Date(a.scheduledAt).toISOString().slice(11, 16)}:00`,
              ).toISOString(),
              reason: reason.trim(),
            },
            "Rescheduled.",
          )
        }
      >
        Move it
      </ActionButton>
    </div>
  );
}

function Record({ a, done }: { a: A; done: () => void }) {
  const act = useDo(done);
  const [outcome, setOutcome] = useState("competent");
  const [score, setScore] = useState("");
  const [note, setNote] = useState("");
  const why = firstProblem([
    [
      score !== "" && (Number(score) < 0 || Number(score) > 100),
      "The score must be between 0 and 100.",
    ],
    [note.trim().length < 40, "Describe what the learner did, in 40+ characters."],
  ]);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <SelectField label="Outcome" value={outcome} onChange={setOutcome} options={OUTCOMES} />
      <NumberBox label="Score (optional, %)" value={score} min={0} max={100} onChange={setScore} />
      <Field label="Evidence observed" area rows={3} max={2000} value={note} onChange={setNote} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/assessments/${a.id}/record`,
            "POST",
            { outcome, score: score === "" ? null : Number(score), note: note.trim() },
            "Result recorded.",
          )
        }
      >
        Save result
      </ActionButton>
    </div>
  );
}
