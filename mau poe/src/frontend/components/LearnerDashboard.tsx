import { useService } from "../hooks/useService";
/** POE-REP-001 - learner dashboard: headline, deadline and concrete next actions from the server. */
export function LearnerDashboard({
  portfolio,
  units,
  openReturns,
  unreadFeedback,
}: {
  portfolio: { state: string; dueOn?: string };
  units: Array<{ code: string; coveragePct: number; status: string }>;
  openReturns: number;
  unreadFeedback: number;
}) {
  const asOf = new Date().toISOString();
  const { data, loading, error } = useService<any>(
    "POE-REP-001",
    { portfolio, units, openReturns, unreadFeedback, asOf },
    JSON.stringify([portfolio, units, openReturns, unreadFeedback]),
  );
  if (loading) return <p role="status">Loading your dashboard…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  return (
    <section aria-labelledby="dash-h">
      <h2 id="dash-h">{data.headline}</h2>
      {data.daysToDue !== undefined && (
        <p>
          {data.daysToDue >= 0
            ? `${data.daysToDue} day(s) to your target date`
            : `${-data.daysToDue} day(s) past your target date`}
        </p>
      )}
      <progress max={100} value={data.overallCoveragePct} aria-label="Overall criteria coverage" />
      <ul>
        {data.nextActions.map((a: string) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </section>
  );
}
