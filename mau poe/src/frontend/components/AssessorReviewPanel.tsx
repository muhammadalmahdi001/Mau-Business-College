import { useState } from "react";
import { poe } from "../api/poeClient";
type Decision = "accept" | "return" | "reject";
/** POE-SUB-014 (+ POE-QUAL-020 for reasoned rejection) - evidence-by-evidence review with mandatory comments for non-accept decisions. */
export function AssessorReviewPanel({
  evidence,
  portfolioState,
  onResult,
}: {
  evidence: Array<{ id: string; title: string }>;
  portfolioState: string;
  onResult: (r: any) => void;
}) {
  const [d, setD] = useState({} as Record<string, { decision: Decision; comment: string }>);
  const [err, setErr] = useState("" as string);
  const set = (id: string, p: any) =>
    setD((s: any) => ({ ...s, [id]: { decision: "accept", comment: "", ...s[id], ...p } }));
  const submit = async () => {
    setErr("");
    try {
      onResult(
        await poe.call("POE-SUB-014", {
          portfolioState,
          items: evidence.map((e) => ({
            evidenceId: e.id,
            decision: d[e.id]?.decision ?? "accept",
            comment: d[e.id]?.comment,
          })),
        }),
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form
      onSubmit={(e: any) => {
        e.preventDefault();
        submit();
      }}
    >
      {evidence.map((e) => (
        <fieldset key={e.id}>
          <legend>{e.title}</legend>
          <select
            aria-label={`Decision for ${e.title}`}
            value={d[e.id]?.decision ?? "accept"}
            onChange={(x: any) => set(e.id, { decision: x.target.value })}
          >
            <option value="accept">Accept</option>
            <option value="return">Return for correction</option>
            <option value="reject">Reject</option>
          </select>
          {(d[e.id]?.decision ?? "accept") !== "accept" && (
            <textarea
              aria-label={`Comment for ${e.title}`}
              value={d[e.id]?.comment ?? ""}
              onChange={(x: any) => set(e.id, { comment: x.target.value })}
            />
          )}
        </fieldset>
      ))}
      <button type="submit">Record review</button>
      {err && <p role="alert">{err}</p>}
    </form>
  );
}
