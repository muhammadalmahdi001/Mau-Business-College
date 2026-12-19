// ATT-008 logbook review list. Routes called: GET /registry-b6-att/logbooks; POST /logbooks/:id/chase, /logbooks/chase-all
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Empty, Hint, ToneBadge } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, Stat, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-att";
type Row = {
  placementId: string;
  trainee: string;
  studentNumber: string;
  programme: string;
  employer: string;
  supervisor: string;
  endDate: string;
  totalWeeks: number;
  expected: number;
  submitted: number;
  missingWeeks: number[];
  unsigned: number;
  overdueSignoff: number;
  oldestUnsignedDays: number | null;
  state: string;
  lastChase: string | null;
  canChase: boolean;
};
type D = {
  items: Row[];
  canWork: boolean;
  tally: {
    running: number;
    stalled: number;
    behind: number;
    onTrack: number;
    unsigned: number;
    overdueSignoff: number;
  };
};
const STATES = [
  { id: "", label: "All running placements" },
  { id: "stalled", label: "Stalled" },
  { id: "behind", label: "Behind" },
  { id: "on_track", label: "On track" },
];
const LABEL: Record<string, string> = {
  stalled: "Stalled",
  behind: "Behind",
  on_track: "On track",
  complete: "Complete",
  not_started: "Not started",
};
const tone = (s: string) =>
  (s === "stalled" ? "danger" : s === "behind" ? "warn" : "ok") as "danger" | "warn" | "ok";

export default function LogbookPanel() {
  const [state, setState] = useState("");
  const q = useGet<D>(`${BASE}/logbooks${state ? `?state=${state}` : ""}`);
  const all = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-5">
            <Stat label="Running" value={d.tally.running} />
            <Stat label="Stalled" value={d.tally.stalled} />
            <Stat label="Behind" value={d.tally.behind} />
            <Stat label="Weeks unsigned" value={d.tally.unsigned} />
            <Stat label="Unsigned over 14 days" value={d.tally.overdueSignoff} />
          </dl>
          {all.view}
          <div className="flex flex-wrap items-end gap-3">
            <div className="max-w-xs">
              <SelectField label="Show" value={state} onChange={setState} options={STATES} />
            </div>
            {d.canWork && (
              <ActionButton
                kind="plain"
                busy={all.busy}
                onClick={() =>
                  void all.run(
                    `${BASE}/logbooks/chase-all`,
                    "POST",
                    {},
                    "Reminders sent to every stalled or behind placement that was due one.",
                  )
                }
              >
                Remind all who are behind
              </ActionButton>
            )}
          </div>
          <Hint>
            A reminder can be sent once every three days for each placement. Weeks are counted from
            the placement start date.
          </Hint>
          {d.items.length === 0 && <Empty>No placements in this view.</Empty>}
          {d.items.map((r) => (
            <Row key={r.placementId} r={r} canWork={d.canWork} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Row({ r, canWork, reload }: { r: Row; canWork: boolean; reload: () => void }) {
  const act = useDo(reload);
  return (
    <Item
      title={r.trainee}
      sub={`${r.studentNumber} · ${r.programme} · ${r.employer} · ends ${day(r.endDate)}`}
      badges={<ToneBadge text={LABEL[r.state] ?? r.state} tone={tone(r.state)} />}
      actions={
        canWork && r.state !== "on_track" ? (
          <ActionButton
            kind="plain"
            busy={act.busy}
            disabled={!r.canChase}
            why={!r.canChase && r.lastChase ? `Reminded ${when(r.lastChase)}` : undefined}
            onClick={() =>
              void act.run(`${BASE}/logbooks/${r.placementId}/chase`, "POST", {}, "Reminder sent.")
            }
          >
            Send reminder
          </ActionButton>
        ) : undefined
      }
    >
      {act.view}
      <p>
        {r.submitted} of {r.expected} expected weeks submitted ({r.totalWeeks} in all)
        {r.missingWeeks.length > 0 && (
          <>
            {" "}
            · missing week{r.missingWeeks.length > 1 ? "s" : ""} {r.missingWeeks.join(", ")}
          </>
        )}
      </p>
      {r.unsigned > 0 && (
        <p>
          {r.unsigned} week{r.unsigned > 1 ? "s" : ""} waiting for the supervisor
          {r.oldestUnsignedDays !== null ? `, the oldest for ${r.oldestUnsignedDays} days` : ""}.
          Supervisor: {r.supervisor}.
        </p>
      )}
      {r.lastChase && <Hint>Last reminded {when(r.lastChase)}.</Hint>}
    </Item>
  );
}
