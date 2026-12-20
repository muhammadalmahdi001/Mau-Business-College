import { useService } from "../../hooks/useService";
/** POE-EVID-027 - the evidence creation date, where it came from, and any reason to doubt it. */
export function EvidenceDateView({
  result,
}: {
  result: { resolved: string | null; basis: string; confidence: string; flags: string[] };
}) {
  const basis = (
    {
      exif: "camera or file metadata",
      claimed: "stated by the learner",
      file_modified: "file modified time",
      none: "unknown",
    } as Record<string, string>
  )[result.basis];
  return (
    <div data-confidence={result.confidence}>
      <strong>{result.resolved ? result.resolved.slice(0, 10) : "Date unknown"}</strong>{" "}
      <small>
        ({basis}; {result.confidence} confidence)
      </small>
      {result.flags.length > 0 && (
        <ul role="note">
          {result.flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
export function EvidenceDateBadge(props: {
  claimedCreatedAt?: string;
  fileModifiedAt?: string;
  exifOriginalAt?: string;
  uploadedAt: string;
  submittedAt?: string;
  windowStart?: string;
  windowEnd?: string;
}) {
  const q = useService<any>("POE-EVID-027", props, JSON.stringify(props));
  if (q.loading) return <span role="status">…</span>;
  if (q.error) return <span role="alert">{q.error.message}</span>;
  return <EvidenceDateView result={q.data} />;
}
