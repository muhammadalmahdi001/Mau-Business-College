import { useService } from "../hooks/useService";
/** POE-EVID-034 - threaded annotations; visibility filtering happens on the server for the viewer's role. */
export function AnnotationThread({
  annotations,
  viewerRole,
  viewerId,
}: {
  annotations: any[];
  viewerRole: string;
  viewerId: string;
}) {
  const { data, loading, error } = useService<any[]>(
    "POE-EVID-034",
    { annotations, viewerRole, viewerId },
    `${annotations.length}:${viewerRole}`,
  );
  if (loading) return <p role="status">Loading annotations…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  return (
    <ul aria-label="Annotations">
      {data!.map((a) => (
        <li key={a.id} style={{ marginLeft: `${a.depth * 1.5}em` }}>
          <b>{a.authorRole}</b> <time>{a.at}</time>
          <p>{a.text}</p>
        </li>
      ))}
    </ul>
  );
}
