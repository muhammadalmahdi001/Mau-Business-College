// Routes called: GET /registry-b7-qa/observation-plan; POST /registry-b7-qa/observation-plan/nudge
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Row = {
  trainerUserId: string;
  trainer: string;
  lastAt: string | null;
  lastBand: string | null;
  dueBy: string;
  state: string;
  daysLate: number;
  daysLeft: number;
  suggestedObserver: string | null;
};
type Plan = {
  canNudge: boolean;
  cycleDays: Record<string, number>;
  summary: { total: number; never: number; overdue: number; dueSoon: number; onTrack: number };
  items: Row[];
  workload: { observerId: string; observer: string; done: number; share: number; flag: string }[];
};
const STATES = [
  { id: "", label: "All trainers" },
  { id: "never", label: "Never observed" },
  { id: "overdue", label: "Overdue" },
  { id: "due_soon", label: "Due within 30 days" },
  { id: "on_track", label: "On track" },
];
const bandText = (b: string | null) => (b ? b.replace(/_/g, " ") : "not rated");

export default function ObservationPlanPanel() {
  const [state, setState] = useState("");
  const q = useGet<Plan>(`${BASE}/observation-plan${state ? `?state=${state}` : ""}`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <Banner tone="neutral" title="How the next date is worked out">
            After an observation rated outstanding the next is due in {d.cycleDays.outstanding}{" "}
            days, good {d.cycleDays.good}, requires improvement {d.cycleDays.requires_improvement},
            inadequate {d.cycleDays.inadequate}. Drafts do not count.
          </Banner>
          <FigureRow>
            <Figure
              label="Overdue"
              value={d.summary.overdue}
              tone={d.summary.overdue ? "danger" : undefined}
            />
            <Figure
              label="Never observed"
              value={d.summary.never}
              tone={d.summary.never ? "danger" : undefined}
            />
            <Figure
              label="Due in 30 days"
              value={d.summary.dueSoon}
              tone={d.summary.dueSoon ? "warn" : undefined}
            />
            <Figure label="On track" value={d.summary.onTrack} />
          </FigureRow>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Show"
              value={state}
              onChange={setState}
              options={STATES.slice(1)}
              blank="All trainers"
            />
            {d.canNudge && (
              <ActionButton
                busy={act.busy}
                disabled={d.summary.overdue + d.summary.never === 0}
                why="Nobody is overdue, so there is nobody to remind about."
                onClick={() =>
                  void act.run(
                    `${BASE}/observation-plan/nudge`,
                    "POST",
                    {},
                    "Observers have been told which trainers are late.",
                  )
                }
              >
                Tell observers who is late
              </ActionButton>
            )}
          </div>
          {d.items.length === 0 && <Empty>No trainers match this view.</Empty>}
          {d.items.map((i) => (
            <Item
              key={i.trainerUserId}
              title={i.trainer}
              sub={
                i.lastAt
                  ? `Last observed ${day(i.lastAt)} (${bandText(i.lastBand)})`
                  : "No shared observation on record"
              }
              badges={
                <Status
                  s={
                    i.state === "never"
                      ? "overdue"
                      : i.state === "due_soon"
                        ? "waiting"
                        : i.state === "on_track"
                          ? "done"
                          : "overdue"
                  }
                  text={i.state.replace(/_/g, " ")}
                />
              }
            >
              <p className="text-sm">
                Due by {day(i.dueBy)}
                {i.daysLate > 0 ? `, ${i.daysLate} days late` : `, ${i.daysLeft} days left`}
                {i.suggestedObserver ? `. Suggested observer: ${i.suggestedObserver}.` : "."}
              </p>
            </Item>
          ))}
          <Card title="Observer workload, last 12 months">
            {d.workload.length === 0 && <Empty>No observers found.</Empty>}
            <ul className="space-y-1 text-sm">
              {d.workload.map((w) => (
                <li key={w.observerId} className="flex justify-between gap-3">
                  <span>{w.observer}</span>
                  <span>
                    {w.done} observations ({w.share}%)
                    {w.flag === "heavy"
                      ? ", carrying more than their share"
                      : w.flag === "none"
                        ? ", none yet"
                        : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
