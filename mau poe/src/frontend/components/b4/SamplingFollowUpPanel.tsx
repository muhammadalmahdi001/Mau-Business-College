import { useService } from "../../hooks/useService";
const ACTION: Record<string, string> = {
  none: "No action",
  extend_sample: "Extend sample",
  full_review: "Full review",
};
/** POE-VER-027 - what verification sampling results require next, per assessor. */
export function SamplingFollowUpView({
  result,
}: {
  result: {
    perAssessor: Array<{
      assessorId: string;
      sampled: number;
      amended: number;
      overturned: number;
      errorPct: number;
      action: string;
      followUpBy: string | null;
    }>;
    overallErrorPct: number;
  };
}) {
  return (
    <section aria-labelledby="samp-fu-h">
      <h3 id="samp-fu-h">Sampling follow-up (overall error rate {result.overallErrorPct}%)</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Assessor</th>
            <th scope="col">Sampled</th>
            <th scope="col">Amended</th>
            <th scope="col">Overturned</th>
            <th scope="col">Error %</th>
            <th scope="col">Action</th>
            <th scope="col">By</th>
          </tr>
        </thead>
        <tbody>
          {result.perAssessor.map((a) => (
            <tr key={a.assessorId} data-action={a.action}>
              <th scope="row">{a.assessorId}</th>
              <td>{a.sampled}</td>
              <td>{a.amended}</td>
              <td>{a.overturned}</td>
              <td>{a.errorPct}</td>
              <td>{ACTION[a.action]}</td>
              <td>{a.followUpBy ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
export function SamplingFollowUpPanel({
  results,
  extendAtErrorPct,
  fullReviewAtErrorPct,
}: {
  results: any[];
  extendAtErrorPct: number;
  fullReviewAtErrorPct: number;
}) {
  const q = useService<any>(
    "POE-VER-027",
    {
      results,
      extendAtErrorPct,
      fullReviewAtErrorPct,
      asOf: new Date().toISOString().slice(0, 10),
    },
    `${results.length}:${extendAtErrorPct}:${fullReviewAtErrorPct}`,
  );
  if (q.loading) return <p role="status">Working out follow-up…</p>;
  if (q.error) return <p role="alert">{q.error.message}</p>;
  return <SamplingFollowUpView result={q.data} />;
}
