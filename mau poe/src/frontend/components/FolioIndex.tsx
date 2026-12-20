import { useState } from "react";
import { useService } from "../hooks/useService";
/** POE-FOL-001 - ordered portfolio index with switchable ordering. */
export function FolioIndex({
  items,
  physicalRefs,
}: {
  items: any[];
  physicalRefs?: Record<string, string>;
}) {
  const [orderBy, setOrder] = useState("unit" as string);
  const { data, loading, error } = useService<any[]>(
    "POE-FOL-001",
    { items, orderBy, physicalRefs },
    `${orderBy}:${items.length}`,
  );
  return (
    <section>
      <label>
        Order by{" "}
        <select value={orderBy} onChange={(e: any) => setOrder(e.target.value)}>
          {["unit", "criterion", "date", "task"].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
      {loading ? (
        <p role="status">Building index…</p>
      ) : error ? (
        <p role="alert">{error.message}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Folio</th>
              <th>Evidence</th>
              <th>Unit</th>
              <th>Criteria</th>
              <th>Held</th>
            </tr>
          </thead>
          <tbody>
            {data!.map((r) => (
              <tr key={r.evidenceId}>
                <td>{r.ref}</td>
                <td>{r.title}</td>
                <td>{r.unitCode}</td>
                <td>{r.criteria.join(", ")}</td>
                <td>{r.location === "physical" ? `Physical: ${r.physicalRef}` : "Digital"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
