import { useService } from "../../hooks/useService";
/** POE-SUB-001 - learner-facing readiness checklist separating blocking from advisory items. */
export function SubmissionReadinessView({
  result,
}: {
  result: {
    items: Array<{ id: string; label: string; passed: boolean; blocking: boolean; detail: string }>;
    ready: boolean;
    blockingCount: number;
    advisoryCount: number;
  };
}) {
  return (
    <section aria-labelledby="sub-ready-h">
      <h3 id="sub-ready-h">
        {result.ready ? "Ready to submit" : `Not ready: ${result.blockingCount} thing(s) to fix`}
      </h3>
      <ul>
        {result.items.map((i) => (
          <li key={i.id} data-state={i.passed ? "ok" : i.blocking ? "blocking" : "advisory"}>
            <span aria-hidden="true">{i.passed ? "✔" : i.blocking ? "✘" : "!"}</span>{" "}
            <span className="sr-only">
              {i.passed ? "Done: " : i.blocking ? "Must fix: " : "Worth a look: "}
            </span>
            {i.label} <small>({i.detail})</small>
          </li>
        ))}
      </ul>
      {result.advisoryCount > 0 && (
        <p role="note">{result.advisoryCount} advisory item(s) will not stop you submitting.</p>
      )}
    </section>
  );
}
export function SubmissionReadinessChecklist({
  facts,
  onReady,
}: {
  facts: any;
  onReady?: (ready: boolean) => void;
}) {
  const q = useService<any>("POE-SUB-001", { facts }, JSON.stringify(facts));
  if (q.loading) return <p role="status">Checking readiness…</p>;
  if (q.error) return <p role="alert">{q.error.message}</p>;
  onReady?.(q.data.ready);
  return <SubmissionReadinessView result={q.data} />;
}
