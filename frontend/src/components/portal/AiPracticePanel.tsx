import { useState } from "react";
import { apiFetch } from "../../lib/api";

// A27 AI006/AI007/AI014/AI015/AI017 — practice generator (POST /api/ai/practice). Not graded, no marks.
const KINDS = [
  ["practice-questions", "Practice questions"],
  ["revision-quiz", "Revision quiz"],
  ["case-study", "Case study"],
  ["scenario", "Scenario exercise"],
] as const;
type Result = { practice: string; notice: string; groundedIn: string[]; weakAreas: string[] };

export default function AiPracticePanel({ unit }: { unit: string }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("practice-questions");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState<Result | null>(null);
  async function generate() {
    setBusy(true);
    setErr(null);
    setOut(null);
    try {
      setOut(
        await apiFetch<Result>("/ai/practice", {
          method: "POST",
          body: JSON.stringify({ unit, kind }),
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not generate practice.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 rounded border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Practice for {unit}</h2>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          aria-label="Practice type"
          className="rounded border px-2 py-1 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          {KINDS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={generate}
          className="rounded bg-blue-700 px-3 py-1 text-sm text-white disabled:opacity-50"
        >
          {busy ? "Generating…" : "Generate"}
        </button>
      </div>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {out && (
        <div className="mt-3">
          <p className="text-xs text-slate-600">{out.notice}</p>
          {out.weakAreas.length > 0 && (
            <p className="mt-1 text-xs text-amber-700">
              Focus areas from your published results: {out.weakAreas.join(", ")}
            </p>
          )}
          <pre className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{out.practice}</pre>
          <p className="mt-1 text-xs text-slate-500">
            Sources: {out.groundedIn.join(", ") || "approved course material"}
          </p>
        </div>
      )}
    </section>
  );
}
