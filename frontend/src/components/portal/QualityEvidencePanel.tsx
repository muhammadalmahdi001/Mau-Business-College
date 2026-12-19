// A31 FDB020 — evidence list + add form for a corrective action, improvement action or course evaluation.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

type Row = {
  id: string;
  title: string;
  url: string | null;
  fileAssetId: string | null;
  note: string | null;
  addedByName: string;
  createdAt: string;
};
export type EvidenceTarget = "corrective_action" | "improvement_action" | "course_evaluation";

export function QualityEvidencePanel({
  targetType,
  targetId,
}: {
  targetType: EvidenceTarget;
  targetId: string;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState({ title: "", url: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows(
        await apiFetch<Row[]>(
          `/quality-evidence?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`,
        ),
      );
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load evidence.");
    }
  }, [targetType, targetId]);
  useEffect(() => {
    void load();
  }, [load]);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/quality-evidence", {
        method: "POST",
        body: JSON.stringify({
          targetType,
          targetId,
          title: form.title,
          url: form.url,
          note: form.note || null,
        }),
      });
      setForm({ title: "", url: "", note: "" });
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not save evidence.");
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!(await confirmAction("Remove this evidence?"))) return;
    try {
      await apiFetch(`/quality-evidence/${id}`, { method: "DELETE" });
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not remove.");
    }
  }
  return (
    <div className="mt-2 border-l-2 border-line pl-3 text-sm">
      <p className="text-xs font-semibold uppercase text-ink/50">Evidence ({rows.length})</p>
      {err && (
        <p role="alert" className="text-xs text-red-700">
          {err}
        </p>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="py-0.5">
            {r.url ? (
              <a className="underline" href={r.url} target="_blank" rel="noreferrer noopener">
                {r.title}
              </a>
            ) : (
              <span>{r.title}</span>
            )}
            <span className="ml-2 text-xs text-ink/50">
              {r.addedByName} · {new Date(r.createdAt).toLocaleDateString()}
            </span>
            {r.note && <span className="block text-xs text-ink/60">{r.note}</span>}
            <button className="ml-2 text-xs underline" onClick={() => void remove(r.id)}>
              Remove
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="text-ink/50">No evidence yet.</li>}
      </ul>
      <form className="mt-1 grid gap-1 sm:grid-cols-3" onSubmit={add}>
        <label className="sr-only" htmlFor={`qe-t-${targetId}`}>
          Evidence title
        </label>
        <input
          id={`qe-t-${targetId}`}
          className="input"
          placeholder="Title"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          required
        />
        <label className="sr-only" htmlFor={`qe-u-${targetId}`}>
          Evidence link (https)
        </label>
        <input
          id={`qe-u-${targetId}`}
          className="input"
          placeholder="https://…"
          value={form.url}
          onChange={(e) => setForm({ ...form, url: e.target.value })}
          required
        />
        <button className="btn-secondary" disabled={busy}>
          Attach
        </button>
        <input
          className="input sm:col-span-3"
          aria-label="Note (optional)"
          placeholder="Note (optional)"
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
      </form>
    </div>
  );
}
