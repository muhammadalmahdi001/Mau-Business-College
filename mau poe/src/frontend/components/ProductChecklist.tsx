import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-EVID-017 - enter measurements; pass/fail is computed server-side against the supplied nominal and tolerance. */
export function ProductChecklist({
  specs,
}: {
  specs: Array<{
    id: string;
    label: string;
    nominal?: number;
    tolerance?: number;
    unit?: string;
    critical?: boolean;
  }>;
}) {
  const [m, setM] = useState({} as Record<string, string>);
  const [out, setOut] = useState(null as any);
  const [err, setErr] = useState("" as string);
  const run = async () => {
    setErr("");
    try {
      setOut(
        await poe.call("POE-EVID-017", {
          items: specs.map((s) => ({
            ...s,
            measured: m[s.id] === undefined || m[s.id] === "" ? undefined : Number(m[s.id]),
            visualOk: s.nominal === undefined ? m[s.id] === "ok" : undefined,
          })),
        }),
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <div>
      <table>
        <caption>Product checklist</caption>
        <thead>
          <tr>
            <th>Characteristic</th>
            <th>Nominal ± tolerance</th>
            <th>Measured</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {specs.map((s) => {
            const r = out?.results.find((x: any) => x.id === s.id);
            return (
              <tr key={s.id}>
                <th scope="row">
                  {s.label}
                  {s.critical ? " *" : ""}
                </th>
                <td>
                  {s.nominal !== undefined
                    ? `${s.nominal} ± ${s.tolerance ?? 0} ${s.unit ?? ""}`
                    : "visual"}
                </td>
                <td>
                  <input
                    aria-label={`Measured ${s.label}`}
                    value={m[s.id] ?? ""}
                    onChange={(e: any) => setM((x: any) => ({ ...x, [s.id]: e.target.value }))}
                  />
                </td>
                <td>
                  {r ? (r.pass === null ? r.reason : r.pass ? "Pass" : (r.reason ?? "Fail")) : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button onClick={run}>Check</button>
      {err && <p role="alert">{err}</p>}
      {out && (
        <p role="status">
          Overall: {out.overall}
          {out.criticalFailures.length ? ` (critical: ${out.criticalFailures.join(", ")})` : ""}
        </p>
      )}
    </div>
  );
}
