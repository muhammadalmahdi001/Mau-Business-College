// A41 SRCH001/008/009/010/011/019/020 — one search page for the whole portal: autocomplete, kind filter, sorting, typo/synonym notices and the person's own search history with pause and clear.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../lib/api";
type Hit = {
  kind: string;
  refId: string;
  title: string;
  snippet: string;
  url: string;
  matched?: string[];
  viaSynonym?: boolean;
  viaTypo?: boolean;
};
type Res = {
  q: string;
  corrected: string | null;
  total: number;
  usedSynonyms: boolean;
  facets: Record<string, number>;
  results: Hit[];
};
type Hist =
  | { id: string; term: string }[]
  | { items?: { id: string; term: string }[]; paused?: boolean };
const KINDS = ["course", "lesson", "assignment", "discussion", "glossary", "library"];
export default function Search() {
  const [q, setQ] = useState(""),
    [kinds, setKinds] = useState<string[]>([]),
    [sort, setSort] = useState("relevance"),
    [res, setRes] = useState<Res | null>(null),
    [sugg, setSugg] = useState<{ text: string }[]>([]),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [hist, setHist] = useState<Hist | null>(null);
  const loadHist = () =>
    apiFetch<Hist>("/registry-srch41/history")
      .then(setHist)
      .catch(() => setHist(null));
  useEffect(() => {
    loadHist();
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) {
      setSugg([]);
      return;
    }
    const t = window.setTimeout(() => {
      apiFetch<{ text: string }[]>(`/registry-srch41/autocomplete?q=${encodeURIComponent(q)}`)
        .then(setSugg)
        .catch(() => setSugg([]));
    }, 200);
    return () => window.clearTimeout(t);
  }, [q]);
  async function go(term = q) {
    setErr("");
    setBusy(true);
    setSugg([]);
    try {
      setRes(
        await apiFetch<Res>(
          `/registry-srch41/search?q=${encodeURIComponent(term)}${kinds.length ? `&kinds=${kinds.join(",")}` : ""}&sort=${sort}`,
        ),
      );
      loadHist();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Search failed.");
      setRes(null);
    } finally {
      setBusy(false);
    }
  }
  const items = Array.isArray(hist) ? hist : (hist?.items ?? []),
    paused = !Array.isArray(hist) && !!hist?.paused;
  return (
    <main className="mx-auto max-w-3xl p-4 space-y-4">
      <h1 className="text-xl font-semibold">Search</h1>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
        className="space-y-2"
      >
        <label htmlFor="global-search" className="sr-only">
          Search courses, lessons, assignments, discussions and the glossary
        </label>
        <div className="relative">
          <input
            id="global-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full rounded-sm border border-line px-3 py-2"
            placeholder="Search courses, lessons, assignments, discussions…"
            autoComplete="off"
          />
          {sugg.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full rounded-sm border border-line bg-white shadow">
              {sugg.map((s) => (
                <li key={s.text}>
                  <button
                    type="button"
                    className="block w-full px-3 py-1 text-left hover:bg-slate-100"
                    onClick={() => {
                      setQ(s.text);
                      void go(s.text);
                    }}
                  >
                    {s.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {KINDS.map((k) => (
            <label key={k} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={kinds.includes(k)}
                onChange={(e) =>
                  setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))
                }
              />
              {k}
              {res?.facets?.[k] !== undefined ? ` (${res.facets[k]})` : ""}
            </label>
          ))}
          <label className="ml-auto">
            Sort{" "}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-sm border border-line px-1"
            >
              <option value="relevance">Relevance</option>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="title">Title</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={busy || q.trim().length < 2}
            className="rounded-sm bg-slate-900 px-3 py-1 text-white disabled:opacity-50"
          >
            Search
          </button>
        </div>
      </form>
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      <div aria-live="polite">
        {res && res.corrected && (
          <p className="text-sm">
            Showing results for <strong>{res.corrected}</strong>.
          </p>
        )}
        {res && res.usedSynonyms && (
          <p className="text-xs text-slate-600">Related words were included.</p>
        )}
        {res && res.total === 0 && (
          <p>Nothing found for “{res.q}”. Try fewer words or a different spelling.</p>
        )}
      </div>
      <ul className="space-y-3">
        {res?.results.map((r) => (
          <li key={r.kind + r.refId} className="rounded-sm border border-line p-3">
            <span className="mr-2 rounded bg-slate-100 px-1 text-xs uppercase">{r.kind}</span>
            <Link to={r.url} className="font-medium underline">
              {r.title}
            </Link>
            <p className="text-sm text-slate-700">{r.snippet}</p>
          </li>
        ))}
      </ul>
      <section aria-label="Your recent searches" className="border-t border-line pt-3 text-sm">
        <div className="flex items-center gap-3">
          <h2 className="font-medium">Your recent searches</h2>
          <button
            className="underline"
            onClick={() =>
              apiFetch("/registry-srch41/history/pause", {
                method: "POST",
                body: JSON.stringify({ paused: !paused }),
              }).then(loadHist)
            }
          >
            {paused ? "Resume history" : "Pause history"}
          </button>
          <button
            className="underline"
            onClick={() =>
              apiFetch("/registry-srch41/history/clear", { method: "POST" }).then(loadHist)
            }
          >
            Clear all
          </button>
        </div>
        {items.length === 0 ? (
          <p className="text-slate-600">{paused ? "History is paused." : "Nothing saved yet."}</p>
        ) : (
          <ul className="mt-1 flex flex-wrap gap-2">
            {items.map((h) => (
              <li
                key={h.id}
                className="flex items-center gap-1 rounded-full border border-line px-2"
              >
                <button
                  onClick={() => {
                    setQ(h.term);
                    void go(h.term);
                  }}
                >
                  {h.term}
                </button>
                <button
                  aria-label={`Remove ${h.term}`}
                  onClick={() =>
                    apiFetch(`/registry-srch41/history/${h.id}/remove`, { method: "POST" }).then(
                      loadHist,
                    )
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
