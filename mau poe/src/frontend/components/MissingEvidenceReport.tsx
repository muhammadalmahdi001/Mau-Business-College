import { useService } from "../hooks/useService";
/** POE-REP-007 - missing required evidence by unit. */
export function MissingEvidenceReport({
  units,
  criteria,
  evidence,
}: {
  units: any[];
  criteria: any[];
  evidence: any[];
}) {
  const { data, loading, error } = useService<any[]>(
    "POE-REP-007",
    { units, criteria, evidence },
    `${units.length}:${criteria.length}:${evidence.length}`,
  );
  if (loading) return <p role="status">Loading report…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  return (
    <table>
      <caption>Missing required evidence by unit</caption>
      <thead>
        <tr>
          <th>Unit</th>
          <th>Missing</th>
          <th>Criteria</th>
        </tr>
      </thead>
      <tbody>
        {data!.map((r) => (
          <tr key={r.unitCode}>
            <th scope="row">{r.unitCode}</th>
            <td>
              {r.missingCount} of {r.totalRequired}
            </td>
            <td>{r.missingCriteria.join(", ") || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
