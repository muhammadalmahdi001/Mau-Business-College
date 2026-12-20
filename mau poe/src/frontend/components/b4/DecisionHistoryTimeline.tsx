import { useService } from "../../hooks/useService";
/** POE-ASSR-025 - tamper-evident history of an assessor's decisions for one criterion. */
export function DecisionHistoryView({
  result,
}: {
  result: {
    chainValid: boolean;
    revisions: number;
    timeline: Array<{ seq: number; at: string; outcome: string; by: string; kind: string }>;
    current: { outcome: string } | null;
  };
}) {
  return (
    <section aria-labelledby="dec-hist-h">
      <h3 id="dec-hist-h">Decision history</h3>
      {!result.chainValid && (
        <p role="alert">
          This history has been altered and cannot be trusted. Report it to a verifier.
        </p>
      )}
      {result.current && (
        <p>
          Current outcome: <strong>{result.current.outcome.replace(/_/g, " ")}</strong> (
          {result.revisions} revision(s))
        </p>
      )}
      <ol>
        {result.timeline.map((t) => (
          <li key={t.seq}>
            <time dateTime={t.at}>{t.at.slice(0, 16).replace("T", " ")}</time> —{" "}
            {t.kind === "initial" ? "Decided" : "Revised to"}{" "}
            <strong>{t.outcome.replace(/_/g, " ")}</strong> by {t.by}
          </li>
        ))}
      </ol>
    </section>
  );
}
export function DecisionHistoryTimeline({ history }: { history: any[] }) {
  const q = useService<any>("POE-ASSR-025", { history }, history.map((h: any) => h.hash).join());
  if (q.loading) return <p role="status">Loading history…</p>;
  if (q.error) return <p role="alert">{q.error.message}</p>;
  return <DecisionHistoryView result={q.data} />;
}
