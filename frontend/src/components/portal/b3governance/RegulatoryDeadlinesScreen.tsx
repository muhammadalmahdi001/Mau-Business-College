// B3 DIR-016 — regulatory reporting deadlines: who owns each, evidence of filing, repeats, escalation.
// Routes called: GET /registry-b3-governance/regulatory{,/options,/mine,/:id/history}, /people; POST /regulatory, /regulatory/:id/{close,reassign}, /regulatory/escalate
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-governance";
type Opt = { recurrence: { id: string; label: string }[]; regulators: string[] };
type Row = {
  id: string;
  regulator: string;
  obligation: string;
  dueDate: string;
  daysLeft: number;
  band: string;
  recurrence: string;
  owner: string;
  status: string;
  evidenceNote: string | null;
  evidenceUrl: string | null;
  completedAt: string | null;
};
type Cal = {
  counts: { overdue: number; thisWeek: number; thisMonth: number; later: number };
  rows: Row[];
};
const BAND: Record<string, "danger" | "warn" | "ok" | "neutral"> = {
  overdue: "danger",
  this_week: "warn",
  this_month: "warn",
  later: "ok",
  closed: "neutral",
};
const BAND_TEXT: Record<string, string> = {
  overdue: "Overdue",
  this_week: "This week",
  this_month: "This month",
  later: "Later",
  closed: "Closed",
};

export default function RegulatoryDeadlinesScreen() {
  const [tab, setTab] = useState("calendar");
  const opts = useGet<Opt>(`${BASE}/regulatory/options`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Regulatory deadlines"
        intro="Every filing the college owes a regulator, with a named owner. Overdue and three-day warnings go to the owner and the Principal. Filing a repeating obligation creates the next one."
      />
      <Tabs
        label="Deadlines"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "calendar", label: "Calendar" },
          { id: "mine", label: "Mine" },
          { id: "add", label: "Add a deadline" },
        ]}
      />
      {tab === "calendar" && (
        <TabPanel id="calendar">
          <Calendar />
        </TabPanel>
      )}
      {tab === "mine" && (
        <TabPanel id="mine">
          <Mine />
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

function Calendar() {
  const [status, setStatus] = useState("open");
  const q = useGet<Cal>(`${BASE}/regulatory?status=${status}`, [status]);
  const esc = useAction(q.reload);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
          {[
            ["open", "Open"],
            ["submitted", "Filed"],
            ["waived", "Waived"],
            ["all", "All"],
          ].map(([id, l]) => (
            <Chip key={id} on={status === id} onClick={() => setStatus(id)}>
              {l}
            </Chip>
          ))}
        </div>
        <ActionButton
          kind="plain"
          busy={esc.busy}
          onClick={() =>
            void esc.run(
              `${BASE}/regulatory/escalate`,
              "POST",
              undefined,
              "Warnings sent where due.",
            )
          }
        >
          Send warnings now
        </ActionButton>
      </div>
      <Notice msg={esc.msg} err={esc.err} />
      <Loaded q={q} empty={<Empty>No deadlines.</Empty>}>
        {(c) => (
          <>
            <FigureRow>
              <Figure
                label="Overdue"
                value={c.counts.overdue}
                tone={c.counts.overdue ? "danger" : "ok"}
              />
              <Figure
                label="This week"
                value={c.counts.thisWeek}
                tone={c.counts.thisWeek ? "warn" : "ok"}
              />
              <Figure label="This month" value={c.counts.thisMonth} />
              <Figure label="Later" value={c.counts.later} />
            </FigureRow>
            {c.rows.length === 0 ? (
              <Empty>No deadlines here.</Empty>
            ) : (
              <ul className="space-y-3">
                {c.rows.map((r) => (
                  <li key={r.id}>
                    <Item r={r} onDone={q.reload} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function Item({ r, onDone }: { r: Row; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title={`${r.regulator}: ${r.obligation}`}>
      <p className="text-sm">
        <ToneBadge text={BAND_TEXT[r.band]} tone={BAND[r.band]} /> due {when(r.dueDate)}
        {r.status === "open"
          ? ` (${r.daysLeft < 0 ? `${-r.daysLeft} days late` : `${r.daysLeft} days`})`
          : ""}{" "}
        · {r.owner}
        {r.recurrence !== "none" ? ` · repeats ${r.recurrence}` : ""}
      </p>
      {r.status !== "open" && (
        <p className="text-sm text-ink/70">
          {words(r.status)} {when(r.completedAt)}
          {r.evidenceNote ? `: ${r.evidenceNote}` : ""}{" "}
          {r.evidenceUrl && (
            <a className="underline" href={r.evidenceUrl} target="_blank" rel="noopener noreferrer">
              Receipt
            </a>
          )}
        </p>
      )}
      {r.status === "open" && (
        <ActionButton kind="plain" onClick={() => setOpen(!open)}>
          {open ? "Close" : "Close out or reassign"}
        </ActionButton>
      )}
      {open && (
        <Close
          id={r.id}
          onDone={() => {
            setOpen(false);
            onDone();
          }}
        />
      )}
    </Card>
  );
}

function Close({ id, onDone }: { id: string; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [owner, setOwner] = useState<Person | null>(null);
  const act = useAction(onDone);
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <Field
        label="Note"
        value={note}
        onChange={setNote}
        area
        rows={2}
        max={500}
        hint="Waiving needs at least 10 characters of reason."
      />
      <Field
        label="Link to the filing receipt (optional)"
        value={url}
        onChange={setUrl}
        max={400}
      />
      <div className="flex flex-wrap gap-2">
        <ActionButton
          busy={act.busy}
          disabled={note.trim().length < 5 && !url.trim()}
          why="Add a note or a receipt link."
          onClick={() =>
            void act.run(
              `${BASE}/regulatory/${id}/close`,
              "POST",
              { to: "submitted", note, evidenceUrl: url.trim() || null },
              "Marked as filed.",
            )
          }
        >
          Mark as filed
        </ActionButton>
        <ActionButton
          kind="warn"
          busy={act.busy}
          disabled={note.trim().length < 10}
          why="Say why it is waived."
          onClick={() =>
            void act.run(
              `${BASE}/regulatory/${id}/close`,
              "POST",
              { to: "waived", note },
              "Waived.",
            )
          }
        >
          Waive
        </ActionButton>
      </div>
      <div className="border-t pt-2">
        <p className="text-sm font-medium">Reassign {owner ? `to ${owner.name}` : ""}</p>
        <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
        <ActionButton
          kind="plain"
          busy={act.busy}
          disabled={!owner}
          why="Choose the new owner."
          onClick={() =>
            void act.run(
              `${BASE}/regulatory/${id}/reassign`,
              "POST",
              { ownerId: owner?.id },
              "Reassigned.",
            )
          }
        >
          Reassign
        </ActionButton>
      </div>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function Mine() {
  const q = useGet<
    Pick<Row, "id" | "regulator" | "obligation" | "dueDate" | "daysLeft" | "band">[]
  >(`${BASE}/regulatory/mine`);
  return (
    <Loaded q={q} empty={<Empty>No deadlines are yours.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No deadlines are yours.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id}>
                <Card title={`${r.regulator}: ${r.obligation}`}>
                  <p className="text-sm">
                    <ToneBadge text={BAND_TEXT[r.band]} tone={BAND[r.band]} /> due {when(r.dueDate)}
                  </p>
                  <Close id={r.id} onDone={q.reload} />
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
  const [regulator, setRegulator] = useState("");
  const [obligation, setObligation] = useState("");
  const [due, setDue] = useState("");
  const [rec, setRec] = useState("none");
  const [owner, setOwner] = useState<Person | null>(null);
  const act = useAction(() => {
    setObligation("");
    setDue("");
    setOwner(null);
  });
  const why = !regulator
    ? "Choose the regulator."
    : obligation.trim().length < 5
      ? "Describe what must be filed."
      : !due
        ? "Choose the due date."
        : !owner
          ? "Choose the owner."
          : "";
  return (
    <Card title="Add a deadline">
      <div className="space-y-3">
        <SelectField
          label="Regulator"
          value={regulator}
          onChange={setRegulator}
          blank="Choose…"
          options={opts.regulators.map((r) => ({ id: r, label: r }))}
        />
        <Field label="What must be filed" value={obligation} onChange={setObligation} max={300} />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateBox label="Due on" value={due} onChange={setDue} />
          <SelectField label="Repeats" value={rec} onChange={setRec} options={opts.recurrence} />
        </div>
        <div>
          <p className="text-sm font-medium">Owner {owner ? `: ${owner.name}` : ""}</p>
          <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
        </div>
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/regulatory`,
              "POST",
              { regulator, obligation, dueDate: due, recurrence: rec, ownerId: owner?.id },
              "Added. The owner has been told.",
            )
          }
        >
          Add deadline
        </ActionButton>
        <Hint>The owner is notified now and again before the deadline.</Hint>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
