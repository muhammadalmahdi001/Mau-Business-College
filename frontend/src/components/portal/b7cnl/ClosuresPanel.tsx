// Routes called: GET /registry-b7-cnl/closures, /closures/follow-ups; POST /closures/cases/:id/attempts, /closures/cases/:id/close, /closures/:id/review
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, inputDate, useDo } from "../b6shared/b6kit";
import { Status, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-cnl";
type Attempt = { at: string; channel: string; reached: boolean };
type Case = {
  id: string;
  student: string;
  status: string;
  openedAt: string;
  ageDays: number;
  referredTo: string | null;
  attempts: Attempt[];
  noContact: boolean;
  openPlans: number;
};
type Board = {
  reasons: { id: string; label: string; needs: string[] }[];
  checks: { id: string; label: string }[];
  channels: string[];
  items: Case[];
  toReview: { id: string; closedAt: string; reason: string; closedBy: string }[];
};
type Follow = { id: string; requestId: string; followUpOn: string; overdue: boolean };
const CHANNEL: Record<string, string> = {
  phone: "Phone call",
  sms: "Text message",
  email: "Email",
  in_person: "In person",
};

export default function ClosuresPanel() {
  const q = useGet<Board>(`${BASE}/closures`);
  const fu = useGet<{ items: Follow[] }>(`${BASE}/closures/follow-ups`);
  const [open, setOpen] = useState<string | null>(null);
  const reload = () => {
    q.reload();
    fu.reload();
  };
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <Banner tone="neutral" title="Closing a case">
            Only neutral facts are kept here: who, when and why a case closed. Session notes stay in
            the restricted counselling store.
          </Banner>
          <FigureRow>
            <Figure label="Open cases" value={d.items.length} />
            <Figure
              label="Ready to close as “could not reach”"
              value={d.items.filter((c) => c.noContact).length}
            />
            <Figure
              label="Closures waiting for my review"
              value={d.toReview.length}
              tone={d.toReview.length ? "warn" : undefined}
            />
            <Figure
              label="Follow-ups overdue"
              value={(fu.data?.items ?? []).filter((f) => f.overdue).length}
              tone={(fu.data?.items ?? []).some((f) => f.overdue) ? "danger" : undefined}
            />
          </FigureRow>
          {d.toReview.length > 0 && (
            <Card title="Closures selected for a second look" tone="warn">
              <p className="mb-2 text-xs text-ink/70">
                About one closure in ten is checked by another counsellor.
              </p>
              {d.toReview.map((r) => (
                <ReviewRow key={r.id} r={r} d={d} reload={reload} />
              ))}
            </Card>
          )}
          {d.items.length === 0 && <Empty>No open cases.</Empty>}
          {d.items.map((c) => (
            <CaseCard
              key={c.id}
              c={c}
              d={d}
              open={open === c.id}
              toggle={() => setOpen(open === c.id ? null : c.id)}
              reload={() => {
                setOpen(null);
                reload();
              }}
            />
          ))}
          {fu.data && fu.data.items.length > 0 && (
            <Card title="My follow-up contacts">
              <ul className="space-y-1 text-sm">
                {fu.data.items.map((f) => (
                  <li key={f.id} className="flex items-center gap-2">
                    {day(f.followUpOn)} {f.overdue && <Status s="overdue" text="Overdue" />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </Loaded>
  );
}

function ReviewRow({
  r,
  d,
  reload,
}: {
  r: Board["toReview"][number];
  d: Board;
  reload: () => void;
}) {
  const act = useDo(reload);
  const [note, setNote] = useState("");
  return (
    <div className="space-y-2 border-t border-line py-2">
      {act.view}
      <p className="text-sm">
        Closed {when(r.closedAt)} by {r.closedBy}:{" "}
        {d.reasons.find((x) => x.id === r.reason)?.label ?? r.reason}
      </p>
      <Field
        label="Question for the counsellor (needed if you query it)"
        value={note}
        max={800}
        onChange={setNote}
      />
      <div className="flex flex-wrap gap-3">
        <ActionButton
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${BASE}/closures/${r.id}/review`,
              "POST",
              { outcome: "sound", note: "" },
              "Marked as sound.",
            )
          }
        >
          The closure looks sound
        </ActionButton>
        <ActionButton
          kind="warn"
          busy={act.busy}
          disabled={note.trim().length < 20}
          why="Say what to check (20+ characters)."
          onClick={() =>
            void act.run(
              `${BASE}/closures/${r.id}/review`,
              "POST",
              { outcome: "query", note: note.trim() },
              "Question sent.",
            )
          }
        >
          Query it
        </ActionButton>
      </div>
    </div>
  );
}

function CaseCard({
  c,
  d,
  open,
  toggle,
  reload,
}: {
  c: Case;
  d: Board;
  open: boolean;
  toggle: () => void;
  reload: () => void;
}) {
  return (
    <Item
      title={c.student}
      sub={`Open ${c.ageDays} days since ${day(c.openedAt)}`}
      badges={
        <>
          <Status s={c.status} />
          {c.openPlans > 0 && <Status s="pending" text={`${c.openPlans} plan(s) still active`} />}
          {c.noContact && <Status s="medium" text="Could not reach" />}
        </>
      }
      actions={
        <button type="button" className="min-h-[44px] text-sm underline" onClick={toggle}>
          {open ? "Close this panel" : "Record contact or close"}
        </button>
      }
    >
      {c.attempts.length > 0 && (
        <ul className="text-sm">
          {c.attempts.map((a, i) => (
            <li key={i}>
              {when(a.at)} — {CHANNEL[a.channel] ?? a.channel}:{" "}
              {a.reached ? "reached the student" : "no answer"}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="grid gap-4 border-t border-line pt-3 lg:grid-cols-2">
          <AttemptForm c={c} d={d} reload={reload} />
          <CloseForm c={c} d={d} reload={reload} />
        </div>
      )}
    </Item>
  );
}

function AttemptForm({ c, d, reload }: { c: Case; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [date, setDate] = useState(inputDate(0));
  const [ch, setCh] = useState("phone");
  const [reached, setReached] = useState("no");
  return (
    <Card title="Record a contact attempt">
      {act.view}
      <div className="space-y-3">
        <DateBox label="Date" value={date} onChange={setDate} />
        <SelectField
          label="How"
          value={ch}
          onChange={setCh}
          options={d.channels.map((x) => ({ id: x, label: CHANNEL[x] ?? x }))}
        />
        <SelectField
          label="Did you reach the student?"
          value={reached}
          onChange={setReached}
          options={[
            { id: "no", label: "No answer" },
            { id: "yes", label: "Yes, spoke to the student" },
          ]}
        />
        <ActionButton
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${BASE}/closures/cases/${c.id}/attempts`,
              "POST",
              {
                attemptedAt: new Date(`${date}T10:00:00`).toISOString(),
                channel: ch,
                reachedStudent: reached === "yes",
              },
              "Attempt recorded.",
            )
          }
        >
          Save attempt
        </ActionButton>
      </div>
    </Card>
  );
}

function CloseForm({ c, d, reload }: { c: Case; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [reason, setReason] = useState("");
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [follow, setFollow] = useState("");
  const r = d.reasons.find((x) => x.id === reason);
  const missing = r?.needs.find((n) => !ticks[n]);
  const why = firstProblem([
    [!r, "Choose why the case is closing."],
    [!!missing, `Tick “${d.checks.find((x) => x.id === missing)?.label}”.`],
    [
      reason === "no_contact" && !c.noContact,
      "Needs 3 unanswered attempts at least 2 days apart, the last 5+ days ago.",
    ],
    [
      reason === "referred_out" && !c.referredTo,
      "Record the service the student was referred to on the case first.",
    ],
    [!!ticks.followUpOffered && !follow, "Set the follow-up date."],
  ]);
  return (
    <Card title="Close this case">
      {act.view}
      <div className="space-y-3">
        <SelectField
          label="Reason"
          blank="Choose"
          value={reason}
          onChange={(v) => {
            setReason(v);
            setTicks({});
          }}
          options={d.reasons}
        />
        {r && (
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Before closing</legend>
            {d.checks
              .filter((k) => r.needs.includes(k.id) || k.id === "followUpOffered")
              .map((k) => (
                <label key={k.id} className="flex min-h-[36px] items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!ticks[k.id]}
                    onChange={(e) => setTicks({ ...ticks, [k.id]: e.target.checked })}
                  />
                  {k.label}
                </label>
              ))}
          </fieldset>
        )}
        {ticks.followUpOffered && (
          <DateBox label="Follow up on" value={follow} onChange={setFollow} />
        )}
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/closures/cases/${c.id}/close`,
              "POST",
              {
                reason,
                checklist: ticks,
                followUpOn:
                  ticks.followUpOffered && follow
                    ? new Date(`${follow}T12:00:00`).toISOString()
                    : null,
              },
              "Case closed.",
            )
          }
        >
          Close the case
        </ActionButton>
      </div>
    </Card>
  );
}
