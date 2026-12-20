import { useState } from "react";
import { poe } from "../api/poeClient";
import { useService } from "../hooks/useService";
/** POE-CORE-011/012 - buttons are generated from what the server says this user may do; the server re-checks on click. */
export function LifecycleActions({
  portfolio,
  onChanged,
}: {
  portfolio: { id: string; state: string; learnerId: string; assessorId?: string };
  onChanged: (r: any) => void;
}) {
  const { data, loading, error } = useService<any[]>(
    "POE-CORE-011",
    { state: portfolio.state },
    portfolio.state,
  );
  const [reason, setReason] = useState("" as string);
  const [err, setErr] = useState("" as string);
  if (loading) return <p role="status">Loading actions…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  if (!data?.length) return <p>No actions available in state “{portfolio.state}”.</p>;
  const act = async (to: string) => {
    setErr("");
    try {
      onChanged(await poe.call("POE-CORE-012", { portfolio, to, reason }));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <div>
      {data.some((d) => d.requiresReason) && (
        <label>
          Reason
          <input value={reason} onChange={(e: any) => setReason(e.target.value)} />
        </label>
      )}
      {data.map((d) => (
        <button key={d.to} onClick={() => act(d.to)}>{`Move to ${d.to.replace("_", " ")}`}</button>
      ))}
      {err && <p role="alert">{err}</p>}
    </div>
  );
}
