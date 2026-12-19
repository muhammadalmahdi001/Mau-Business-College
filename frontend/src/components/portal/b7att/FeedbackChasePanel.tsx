// Routes called: GET /registry-b7-att/feedback-chase, /feedback-chase/summary; POST /feedback-chase/remind, /feedback-chase/remind-all
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-att";
type Row = {
  placementId: string;
  stage: string;
  student: string;
  employer: string;
  opens: string;
  due: string;
  late: boolean;
  daysLate: number;
  lastReminded: string | null;
  reminders: number;
  canRemind: boolean;
};
type Board = {
  items: Row[];
  tally: { owed: number; late: number; lowScores: number; received: number };
};
type Summary = {
  employers: { name: string; reports: number; average: number; withLowScores: number }[];
};
const STAGE: Record<string, string> = {
  mid: "Mid-placement report",
  final: "Final report",
  weekly: "Weekly report",
};

export default function FeedbackChasePanel() {
  const q = useGet<Board>(`${BASE}/feedback-chase`);
  const sum = useGet<Summary>(`${BASE}/feedback-chase/summary`);
  const act = useDo(q.reload);
  const [view, setView] = useState("late");
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = d.items.filter((r) =>
          view === "late" ? r.late : view === "open" ? !r.late : true,
        );
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Reports owed" value={d.tally.owed} />
              <Figure
                label="Late"
                value={d.tally.late}
                tone={d.tally.late ? "danger" : undefined}
              />
              <Figure label="Received" value={d.tally.received} />
              <Figure
                label="Low scores to look at"
                value={d.tally.lowScores}
                tone={d.tally.lowScores ? "warn" : undefined}
              />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                label="Show"
                value={view}
                onChange={setView}
                options={[
                  { id: "late", label: "Late" },
                  { id: "open", label: "Not yet due" },
                  { id: "all", label: "All owed" },
                ]}
              />
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/feedback-chase/remind-all`,
                    "POST",
                    {},
                    "Reminders sent to every supervisor who can be reminded today.",
                  )
                }
              >
                Remind every late supervisor
              </ActionButton>
            </div>
            {rows.length === 0 && <Empty>Nothing owed in this view.</Empty>}
            {rows.map((r) => (
              <Item
                key={`${r.placementId}${r.stage}`}
                title={`${STAGE[r.stage] ?? r.stage} — ${r.student}`}
                sub={`${r.employer} · window opened ${day(r.opens)} · due ${day(r.due)}`}
                badges={
                  <>
                    {r.late ? (
                      <Status s="late" text={`${r.daysLate} days late`} />
                    ) : (
                      <Status s="pending" text="Not yet due" />
                    )}
                    {r.reminders > 0 && <Status s="neutral" text={`${r.reminders} reminder(s)`} />}
                  </>
                }
                actions={
                  <ActionButton
                    kind="plain"
                    busy={act.busy}
                    disabled={!r.canRemind}
                    why={
                      r.lastReminded
                        ? `Reminded on ${day(r.lastReminded)}. Wait 5 days between reminders.`
                        : "Not available."
                    }
                    onClick={() =>
                      void act.run(
                        `${BASE}/feedback-chase/remind`,
                        "POST",
                        { placementId: r.placementId, stage: r.stage },
                        "Reminder sent.",
                      )
                    }
                  >
                    Remind supervisor
                  </ActionButton>
                }
              >
                {r.lastReminded && (
                  <p className="text-xs text-ink/70">Last reminded {day(r.lastReminded)}</p>
                )}
              </Item>
            ))}
            <Loaded q={sum}>
              {(s) =>
                s.employers.length > 0 ? (
                  <Card title="How employers score our learners">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase text-ink/60">
                          <th className="py-1">Employer</th>
                          <th className="py-1">Reports</th>
                          <th className="py-1">Average</th>
                          <th className="py-1">Low scores</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.employers.map((e) => (
                          <tr key={e.name} className="border-t border-line">
                            <td className="py-1">{e.name}</td>
                            <td className="py-1">{e.reports}</td>
                            <td className="py-1">{e.average}</td>
                            <td className="py-1">{e.withLowScores}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>
                ) : null
              }
            </Loaded>
          </div>
        );
      }}
    </Loaded>
  );
}
