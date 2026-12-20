import { useService } from "../hooks/useService";
/** POE-REP-003 - assessor review queue ranked by age, SLA breach and resubmission. */
export function AssessorQueue({ queue, slaDays }: { queue: any[]; slaDays: number }) {
  const { data, loading, error } = useService<any>(
    "POE-REP-003",
    { queue, asOf: new Date().toISOString(), slaDays },
    `${queue.length}:${slaDays}`,
  );
  if (loading) return <p role="status">Loading queue…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  return (
    <div>
      <p role="status">
        {data.counts.awaiting} awaiting, {data.counts.underReview} under review,{" "}
        {data.counts.overSla} over SLA; about {data.estimatedItems} items to review.
      </p>
      <table>
        <caption>Review queue (highest priority first)</caption>
        <thead>
          <tr>
            <th>Portfolio</th>
            <th>Waiting (days)</th>
            <th>Items</th>
          </tr>
        </thead>
        <tbody>
          {data.toReview.map((r: any) => (
            <tr key={r.portfolioId}>
              <th scope="row">{r.portfolioId}</th>
              <td>
                {r.ageDays}
                {r.ageDays > slaDays ? " (over SLA)" : ""}
              </td>
              <td>{r.items}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
