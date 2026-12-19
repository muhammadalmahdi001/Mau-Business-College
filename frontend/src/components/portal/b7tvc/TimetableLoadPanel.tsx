// Routes called: GET /registry-b7-tvc/timetable, /timetable/versions/:id/load
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { SelectField } from "../b3shared";

const BASE = "/registry-b7-tvc";
type Versions = { versions: { id: string; term: string; versionNo: number; status: string }[] };
type Load = {
  limits: { maxWeekHours: number; maxRunMin: number };
  summary: Record<
    "slots" | "trainersOverLoad" | "longRuns" | "outsideHours" | "unstaffed" | "cohortGaps",
    number
  >;
  trainers: {
    trainerId: string;
    name: string;
    hours: number;
    days: number;
    sessions: number;
    over: boolean;
    longestRunMin: number;
    longRun: boolean;
  }[];
  rooms: { room: string; hours: number; percent: number }[];
  outsideHours: { course: string; room: string; day: number; startMin: number; endMin: number }[];
  unstaffed: { course: string; cohort: string; day: number; startMin: number }[];
  cohortGaps: { cohort: string; day: number; gapMin: number }[];
};
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export default function TimetableLoadPanel() {
  const list = useGet<Versions>(`${BASE}/timetable`);
  const [pick, setPick] = useState("");
  return (
    <Loaded q={list}>
      {(d) => (
        <div className="space-y-4">
          <SelectField
            label="Timetable version"
            blank="Choose a version"
            value={pick}
            onChange={setPick}
            options={d.versions.map((v) => ({
              id: v.id,
              label: `${v.term} version ${v.versionNo} (${v.status})`,
            }))}
          />
          {!pick && (
            <Empty>Choose a version to see who is overloaded and which rooms are busy.</Empty>
          )}
          {pick && <View id={pick} />}
        </div>
      )}
    </Loaded>
  );
}
function View({ id }: { id: string }) {
  const q = useGet<Load>(`${BASE}/timetable/versions/${id}/load`);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <FigureRow>
            <Figure
              label={`Trainers over ${d.limits.maxWeekHours} hours`}
              value={d.summary.trainersOverLoad}
              tone={d.summary.trainersOverLoad ? "danger" : undefined}
            />
            <Figure
              label={`Runs over ${d.limits.maxRunMin / 60} hours`}
              value={d.summary.longRuns}
              tone={d.summary.longRuns ? "warn" : undefined}
            />
            <Figure
              label="Outside 08:00 to 18:00"
              value={d.summary.outsideHours}
              tone={d.summary.outsideHours ? "warn" : undefined}
            />
            <Figure
              label="No trainer set"
              value={d.summary.unstaffed}
              tone={d.summary.unstaffed ? "danger" : undefined}
            />
          </FigureRow>
          <Card title="Trainer hours per week">
            {d.trainers.length === 0 && <Empty>No trainer is set on any slot yet.</Empty>}
            <ul className="space-y-1 text-sm">
              {d.trainers.map((t) => (
                <li key={t.trainerId}>
                  {t.name}: {t.hours} hours over {t.days} days, longest run{" "}
                  {Math.round(t.longestRunMin / 6) / 10} hours
                  {t.over ? " · over the weekly limit" : ""}
                  {t.longRun ? " · long unbroken run" : ""}
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Room use (of a 10 hour, 5 day week)">
            {d.rooms.length === 0 && <Empty>No rooms booked.</Empty>}
            <ul className="space-y-1 text-sm">
              {d.rooms.map((r) => (
                <li key={r.room}>
                  {r.room || "Online"}: {r.hours} hours ({r.percent}%)
                </li>
              ))}
            </ul>
          </Card>
          {d.unstaffed.length > 0 && (
            <Card title="Slots without a trainer">
              <ul className="text-sm">
                {d.unstaffed.map((s, i) => (
                  <li key={i}>
                    {s.course}, {s.cohort}, {DAYS[s.day - 1]} {hm(s.startMin)}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.outsideHours.length > 0 && (
            <Card title="Outside opening hours">
              <ul className="text-sm">
                {d.outsideHours.map((s, i) => (
                  <li key={i}>
                    {s.course}, {DAYS[s.day - 1]} {hm(s.startMin)} to {hm(s.endMin)}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.cohortGaps.length > 0 && (
            <Card title="Long gaps for learners">
              <ul className="text-sm">
                {d.cohortGaps.map((g, i) => (
                  <li key={i}>
                    {g.cohort} has {g.gapMin} minutes free on {DAYS[g.day - 1]} between sessions.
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
