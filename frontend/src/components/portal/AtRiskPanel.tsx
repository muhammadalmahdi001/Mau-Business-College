// A25 (DASH027 / ANA014 / ANA015 / AI035) — at-risk learners (missing work, inactivity) for the caller's own courses.
// The server decides the scope (lib/at-risk-service.ts); this panel only shows what it returns. A 403 means the role has no
// access (for example an auditor opening the shared admin dashboard), so the panel hides itself instead of showing an error.
import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "../../lib/api";
import { PortalSection, Badge } from "./Primitives";
import { LoadingState, ErrorState, EmptyState } from "./StateViews";

type Row = {
  studentId: string;
  fullName: string;
  studentNumber: string | null;
  signals: ("missing_work" | "inactive")[];
  missing: { assignmentId: string; title: string; daysLate: number }[];
  daysInactive: number | null;
  severity: "high" | "medium";
};
type Counts = { learners: number; missingWork: number; inactive: number; both: number };
type Overview = {
  thresholds: { inactiveDays: number; missingWorkMin: number };
  courses: {
    courseId: string;
    courseTitle: string;
    counts: Counts;
    learners: Row[];
    truncated: boolean;
  }[];
  totals: Counts;
  coursesTruncated: boolean;
};

export default function AtRiskPanel({ canNotify = false }: { canNotify?: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function load() {
    apiFetch<Overview>("/at-risk")
      .then(setData)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 403) setHidden(true);
        else setError(e instanceof Error ? e.message : "Could not load at-risk learners.");
      });
  }
  useEffect(load, []);

  async function notify() {
    setMsg(null);
    try {
      const r = await apiFetch<{ created: number; candidates: number }>("/at-risk/notify", {
        method: "POST",
      });
      setMsg(
        r.created
          ? `Alert sent (${r.created}).`
          : r.candidates
            ? "Already alerted in the last 3 days."
            : "Nothing to alert right now.",
      );
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not send the alert.");
    }
  }

  if (hidden) return null;
  return (
    <PortalSection
      title="At-risk learners"
      action={
        canNotify && data && data.totals.learners > 0 ? (
          <button onClick={notify} className="btn-secondary text-xs">
            Send me the alert
          </button>
        ) : undefined
      }
    >
      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            setError(null);
            load();
          }}
        />
      )}
      {!data && !error && <LoadingState label="Checking missing work and activity…" />}
      {data && data.courses.length === 0 && (
        <EmptyState
          title="No at-risk learners right now"
          hint={`Flagged when overdue work is not handed in, or there is no login or lesson activity for ${data.thresholds.inactiveDays} days.`}
        />
      )}
      {data && data.courses.length > 0 && (
        <>
          <p className="text-xs text-ink/60">
            {data.totals.learners} learner(s): {data.totals.missingWork} with missing work,{" "}
            {data.totals.inactive} inactive {data.thresholds.inactiveDays}+ days, {data.totals.both}{" "}
            with both.
          </p>
          <div className="mt-3 space-y-5">
            {data.courses.map((c) => (
              <div key={c.courseId}>
                <h3 className="text-sm font-medium">
                  {c.courseTitle} <span className="text-xs text-ink/50">({c.counts.learners})</span>
                </h3>
                <ul className="mt-1 divide-y divide-line">
                  {c.learners.slice(0, 8).map((l) => (
                    <li
                      key={l.studentId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span>
                        {l.fullName}
                        {l.studentNumber ? (
                          <span className="text-xs text-ink/50"> · {l.studentNumber}</span>
                        ) : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        {l.signals.includes("missing_work") && (
                          <Badge tone="danger">
                            {l.missing.length} overdue: {l.missing[0]?.title}
                            {l.missing.length > 1 ? ` +${l.missing.length - 1}` : ""}
                          </Badge>
                        )}
                        {l.signals.includes("inactive") && (
                          <Badge tone="warn">
                            {l.daysInactive === null
                              ? "No activity yet"
                              : `Inactive ${l.daysInactive}d`}
                          </Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {c.learners.length > 8 && (
                  <p className="text-xs text-ink/50">
                    +{c.learners.length - 8} more{c.truncated ? " (list capped)" : ""}. Open the
                    course in Early-warning signals.
                  </p>
                )}
              </div>
            ))}
          </div>
          {data.coursesTruncated && (
            <p className="mt-2 text-xs text-ink/50">Showing the first 100 courses.</p>
          )}
        </>
      )}
      {msg && (
        <p role="status" className="mt-2 text-xs text-ink/60">
          {msg}
        </p>
      )}
    </PortalSection>
  );
}
