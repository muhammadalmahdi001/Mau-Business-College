import { useState } from "react";
import { useServiceAction } from "../../hooks/useServiceAction";
/** POE-ASSR-010 - return submitted evidence to the learner with coded reasons and a working-day deadline. */
export function EvidenceReturnForm({
  evidence,
  allowedReasonCodes,
  returnsSoFar,
  maxReturns,
  holidays,
  onReturned,
}: {
  evidence: { id: string; status: string; version: number };
  allowedReasonCodes: string[];
  returnsSoFar: number;
  maxReturns: number;
  holidays?: string[];
  onReturned?: (r: any) => void;
}) {
  const [codes, setCodes] = useState([] as string[]);
  const [instruction, setInstruction] = useState("");
  const [days, setDays] = useState(5);
  const act = useServiceAction<any>("POE-ASSR-010");
  const toggle = (c: string) =>
    setCodes((cur: string[]) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const submit = async (e: any) => {
    e.preventDefault();
    const r = await act.run({
      evidence,
      reasonCodes: codes,
      allowedReasonCodes,
      instruction,
      returnedOn: new Date().toISOString().slice(0, 10),
      correctionWorkingDays: days,
      holidays,
      returnsSoFar,
      maxReturns,
    });
    if (r?.allowed) onReturned?.(r);
  };
  return (
    <form onSubmit={submit} aria-labelledby="ret-h">
      <h3 id="ret-h">
        Return for correction (return {returnsSoFar + 1} of {maxReturns})
      </h3>
      <fieldset>
        <legend>Reasons</legend>
        {allowedReasonCodes.map((c) => (
          <label key={c}>
            <input type="checkbox" checked={codes.includes(c)} onChange={() => toggle(c)} />{" "}
            {c.replace(/_/g, " ").toLowerCase()}
          </label>
        ))}
      </fieldset>
      <label htmlFor="ret-ins">What should the learner correct?</label>
      <textarea
        id="ret-ins"
        value={instruction}
        onChange={(e: any) => setInstruction(e.target.value)}
        aria-describedby="ret-help"
      />
      <small id="ret-help">At least 20 characters. The learner sees this text.</small>
      <label htmlFor="ret-days">Working days to correct</label>
      <input
        id="ret-days"
        type="number"
        min={1}
        max={30}
        value={days}
        onChange={(e: any) => setDays(Number(e.target.value))}
      />
      <button type="submit" disabled={act.busy}>
        {act.busy ? "Returning…" : "Return evidence"}
      </button>
      {act.error && <p role="alert">{act.error.message}</p>}
      {act.data && !act.data.allowed && (
        <ul role="alert">
          {act.data.problems.map((p: string) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {act.data?.allowed && <p role="status">Returned. The learner has until {act.data.dueOn}.</p>}
    </form>
  );
}
