import { useService } from "../../hooks/useService";
const LABEL: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  sufficient: "Enough evidence",
  accepted: "Accepted",
};
/** POE-CONT-003 - evidence progress per performance criterion, rolled up per unit. */
export function CriterionProgressView({
  result,
}: {
  result: {
    rows: Array<{
      criterionId: string;
      code: string;
      progress: string;
      items: number;
      accepted: number;
    }>;
    byUnit: Record<string, { total: number; sufficient: number; pct: number }>;
    nextRequiredGaps: string[];
  };
}) {
  return (
    <section aria-labelledby="crit-prog-h">
      <h3 id="crit-prog-h">Evidence progress</h3>
      {Object.entries(result.byUnit).map(([unit, u]) => (
        <div key={unit}>
          <label htmlFor={`unit-${unit}`}>
            {unit}: {u.sufficient} of {u.total} criteria covered ({u.pct}%)
          </label>
          <progress id={`unit-${unit}`} max={100} value={u.pct} />
        </div>
      ))}
      <table>
        <caption className="sr-only">Criteria</caption>
        <thead>
          <tr>
            <th scope="col">Criterion</th>
            <th scope="col">Status</th>
            <th scope="col">Items</th>
            <th scope="col">Accepted</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.criterionId} data-progress={r.progress}>
              <th scope="row">{r.code}</th>
              <td>{LABEL[r.progress] ?? r.progress}</td>
              <td>{r.items}</td>
              <td>{r.accepted}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.nextRequiredGaps.length > 0 && (
        <p role="alert">
          Required criteria with no evidence yet: {result.nextRequiredGaps.join(", ")}
        </p>
      )}
    </section>
  );
}
export function CriterionProgressTracker({
  criteria,
  evidence,
}: {
  criteria: any[];
  evidence: any[];
}) {
  const q = useService<any>(
    "POE-CONT-003",
    { criteria, evidence },
    `${criteria.length}:${evidence.map((e: any) => e.id + e.status).join()}`,
  );
  if (q.loading) return <p role="status">Loading progress…</p>;
  if (q.error) return <p role="alert">{q.error.message}</p>;
  return <CriterionProgressView result={q.data} />;
}
