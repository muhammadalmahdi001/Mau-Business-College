// B2 BRD-003/012/015/020, DIR-027 — governance dashboard: objectives by perspective, attendance, conflicts, pack reading, exceptions.
// Routes called: GET /registry-b2-governance/dashboard
import { Loaded, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type D = {
  objectives: {
    perspective: string;
    objectives: number;
    avgProgress: number;
    atRisk: number;
    behind: number;
    achieved: number;
  }[];
  attendance: {
    userId: string;
    who: string;
    meetings: number;
    present: number;
    apologies: number;
    absent: number;
    attendancePct: number;
  }[];
  coi: {
    members: number;
    declared: number;
    missing: string[];
    compliancePct: number;
    awaitingReview: number;
  };
  latestPack: {
    id: string;
    title: string;
    version: number;
    board: number;
    opened: number;
    readPct: number;
    downloads: number;
  } | null;
  exceptions: {
    byStatus: Record<string, number>;
    live: number;
    expiringIn14: number;
    longRunning: number;
    highRiskLive: number;
    avgAgeDays: number;
  };
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function GovernanceDashboardScreen() {
  const q = useGet<D>(`${BASE}/dashboard`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Governance dashboard"
        intro="Whether strategy is on pace, whether the board is attending and briefed, and whether security exceptions are being kept under control."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure
                label="Objectives behind pace"
                value={d.objectives.reduce((a, o) => a + o.behind, 0)}
                tone={d.objectives.some((o) => o.behind) ? "warn" : "ok"}
              />
              <Figure
                label="Conflict declarations made"
                value={`${d.coi.compliancePct}%`}
                hint={`${d.coi.declared} of ${d.coi.members} board members`}
                tone={d.coi.compliancePct < 100 ? "warn" : "ok"}
              />
              <Figure
                label="Live security exceptions"
                value={d.exceptions.live}
                tone={d.exceptions.highRiskLive ? "danger" : "ok"}
              />
              <Figure
                label="Expiring in 14 days"
                value={d.exceptions.expiringIn14}
                tone={d.exceptions.expiringIn14 ? "warn" : "ok"}
              />
            </FigureRow>
            <Card title="Strategy by perspective">
              {d.objectives.length === 0 ? (
                <Empty>No objectives have been set.</Empty>
              ) : (
                <ul className="space-y-2 text-sm">
                  {d.objectives.map((o) => (
                    <li key={o.perspective}>
                      <p>
                        {cap(o.perspective)}: {o.objectives} objective
                        {o.objectives === 1 ? "" : "s"} · average {o.avgProgress}%{" "}
                        {o.behind > 0 && <ToneBadge text={`${o.behind} behind pace`} tone="warn" />}{" "}
                        {o.atRisk > 0 && <ToneBadge text={`${o.atRisk} at risk`} tone="danger" />}
                      </p>
                      <Meter value={o.avgProgress} label={`${cap(o.perspective)} progress`} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Board attendance, last 12 months">
              {d.attendance.length === 0 ? (
                <Empty>No attendance has been recorded.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.attendance.map((a) => (
                    <li key={a.userId} className="flex flex-wrap justify-between gap-2">
                      <span>{a.who}</span>
                      <span>
                        {a.present} of {a.meetings} meetings ({a.attendancePct}%) · {a.apologies}{" "}
                        apologies · {a.absent} absent
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Conflicts of interest">
              {d.coi.missing.length === 0 ? (
                <Banner tone="ok" title="Every board member has declared this year" />
              ) : (
                <Banner tone="warn" title={`${d.coi.missing.length} still to declare`}>
                  {d.coi.missing.join(", ")}
                </Banner>
              )}
              <p className="mt-2 text-sm">
                {d.coi.awaitingReview} declaration{d.coi.awaitingReview === 1 ? "" : "s"} waiting
                for a reviewer.
              </p>
            </Card>
            <Card title="Latest board pack">
              {d.latestPack ? (
                <>
                  <p className="text-sm">
                    {d.latestPack.title} (v{d.latestPack.version}): opened by {d.latestPack.opened}{" "}
                    of {d.latestPack.board} members · {d.latestPack.downloads} downloads
                  </p>
                  <Meter
                    value={d.latestPack.readPct}
                    label="Board members who have opened the pack"
                  />
                </>
              ) : (
                <Empty>No pack has been published.</Empty>
              )}
            </Card>
            <Card title="Security exceptions">
              <p className="text-sm">
                {d.exceptions.live} live · {d.exceptions.highRiskLive} high or critical ·{" "}
                {d.exceptions.longRunning} running over 90 days · average age{" "}
                {d.exceptions.avgAgeDays} days.
              </p>
            </Card>
          </div>
        )}
      </Loaded>
    </div>
  );
}
