import { useService } from "../hooks/useService";
/** POE-MAP-023 - evidence x criterion matrix. Keyboard/screen-reader friendly: real <table>, scoped headers, text (not colour-only) cell markers. */
export function CoverageMatrix({ criteria, evidence }: { criteria: any[]; evidence: any[] }) {
  const { data, error, loading } = useService<any>(
    "POE-MAP-023",
    { criteria, evidence },
    `${criteria.length}:${evidence.length}:${evidence.map((e) => e.id + e.criterionIds.join()).join("|")}`,
  );
  if (loading) return <p role="status">Loading coverage matrix…</p>;
  if (error) return <p role="alert">Could not load coverage: {error.message}</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table>
        <caption>
          Evidence coverage by performance criterion (coverage is not a competence outcome)
        </caption>
        <thead>
          <tr>
            <th scope="col">Evidence</th>
            {data.columns.map((c: any) => (
              <th scope="col" key={c.id} title={c.unitId}>
                {c.code}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r: any) => (
            <tr key={r.evidenceId}>
              <th scope="row">{r.title}</th>
              {r.cells.map((on: boolean, i: number) => (
                <td key={i} aria-label={on ? "mapped" : "not mapped"}>
                  {on ? "●" : "–"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Evidence items</th>
            {data.columnTotals.map((n: number, i: number) => (
              <td key={i} style={{ fontWeight: 700 }}>
                {n === 0 ? "0 (gap)" : n}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
