// B2 HRM-013 (HR desk) — approve leave, see who is away, keep the public holiday list.
// Routes called: GET /registry-b2-hr/leave/queue, POST /leave/:id/decide, GET /leave/calendar, GET/POST /leave/holidays
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { tone } from "./hrShared";

const BASE = "/registry-b2-hr";
type Row = {
  id: string;
  who: string;
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: string;
  cover: string;
  decidedBy: string;
  decisionNote: string | null;
};
type Cal = { day: string; away: { name: string; type: string }[] }[];

export default function HrLeaveDeskScreen() {
  const [tab, setTab] = useState("pending");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Leave desk"
        intro="You cannot decide your own leave. Approving is blocked if it would take someone over their entitlement."
      />
      <Tabs
        tabs={[
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Approved" },
          { id: "rejected", label: "Not approved" },
          { id: "calendar", label: "Who is away" },
          { id: "holidays", label: "Public holidays" },
        ]}
        value={tab}
        onChange={setTab}
        label="Leave desk"
      />
      {tab === "calendar" ? (
        <Calendar />
      ) : tab === "holidays" ? (
        <Holidays />
      ) : (
        <Queue status={tab} />
      )}
    </div>
  );
}

function Queue({ status }: { status: string }) {
  const q = useGet<Row[]>(`${BASE}/leave/queue?status=${status}`, [status]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            rows.map((r) => (
              <Card
                key={r.id}
                title={`${r.who} · ${r.type}`}
                action={<ToneBadge text={r.status} tone={tone(r.status)} />}
              >
                <p className="text-sm">
                  {day(r.startDate)} to {day(r.endDate)} · {r.days} working day
                  {r.days === 1 ? "" : "s"}
                  {r.cover ? ` · cover: ${r.cover}` : ""}
                </p>
                {r.reason && <p className="text-sm text-ink/75">{r.reason}</p>}
                {r.decisionNote && (
                  <p className="text-xs">
                    Decision note: {r.decisionNote}
                    {r.decidedBy ? ` (${r.decidedBy})` : ""}
                  </p>
                )}
                {status === "pending" && (
                  <div className="mt-2 space-y-2">
                    <Field
                      label="Note (needed to decline)"
                      value={notes[r.id] ?? ""}
                      onChange={(v) => setNotes({ ...notes, [r.id]: v })}
                      max={400}
                    />
                    <div className="flex gap-3">
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/leave/${r.id}/decide`,
                            "POST",
                            { approve: true, note: notes[r.id] || undefined },
                            "Approved and the staff member told.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={act.busy || (notes[r.id] ?? "").trim().length < 5}
                        className="min-h-[44px] border border-red-700 px-4 text-red-700 disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/leave/${r.id}/decide`,
                            "POST",
                            { approve: false, note: notes[r.id] },
                            "Declined and the staff member told.",
                          )
                        }
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            ))
          )
        }
      </Loaded>
    </div>
  );
}

function Calendar() {
  const q = useGet<Cal>(`${BASE}/leave/calendar?days=21`);
  return (
    <Loaded q={q}>
      {(rows) => (
        <ul className="divide-y divide-line border border-line bg-white text-sm">
          {rows.map((r) => {
            const d = new Date(r.day);
            const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
            return (
              <li
                key={r.day}
                className={`flex flex-wrap gap-3 p-2 ${weekend ? "bg-cream/50 text-ink/55" : ""}`}
              >
                <span className="w-36 font-medium">{day(r.day)}</span>
                {r.away.length === 0 ? (
                  <span className="text-ink/50">{weekend ? "Weekend" : "Everyone in"}</span>
                ) : (
                  r.away.map((a, n) => (
                    <span key={n}>
                      {a.name} ({a.type.toLowerCase()})
                    </span>
                  ))
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Loaded>
  );
}

function Holidays() {
  const q = useGet<{ id: string; date: string; name: string }[]>(`${BASE}/leave/holidays`);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const act = useAction(() => {
    setDate("");
    setName("");
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="Add a public holiday">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date" type="date" value={date} onChange={setDate} />
          <Field label="Name" value={name} onChange={setName} max={80} />
        </div>
        <button
          type="button"
          disabled={act.busy || !date}
          className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(`${BASE}/leave/holidays`, "POST", { date, name }, "Holiday saved.")
          }
        >
          Save
        </button>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q} empty={<Empty>No holidays recorded for this year.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No holidays recorded for this year.</Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {rows.map((h) => (
                <li key={h.id} className="p-2">
                  {day(h.date)} · {h.name}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
