// B2 HRM-013 (staff self-service) — balances, request leave, cancel.
// Routes called: GET /registry-b2-hr/leave/mine, POST /registry-b2-hr/leave, POST /registry-b2-hr/leave/:id/cancel
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { LEAVE_TYPE_OPTIONS, StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type Bal = {
  type: string;
  label: string;
  entitled: number | null;
  taken: number;
  pending: number;
  remaining: number | null;
};
type Req = {
  id: string;
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  status: string;
  decisionNote: string | null;
  reason: string | null;
};
type Data = { balances: Bal[]; requests: Req[] };

export default function StaffLeaveScreen() {
  const q = useGet<Data>(`${BASE}/leave/mine`);
  const [type, setType] = useState("annual");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [cover, setCover] = useState<Person | null>(null);
  const act = useAction(() => {
    setStart("");
    setEnd("");
    setReason("");
    setCover(null);
    q.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="My leave"
        intro="Your balances, your requests, and a form to ask for time off. Weekends and public holidays are not counted."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              {d.balances
                .filter((b) => ["annual", "sick", "study"].includes(b.type))
                .map((b) => (
                  <Figure
                    key={b.type}
                    label={`${b.label} left`}
                    value={b.remaining ?? "No limit"}
                    tone={b.remaining !== null && b.remaining <= 3 ? "warn" : "ok"}
                  />
                ))}
            </FigureRow>
            <Card title="Ask for leave">
              <div className="space-y-2">
                <label className="block text-sm font-medium">
                  Type of leave
                  <select
                    className="input mt-1 block"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                  >
                    {LEAVE_TYPE_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="First day" type="date" value={start} onChange={setStart} />
                  <Field label="Last day" type="date" value={end} onChange={setEnd} />
                </div>
                <Field
                  label="Reason (needed for unpaid leave)"
                  value={reason}
                  onChange={setReason}
                  area
                  rows={2}
                  max={500}
                />
                <div>
                  <p className="text-sm font-medium">Who covers for you? (optional)</p>
                  {cover ? (
                    <p className="text-sm">
                      {cover.name}{" "}
                      <button type="button" className="underline" onClick={() => setCover(null)}>
                        Change
                      </button>
                    </p>
                  ) : (
                    <StaffPicker label="Find a colleague" base={BASE} onPick={setCover} />
                  )}
                </div>
                <button
                  type="button"
                  disabled={act.busy || !start || !end}
                  className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                  onClick={() =>
                    void act.run(
                      `${BASE}/leave`,
                      "POST",
                      {
                        leaveType: type,
                        startDate: start,
                        endDate: end,
                        reason: reason || undefined,
                        coverUserId: cover?.id,
                      },
                      "Your request was sent to HR.",
                    )
                  }
                >
                  {act.busy ? "Sending…" : "Send request"}
                </button>
                <Notice msg={act.msg} err={act.err} />
              </div>
            </Card>
            <Card title="My requests">
              {d.requests.length === 0 ? (
                <Empty>No leave requests yet.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {d.requests.map((r) => (
                    <li key={r.id} className="space-y-1 py-2">
                      <p>
                        <strong>{r.type}</strong>, {r.days} day{r.days === 1 ? "" : "s"}:{" "}
                        {day(r.startDate)} to {day(r.endDate)}{" "}
                        <ToneBadge text={r.status} tone={tone(r.status)} />
                      </p>
                      {r.decisionNote && (
                        <p className="text-xs text-ink/70">HR said: {r.decisionNote}</p>
                      )}
                      {["pending", "approved"].includes(r.status) && (
                        <TwoStep
                          label="Cancel this request"
                          sure="Yes, cancel"
                          onYes={() =>
                            void act.run(
                              `${BASE}/leave/${r.id}/cancel`,
                              "POST",
                              undefined,
                              "Request cancelled.",
                            )
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Loaded>
    </div>
  );
}
