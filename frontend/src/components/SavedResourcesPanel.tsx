import { useCallback, useEffect, useState } from "react";
import { PortalSection, Badge } from "./portal/Primitives";
import { apiFetch } from "../lib/api";

// A10 (STU019) — the student's saved resources. The library only drew a ★ on results; the saved list itself
// (GET /library/bookmarks/mine) was fetched for its ids and never shown, so there was no way to see, annotate or remove them.
type Saved = {
  id: string;
  resourceId: string;
  note: string | null;
  createdAt: string;
  resource: {
    id: string;
    title: string;
    author?: string | null;
    resourceType?: string | null;
    url?: string | null;
  };
};

export default function SavedResourcesPanel({
  version,
  onRemoved,
}: {
  version: number;
  onRemoved: (resourceId: string) => void;
}) {
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<Saved[]>("/library/bookmarks/mine")
      .then(setRows)
      .catch((e) => {
        setRows([]);
        setError(e instanceof Error ? e.message : "Could not load your saved resources.");
      });
  }, []);
  useEffect(load, [load, version]);

  async function saveNote(r: Saved) {
    setError(null);
    try {
      await apiFetch(`/library/bookmarks/${r.resourceId}`, {
        method: "POST",
        body: JSON.stringify({ note: draft.trim() }),
      });
      setEditing(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the note.");
    }
  }
  async function remove(r: Saved) {
    setError(null);
    try {
      await apiFetch(`/library/bookmarks/${r.resourceId}`, { method: "DELETE" });
      onRemoved(r.resourceId);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove it.");
    }
  }

  return (
    <PortalSection title="My saved resources">
      {error && (
        <p role="alert" className="mb-2 text-sm text-navy-dark">
          {error}
        </p>
      )}
      {rows && rows.length === 0 && (
        <p className="text-sm text-ink/50">
          Nothing saved yet. Use ☆ Save on a result to keep it here.
        </p>
      )}
      <ul className="divide-y divide-line">
        {rows?.map((r) => (
          <li key={r.id} className="py-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{r.resource?.title ?? "Resource"}</p>
                <p className="mt-1 flex items-center gap-2 text-xs text-ink/50">
                  {r.resource?.resourceType && (
                    <Badge tone="neutral">{r.resource.resourceType.replace(/_/g, " ")}</Badge>
                  )}
                  {r.resource?.author ?? "Unknown author"} · saved{" "}
                  {new Date(r.createdAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3 text-xs">
                {r.resource?.url && (
                  <a
                    href={r.resource.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-navy hover:underline"
                  >
                    Open
                  </a>
                )}
                <button
                  className="text-ink/50 hover:text-navy"
                  onClick={() => {
                    setEditing(editing === r.id ? null : r.id);
                    setDraft(r.note ?? "");
                  }}
                >
                  {r.note ? "Edit note" : "Add note"}
                </button>
                <button className="text-ink/50 hover:text-navy" onClick={() => remove(r)}>
                  Remove
                </button>
              </div>
            </div>
            {editing === r.id ? (
              <div className="mt-2 flex gap-2">
                <input
                  className="input"
                  maxLength={500}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label="Note"
                />
                <button className="btn-primary px-3 py-1 text-xs" onClick={() => saveNote(r)}>
                  Save
                </button>
              </div>
            ) : r.note ? (
              <p className="mt-2 text-xs text-ink/65">{r.note}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}
