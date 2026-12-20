import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-VER-004 - internal verifier builds a reproducible sample; the seed is shown so the selection can be audited and re-run. */
export function SamplingPlanner({ population }: { population: any[] }) {
  const [rate, setRate] = useState(20 as number);
  const [min, setMin] = useState(2 as number);
  const [seed, setSeed] = useState(new Date().toISOString().slice(0, 10) as string);
  const [out, setOut] = useState(null as any);
  const [err, setErr] = useState("" as string);
  const run = async () => {
    setErr("");
    try {
      setOut(
        await poe.call("POE-VER-004", { population, baseRatePct: rate, minPerAssessor: min, seed }),
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <section>
      <label>
        Base rate %{" "}
        <input type="number" value={rate} onChange={(e: any) => setRate(Number(e.target.value))} />
      </label>
      <label>
        Minimum per assessor{" "}
        <input type="number" value={min} onChange={(e: any) => setMin(Number(e.target.value))} />
      </label>
      <label>
        Seed <input value={seed} onChange={(e: any) => setSeed(e.target.value)} />
      </label>
      <button onClick={run}>Draw sample</button>
      {err && <p role="alert">{err}</p>}
      {out && (
        <div>
          <p>
            {out.sample.length} portfolios sampled. {out.rationale}
          </p>
          <ul>
            {Object.entries(out.perAssessor).map(([a, n]) => (
              <li key={a}>
                {a}: {String(n)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
