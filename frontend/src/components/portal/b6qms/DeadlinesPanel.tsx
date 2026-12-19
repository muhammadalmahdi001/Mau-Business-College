// Routes called: GET /registry-b6-qms/deadlines?year=&month=, /objectives/owners; POST /deadlines, /deadlines/warn, /deadlines/:id/submit|waive|reassign
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-qms";
type Dl = {
  id: string;
  code: string;
  body: string;
  obligation: string;
  cadence: string;
  dueAt: string;
  owner: string;
  ownerId: string;
  leadDays: number;
  status: string;
  submittedAt: string | null;
  submittedRef: string | null;
  evidenceNote: string | null;
  mine: boolean;
  state: string;
  days: number;
};
type Board = {
  items: Dl[];
  month: {
    year: number;
    month: number;
    items: {
      id: string;
      code: string;
      body: string;
      obligation: string;
      dueAt: string;
      state: string;
    }[];
  };
  bodies: string[];
  cadences: { id: string; label: string }[];
  canManage: boolean;
  tally: { overdue: number; urgent: number; approaching: number; submitted: number };
};
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const tone = (s: string) =>
  (s === "overdue" ? "danger" : s === "urgent" ? "warn" : s === "submitted" ? "ok" : "neutral") as
    | "danger"
    | "warn"
    | "ok"
    | "neutral";

export default function DeadlinesPanel() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const q = useGet<Board>(`${BASE}/deadlines?year=${ym.y}&month=${ym.m}`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const step = (n: number) => {
    const d = new Date(ym.y, ym.m + n, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() });
  };
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure
              label="Overdue"
              value={d.tally.overdue}
              tone={d.tally.overdue ? "danger" : undefined}
            />
            <Figure
              label="Within a week"
              value={d.tally.urgent}
              tone={d.tally.urgent ? "warn" : undefined}
            />
            <Figure label="Approaching" value={d.tally.approaching} />
            <Figure label="Submitted" value={d.tally.submitted} />
          </FigureRow>
          <div className="flex flex-wrap gap-3">
            {d.canManage && (
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Add an obligation"}
              </ActionButton>
            )}
            {d.canManage && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() => void act.run(`${BASE}/deadlines/warn`, "POST", {}, "Owners warned.")}
              >
                Warn owners now
              </ActionButton>
            )}
          </div>
          {adding && (
            <Add
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          <Card title={`${MONTHS[ym.m]} ${ym.y}`}>
            <div className="flex gap-3">
              <button type="button" className="min-h-[44px] underline" onClick={() => step(-1)}>
                Previous month
              </button>
              <button type="button" className="min-h-[44px] underline" onClick={() => step(1)}>
                Next month
              </button>
            </div>
            {d.month.items.length === 0 ? (
              <p className="text-sm text-ink/60">Nothing due this month.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {d.month.items.map((m) => (
                  <li key={m.id}>
                    <strong>{day(m.dueAt)}</strong> — {m.body}: {m.obligation}{" "}
                    <ToneBadge text={words(m.state)} tone={tone(m.state)} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <h2 className="text-lg font-semibold">All obligations</h2>
          {d.items.length === 0 && <Empty>No obligations recorded.</Empty>}
          {d.items.map((x) => (
            <Item
              key={x.id}
              title={`${x.body}: ${x.obligation}`}
              sub={`${x.code} · due ${day(x.dueAt)} · ${words(x.cadence)} · owner ${x.owner}`}
              badges={
                <ToneBadge
                  text={
                    x.status === "upcoming"
                      ? x.state === "overdue"
                        ? `${-x.days} days late`
                        : `${x.days} days left`
                      : words(x.status)
                  }
                  tone={tone(x.status === "upcoming" ? x.state : x.status)}
                />
              }
              actions={
                x.status === "upcoming" ? (
                  <>
                    {(x.mine || d.canManage) && (
                      <button
                        type="button"
                        className="min-h-[44px] text-sm underline"
                        onClick={() => setOpen(open === x.id ? null : x.id)}
                      >
                        {open === x.id ? "Close" : "Record submission"}
                      </button>
                    )}
                    {d.canManage && (
                      <ReasonAction
                        label="Waive"
                        min={20}
                        placeholder="Who waived it and why?"
                        busy={act.busy}
                        onGo={(note) =>
                          void act.run(
                            `${BASE}/deadlines/${x.id}/waive`,
                            "POST",
                            { note },
                            "Waived.",
                          )
                        }
                      />
                    )}
                  </>
                ) : undefined
              }
            >
              {x.status !== "upcoming" && (
                <p className="text-xs text-ink/60">
                  {x.submittedAt
                    ? `Submitted ${day(x.submittedAt)} · ref ${x.submittedRef} · `
                    : ""}
                  {x.evidenceNote}
                </p>
              )}
              {open === x.id && (
                <Submit
                  x={x}
                  done={() => {
                    setOpen(null);
                    q.reload();
                  }}
                />
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Submit({ x, done }: { x: Dl; done: () => void }) {
  const [ref, setRef] = useState("");
  const [ev, setEv] = useState("");
  const [at, setAt] = useState(inputDate(0));
  const [late, setLate] = useState("");
  const act = useDo(done);
  const isLate = new Date(`${at}T12:00:00`).getTime() > new Date(x.dueAt).getTime() + 86_400_000;
  const why =
    ref.trim().length < 3
      ? "Enter the reference or receipt number."
      : ev.trim().length < 10
        ? "Say where the evidence is kept (10+ characters)."
        : isLate && late.trim().length < 15
          ? "It is late. Say why (15+ characters)."
          : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Reference or receipt" value={ref} onChange={setRef} max={200} />
        <Field label="Where the evidence is kept" value={ev} onChange={setEv} max={500} />
        <DateBox label="Submitted on" value={at} onChange={setAt} />
      </div>
      {isLate && <Field label="Why it was late" value={late} onChange={setLate} max={500} />}
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/deadlines/${x.id}/submit`,
            "POST",
            {
              ref,
              evidence: ev,
              submittedAt: new Date(`${at}T12:00:00`).toISOString(),
              lateNote: late || undefined,
            },
            x.cadence === "once" ? "Recorded." : "Recorded. The next one is on the calendar.",
          )
        }
      >
        Save
      </ActionButton>
    </div>
  );
}
function Add({ d, done }: { d: Board; done: () => void }) {
  const owners = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/objectives/owners`);
  const act = useDo(done);
  const [f, setF] = useState({
    body: "TVETA",
    obligation: "",
    cadence: "annual",
    due: inputDate(30),
    lead: "30",
    owner: "",
  });
  const why =
    f.obligation.trim().length < 10
      ? "Describe the obligation (10+ characters)."
      : !f.owner
        ? "Choose an owner."
        : "";
  return (
    <Card title="Add an obligation">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Owed to"
          value={f.body}
          options={d.bodies.map((b) => ({ id: b, label: b }))}
          onChange={(v) => setF({ ...f, body: v })}
        />
        <SelectField
          label="Repeats"
          value={f.cadence}
          options={d.cadences}
          onChange={(v) => setF({ ...f, cadence: v })}
        />
        <DateBox label="Next due" value={f.due} onChange={(v) => setF({ ...f, due: v })} />
      </div>
      <Field
        label="What must be done"
        area
        rows={2}
        value={f.obligation}
        onChange={(v) => setF({ ...f, obligation: v })}
        max={600}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Owner"
          value={f.owner}
          blank="Choose…"
          options={(owners.data?.items ?? []).map((x) => ({ id: x.id, label: x.label }))}
          onChange={(v) => setF({ ...f, owner: v })}
        />
        <NumberBox
          label="Warn this many days before"
          value={f.lead}
          onChange={(v) => setF({ ...f, lead: v })}
          min={3}
          max={120}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/deadlines`,
            "POST",
            {
              body: f.body,
              obligation: f.obligation,
              cadence: f.cadence,
              dueAt: new Date(`${f.due}T12:00:00`).toISOString(),
              ownerId: f.owner,
              leadDays: Number(f.lead),
            },
            "Added to the calendar.",
          )
        }
      >
        Add
      </ActionButton>
    </Card>
  );
}
