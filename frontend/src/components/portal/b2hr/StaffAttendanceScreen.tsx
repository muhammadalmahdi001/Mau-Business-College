// B2 HRM-014 (staff self-service) — clock in and out, and see the month.
// Routes called: GET /registry-b2-hr/attendance/today, POST /registry-b2-hr/attendance/clock-in, POST /registry-b2-hr/attendance/clock-out, GET /registry-b2-hr/attendance/month
import { Loaded, Notice, useAction, useGet, when, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { tone } from "./hrShared";

const BASE = "/registry-b2-hr";
type Today = {
  entry: {
    clockIn: string | null;
    clockOut: string | null;
    status: string;
    hours: number | null;
    lateByMinutes: number;
  } | null;
  onLeave: boolean;
  isHoliday: boolean;
  isWeekend: boolean;
};
type Month = {
  entries: {
    day: string;
    status: string;
    clockIn: string | null;
    clockOut: string | null;
    hours: number | null;
    note: string | null;
  }[];
  summary: {
    present: number;
    late: number;
    absent: number;
    leave: number;
    workingDays: number;
    rate: number;
    hours: number;
  };
};

export default function StaffAttendanceScreen() {
  const t = useGet<Today>(`${BASE}/attendance/today`);
  const m = useGet<Month>(`${BASE}/attendance/month`);
  const act = useAction(() => {
    t.reload();
    m.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="My attendance"
        intro="Clock in when you arrive and out when you leave. Arriving more than 15 minutes after 08:00 is marked late."
      />
      <Loaded q={t}>
        {(d) => {
          const blocked = d.onLeave
            ? "You are on approved leave today."
            : d.isHoliday
              ? "Today is a public holiday."
              : d.isWeekend
                ? "Today is a weekend."
                : "";
          return (
            <Card title="Today">
              {blocked && <Banner title={blocked} />}
              {d.entry?.clockIn ? (
                <p className="text-sm">
                  Clocked in {when(d.entry.clockIn)}{" "}
                  <ToneBadge
                    text={
                      d.entry.status === "late" ? `Late by ${d.entry.lateByMinutes} min` : "On time"
                    }
                    tone={tone(d.entry.status)}
                  />
                  {d.entry.clockOut
                    ? ` · out ${when(d.entry.clockOut)} · ${d.entry.hours} hours`
                    : ""}
                </p>
              ) : (
                <p className="text-sm">You have not clocked in yet.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={act.busy || !!blocked || !!d.entry?.clockIn}
                  className="min-h-[44px] bg-navy px-5 text-white disabled:opacity-50"
                  onClick={() =>
                    void act.run(
                      `${BASE}/attendance/clock-in`,
                      "POST",
                      undefined,
                      "You are clocked in.",
                    )
                  }
                >
                  Clock in
                </button>
                <button
                  type="button"
                  disabled={act.busy || !d.entry?.clockIn || !!d.entry.clockOut}
                  className="min-h-[44px] border border-navy px-5 text-navy disabled:opacity-50"
                  onClick={() =>
                    void act.run(
                      `${BASE}/attendance/clock-out`,
                      "POST",
                      undefined,
                      "You are clocked out.",
                    )
                  }
                >
                  Clock out
                </button>
              </div>
              <Notice msg={act.msg} err={act.err} />
            </Card>
          );
        }}
      </Loaded>
      <Loaded q={m}>
        {(d) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Days present" value={d.summary.present} tone="ok" />
              <Figure label="Late" value={d.summary.late} tone={d.summary.late ? "warn" : "ok"} />
              <Figure
                label="Absent"
                value={d.summary.absent}
                tone={d.summary.absent ? "danger" : "ok"}
              />
              <Figure label="Attendance rate" value={`${d.summary.rate}%`} />
              <Figure label="Hours this month" value={d.summary.hours} />
            </FigureRow>
            <Card title="This month">
              {d.entries.length === 0 ? (
                <Empty>No attendance recorded this month.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {d.entries.map((e) => (
                    <li key={e.day} className="py-2">
                      {day(e.day)} <ToneBadge text={e.status} tone={tone(e.status)} />{" "}
                      {e.clockIn
                        ? `${new Date(e.clockIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                      {e.clockOut
                        ? ` to ${new Date(e.clockOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                      {e.hours ? ` · ${e.hours} h` : ""}
                      {e.note ? ` · ${e.note}` : ""}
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
