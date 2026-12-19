// B3 BRD-016 — which policies are due for review, who owns each, and what each review decided.
// Routes called: GET /registry-b3-governance/policy-reviews{,/options,/policies,/mine,/:id/history}, /people; POST /policy-reviews, /policy-reviews/:id/outcome
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-governance";
type Opt = {
  cycles: { months: number; label: string }[];
  outcomes: { id: string; label: string }[];
};
type Row = {
  id: string;
  policy: string;
  owner: string;
  ownerId: string;
  cycleMonths: number;
  nextReviewAt: string;
  daysLeft: number;
  band: string;
  lastReviewedAt: string | null;
  lastOutcome: string | null;
};
type Board = { counts: { overdue: number; due_soon: number; on_track: number }; rows: Row[] };
type Choice = { id: string; title: string; category: string; version: number; scheduled: boolean };
type Hist = {
  id: string;
  outcome: string;
  note: string;
  previousDue: string;
  newDue: string | null;
  by: string;
  at: string;
};
const BAND: Record<string, "danger" | "warn" | "ok"> = {
  overdue: "danger",
  due_soon: "warn",
  on_track: "ok",
};
const BAND_TEXT: Record<string, string> = {
  overdue: "Overdue",
  due_soon: "Due within 30 days",
  on_track: "On track",
};

export default function PolicyReviewsScreen() {
  const [tab, setTab] = useState("board");
  const opts = useGet<Opt>(`${BASE}/policy-reviews/options`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Policy review schedule"
        intro="Every policy has an owner and a review cycle. Owners are reminded when a review is within 30 days and weekly once it is overdue. Recording a review sets the next date."
      />
      <Tabs
        label="Policy reviews"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "board", label: "Schedule" },
          { id: "mine", label: "Mine" },
          { id: "add", label: "Add a policy" },
        ]}
      />
      {tab === "board" && (
        <TabPanel id="board">
          <Loaded q={opts}>{(o) => <BoardView opts={o} />}</Loaded>
        </TabPanel>
      )}
      {tab === "mine" && (
        <TabPanel id="mine">
          <Loaded q={opts}>{(o) => <Mine opts={o} />}</Loaded>
        </TabPanel>
      )}
      {tab === "add" && (
        <TabPanel id="add">
          <Loaded q={opts}>{(o) => <Add opts={o} />}</Loaded>
        </TabPanel>
      )}
    </div>
  );
}

function BoardView({ opts }: { opts: Opt }) {
  const [band, setBand] = useState("");
  const q = useGet<Board>(`${BASE}/policy-reviews${band ? `?band=${band}` : ""}`, [band]);
  return (
    <Loaded q={q}>
      {(b) => (
        <>
          <FigureRow>
            <Figure
              label="Overdue"
              value={b.counts.overdue}
              tone={b.counts.overdue ? "danger" : "ok"}
            />
            <Figure
              label="Due within 30 days"
              value={b.counts.due_soon}
              tone={b.counts.due_soon ? "warn" : "ok"}
            />
            <Figure label="On track" value={b.counts.on_track} tone="ok" />
          </FigureRow>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {[
              ["", "All"],
              ["overdue", "Overdue"],
              ["due_soon", "Due soon"],
              ["on_track", "On track"],
            ].map(([id, label]) => (
              <Chip key={id} on={band === id} onClick={() => setBand(id)}>
                {label}
              </Chip>
            ))}
          </div>
          {b.rows.length === 0 ? (
            <Empty>No policies are on the schedule.</Empty>
          ) : (
            <ul className="space-y-3">
              {b.rows.map((r) => (
                <li key={r.id}>
                  <PolicyCard r={r} opts={opts} onDone={q.reload} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Loaded>
  );
}

function PolicyCard({ r, opts, onDone }: { r: Row; opts: Opt; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title={r.policy}>
      <p className="text-sm">
        <ToneBadge text={BAND_TEXT[r.band]} tone={BAND[r.band]} /> next review{" "}
        {when(r.nextReviewAt)} ({r.daysLeft < 0 ? `${-r.daysLeft} days late` : `${r.daysLeft} days`}
        ) · owner {r.owner} · every {r.cycleMonths} months
      </p>
      {r.lastReviewedAt && (
        <p className="text-xs text-ink/65">
          Last reviewed {when(r.lastReviewedAt)}
          {r.lastOutcome ? `: ${words(r.lastOutcome)}` : ""}
        </p>
      )}
      <ActionButton kind="plain" onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Record a review and see history"}
      </ActionButton>
      {open && (
        <>
          <Outcome id={r.id} opts={opts} onDone={onDone} />
          <History id={r.id} />
        </>
      )}
    </Card>
  );
}

function Outcome({ id, opts, onDone }: { id: string; opts: Opt; onDone: () => void }) {
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    setOutcome("");
    onDone();
  });
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <SelectField
        label="What did the review decide?"
        value={outcome}
        onChange={setOutcome}
        blank="Choose…"
        options={opts.outcomes}
      />
      <Field
        label="What the review found"
        value={note}
        onChange={setNote}
        area
        rows={3}
        max={1000}
        hint="At least 10 characters. Only the owner or the Principal can record it."
      />
      <ActionButton
        busy={act.busy}
        disabled={!outcome || note.trim().length < 10}
        why={!outcome ? "Choose an outcome." : "Write what the review found."}
        onClick={() =>
          void act.run(
            `${BASE}/policy-reviews/${id}/outcome`,
            "POST",
            { outcome, note },
            "Review recorded. The next date is set.",
          )
        }
      >
        Record review
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function History({ id }: { id: string }) {
  const q = useGet<Hist[]>(`${BASE}/policy-reviews/${id}/history`, [id]);
  return (
    <Loaded q={q} empty={<Empty>No reviews recorded yet.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Hint>No reviews recorded yet.</Hint>
        ) : (
          <ul className="mt-2 divide-y text-sm">
            {rows.map((h) => (
              <li key={h.id} className="py-2">
                <strong>{words(h.outcome)}</strong> · {when(h.at)} · {h.by}
                <br />
                {h.note}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function Mine({ opts }: { opts: Opt }) {
  const q = useGet<Pick<Row, "id" | "policy" | "nextReviewAt" | "daysLeft" | "band">[]>(
    `${BASE}/policy-reviews/mine`,
  );
  return (
    <Loaded q={q} empty={<Empty>You own no policy reviews.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>You own no policy reviews.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id}>
                <Card title={r.policy}>
                  <p className="text-sm">
                    <ToneBadge text={BAND_TEXT[r.band]} tone={BAND[r.band]} /> next review{" "}
                    {when(r.nextReviewAt)}
                  </p>
                  <Outcome id={r.id} opts={opts} onDone={q.reload} />
                </Card>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function Add({ opts }: { opts: Opt }) {
  const choices = useGet<Choice[]>(`${BASE}/policy-reviews/policies`);
  const [docId, setDocId] = useState("");
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState<Person | null>(null);
  const [cycle, setCycle] = useState("12");
  const [next, setNext] = useState("");
  const act = useAction(() => {
    setDocId("");
    setTitle("");
    setOwner(null);
    setNext("");
    choices.reload();
  });
  const why =
    !docId && title.trim().length < 3
      ? "Choose a policy document or type a name."
      : !owner
        ? "Choose the owner."
        : !next
          ? "Choose the next review date."
          : "";
  return (
    <Card title="Put a policy on the schedule">
      <div className="space-y-3">
        <Loaded q={choices}>
          {(c) => (
            <SelectField
              label="Policy document"
              value={docId}
              onChange={setDocId}
              blank="Not in the document library"
              options={c
                .filter((x) => !x.scheduled)
                .map((x) => ({ id: x.id, label: `${x.title} (version ${x.version})` }))}
            />
          )}
        </Loaded>
        {!docId && <Field label="Policy name" value={title} onChange={setTitle} max={160} />}
        <div>
          <p className="text-sm font-medium">Owner {owner ? `: ${owner.name}` : ""}</p>
          <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Review"
            value={cycle}
            onChange={setCycle}
            options={opts.cycles.map((c) => ({ id: String(c.months), label: c.label }))}
          />
          <DateBox label="First review on" value={next} onChange={setNext} />
        </div>
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/policy-reviews`,
              "POST",
              {
                policyDocumentId: docId || null,
                policyTitle: docId ? undefined : title,
                ownerId: owner?.id,
                cycleMonths: Number(cycle),
                nextReviewAt: next,
              },
              "Added to the schedule. The owner has been told.",
            )
          }
        >
          Add to schedule
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
