import { useState } from "react";
import { poe } from "../api/poeClient";
type Resp = "yes" | "no" | "na";
/** POE-EVID-016 - structured observation checklist; the recommendation comes from the server (critical items must be met). */
export function ObservationChecklist({
  items,
  onResult,
}: {
  items: Array<{ id: string; label: string; critical: boolean }>;
  onResult?: (r: any) => void;
}) {
  const [a, setA] = useState({} as Record<string, { response: Resp; comment: string }>);
  const [out, setOut] = useState(null as any);
  const [err, setErr] = useState("" as string);
  const set = (id: string, p: any) =>
    setA((s: any) => ({ ...s, [id]: { response: "yes", comment: "", ...s[id], ...p } }));
  const run = async () => {
    setErr("");
    try {
      const r = await poe.call<any>("POE-EVID-016", {
        items: items.map((i) => ({
          id: i.id,
          critical: i.critical,
          response: a[i.id]?.response ?? "yes",
          comment: a[i.id]?.comment,
        })),
      });
      setOut(r);
      onResult?.(r);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form
      onSubmit={(e: any) => {
        e.preventDefault();
        run();
      }}
    >
      {items.map((i) => (
        <fieldset key={i.id}>
          <legend>
            {i.label}
            {i.critical ? " (critical)" : ""}
          </legend>
          {(["yes", "no", "na"] as Resp[]).map((r) => (
            <label key={r}>
              <input
                type="radio"
                name={i.id}
                checked={(a[i.id]?.response ?? "yes") === r}
                onChange={() => set(i.id, { response: r })}
              />
              {r.toUpperCase()}
            </label>
          ))}
          {a[i.id]?.response === "no" && (
            <textarea
              aria-label={`Comment for ${i.label}`}
              value={a[i.id]?.comment ?? ""}
              onChange={(e: any) => set(i.id, { comment: e.target.value })}
            />
          )}
        </fieldset>
      ))}
      <button type="submit">Calculate recommendation</button>
      {err && <p role="alert">{err}</p>}
      {out && (
        <p role="status">
          Recommendation: <b>{out.recommendation.replace("_", " ")}</b> ({out.nonCriticalPct}%
          non-critical met)
          {out.criticalFailed.length ? ` - critical failed: ${out.criticalFailed.join(", ")}` : ""}
          {out.problems.map((p: string) => (
            <span key={p} role="alert">
              {" "}
              {p}
            </span>
          ))}
        </p>
      )}
    </form>
  );
}
