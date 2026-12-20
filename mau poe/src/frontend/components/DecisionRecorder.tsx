import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-DEC-004 - the form never sends decision-maker or time as authoritative: the server stamps them. Outcomes come from the configured vocabulary. */
export function DecisionRecorder({
  portfolioId,
  criterionId,
  outcomes,
  toolId,
  toolVersion,
  evidenceIds,
  onRecorded,
}: {
  portfolioId: string;
  criterionId: string;
  outcomes: Array<{ value: string; label: string }>;
  toolId: string;
  toolVersion: string;
  evidenceIds: string[];
  onRecorded: (d: any) => void;
}) {
  const [outcome, setOutcome] = useState(outcomes[0]?.value ?? "");
  const [why, setWhy] = useState("" as string);
  const [rec, setRec] = useState(true);
  const [err, setErr] = useState("" as string);
  const go = async () => {
    setErr("");
    try {
      onRecorded(
        (
          await poe.call<any>("POE-DEC-004", {
            id: crypto.randomUUID(),
            portfolioId,
            criterionId,
            outcome,
            allowedOutcomes: outcomes.map((o) => o.value),
            toolId,
            toolVersion,
            rationale: why,
            evidenceIds,
            asRecommendation: rec,
          })
        ).decision,
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form
      onSubmit={(e: any) => {
        e.preventDefault();
        go();
      }}
    >
      <label>
        Outcome
        <select value={outcome} onChange={(e: any) => setOutcome(e.target.value)}>
          {outcomes.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Rationale
        <textarea value={why} onChange={(e: any) => setWhy(e.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={rec} onChange={(e: any) => setRec(e.target.checked)} />{" "}
        Record as recommendation (requires separate authorisation to finalise)
      </label>
      <button type="submit">Record decision</button>
      {err && <p role="alert">{err}</p>}
    </form>
  );
}
