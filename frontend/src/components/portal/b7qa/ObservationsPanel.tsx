// Routes called: GET /registry-b7-qa/observations, /observations/trainers; POST /observations, /observations/:id/save|share|respond|actions|close, /observations/chase, /observation-actions/:id/done
import { useState } from "react";
import { Loaded, useGet, when, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem, n1 } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Criterion = { id: string; label: string; hint: string };
type Action = {
  id: string;
  action: string;
  dueAt: string;
  doneAt: string | null;
  doneNote: string | null;
  late: boolean;
};
type Obs = {
  id: string;
  code: string;
  trainer: string;
  trainerUserId: string;
  observer: string;
  unitLabel: string;
  mode: string;
  observedAt: string;
  durationMin: number;
  scores: Record<string, number>;
  comments: Record<string, string>;
  strengths: string;
  improvements: string;
  overall: number | null;
  band: string | null;
  status: string;
  sharedAt: string | null;
  acknowledgedAt: string | null;
  trainerComment: string | null;
  reobserveBy: string | null;
  actions: Action[];
};
type Board = {
  items: Obs[];
  canObserve: boolean;
  criteria: Criterion[];
  modes: { id: string; label: string }[];
  bands: { id: string; label: string; min: number }[];
  tally: {
    shared: number;
    unacknowledged: number;
    disputed: number;
    actionsLate: number;
    reobserveDue: number;
  };
  averages: { id: string; label: string; average: number | null }[];
};
const SCORES = [
  { id: "0", label: "Not seen" },
  { id: "1", label: "1 — Inadequate" },
  { id: "2", label: "2 — Needs improvement" },
  { id: "3", label: "3 — Good" },
  { id: "4", label: "4 — Outstanding" },
];
const bandLabel = (d: Board, id: string | null) =>
  d.bands.find((b) => b.id === id)?.label ?? "Not rated";

export default function ObservationsPanel({ mine = false }: { mine?: boolean }) {
  const q = useGet<Board>(`${BASE}/observations`);
  const act = useDo(q.reload);
  const [editing, setEditing] = useState<Obs | "new" | null>(null);
  const [filter, setFilter] = useState("all");
  return (
    <Loaded q={q}>
      {(d) => {
        const items = d.items.filter((o) => filter === "all" || o.status === filter);
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Shared with trainers" value={d.tally.shared} />
              <Figure
                label="Waiting for the trainer"
                value={d.tally.unacknowledged}
                tone={d.tally.unacknowledged ? "warn" : undefined}
              />
              <Figure
                label="Disputed"
                value={d.tally.disputed}
                tone={d.tally.disputed ? "danger" : undefined}
              />
              <Figure
                label="Late actions"
                value={d.tally.actionsLate}
                tone={d.tally.actionsLate ? "danger" : undefined}
              />
              <Figure
                label="Re-observation due"
                value={d.tally.reobserveDue}
                tone={d.tally.reobserveDue ? "warn" : undefined}
              />
            </FigureRow>
            {!mine && d.averages.length > 0 && (
              <Card title="Average score by criterion (shared observations)">
                <ul className="grid gap-1 sm:grid-cols-2">
                  {d.averages.map((a) => (
                    <li key={a.id} className="flex justify-between gap-3 text-sm">
                      <span>{a.label}</span>
                      <span className="tabular-nums">
                        {a.average === null ? "—" : n1(a.average)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <div className="flex flex-wrap items-end gap-3">
              {d.canObserve && (
                <ActionButton kind="primary" onClick={() => setEditing(editing ? null : "new")}>
                  {editing ? "Close the form" : "Record an observation"}
                </ActionButton>
              )}
              {d.canObserve && (
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(`${BASE}/observations/chase`, "POST", {}, "Reminders sent.")
                  }
                >
                  Remind trainers who have not replied
                </ActionButton>
              )}
              <SelectField
                label="Show"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: "all", label: "Everything" },
                  { id: "draft", label: "Drafts" },
                  { id: "shared", label: "Shared" },
                  { id: "closed", label: "Closed" },
                ]}
              />
            </div>
            {editing && (
              <ObsForm
                d={d}
                existing={editing === "new" ? null : editing}
                done={() => {
                  setEditing(null);
                  q.reload();
                }}
              />
            )}
            {items.length === 0 && (
              <Empty>
                {mine
                  ? "Nobody has shared an observation of your teaching yet."
                  : "No observations match this view."}
              </Empty>
            )}
            {items.map((o) => (
              <ObsCard
                key={o.id}
                o={o}
                d={d}
                mine={mine}
                onEdit={() => setEditing(o)}
                reload={q.reload}
              />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function ObsCard({
  o,
  d,
  mine,
  onEdit,
  reload,
}: {
  o: Obs;
  d: Board;
  mine: boolean;
  onEdit: () => void;
  reload: () => void;
}) {
  const act = useDo(reload);
  const [adding, setAdding] = useState(false);
  const shared = o.status !== "draft";
  const needsAction = o.band === "inadequate" || o.band === "requires_improvement";
  const answered = !!o.acknowledgedAt || !!o.trainerComment;
  return (
    <Item
      title={`${o.code} — ${o.trainer}`}
      sub={`${o.unitLabel} · ${day(o.observedAt)} · ${o.durationMin} min · observed by ${o.observer}`}
      badges={
        <>
          <Status s={o.status} />
          {o.band && <Status s={o.band} text={`${bandLabel(d, o.band)} (${n1(o.overall)})`} />}
          {shared && !answered && <Status s="pending" text="Trainer has not replied" />}
          {o.status === "shared" && o.trainerComment && !o.acknowledgedAt && (
            <Status s="disputed" text="Disputed by trainer" />
          )}
        </>
      }
      actions={
        <>
          {act.view}
          {!mine && o.status === "draft" && d.canObserve && (
            <>
              <button type="button" className="min-h-[44px] text-sm underline" onClick={onEdit}>
                Edit
              </button>
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/observations/${o.id}/share`,
                    "POST",
                    {},
                    "Shared with the trainer.",
                  )
                }
              >
                Share with trainer
              </ActionButton>
            </>
          )}
          {!mine && o.status === "shared" && d.canObserve && (
            <>
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setAdding(!adding)}
              >
                {adding ? "Cancel" : "Add an agreed action"}
              </button>
              <ActionButton
                kind="plain"
                busy={act.busy}
                disabled={!answered || (needsAction && o.actions.length === 0)}
                why={
                  !answered
                    ? "The trainer has not replied yet."
                    : "A rating below Good needs at least one agreed action."
                }
                onClick={() =>
                  void act.run(
                    `${BASE}/observations/${o.id}/close`,
                    "POST",
                    {},
                    "Observation closed.",
                  )
                }
              >
                Close observation
              </ActionButton>
            </>
          )}
        </>
      }
    >
      <ul className="grid gap-1 sm:grid-cols-2">
        {d.criteria.map((c) => (
          <li key={c.id} className="text-sm">
            <span className="font-medium">{c.label}:</span>{" "}
            {o.scores[c.id] ? SCORES[o.scores[c.id]].label : "Not seen"}
            {o.comments[c.id] && (
              <span className="block text-xs text-ink/70">{o.comments[c.id]}</span>
            )}
          </li>
        ))}
      </ul>
      <p>
        <span className="font-medium">Went well:</span> {o.strengths}
      </p>
      <p>
        <span className="font-medium">To improve:</span> {o.improvements}
      </p>
      {o.reobserveBy && (
        <p className="text-xs text-ink/70">Observe again by {day(o.reobserveBy)}.</p>
      )}
      {o.trainerComment && (
        <p className="border-l-2 border-line pl-2 text-ink/80">
          Trainer's reply{o.acknowledgedAt ? ` (${when(o.acknowledgedAt)})` : ""}:{" "}
          {o.trainerComment}
        </p>
      )}
      {mine && o.status === "shared" && !answered && <Respond o={o} reload={reload} />}
      {o.actions.length > 0 && (
        <div>
          <p className="font-medium">Agreed actions</p>
          <ul className="space-y-2">
            {o.actions.map((a) => (
              <li key={a.id} className="border border-line p-2">
                <p>{a.action}</p>
                <p className="text-xs text-ink/70">
                  Due {day(a.dueAt)}
                  {a.doneAt ? ` · done ${day(a.doneAt)}: ${a.doneNote ?? ""}` : ""}
                  {a.late && !a.doneAt ? " · late" : ""}
                </p>
                {!a.doneAt && o.status !== "closed" && <DoneAction id={a.id} reload={reload} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding && (
        <AddAction
          id={o.id}
          done={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </Item>
  );
}

function Respond({ o, reload }: { o: Obs; reload: () => void }) {
  const act = useDo(reload);
  const [c, setC] = useState("");
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <Field
        label="Your reply (needed if you disagree)"
        area
        rows={2}
        value={c}
        max={1500}
        onChange={setC}
      />
      <div className="flex flex-wrap items-start gap-3">
        <ActionButton
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${BASE}/observations/${o.id}/respond`,
              "POST",
              { kind: "acknowledge", comment: c.trim() },
              "Thank you. Your reply was recorded.",
            )
          }
        >
          I have read this
        </ActionButton>
        <ActionButton
          kind="warn"
          busy={act.busy}
          disabled={c.trim().length < 20}
          why="Say what you disagree with (20 characters or more)."
          onClick={() =>
            void act.run(
              `${BASE}/observations/${o.id}/respond`,
              "POST",
              { kind: "dispute", comment: c.trim() },
              "Your disagreement was recorded for the quality officer.",
            )
          }
        >
          I disagree
        </ActionButton>
      </div>
    </div>
  );
}

function AddAction({ id, done }: { id: string; done: () => void }) {
  const act = useDo(done);
  const [a, setA] = useState("");
  const [due, setDue] = useState(inputDate(14));
  const why = firstProblem([
    [a.trim().length < 15, "Describe the action in at least 15 characters."],
  ]);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <Field label="Agreed action" area rows={2} max={600} value={a} onChange={setA} />
      <DateBox label="Due" value={due} onChange={setDue} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/observations/${id}/actions`,
            "POST",
            { action: a.trim(), dueAt: new Date(`${due}T12:00:00`).toISOString() },
            "Action added.",
          )
        }
      >
        Add action
      </ActionButton>
    </div>
  );
}

function DoneAction({ id, reload }: { id: string; reload: () => void }) {
  const act = useDo(reload);
  return (
    <div className="mt-1">
      {act.view}
      <ReasonAction
        label="Mark this done"
        min={15}
        kind="primary"
        placeholder="What was done?"
        busy={act.busy}
        onGo={(note) =>
          void act.run(`${BASE}/observation-actions/${id}/done`, "POST", { note }, "Marked done.")
        }
      />
    </div>
  );
}

function ObsForm({ d, existing, done }: { d: Board; existing: Obs | null; done: () => void }) {
  const tr = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/observations/trainers`);
  const act = useDo(done);
  const [f, setF] = useState({
    trainerUserId: existing?.trainerUserId ?? "",
    unitLabel: existing?.unitLabel ?? "",
    mode: existing?.mode ?? d.modes[0]?.id ?? "in_person",
    date: existing ? existing.observedAt.slice(0, 10) : inputDate(0),
    duration: String(existing?.durationMin ?? 60),
    strengths: existing?.strengths ?? "",
    improvements: existing?.improvements ?? "",
  });
  const [scores, setScores] = useState<Record<string, number>>(existing?.scores ?? {});
  const [comments, setComments] = useState<Record<string, string>>(existing?.comments ?? {});
  const low = d.criteria.filter((c) => (scores[c.id] ?? 0) > 0 && scores[c.id] <= 2);
  const why = firstProblem([
    [!f.trainerUserId, "Choose the trainer."],
    [f.unitLabel.trim().length < 5, "Say which lesson or unit you observed."],
    [Number(f.duration) < 15, "Enter the length of the observation in minutes."],
    [d.criteria.every((c) => !scores[c.id]), "Score at least one criterion."],
    [f.strengths.trim().length < 20, "Describe what went well (20 characters or more)."],
    [f.improvements.trim().length < 20, "Describe what to improve (20 characters or more)."],
  ]);
  const body = () => ({
    trainerUserId: f.trainerUserId,
    unitLabel: f.unitLabel.trim(),
    mode: f.mode,
    observedAt: new Date(`${f.date}T09:00:00`).toISOString(),
    durationMin: Number(f.duration),
    scores,
    comments,
    strengths: f.strengths.trim(),
    improvements: f.improvements.trim(),
  });
  return (
    <Card title={existing ? `Edit ${existing.code}` : "Record an observation"}>
      {act.view}
      <Banner tone="neutral" title="Before you start">
        Nothing is visible to the trainer until you choose Share. Scores of 2 or lower need a
        written reason before you can share.
      </Banner>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Loaded q={tr}>
          {(t) => (
            <SelectField
              label="Trainer observed"
              blank="Choose a trainer"
              value={f.trainerUserId}
              onChange={(v) => setF({ ...f, trainerUserId: v })}
              options={asList<{ id: string; label: string }>(t.items)}
            />
          )}
        </Loaded>
        <Field
          label="Lesson or unit"
          value={f.unitLabel}
          max={200}
          onChange={(v) => setF({ ...f, unitLabel: v })}
        />
        <SelectField
          label="Where it took place"
          value={f.mode}
          options={d.modes}
          onChange={(v) => setF({ ...f, mode: v })}
        />
        <DateBox label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
        <NumberBox
          label="Minutes observed"
          value={f.duration}
          min={15}
          max={240}
          onChange={(v) => setF({ ...f, duration: v })}
        />
      </div>
      <div className="mt-4 space-y-3">
        {d.criteria.map((c) => (
          <div key={c.id} className="grid gap-2 sm:grid-cols-[1fr_220px]">
            <div>
              <p className="text-sm font-medium">{c.label}</p>
              <p className="text-xs text-ink/60">{c.hint}</p>
            </div>
            <SelectField
              label={`Score for ${c.label}`}
              value={String(scores[c.id] ?? 0)}
              options={SCORES}
              onChange={(v) => setScores({ ...scores, [c.id]: Number(v) })}
            />
            {(scores[c.id] ?? 0) > 0 && scores[c.id] <= 2 && (
              <div className="sm:col-span-2">
                <Field
                  label={`Why ${c.label.toLowerCase()} was scored ${scores[c.id]}`}
                  area
                  rows={2}
                  max={600}
                  hint="At least 20 characters. The trainer will read this."
                  value={comments[c.id] ?? ""}
                  onChange={(v) => setComments({ ...comments, [c.id]: v })}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      {low.length > 0 && (
        <p className="mt-2 text-xs text-ink/70">
          {low.length} criterion(s) scored 2 or lower. Each needs a written reason before sharing.
        </p>
      )}
      <div className="mt-3 space-y-3">
        <Field
          label="What went well"
          area
          max={2000}
          value={f.strengths}
          onChange={(v) => setF({ ...f, strengths: v })}
        />
        <Field
          label="What to improve"
          area
          max={2000}
          value={f.improvements}
          onChange={(v) => setF({ ...f, improvements: v })}
        />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              existing ? `${BASE}/observations/${existing.id}/save` : `${BASE}/observations`,
              "POST",
              body(),
              "Saved as a draft.",
            )
          }
        >
          Save draft
        </ActionButton>
      </div>
    </Card>
  );
}
