import { useState } from "react";
import { poe } from "../api/poeClient";
const GROUNDS = [
  ["procedural_irregularity", "Procedural irregularity"],
  ["evidence_overlooked", "Evidence overlooked"],
  ["inconsistent_application", "Inconsistent application of standards"],
  ["bias_or_conflict", "Bias or conflict of interest"],
  ["adjustment_not_applied", "Approved adjustment not applied"],
  ["assessment_conditions", "Assessment conditions"],
  ["new_evidence_not_previously_available", "New evidence not previously available"],
];
/** POE-APPEAL-002 - grounds are chosen from the controlled list and each must be explained. */
export function AppealGroundsForm({
  decisionId,
  learnerId,
  onValid,
}: {
  decisionId: string;
  learnerId: string;
  onValid: (grounds: Array<{ code: string; statement: string }>) => void;
}) {
  const [g, setG]: [Record<string, string>, any] = useState({});
  const [res, setRes] = useState(null as any);
  const check = async () => {
    const grounds = Object.entries(g)
      .filter(([, s]) => s !== undefined)
      .map(([code, statement]) => ({ code, statement }));
    const r = await poe.call<any>("POE-APPEAL-002", { grounds, decisionId, learnerId });
    setRes(r);
    if (r.valid) onValid(grounds);
  };
  return (
    <section>
      {GROUNDS.map(([code, label]) => (
        <fieldset key={code}>
          <legend>
            <label>
              <input
                type="checkbox"
                checked={g[code] !== undefined}
                onChange={(e: any) =>
                  setG((s: any) => {
                    const n = { ...s };
                    if (e.target.checked) n[code] = "";
                    else delete n[code];
                    return n;
                  })
                }
              />
              {label}
            </label>
          </legend>
          {g[code] !== undefined && (
            <textarea
              aria-label={`Explain: ${label}`}
              value={g[code]}
              onChange={(e: any) => setG((s: any) => ({ ...s, [code]: e.target.value }))}
            />
          )}
        </fieldset>
      ))}
      <button onClick={check}>Check my appeal grounds</button>
      {res &&
        !res.valid &&
        res.problems.map((p: string) => (
          <p key={p} role="alert">
            {p}
          </p>
        ))}
    </section>
  );
}
