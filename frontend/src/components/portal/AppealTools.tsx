// A40 APL002/006/007/008 — on the learner's appeals page: pick a published result, see at once whether an appeal is allowed and how long is left, ask for a grade clarification first, and read answers.
import { FormEvent, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { formatDateTime } from "../../lib/formatDateTime";
type Assessment = { id: string; title: string; resultsPublished?: boolean };
type Elig = {
  eligible: boolean;
  problems: string[];
  deadline: {
    applicable: boolean;
    reason?: string;
    windowDays?: number;
    open?: boolean;
    daysLeft?: number;
    daysLate?: number;
    closesAt?: string;
  };
};
type Clar = {
  id: string;
  reason: string;
  status: string;
  decision: string | null;
  createdAt: string;
};
export default function AppealTools() {
  const [list, setList] = useState<Assessment[]>([]),
    [id, setId] = useState(""),
    [elig, setElig] = useState<Elig | null>(null),
    [q, setQ] = useState(""),
    [mine, setMine] = useState<Clar[]>([]),
    [msg, setMsg] = useState<string | null>(null),
    [err, setErr] = useState<string | null>(null);
  const loadMine = () =>
    apiFetch<Clar[]>("/registry-apl40/clarification/mine")
      .then(setMine)
      .catch(() => setMine([]));
  useEffect(() => {
    apiFetch<Assessment[]>("/exams/available/mine")
      .then((r) => setList(r.filter((x) => x.resultsPublished)))
      .catch(() => undefined);
    loadMine();
  }, []);
  useEffect(() => {
    setElig(null);
    if (id)
      apiFetch<Elig>(`/registry-apl40/eligibility/assessment/${id}`)
        .then(setElig)
        .catch((e) => setErr(e.message));
  }, [id]);
  async function ask(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch("/registry-apl40/clarification", {
        method: "POST",
        body: JSON.stringify({ assessmentId: id, question: q }),
      });
      setQ("");
      setMsg("Your question was sent to the person who marked this.");
      loadMine();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not send.");
    }
  }
  const d = elig?.deadline;
  return (
    <section
      aria-labelledby="apl-tools"
      className="mt-6 space-y-3 rounded-sm border border-line p-4 text-sm"
    >
      <h2 id="apl-tools" className="font-display text-lg">
        Check a result before you appeal
      </h2>
      <label className="block text-xs">
        Result
        <select
          value={id}
          onChange={(e) => setId(e.target.value)}
          className="ml-2 rounded-sm border border-line px-2 py-1 text-sm"
        >
          <option value="">Choose…</option>
          {list.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      </label>
      {elig && (
        <div
          role="status"
          className={`rounded-sm border p-3 ${elig.eligible ? "border-green-300 bg-green-50" : "border-amber-300 bg-amber-50"}`}
        >
          <p className="font-medium">
            {elig.eligible ? "You can appeal this result." : "You cannot appeal this result yet."}
          </p>
          {elig.problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {d?.applicable && d.open && (
            <p>
              {d.daysLeft} day(s) left — closes {formatDateTime(d.closesAt, false)} ({d.windowDays}
              -day window).
            </p>
          )}
          {d?.applicable && !d.open && <p>The window closed {d.daysLate} day(s) ago.</p>}
          {d && !d.applicable && <p>{d.reason}</p>}
        </div>
      )}
      {id && elig?.eligible && (
        <form onSubmit={ask} className="space-y-2">
          <label className="block text-xs">
            Not sure why you got this grade? Ask first
            <textarea
              required
              minLength={10}
              maxLength={2000}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="mt-1 block w-full rounded-sm border border-line p-2 text-sm"
              rows={3}
            />
          </label>
          <button className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper">
            Ask for a clarification
          </button>
        </form>
      )}
      {msg && (
        <p role="status" className="text-green-800">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="divide-y divide-line">
          {mine.map((c) => (
            <li key={c.id} className="py-2">
              <p>{c.reason}</p>
              <p className="text-xs text-ink/60">
                {c.status === "decided"
                  ? `Answer: ${c.decision}`
                  : `Waiting for an answer · asked ${formatDateTime(c.createdAt, false)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
