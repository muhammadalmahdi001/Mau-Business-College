// A40 UX010 — one search box for a list: type words, or `status:open course:BIT101`. The words and the filters the screen allows come back from /registry-ux40/search/parse so every list reads the query the same way; shows the active filters as removable chips and a hint when nothing is typed.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
export type SearchState = { terms: string[]; filters: Record<string, string>; empty: boolean };
export default function SearchFilterBar({
  surface,
  onChange,
  placeholder = "Search",
}: {
  surface: string;
  onChange: (s: SearchState) => void;
  placeholder?: string;
}) {
  const [q, setQ] = useState(""),
    [state, setState] = useState<SearchState & { hint?: string | null }>({
      terms: [],
      filters: {},
      empty: true,
    });
  useEffect(() => {
    const t = window.setTimeout(() => {
      apiFetch<SearchState & { hint?: string | null }>(
        `/registry-ux40/search/parse?surface=${encodeURIComponent(surface)}&q=${encodeURIComponent(q)}`,
      )
        .then((s) => {
          setState(s);
          onChange(s);
        })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, surface]); // eslint-disable-line react-hooks/exhaustive-deps
  const drop = (k: string) =>
    setQ((cur) => cur.replace(new RegExp(`${k}:("[^"]*"|\\S+)\\s*`, "i"), "").trim());
  return (
    <div role="search" className="space-y-1">
      <label className="sr-only" htmlFor={`search-${surface}`}>
        {placeholder}
      </label>
      <input
        id={`search-${surface}`}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-sm border border-line px-3 py-2 text-sm"
      />
      <div className="flex flex-wrap gap-1" aria-live="polite">
        {Object.entries(state.filters).map(([k, v]) => (
          <button
            key={k}
            type="button"
            onClick={() => drop(k)}
            className="rounded-sm border border-line bg-paper px-2 py-0.5 text-xs"
          >
            {k}: {v} <span aria-hidden="true">×</span>
            <span className="sr-only"> remove filter</span>
          </button>
        ))}
      </div>
      {state.empty && state.hint && <p className="text-xs text-slate-600">{state.hint}</p>}
    </div>
  );
}
