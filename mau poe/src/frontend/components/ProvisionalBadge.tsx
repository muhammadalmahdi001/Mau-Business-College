/** POE-REP-030 UI half: outcomes that are not final are always labelled, never shown as official. */
export function OutcomeBadge({
  outcome,
  status,
}: {
  outcome: string;
  status: "recommended" | "final" | "corrected" | "provisional";
}) {
  const provisional = status === "recommended" || status === "provisional";
  return (
    <span
      aria-label={provisional ? `${outcome}, provisional, not an official result` : outcome}
      style={{ border: "1px solid", padding: "0 .4em" }}
    >
      {outcome}
      {provisional ? " (PROVISIONAL)" : status === "corrected" ? " (corrected)" : ""}
    </span>
  );
}
