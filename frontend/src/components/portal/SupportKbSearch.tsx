import { useState } from "react";
import { apiFetch } from "../../lib/api";

type Hit = { id: string; title: string; category: string; excerpt: string };
type Article = { id: string; title: string; body: string };

// A30 SUP022 — search help articles before raising a ticket; rate each one.
export default function SupportKbSearch() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [open, setOpen] = useState<Article | null>(null);
  const [rated, setRated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    setError(null);
    try {
      setHits(await apiFetch<Hit[]>(`/support-kb/search?q=${encodeURIComponent(q)}`));
      setOpen(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed.");
    }
  }
  async function read(id: string) {
    try {
      setOpen(await apiFetch<Article>(`/support-kb/articles/${id}`));
      setRated(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the article.");
    }
  }
  async function rate(helpful: boolean) {
    if (!open) return;
    try {
      await apiFetch(`/support-kb/articles/${open.id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ helpful }),
      });
      setRated(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your rating.");
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          aria-label="Search help articles"
          className="flex-1 rounded border border-line px-3 py-2 text-sm"
          placeholder="Search help, e.g. reset password"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
        />
        <button onClick={search} className="rounded bg-navy px-3 py-2 text-sm text-white">
          Search
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {hits && hits.length === 0 && (
        <p className="mt-3 text-sm text-ink/50">
          No help article matched. You can raise a ticket instead.
        </p>
      )}
      {!open && (
        <ul className="mt-3 divide-y divide-line">
          {hits?.map((h) => (
            <li key={h.id} className="py-2">
              <button
                onClick={() => read(h.id)}
                className="text-left text-sm font-medium text-navy hover:underline"
              >
                {h.title}
              </button>
              <p className="text-xs text-ink/55">{h.excerpt}</p>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="mt-3">
          <button onClick={() => setOpen(null)} className="text-xs text-navy hover:underline">
            Back to results
          </button>
          <h3 className="mt-2 text-sm font-medium">{open.title}</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm text-ink/70">{open.body}</p>
          {rated ? (
            <p className="mt-3 text-xs text-forest">Thanks for the feedback.</p>
          ) : (
            <p className="mt-3 text-xs">
              Did this help?{" "}
              <button onClick={() => rate(true)} className="text-forest hover:underline">
                Yes
              </button>{" "}
              ·{" "}
              <button onClick={() => rate(false)} className="text-red-700 hover:underline">
                No
              </button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
