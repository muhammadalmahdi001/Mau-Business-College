// A40 UX018 — one short tip for the page, shown once; "Got it" records it so it never comes back. Not a modal: it never takes focus.
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { apiFetch } from "../../lib/api";
import { getToken } from "../../lib/token-store";
type Tip = { key: string; title: string; body: string };
export default function ProductTip() {
  const loc = useLocation(),
    [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    setTip(null);
    if (!getToken()) return;
    apiFetch<Tip[]>(`/registry-ux40/tips?route=${encodeURIComponent(loc.pathname)}`)
      .then((t) => setTip(t[0] ?? null))
      .catch(() => undefined);
  }, [loc.pathname]);
  if (!tip) return null;
  const done = () => {
    void apiFetch("/registry-ux40/tips/seen", {
      method: "POST",
      body: JSON.stringify({ tipKey: tip.key, dismissed: true }),
    }).catch(() => undefined);
    setTip(null);
  };
  return (
    <aside
      role="note"
      aria-label="Tip"
      className="mx-auto my-1 flex max-w-3xl items-start gap-3 rounded-sm border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"
    >
      <div className="flex-1">
        <strong>{tip.title}.</strong> {tip.body}
      </div>
      <button type="button" onClick={done} className="rounded-sm border border-sky-300 px-2 py-0.5">
        Got it
      </button>
    </aside>
  );
}
