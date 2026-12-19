import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";

type Item = {
  id: string;
  comment: string;
  score: number | null;
  flagReason: string | null;
  flaggedAt: string;
};

// A30 COL024 — moderation queue for reported peer reviews: hide it or keep it, with a note.
export default function PeerReviewModeration() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  function load() {
    apiFetch<Item[]>("/peer-review/moderation/queue")
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load reports."));
  }
  useEffect(load, []);
  async function decide(id: string, hide: boolean) {
    const note = window
      .prompt(hide ? "Why is this review being hidden?" : "Why is this review being kept?")
      ?.trim();
    if (!note) return;
    try {
      await apiFetch(`/peer-review/${id}/moderate`, {
        method: "POST",
        body: JSON.stringify({ hide, note }),
      });
      setError(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the decision.");
    }
  }
  return (
    <div>
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {items?.length === 0 && <p className="text-sm text-ink/50">No reported reviews waiting.</p>}
      <ul className="space-y-3 text-sm">
        {items?.map((i) => (
          <li key={i.id} className="border border-line p-3">
            <p className="whitespace-pre-wrap">{i.comment}</p>
            <p className="mt-1 text-xs text-ink/55">
              Reported {new Date(i.flaggedAt).toLocaleDateString("en-KE")}: {i.flagReason}
            </p>
            <span className="mt-2 flex gap-3 text-xs">
              <button className="text-red-700 hover:underline" onClick={() => decide(i.id, true)}>
                Hide review
              </button>
              <button className="text-forest hover:underline" onClick={() => decide(i.id, false)}>
                Keep review
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
