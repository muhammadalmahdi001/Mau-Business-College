import { useService } from "../hooks/useService";
/** POE-CONT-019 + POE-SUB-002 - readiness checklist shown before submission. */
export function ReadinessPanel({
  checks,
  facts,
  criteria,
  evidence,
  onReady,
}: {
  checks: any[];
  facts: any;
  criteria: any[];
  evidence: any[];
  onReady?: (ready: boolean) => void;
}) {
  const ready = useService<any>(
    "POE-CONT-019",
    { checks, facts },
    JSON.stringify(facts) + checks.length,
  );
  const gaps = useService<any>(
    "POE-SUB-002",
    { criteria, evidence },
    `${criteria.length}:${evidence.length}`,
  );
  if (ready.loading || gaps.loading) return <p role="status">Checking readiness…</p>;
  if (ready.error || gaps.error) return <p role="alert">{(ready.error ?? gaps.error)!.message}</p>;
  const ok = ready.data.ready && !gaps.data.blocking;
  onReady?.(ok);
  return (
    <section aria-labelledby="ready-h">
      <h3 id="ready-h">Submission readiness: {ok ? "ready" : "not ready"}</h3>
      <ul>
        {ready.data.results.map((r: any) => (
          <li key={r.id}>
            {r.pass ? "✔" : "✘"} {r.label} <small>({r.detail})</small>
          </li>
        ))}
      </ul>
      {gaps.data.missingRequired.length > 0 && (
        <p role="alert">Missing evidence for: {gaps.data.missingRequired.join(", ")}</p>
      )}
      {gaps.data.unmappedEvidence.length > 0 && (
        <p role="alert">
          Evidence not mapped to any criterion: {gaps.data.unmappedEvidence.length} item(s)
        </p>
      )}
    </section>
  );
}
