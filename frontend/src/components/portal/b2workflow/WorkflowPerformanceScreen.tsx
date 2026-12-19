// B2 WFL-008/009 — how long each kind of approval takes, where it stalls, and who carries the load.
// Routes called: GET /workflows/performance?days=
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/workflows";
type Stage = {
  stageOrder: number;
  name: string;
  samples: number;
  medianHours: number;
  p90Hours: number;
};
type Def = {
  name: string;
  version: number;
  total: number;
  open: number;
  approved: number;
  rejected: number;
  cancelled: number;
  medianHours: number;
  p90Hours: number;
  breachedPct: number;
  escalatedPct: number;
  resubmittedPct: number;
  stages: Stage[];
  bottleneck: { stageOrder: number; name: string; medianHours: number } | null;
};
type Perf = {
  windowDays: number;
  instances: number;
  definitions: Def[];
  approvers: { userId: string; who: string; actions: number; sharePct: number }[];
};
const hrs = (h: number) => (h >= 48 ? `${Math.round(h / 24)} days` : `${h} hours`);

export default function WorkflowPerformanceScreen() {
  const [days, setDays] = useState(90);
  const q = useGet<Perf>(`${BASE}/performance?days=${days}`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Approval performance"
        intro="Which approvals are slow, which stage holds them up, and whether a few approvers carry most of the work. Times are measured from the moment a request is started."
      />
      <label className="block text-sm font-medium">
        Look back over
        <select
          className="input mt-1 block"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[30, 90, 180, 365].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
      </label>
      <Loaded q={q}>
        {(d) =>
          d.definitions.length === 0 ? (
            <Empty>No approvals were started in this period.</Empty>
          ) : (
            <div className="space-y-4">
              <FigureRow>
                <Figure label="Requests started" value={d.instances} />
                <Figure label="Approval types used" value={d.definitions.length} />
                <Figure
                  label="Slowest type (median)"
                  value={hrs(Math.max(...d.definitions.map((x) => x.medianHours)))}
                  tone="warn"
                />
              </FigureRow>
              {d.definitions.map((x) => (
                <Card key={`${x.name}-${x.version}`} title={`${x.name} (version ${x.version})`}>
                  <div className="grid gap-2 text-sm sm:grid-cols-4">
                    <p>
                      Started: <b>{x.total}</b> · still open <b>{x.open}</b>
                    </p>
                    <p>
                      Typical time: <b>{hrs(x.medianHours)}</b> · slowest tenth{" "}
                      <b>{hrs(x.p90Hours)}</b>
                    </p>
                    <p>
                      Past deadline:{" "}
                      <ToneBadge
                        text={`${x.breachedPct}%`}
                        tone={x.breachedPct > 25 ? "danger" : x.breachedPct > 10 ? "warn" : "ok"}
                      />
                    </p>
                    <p>
                      Escalated {x.escalatedPct}% · sent back {x.resubmittedPct}%
                    </p>
                  </div>
                  {x.bottleneck && (
                    <Banner tone="warn" title={`Most delay is at “${x.bottleneck.name}”`}>
                      It typically sits there for {hrs(x.bottleneck.medianHours)}. Check who
                      approves this stage and whether a deadline is set.
                    </Banner>
                  )}
                  {x.stages.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {x.stages.map((s) => (
                        <div key={s.stageOrder} className="text-sm">
                          <span>
                            {s.name}: {hrs(s.medianHours)} typical ({s.samples} decisions)
                          </span>
                          <Meter
                            value={Math.min(
                              100,
                              Math.round((s.medianHours / Math.max(1, x.p90Hours)) * 100),
                            )}
                            label={`${s.name} dwell time`}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              ))}
              <Card title="Who is deciding the most">
                {d.approvers.length === 0 ? (
                  <Empty>No decisions yet.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {d.approvers.map((a) => (
                      <li key={a.userId} className="flex justify-between">
                        <span>{a.who}</span>
                        <span>
                          {a.actions} decisions ({a.sharePct}%)
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
