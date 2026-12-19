import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, openStoredFile, useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";
import { LoadingState, EmptyState } from "../../components/portal/StateViews"; // A25 (UX005)

// A10 (STU036 / ASN033) — peer review end to end: the work you were given (no names), a form to review it, and the
// anonymous reviews your own work received.
type Item = {
  submissionId: string;
  label: string;
  textAnswer: string | null;
  files: { assetId: string; name: string }[];
  myReview: { score: number | null; comment: string } | null;
};
type Assigned = {
  enabled: boolean;
  open: boolean;
  opensAt?: string;
  title: string;
  perStudent?: number;
  items: Item[];
};
type Received = {
  id: string;
  label: string;
  score: number | null;
  comment: string;
  createdAt: string;
}[];

function ReviewForm({ item, onSaved }: { item: Item; onSaved: () => void }) {
  const [comment, setComment] = useState("");
  const [score, setScore] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setErr(null);
    if (comment.trim().length < 3) {
      setErr("Write at least a few words of feedback.");
      return;
    }
    const n = score.trim() === "" ? undefined : Number(score);
    if (n !== undefined && (!Number.isFinite(n) || n < 0 || n > 100)) {
      setErr("A score must be between 0 and 100.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/peer-review", {
        method: "POST",
        body: JSON.stringify({
          submissionId: item.submissionId,
          comment: comment.trim(),
          ...(n !== undefined ? { score: n } : {}),
        }),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your review.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 space-y-2">
      <textarea
        className="input"
        rows={4}
        placeholder="What works well, and what would make it better?"
        aria-label="Your feedback"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      <input
        className="input !w-40"
        inputMode="numeric"
        placeholder="Score 0–100 (optional)"
        aria-label="Score"
        value={score}
        onChange={(e) => setScore(e.target.value)}
      />
      {err && (
        <p role="alert" className="text-xs text-red-700">
          {err}
        </p>
      )}
      <button className="btn-primary px-3 py-1 text-xs" disabled={busy} onClick={submit}>
        Send review
      </button>
      <p className="text-xs text-ink/50">
        Your review is anonymous and is feedback only — it never changes anyone's mark.
      </p>
    </div>
  );
}

export default function StudentPeerReview() {
  const userName = useCurrentUserName();
  const { assignmentId = "" } = useParams();
  const [data, setData] = useState<Assigned | null>(null);
  const [got, setGot] = useState<Received>([]);
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [reportError, setReportError] = useState<string | null>(null);
  async function report(id: string) {
    const reason = window
      .prompt("What is wrong with this review? (offensive, off-topic, unfair…)")
      ?.trim();
    if (!reason) return;
    try {
      await apiFetch(`/peer-review/${id}/report`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setReported(new Set([...reported, id]));
      setReportError(null);
    } catch (e) {
      setReportError(e instanceof Error ? e.message : "Could not report the review.");
    }
  }
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<Assigned>(`/peer-review/assigned/${assignmentId}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load peer review."));
    apiFetch<Received>(`/peer-review/received/${assignmentId}`)
      .then(setGot)
      .catch(() => setGot([]));
  }, [assignmentId]);
  useEffect(load, [load]);

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <Link to="/student/assignments" className="text-xs underline">
        ← Assignment Centre
      </Link>
      <h1 className="mt-2 font-display text-2xl">Peer review{data ? ` — ${data.title}` : ""}</h1>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-6 space-y-6">
        <PortalSection title="Work to review">
          {!data ? (
            <LoadingState label="Loading…" />
          ) : !data.enabled ? (
            <p className="text-sm text-ink/60">
              Peer review is not switched on for this assignment.
            </p>
          ) : !data.open ? (
            <p className="text-sm text-ink/60">
              Peer review opens after the deadline
              {data.opensAt ? ` (${new Date(data.opensAt).toLocaleString()})` : ""}.
            </p>
          ) : data.items.length === 0 ? (
            <p className="text-sm text-ink/60">
              There is no one else's work for you to review yet. If you have not handed in, you are
              not asked to review.
            </p>
          ) : (
            <ul className="space-y-6">
              {data.items.map((it) => (
                <li key={it.submissionId} className="border border-line p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium">{it.label}</h3>
                    {it.myReview && <Badge tone="ok">Reviewed</Badge>}
                  </div>
                  {it.textAnswer && (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{it.textAnswer}</p>
                  )}
                  {it.files.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-3 text-sm">
                      {it.files.map((f) => (
                        <li key={f.assetId}>
                          <button
                            className="underline"
                            onClick={() =>
                              openStoredFile(f.assetId).catch((e) =>
                                setError(
                                  e instanceof Error ? e.message : "Could not open the file.",
                                ),
                              )
                            }
                          >
                            {f.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!it.textAnswer && it.files.length === 0 && (
                    <p className="mt-2 text-sm text-ink/60">This submission has no content.</p>
                  )}
                  {it.myReview ? (
                    <div className="mt-3 border-t border-line pt-3 text-sm">
                      <p className="text-xs text-ink/50">
                        Your review{it.myReview.score != null ? ` · ${it.myReview.score}/100` : ""}
                      </p>
                      <p className="whitespace-pre-wrap">{it.myReview.comment}</p>
                    </div>
                  ) : (
                    <ReviewForm item={it} onSaved={load} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </PortalSection>

        <PortalSection title="Reviews of my work">
          {reportError && (
            <p role="alert" className="mb-2 text-sm text-red-700">
              {reportError}
            </p>
          )}
          {got.length === 0 ? (
            <EmptyState
              title="No one has reviewed your work yet."
              hint="Reviews from your peers will appear here once they submit them."
            />
          ) : (
            <ul className="space-y-3 text-sm">
              {got.map((r, i) => (
                <li key={i} className="border border-line p-3">
                  <p className="text-xs text-ink/50">
                    {r.label}
                    {r.score != null ? ` · ${r.score}/100` : ""} ·{" "}
                    {new Date(r.createdAt).toLocaleDateString()}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{r.comment}</p>
                  {reported.has(r.id) ? (
                    <p className="mt-1 text-xs text-ink/50">
                      Reported. A moderator will look at it.
                    </p>
                  ) : (
                    <button
                      className="mt-1 text-xs text-red-700 hover:underline"
                      onClick={() => report(r.id)}
                    >
                      Report this review
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
