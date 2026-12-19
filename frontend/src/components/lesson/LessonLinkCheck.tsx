import { useState } from "react";
import { apiFetch } from "../../lib/api";

// A6 (CNT047) — checks every web link used by this course's lessons and lists the ones that fail.

type Broken = {
  lessonId: string;
  lessonTitle: string;
  where: string;
  url: string;
  status: number | null;
  error: string | null;
};
type Result = {
  checkedAt: string;
  found: number;
  checked: number;
  skipped: number;
  brokenCount: number;
  broken: Broken[];
};

export default function LessonLinkCheck({ courseId }: { courseId: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await apiFetch<Result>(`/content/course/${courseId}/link-check`, { method: "POST" }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check the links.");
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-4 max-w-2xl rounded border border-line p-3"
      aria-label="Lesson link check"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Check lesson links</h2>
          <p className="text-xs text-ink/60">
            Tests every web link in this course&apos;s lessons (up to 60 per run) and lists any that
            no longer work.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary px-3 py-1 text-xs disabled:opacity-50"
          disabled={busy}
          onClick={() => void run()}
        >
          {busy ? "Checking…" : "Check links"}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-navy-dark">{error}</p>}
      {result && (
        <div className="mt-3 text-sm" role="status">
          <p>
            Checked {result.checked} of {result.found} link{result.found === 1 ? "" : "s"} —{" "}
            {result.brokenCount === 0 ? "all working." : `${result.brokenCount} not working.`}
            {result.skipped > 0 &&
              ` ${result.skipped} not checked this time; fix these and run it again.`}
          </p>
          {result.broken.length > 0 && (
            <ul className="mt-2 divide-y divide-line">
              {result.broken.map((b, i) => (
                <li key={`${b.lessonId}-${i}`} className="py-2">
                  <p className="font-medium">
                    {b.lessonTitle}{" "}
                    <span className="text-xs font-normal text-ink/60">· {b.where}</span>
                  </p>
                  <p className="break-all text-xs text-ink/70">{b.url}</p>
                  <p className="text-xs text-navy-dark">
                    {b.status ? `Returned HTTP ${b.status}` : (b.error ?? "Could not be reached")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
