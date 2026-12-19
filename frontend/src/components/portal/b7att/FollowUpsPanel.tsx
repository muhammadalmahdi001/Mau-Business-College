// Routes called: GET /registry-b7-att/follow-ups, /follow-ups/staff, /assessments/placements; POST /follow-ups, /follow-ups/import, /follow-ups/escalate, /follow-ups/:id/finish, /follow-ups/:id/reassign
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-att";
type Fu = {
  id: string;
  source: string;
  sourceType: string;
  action: string;
  student: string;
  employer: string;
  owner: string;
  mine: boolean;
  dueAt: string;
  state: string;
  level: number;
  levelLabel: string;
  shouldBeLevel: number;
  doneAt: string | null;
  doneNote: string | null;
};
type Board = {
  items: Fu[];
  digest: { overdue: number; dueSoon: number; escalated: number };
  canWaive: boolean;
};

export default function FollowUpsPanel() {
  const [mine, setMine] = useState(false);
  const [status, setStatus] = useState("open");
  const q = useGet<Board>(`${BASE}/follow-ups?${mine ? "mine=1&" : ""}status=${status}`);
  const staff = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/follow-ups/staff`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure
              label="Overdue"
              value={d.digest.overdue}
              tone={d.digest.overdue ? "danger" : undefined}
            />
            <Figure
              label="Due in 3 days"
              value={d.digest.dueSoon}
              tone={d.digest.dueSoon ? "warn" : undefined}
            />
            <Figure
              label="Escalated"
              value={d.digest.escalated}
              tone={d.digest.escalated ? "danger" : undefined}
            />
          </FigureRow>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Show"
              value={status}
              onChange={setStatus}
              options={[
                { id: "open", label: "Open" },
                { id: "done", label: "Done" },
                { id: "waived", label: "Waived" },
              ]}
            />
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              Only mine
            </label>
            <ActionButton kind="primary" onClick={() => setAdding(!adding)}>
              {adding ? "Close" : "Add a follow-up"}
            </ActionButton>
            <ActionButton
              kind="plain"
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/follow-ups/import`,
                  "POST",
                  {},
                  "Open visit and incident actions were added.",
                )
              }
            >
              Pull in open visit and incident actions
            </ActionButton>
            <ActionButton
              kind="plain"
              busy={act.busy}
              onClick={() =>
                void act.run(`${BASE}/follow-ups/escalate`, "POST", {}, "Escalations sent.")
              }
            >
              Escalate what is overdue
            </ActionButton>
          </div>
          {adding && (
            <AddForm
              staff={asList<{ id: string; label: string }>(staff.data?.items)}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>Nothing here.</Empty>}
          {d.items.map((f) => (
            <FollowCard
              key={f.id}
              f={f}
              d={d}
              staff={asList<{ id: string; label: string }>(staff.data?.items)}
              reload={q.reload}
            />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function FollowCard({
  f,
  d,
  staff,
  reload,
}: {
  f: Fu;
  d: Board;
  staff: { id: string; label: string }[];
  reload: () => void;
}) {
  const act = useDo(reload);
  const [mode, setMode] = useState<"" | "finish" | "reassign">("");
  const [note, setNote] = useState("");
  const [owner, setOwner] = useState("");
  const open = !f.doneAt;
  return (
    <Item
      title={f.action}
      sub={`${f.student} at ${f.employer} · ${f.source} · owner ${f.owner}`}
      badges={
        <>
          <Status
            s={f.state}
            text={f.state === "overdue" ? `Overdue (due ${day(f.dueAt)})` : `Due ${day(f.dueAt)}`}
          />
          {f.level > 0 && <Status s="high" text={f.levelLabel} />}
          {open && f.shouldBeLevel > f.level && <Status s="medium" text="Escalation due" />}
        </>
      }
      actions={
        open ? (
          <>
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setMode(mode === "finish" ? "" : "finish")}
            >
              Finish
            </button>
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setMode(mode === "reassign" ? "" : "reassign")}
            >
              Reassign
            </button>
          </>
        ) : undefined
      }
    >
      {f.doneNote && <p className="text-ink/70">{f.doneNote}</p>}
      {mode === "finish" && (
        <div className="space-y-2 border-t border-line pt-2">
          {act.view}
          <Field
            label="What happened"
            area
            rows={2}
            max={600}
            hint="At least 15 characters."
            value={note}
            onChange={setNote}
          />
          <div className="flex flex-wrap gap-3">
            <ActionButton
              busy={act.busy}
              disabled={note.trim().length < 15}
              why="Write at least 15 characters."
              onClick={() =>
                void act.run(
                  `${BASE}/follow-ups/${f.id}/finish`,
                  "POST",
                  { kind: "done", note: note.trim() },
                  "Marked done.",
                )
              }
            >
              It is done
            </ActionButton>
            {d.canWaive && (
              <ActionButton
                kind="warn"
                busy={act.busy}
                disabled={note.trim().length < 15}
                why="Say why it is not needed (15+ characters)."
                onClick={() =>
                  void act.run(
                    `${BASE}/follow-ups/${f.id}/finish`,
                    "POST",
                    { kind: "waived", note: note.trim() },
                    "Waived.",
                  )
                }
              >
                Not needed
              </ActionButton>
            )}
          </div>
        </div>
      )}
      {mode === "reassign" && (
        <div className="space-y-2 border-t border-line pt-2">
          {act.view}
          <SelectField
            label="New owner"
            blank="Choose"
            value={owner}
            onChange={setOwner}
            options={staff}
          />
          <ActionButton
            busy={act.busy}
            disabled={!owner}
            why="Choose who takes it."
            onClick={() =>
              void act.run(
                `${BASE}/follow-ups/${f.id}/reassign`,
                "POST",
                { ownerId: owner },
                "Reassigned.",
              )
            }
          >
            Reassign
          </ActionButton>
        </div>
      )}
    </Item>
  );
}

function AddForm({ staff, done }: { staff: { id: string; label: string }[]; done: () => void }) {
  const pl = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/assessments/placements`);
  const act = useDo(done);
  const [placement, setPlacement] = useState("");
  const [action, setAction] = useState("");
  const [due, setDue] = useState(inputDate(7));
  const [owner, setOwner] = useState("");
  const why = firstProblem([
    [!placement, "Choose the placement."],
    [action.trim().length < 15, "Describe what must be done (15+ characters)."],
  ]);
  return (
    <Card title="Add a follow-up">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Loaded q={pl}>
          {(p) => (
            <SelectField
              label="Placement"
              blank="Choose"
              value={placement}
              onChange={setPlacement}
              options={asList<{ id: string; label: string }>(p.items)}
            />
          )}
        </Loaded>
        <SelectField
          label="Owner (you if blank)"
          blank="Me"
          value={owner}
          onChange={setOwner}
          options={staff}
        />
        <DateBox label="Due" value={due} onChange={setDue} />
      </div>
      <div className="mt-3">
        <Field
          label="What must be done"
          area
          rows={2}
          max={400}
          value={action}
          onChange={setAction}
        />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/follow-ups`,
              "POST",
              {
                placementId: placement,
                action: action.trim(),
                dueAt: new Date(`${due}T12:00:00`).toISOString(),
                ownerId: owner || undefined,
              },
              "Follow-up added.",
            )
          }
        >
          Add follow-up
        </ActionButton>
      </div>
    </Card>
  );
}
