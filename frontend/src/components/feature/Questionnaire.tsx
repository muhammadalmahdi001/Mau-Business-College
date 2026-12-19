// A48 — renders a feedback or survey form returned by the API ({ questions: [{ id, type, prompt, options, required }] }) and sends the answers back as [{ questionId, value }].
import { useState } from "react";
import { apiFetch } from "../../lib/api";
import { cell } from "../../lib/workspace-render";

type Q = {
  id: string;
  type: string;
  prompt: string;
  options?: string[] | null;
  required?: boolean;
};
type Form = {
  questions?: Q[];
  title?: string;
  description?: string;
  answered?: boolean;
  survey?: unknown;
  lesson?: { title: string };
  course?: { title: string };
  anonymous?: boolean;
};
type Val = string | number | string[] | undefined;

export default function Questionnaire({ form, submitPath }: { form: unknown; submitPath: string }) {
  const f = (form ?? {}) as Form;
  const qs = f.questions ?? [];
  const [v, setV] = useState<Record<string, Val>>({});
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  if (!qs.length)
    return (
      <p className="text-sm text-ink/60">
        {f.survey === null
          ? "There is no survey to answer right now."
          : "This form has no questions."}
      </p>
    );
  const scale = (q: Q) =>
    q.type === "nps" ? Array.from({ length: 11 }, (_, i) => i) : [1, 2, 3, 4, 5];
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const missing = qs.find(
      (q) =>
        q.required &&
        (v[q.id] === undefined ||
          v[q.id] === "" ||
          (Array.isArray(v[q.id]) && !(v[q.id] as string[]).length)),
    );
    if (missing) {
      setErr(`Please answer: ${missing.prompt}`);
      return;
    }
    setBusy(true);
    try {
      const r = await apiFetch<unknown>(submitPath, {
        method: "POST",
        body: JSON.stringify({
          answers: qs
            .filter((q) => v[q.id] !== undefined && v[q.id] !== "")
            .map((q) => ({ questionId: q.id, value: v[q.id] })),
        }),
      });
      setDone(
        typeof r === "object" && r && "message" in r
          ? cell((r as { message: unknown }).message)
          : "Thank you. Your answers have been recorded.",
      );
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (done)
    return (
      <p role="status" className="text-sm text-green-800">
        {done}
      </p>
    );
  return (
    <form
      onSubmit={send}
      className="space-y-4 border border-line bg-cream/40 p-4"
      aria-label={f.title ?? "Questionnaire"}
    >
      {(f.title || f.lesson || f.course) && (
        <h4 className="font-display text-base">{f.title ?? f.lesson?.title ?? f.course?.title}</h4>
      )}
      {f.description && <p className="text-sm text-ink/70">{f.description}</p>}
      {f.anonymous && <p className="text-xs text-ink/60">Your answers are anonymous.</p>}
      {f.answered && (
        <p className="text-xs text-gold-dark">
          You have already answered this. Sending again may replace your earlier answers.
        </p>
      )}
      {qs.map((q, i) => (
        <fieldset key={q.id} className="space-y-2">
          <legend className="text-sm font-medium">
            {i + 1}. {q.prompt}
            {q.required && <span className="text-red-700"> *</span>}
          </legend>
          {(q.type === "likert" || q.type === "rating" || q.type === "nps") && (
            <div className="flex flex-wrap gap-2">
              {scale(q).map((n) => (
                <label
                  key={n}
                  className={`cursor-pointer border px-3 py-1 text-sm ${v[q.id] === n ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={q.id}
                    checked={v[q.id] === n}
                    onChange={() => setV({ ...v, [q.id]: n })}
                  />
                  {n}
                </label>
              ))}
              <span className="w-full text-xs text-ink/50">
                {q.type === "nps"
                  ? "0 = not at all likely, 10 = extremely likely"
                  : "1 = lowest, 5 = highest"}
              </span>
            </div>
          )}
          {q.type === "single" &&
            (q.options ?? []).map((o) => (
              <label key={o} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={q.id}
                  checked={v[q.id] === o}
                  onChange={() => setV({ ...v, [q.id]: o })}
                />
                {o}
              </label>
            ))}
          {q.type === "multi" &&
            (q.options ?? []).map((o) => {
              const cur = (v[q.id] as string[] | undefined) ?? [];
              return (
                <label key={o} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={cur.includes(o)}
                    onChange={(e) =>
                      setV({
                        ...v,
                        [q.id]: e.target.checked ? [...cur, o] : cur.filter((x) => x !== o),
                      })
                    }
                  />
                  {o}
                </label>
              );
            })}
          {q.type === "text" && (
            <textarea
              className="input"
              rows={3}
              maxLength={2000}
              value={String(v[q.id] ?? "")}
              onChange={(e) => setV({ ...v, [q.id]: e.target.value })}
              aria-label={q.prompt}
            />
          )}
        </fieldset>
      ))}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <button disabled={busy} className="btn-primary disabled:opacity-50">
        {busy ? "Sending…" : "Send my answers"}
      </button>
    </form>
  );
}
