// B3 ADS-015 — live seat use per programme intake, alerts, waitlist suggestions and warning thresholds.
// Routes called: GET /registry-b3-applicant/staff/capacity-watch, /alerts, /thresholds, /waitlist; POST /sweep, /alerts/:id/acknowledge, /thresholds/:id, /thresholds/:id/clear
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Card, Meter } from "../ui56";
import { DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox } from "../b3shared";

const BASE = "/registry-b3-applicant";
type Thr = { warnPct: number; criticalPct: number; declineBufferPct: number };
type Row = {
  programmeId: string;
  programme: string;
  intakeKey: string;
  capacity: number;
  committed: number;
  free: number;
  used: number;
  level: string;
  levelText: string;
  seatsForWaitlist: number;
  alertId: string | null;
  acknowledged: boolean;
  thresholds: Thr;
};
type Alert = {
  id: string;
  programme: string;
  intakeKey: string;
  level: string;
  used: number;
  committed: number;
  capacity: number;
  raisedAt: string;
  acknowledgedBy: string;
  resolved: boolean;
};
type ThrData = { standard: Thr; programmes: { id: string; name: string; own: Thr | null }[] };
type Wait = {
  programme: string;
  intakeKey: string;
  seats: number;
  effectiveCommitted: number;
  waiting: number;
  suggested: { id: string; refNumber: string; name: string; waitingSince: string }[];
};
const LV: Record<string, "ok" | "warn" | "danger"> = { ok: "ok", warn: "warn", critical: "danger" };

export default function CapacityWatchScreen() {
  const [tab, setTab] = useState("board");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Capacity watch"
        intro="Seats taken against seats available for every programme intake. Offers that may still be declined are counted with a buffer, so waitlist places open up sensibly."
      />
      <Tabs
        label="Capacity"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "board", label: "Board" },
          { id: "alerts", label: "Alerts" },
          { id: "limits", label: "Warning levels" },
        ]}
      />
      {tab === "board" && (
        <TabPanel id="board">
          <Board />
        </TabPanel>
      )}
      {tab === "alerts" && (
        <TabPanel id="alerts">
          <Alerts />
        </TabPanel>
      )}
      {tab === "limits" && (
        <TabPanel id="limits">
          <Limits />
        </TabPanel>
      )}
    </div>
  );
}

function Board() {
  const q = useGet<Row[]>(`${BASE}/staff/capacity-watch`);
  const sweep = useAction(q.reload);
  const ack = useAction(q.reload);
  const [wl, setWl] = useState("");
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={sweep.busy}
          onClick={() =>
            void sweep.run(
              `${BASE}/staff/capacity-watch/sweep`,
              "POST",
              undefined,
              "Checked. Alerts are up to date.",
            )
          }
        >
          Check now and raise alerts
        </ActionButton>
        <Hint>Staff are told when an intake reaches its warning level.</Hint>
      </div>
      <Notice msg={sweep.msg || ack.msg} err={sweep.err || ack.err} />
      <Loaded q={q} empty={<Empty>No intakes have a capacity set.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No intakes have a capacity set.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const key = `${r.programmeId}|${r.intakeKey}`;
                return (
                  <li key={key}>
                    <Card
                      title={`${r.programme} · ${r.intakeKey}`}
                      tone={
                        r.level === "critical" ? "danger" : r.level === "warn" ? "warn" : "neutral"
                      }
                    >
                      <Meter
                        label={`${r.committed} of ${r.capacity} seats committed (${r.used}%)`}
                        value={Math.min(100, r.used)}
                      />
                      <p className="mt-1 text-sm">
                        <ToneBadge text={r.levelText} tone={LV[r.level] ?? "neutral"} /> {r.free}{" "}
                        free · {r.seatsForWaitlist} could go to the waitlist
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {r.alertId && !r.acknowledged && (
                          <ActionButton
                            kind="plain"
                            busy={ack.busy}
                            onClick={() =>
                              void ack.run(
                                `${BASE}/staff/capacity-watch/alerts/${r.alertId}/acknowledge`,
                                "POST",
                                undefined,
                                "Alert acknowledged.",
                              )
                            }
                          >
                            Acknowledge alert
                          </ActionButton>
                        )}
                        {r.seatsForWaitlist > 0 && (
                          <ActionButton kind="plain" onClick={() => setWl(wl === key ? "" : key)}>
                            {wl === key ? "Hide waitlist" : "Who could be offered a seat"}
                          </ActionButton>
                        )}
                      </div>
                      {wl === key && (
                        <Waitlist programmeId={r.programmeId} intakeKey={r.intakeKey} />
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function Waitlist({ programmeId, intakeKey }: { programmeId: string; intakeKey: string }) {
  const q = useGet<Wait>(
    `${BASE}/staff/capacity-watch/waitlist?programmeId=${encodeURIComponent(programmeId)}&intakeKey=${encodeURIComponent(intakeKey)}`,
    [programmeId, intakeKey],
  );
  return (
    <div className="mt-3 border-t pt-3">
      <Loaded q={q}>
        {(w) => (
          <>
            <p className="text-sm">
              {w.waiting} waiting for {w.seats} possible seat{w.seats === 1 ? "" : "s"}.
              Longest-waiting first:
            </p>
            {w.suggested.length === 0 ? (
              <Empty>Nobody is waiting.</Empty>
            ) : (
              <ol className="mt-1 list-decimal pl-5 text-sm">
                {w.suggested.map((s) => (
                  <li key={s.id}>
                    {s.name} · {s.refNumber} · waiting since {when(s.waitingSince)}
                  </li>
                ))}
              </ol>
            )}
            <Hint>Issue the offer from the Offers desk.</Hint>
          </>
        )}
      </Loaded>
    </div>
  );
}

function Alerts() {
  const q = useGet<Alert[]>(`${BASE}/staff/capacity-watch/alerts?days=120`);
  return (
    <Loaded q={q} empty={<Empty>No alerts in the last 120 days.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No alerts in the last 120 days.</Empty>
        ) : (
          <DataTable
            caption="Capacity alerts"
            rows={rows}
            rowKey={(r) => r.id}
            initialSort={{ key: "at", dir: -1 }}
            columns={[
              { key: "at", head: "Raised", cell: (r) => when(r.raisedAt), sort: (r) => r.raisedAt },
              {
                key: "p",
                head: "Programme",
                cell: (r) => `${r.programme} · ${r.intakeKey}`,
                sort: (r) => r.programme,
              },
              {
                key: "l",
                head: "Level",
                cell: (r) => (
                  <ToneBadge
                    text={r.level === "critical" ? "Full" : "Nearly full"}
                    tone={LV[r.level] ?? "neutral"}
                  />
                ),
              },
              { key: "u", head: "Seats", cell: (r) => `${r.committed}/${r.capacity} (${r.used}%)` },
              { key: "a", head: "Acknowledged by", cell: (r) => r.acknowledgedBy || "Nobody yet" },
              { key: "s", head: "State", cell: (r) => (r.resolved ? "Resolved" : "Open") },
            ]}
          />
        )
      }
    </Loaded>
  );
}

function Limits() {
  const q = useGet<ThrData>(`${BASE}/staff/capacity-watch/thresholds`);
  return (
    <Loaded q={q}>
      {(d) => (
        <>
          <Hint>
            Standard levels: warn at {d.standard.warnPct}%, full at {d.standard.criticalPct}%, count{" "}
            {d.standard.declineBufferPct}% of unanswered offers as likely declines. A programme can
            have its own levels.
          </Hint>
          <ul className="space-y-3">
            {d.programmes.map((p) => (
              <li key={p.id}>
                <LimitCard p={p} std={d.standard} onDone={q.reload} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Loaded>
  );
}

function LimitCard({
  p,
  std,
  onDone,
}: {
  p: { id: string; name: string; own: Thr | null };
  std: Thr;
  onDone: () => void;
}) {
  const start = p.own ?? std;
  const [warn, setWarn] = useState(String(start.warnPct));
  const [crit, setCrit] = useState(String(start.criticalPct));
  const [buf, setBuf] = useState(String(start.declineBufferPct));
  const act = useAction(onDone);
  const w = Number(warn),
    c = Number(crit),
    b = Number(buf);
  const why = ![w, c, b].every(Number.isInteger)
    ? "Use whole numbers."
    : w < 1 || c > 150 || w >= c
      ? "The warning level must be below the full level."
      : b < 0 || b > 50
        ? "The buffer must be 0 to 50."
        : "";
  return (
    <Card title={p.name}>
      <p className="text-sm">
        {p.own ? (
          <ToneBadge text="Own levels" tone="warn" />
        ) : (
          <ToneBadge text="Standard levels" tone="neutral" />
        )}
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <NumberBox label="Warn at (%)" value={warn} onChange={setWarn} min={1} max={149} />
        <NumberBox label="Full at (%)" value={crit} onChange={setCrit} min={2} max={150} />
        <NumberBox
          label="Likely declines counted (%)"
          value={buf}
          onChange={setBuf}
          min={0}
          max={50}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/staff/capacity-watch/thresholds/${p.id}`,
              "POST",
              { warnPct: w, criticalPct: c, declineBufferPct: b },
              "Levels saved.",
            )
          }
        >
          Save levels
        </ActionButton>
        {p.own && (
          <ActionButton
            kind="plain"
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/staff/capacity-watch/thresholds/${p.id}/clear`,
                "POST",
                undefined,
                "Back to the standard levels.",
              )
            }
          >
            Use standard levels
          </ActionButton>
        )}
      </div>
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
