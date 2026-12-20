import { useService } from "../../hooks/useService";
/** POE-WORK-006 - weekly hours, problems and unsigned entries from a learner's workplace activity log. */
export function WorkplaceLogView({
  result,
}: {
  result: {
    totalHours: number;
    weeks: Array<{ weekStart: string; hours: number; entries: number }>;
    problems: string[];
    unsignedOlderThanLimit: string[];
    signedSharePct: number;
  };
}) {
  return (
    <section aria-labelledby="wlog-h">
      <h3 id="wlog-h">
        Workplace log: {result.totalHours} hours, {result.signedSharePct}% signed by your supervisor
      </h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Week starting</th>
            <th scope="col">Hours</th>
            <th scope="col">Days logged</th>
          </tr>
        </thead>
        <tbody>
          {result.weeks.map((w) => (
            <tr key={w.weekStart}>
              <th scope="row">{w.weekStart}</th>
              <td>{w.hours}</td>
              <td>{w.entries}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.problems.length > 0 && (
        <ul role="alert">
          {result.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {result.unsignedOlderThanLimit.length > 0 && (
        <p role="note">Ask your supervisor to sign: {result.unsignedOlderThanLimit.join(", ")}</p>
      )}
    </section>
  );
}
export function WorkplaceLogSummary({
  entries,
  limits,
}: {
  entries: any[];
  limits: { maxHoursPerDay: number; maxHoursPerWeek: number; signWithinDays: number };
}) {
  const q = useService<any>(
    "POE-WORK-006",
    { entries, ...limits, asOf: new Date().toISOString().slice(0, 10) },
    `${entries.length}:${JSON.stringify(limits)}`,
  );
  if (q.loading) return <p role="status">Checking log…</p>;
  if (q.error) return <p role="alert">{q.error.message}</p>;
  return <WorkplaceLogView result={q.data} />;
}
