import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-RPL-003 - the candidate's prior-learning declaration, checked against eligible units. */
export function RplDeclarationForm({
  candidateId,
  eligibleUnits,
  onValid,
}: {
  candidateId: string;
  eligibleUnits: Array<{ code: string; title: string }>;
  onValid: (d: any) => void;
}) {
  const [claims, setClaims]: [Record<string, { claim: string; years: string }>, any] = useState({});
  const [truth, setTruth] = useState(false);
  const [verif, setVerif] = useState(false);
  const [res, setRes]: [any, any] = useState(null);
  const submit = async () => {
    const declaration = {
      candidateId,
      units: Object.entries(claims).map(([unitCode, v]) => ({
        unitCode,
        claim: v.claim,
        yearsExperience: Number(v.years || 0),
      })),
      truthStatement: truth,
      understandsVerification: verif,
      declaredOn: new Date().toISOString().slice(0, 10),
    };
    const r = await poe.call<any>("POE-RPL-003", {
      declaration,
      eligibleUnitCodes: eligibleUnits.map((u) => u.code),
    });
    setRes(r);
    if (r.valid) onValid(declaration);
  };
  return (
    <section>
      {eligibleUnits.map((u) => (
        <fieldset key={u.code}>
          <legend>
            <label>
              <input
                type="checkbox"
                checked={!!claims[u.code]}
                onChange={(e: any) =>
                  setClaims((c: any) => {
                    const n = { ...c };
                    if (e.target.checked) n[u.code] = { claim: "", years: "" };
                    else delete n[u.code];
                    return n;
                  })
                }
              />
              {u.code} - {u.title}
            </label>
          </legend>
          {claims[u.code] && (
            <>
              <textarea
                aria-label={`Describe your prior learning for ${u.code}`}
                value={claims[u.code].claim}
                onChange={(e: any) =>
                  setClaims((c: any) => ({
                    ...c,
                    [u.code]: { ...c[u.code], claim: e.target.value },
                  }))
                }
              />
              <label>
                Years of experience
                <input
                  type="number"
                  value={claims[u.code].years}
                  onChange={(e: any) =>
                    setClaims((c: any) => ({
                      ...c,
                      [u.code]: { ...c[u.code], years: e.target.value },
                    }))
                  }
                />
              </label>
            </>
          )}
        </fieldset>
      ))}
      <label>
        <input type="checkbox" checked={truth} onChange={(e: any) => setTruth(e.target.checked)} />{" "}
        I declare that this information is true.
      </label>
      <label>
        <input type="checkbox" checked={verif} onChange={(e: any) => setVerif(e.target.checked)} />{" "}
        I understand my claims will be verified.
      </label>
      <button onClick={submit}>Check my declaration</button>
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
