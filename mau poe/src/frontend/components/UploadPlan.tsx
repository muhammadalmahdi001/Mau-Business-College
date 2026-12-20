import { useService } from "../hooks/useService";
/** POE-ACC-008 - low-bandwidth upload advice from a measured connection speed. */
export function UploadPlan({
  measuredKbps,
  fileBytes,
  drops24h,
  metered,
}: {
  measuredKbps: number;
  fileBytes: number;
  drops24h?: number;
  metered?: boolean;
}) {
  const { data, loading, error } = useService<any>(
    "POE-ACC-008",
    { measuredKbps, fileBytes, connectionDrops24h: drops24h, metered },
    `${measuredKbps}:${fileBytes}:${drops24h}:${metered}`,
  );
  if (loading) return <p role="status">Planning upload…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  return (
    <section aria-label="Upload plan">
      <p>
        Estimated time: about {data.estimatedMinutes} minute(s), sending{" "}
        {Math.round(data.chunkBytes / 1024)} KB at a time.
      </p>
      <ul>
        {data.advice.map((a: string) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </section>
  );
}
