// Routes called: GET /registry-b7-cnl/statistics
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner } from "../ui57";
import { DateBox } from "../b3shared";
import { inputDate } from "../b6shared/b6kit";

const BASE = "/registry-b7-cnl";
type Cell = { label: string; n: number | null; shown: string; suppressed: boolean };
type Stats = {
  from: string;
  to: string;
  total: number | null;
  uniqueStudents: number | null;
  byMonth: Cell[];
  byStatus: Cell[];
  byMode: Cell[];
  byProgramme: Cell[];
  closedByReason: Cell[];
  medianWaitDays: number | null;
  plans: { total: number | null; active: Cell[] };
  resources: { views: number | null; helpfulPercent: number | null };
  note: string;
};
const NAMES: Record<string, string> = {
  video_call: "Video call",
  phone: "Phone call",
  in_app_chat: "In-app chat",
  requested: "Requested",
  scheduled: "Scheduled",
  completed: "Completed",
  referred: "Referred",
  goals_met: "Goals met",
  referred_out: "Referred to another service",
  student_withdrew: "Student chose to stop",
  no_contact: "Could not reach",
  left_programme: "Left the programme",
  other: "Another reason",
  draft: "Draft",
  active: "Active",
  ended: "Ended",
  completed_plan: "Completed",
};

export default function StatisticsPanel() {
  const [from, setFrom] = useState(inputDate(-180));
  const [to, setTo] = useState(inputDate(0));
  const bad = new Date(from) >= new Date(to);
  const q = useGet<Stats>(
    bad
      ? null
      : `${BASE}/statistics?from=${new Date(`${from}T00:00:00`).toISOString()}&to=${new Date(`${to}T23:59:59`).toISOString()}`,
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <DateBox label="From" value={from} onChange={setFrom} />
        <DateBox label="To" value={to} onChange={setTo} />
      </div>
      {bad && (
        <p role="alert" className="text-sm text-red-700">
          The start date must be before the end date.
        </p>
      )}
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <Banner tone="neutral" title="Small numbers are hidden">
              {d.note}
            </Banner>
            <FigureRow>
              <Figure label="Requests" value={d.total ?? "Hidden"} />
              <Figure label="Different students" value={d.uniqueStudents ?? "Hidden"} />
              <Figure label="Typical wait (days)" value={d.medianWaitDays ?? "—"} />
              <Figure label="Resource views" value={d.resources.views ?? "—"} />
            </FigureRow>
            <p className="text-xs text-ink/60">
              {day(d.from)} to {day(d.to)}
            </p>
            <div className="grid gap-4 lg:grid-cols-2">
              <Table title="Requests by month" cells={d.byMonth} />
              <Table title="Where requests stand" cells={d.byStatus} />
              <Table title="How students asked to meet" cells={d.byMode} />
              <Table title="By programme" cells={d.byProgramme} />
              <Table title="Why cases closed" cells={d.closedByReason} />
              <Table title="Support plans" cells={d.plans.active} />
            </div>
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Table({ title, cells }: { title: string; cells: Cell[] }) {
  return (
    <Card title={title}>
      <table className="w-full text-sm">
        <tbody>
          {cells.map((c) => (
            <tr key={c.label} className="border-t border-line first:border-t-0">
              <td className="py-1">{NAMES[c.label] ?? c.label}</td>
              <td className="py-1 text-right tabular-nums">
                {c.suppressed ? (
                  <span title="Hidden to protect privacy">fewer than 5</span>
                ) : (
                  c.shown
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
