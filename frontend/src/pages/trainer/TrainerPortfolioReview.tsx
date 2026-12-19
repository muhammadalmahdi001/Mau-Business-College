import { useEffect, useState } from "react";
import RelatedTools from "../../components/portal/RelatedTools";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/portal/StateViews";
import { apiFetch, openPortfolioFile, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

// A23 (PORT012, PORT016): review a student's portfolio item and record how its evidence was checked.
type Pending = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  linkUrl: string | null;
  submittedAt: string | null;
  student: { id: string; user: { name: string } };
  files: { assetId: string; name: string }[];
  verification: string;
};
const OUTCOMES = [
  ["verified", "Verified"],
  ["unverifiable", "Could not verify"],
  ["rejected", "Rejected"],
] as const;
const METHODS = [
  ["document_check", "Checked the document"],
  ["observed_work", "Saw the work done"],
  ["employer_confirmation", "Employer confirmed"],
  ["other", "Other"],
] as const;

export default function TrainerPortfolioReview() {
  const userName = useCurrentUserName();
  const [items, setItems] = useState<Pending[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [outcome, setOutcome] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<Record<string, string>>({});

  function load() {
    setError(null);
    apiFetch<Pending[]>("/portfolio-review/pending")
      .then(setItems)
      .catch((e) => {
        setItems([]);
        setError(e instanceof Error ? e.message : "Could not load the review queue.");
      });
  }
  useEffect(load, []);

  async function decide(id: string, decision: "approved" | "changes_requested") {
    setError(null);
    try {
      await apiFetch(`/portfolio-review/items/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, note: notes[id] || undefined }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record that review.");
    }
  }
  async function verify(id: string) {
    setError(null);
    try {
      await apiFetch(`/portfolio-review/items/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({
          outcome: outcome[id] ?? "verified",
          method: method[id] ?? "document_check",
          note: notes[id] || undefined,
        }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record that verification.");
    }
  }

  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Portfolio review</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Items your students have sent for review. Approving an item does not change any academic
        record; recording a verification says how the evidence was checked.
      </p>
      {error && (
        <div className="mt-4">
          <ErrorState message={error} onRetry={load} />
        </div>
      )}
      {items === null && <LoadingState label="Loading the review queue…" />}
      {items && items.length === 0 && !error && (
        <div className="mt-8">
          <EmptyState
            title="Nothing waiting for review"
            hint="Items appear here when a student sends them for review."
          />
        </div>
      )}
      <div className="mt-8 space-y-4">
        {items?.map((p) => (
          <PortalSection key={p.id} title={`${p.student.user.name} — ${p.title}`}>
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{p.category}</Badge>
              <Badge tone="neutral">{p.verification}</Badge>
            </div>
            {p.description && <p className="mt-3 whitespace-pre-line text-sm">{p.description}</p>}
            {p.linkUrl && /^https?:\/\//i.test(p.linkUrl) && (
              <a
                href={p.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 block text-xs text-navy underline"
              >
                {p.linkUrl}
              </a>
            )}
            {p.files.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-3 text-xs">
                {p.files.map((f) => (
                  <button
                    key={f.assetId}
                    type="button"
                    className="text-navy underline"
                    onClick={() =>
                      openPortfolioFile(f.assetId).catch((e) =>
                        setError(e instanceof Error ? e.message : "Could not open the file."),
                      )
                    }
                  >
                    {f.name}
                  </button>
                ))}
              </p>
            )}
            <textarea
              rows={2}
              aria-label="Note"
              placeholder="Note (required when asking for changes or when evidence cannot be verified)"
              value={notes[p.id] ?? ""}
              onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))}
              className="input mt-3"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <select
                aria-label="Verification outcome"
                value={outcome[p.id] ?? "verified"}
                onChange={(e) => setOutcome((o) => ({ ...o, [p.id]: e.target.value }))}
                className="input w-auto"
              >
                {OUTCOMES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <select
                aria-label="How it was checked"
                value={method[p.id] ?? "document_check"}
                onChange={(e) => setMethod((m) => ({ ...m, [p.id]: e.target.value }))}
                className="input w-auto"
              >
                {METHODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <button className="btn-secondary" onClick={() => verify(p.id)}>
                Record verification
              </button>
            </div>
            <div className="mt-3 flex gap-3">
              <button className="btn-primary" onClick={() => decide(p.id, "approved")}>
                Approve
              </button>
              <button className="btn-secondary" onClick={() => decide(p.id, "changes_requested")}>
                Request changes
              </button>
            </div>
          </PortalSection>
        ))}
      </div>
      <RelatedTools area="portfolio" />
    </PortalShell>
  );
}
