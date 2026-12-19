import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, StatCard } from "../../components/portal/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/portal/StateViews";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { STUDENT_LINKS_A24 } from "../../lib/student-links";

// A24 (STU009, ANA041) — the student's own learning timeline. Marks are not shown here; they stay on Grades.
type Kind =
  | "lesson"
  | "assessment"
  | "assignment"
  | "badge"
  | "microcredential"
  | "course_certificate";
type Ev = { kind: Kind; title: string; detail: string | null; at: string };
type Page = { events: Ev[]; nextBefore: string | null; counts: Record<Kind, number> };

const LABEL: Record<Kind, string> = {
  lesson: "Lessons",
  assessment: "Assessments",
  assignment: "Assignments",
  badge: "Badges",
  microcredential: "Micro-credentials",
  course_certificate: "Certificates",
};
const VERB: Record<Kind, string> = {
  lesson: "Completed lesson",
  assessment: "Submitted assessment",
  assignment: "Submitted assignment",
  badge: "Earned badge",
  microcredential: "Earned micro-credential",
  course_certificate: "Course certificate issued",
};

export default function StudentLearningHistory() {
  const userName = useCurrentUserName();
  const [kind, setKind] = useState<Kind | "">("");
  const [events, setEvents] = useState<Ev[]>([]);
  const [counts, setCounts] = useState<Page["counts"] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (before: string | null, replace: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ limit: "30" });
        if (kind) qs.set("kind", kind);
        if (before) qs.set("before", before);
        const page = await apiFetch<Page>(`/me/learning-history?${qs}`);
        setEvents((prev) => (replace ? page.events : [...prev, ...page.events]));
        setNext(page.nextBefore);
        setCounts(page.counts);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load your learning history.");
      } finally {
        setLoading(false);
      }
    },
    [kind],
  );

  useEffect(() => {
    void load(null, true);
  }, [load]);

  return (
    <PortalShell role="Student portal" links={STUDENT_LINKS_A24} userName={userName}>
      <h1 className="font-display text-2xl">Learning history</h1>
      <p className="mt-1 text-sm text-ink/60">
        Everything you have completed or handed in, newest first. Marks are on the Grades page.
      </p>

      {counts && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(Object.keys(LABEL) as Kind[]).map((k) => (
            <StatCard key={k} label={LABEL[k]} value={String(counts[k])} />
          ))}
        </div>
      )}

      <div className="mt-6">
        <PortalSection title="Timeline">
          <label className="mb-4 block text-sm">
            <span className="mr-2 text-ink/60">Show</span>
            <select
              className="input inline-block w-auto"
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind | "")}
            >
              <option value="">Everything</option>
              {(Object.keys(LABEL) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          {error && <ErrorState message={error} onRetry={() => load(null, true)} />}
          {!error && events.length === 0 && !loading && (
            <EmptyState
              title="Nothing here yet"
              hint="Complete a lesson or hand in work and it will appear in this list."
            />
          )}
          <ol className="divide-y divide-line">
            {events.map((e, i) => (
              <li
                key={`${e.kind}-${e.at}-${i}`}
                className="flex items-baseline justify-between gap-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium">{e.title}</p>
                  <p className="text-xs text-ink/55">
                    {VERB[e.kind]}
                    {e.detail ? ` · ${e.detail}` : ""}
                  </p>
                </div>
                <time className="shrink-0 font-mono text-xs text-ink/50" dateTime={e.at}>
                  {new Date(e.at).toLocaleDateString()}
                </time>
              </li>
            ))}
          </ol>
          {loading && <LoadingState />}
          {next && !loading && (
            <button type="button" className="btn-secondary mt-4" onClick={() => load(next, false)}>
              Show older
            </button>
          )}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
