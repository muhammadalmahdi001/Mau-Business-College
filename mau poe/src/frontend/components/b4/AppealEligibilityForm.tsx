import { useState } from "react";
import { useServiceAction } from "../../hooks/useServiceAction";
/** POE-APPEAL-001 - learner checks whether they can appeal a decision and what the deadline is. */
export function AppealEligibilityResult({
  result,
}: {
  result: { eligible: boolean; reasons: string[]; deadline: string; daysLeft: number };
}) {
  return result.eligible ? (
    <p role="status">
      You can appeal this decision. Deadline: {result.deadline} ({result.daysLeft} day(s) left).
    </p>
  ) : (
    <div role="alert">
      <p>You cannot start an appeal yet:</p>
      <ul>
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p>Deadline: {result.deadline}</p>
    </div>
  );
}
export function AppealEligibilityForm({
  learnerId,
  decision,
  allowedGrounds,
  windowDays,
  priorAppealsOnDecision,
  requireInformalFirst,
  onEligible,
}: {
  learnerId: string;
  decision: any;
  allowedGrounds: string[];
  windowDays: number;
  priorAppealsOnDecision: number;
  requireInformalFirst: boolean;
  onEligible?: (grounds: string[]) => void;
}) {
  const [grounds, setGrounds] = useState([] as string[]);
  const [informal, setInformal] = useState(false);
  const act = useServiceAction<any>("POE-APPEAL-001");
  const toggle = (g: string) =>
    setGrounds((c: string[]) => (c.includes(g) ? c.filter((x) => x !== g) : [...c, g]));
  const check = async (e: any) => {
    e.preventDefault();
    const r = await act.run({
      learnerId,
      decision,
      grounds,
      allowedGrounds,
      windowDays,
      priorAppealsOnDecision,
      informalResolutionTried: informal,
      requireInformalFirst,
      asOf: new Date().toISOString().slice(0, 10),
    });
    if (r?.eligible) onEligible?.(grounds);
  };
  return (
    <form onSubmit={check} aria-labelledby="ap-el-h">
      <h3 id="ap-el-h">Appeal this decision</h3>
      <fieldset>
        <legend>Grounds for your appeal</legend>
        {allowedGrounds.map((g) => (
          <label key={g}>
            <input type="checkbox" checked={grounds.includes(g)} onChange={() => toggle(g)} />{" "}
            {g.replace(/_/g, " ")}
          </label>
        ))}
      </fieldset>
      {requireInformalFirst && (
        <label>
          <input
            type="checkbox"
            checked={informal}
            onChange={(e: any) => setInformal(e.target.checked)}
          />{" "}
          I have already discussed this with my assessor
        </label>
      )}
      <button type="submit" disabled={act.busy}>
        Check if I can appeal
      </button>
      {act.error && <p role="alert">{act.error.message}</p>}
      {act.data && <AppealEligibilityResult result={act.data} />}
    </form>
  );
}
