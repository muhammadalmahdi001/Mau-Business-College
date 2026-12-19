// A26 (ADM008 / ADM010) — learning content and assessment catalogue across courses.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, StatCard } from "../../components/portal/Primitives";
import { LoadingState, EmptyState, ErrorState } from "../../components/portal/StateViews";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Lessons = {
  published: number;
  pendingReview: number;
  draft: number;
  rejected: number;
  total: number;
};
type Assessments = { draft: number; published: number; resultsPublished: number; total: number };
type Row = {
  courseId: string;
  title: string;
  courseLive: boolean;
  lessons: Lessons;
  assessments: Assessments;
};
type Catalogue = {
  courses: Row[];
  totals: { courses: number; lessons: Lessons; assessments: Assessments };
};
type LessonItem = {
  id: string;
  title: string;
  moduleTitle: string;
  isPublished: boolean;
  approvalStatus: string;
};

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/content-catalogue", label: "Content Catalogue" },
  ...A18_LINKS,
];
const CAN_UNPUBLISH = ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "QA_OFFICER"];

export default function AdminContentCatalogue() {
  const userName = useCurrentUserName();
  const [data, setData] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [lessons, setLessons] = useState<LessonItem[] | null>(null);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const role = getRole() ?? "";

  const load = useCallback(() => {
    setError(null);
    apiFetch<Catalogue>("/content-admin/courses")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const showLessons = (courseId: string) => {
    setOpen(courseId);
    setLessons(null);
    setActionError(null);
    setReason("");
    apiFetch<{ lessons: LessonItem[] }>(`/content-admin/courses/${courseId}/lessons`)
      .then((r) => setLessons(r.lessons))
      .catch((e: Error) => setActionError(e.message));
  };
  const unpublish = async (lessonId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/content-admin/lessons/${lessonId}/unpublish`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setReason("");
      if (open) showLessons(open);
      load();
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl text-ink">Content and assessment catalogue</h1>
      <p className="mt-1 text-sm text-ink/60">
        Lessons and assessments in every course. Open the review queue to approve lessons, or
        Examinations to manage assessments.
      </p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <Link className="underline" to="/admin/qa-governance">
          Content review queue
        </Link>
        <Link className="underline" to="/admin/exams">
          Examinations
        </Link>
      </div>
      {error && (
        <div className="mt-4">
          <ErrorState message={error} onRetry={load} />
        </div>
      )}
      {!data && !error && <LoadingState label="Loading the catalogue…" />}
      {data && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Courses" value={data.totals.courses} />
            <StatCard label="Lessons published" value={data.totals.lessons.published} />
            <StatCard label="Lessons awaiting review" value={data.totals.lessons.pendingReview} />
            <StatCard label="Draft assessments" value={data.totals.assessments.draft} />
          </div>
          <PortalSection title="Courses">
            {data.courses.length === 0 ? (
              <EmptyState
                title="No courses yet"
                hint="Courses appear here once they are created."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="p-2">Course</th>
                      <th className="p-2">Lessons (pub / review / draft)</th>
                      <th className="p-2">Assessments (pub / draft / results out)</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.courses.map((c) => (
                      <tr key={c.courseId} className="border-t border-line">
                        <td className="p-2">
                          {c.title}
                          {!c.courseLive && (
                            <span className="ml-2 text-xs text-ink/50">(not live)</span>
                          )}
                        </td>
                        <td className="p-2">
                          {c.lessons.published} / {c.lessons.pendingReview} / {c.lessons.draft}
                        </td>
                        <td className="p-2">
                          {c.assessments.published} / {c.assessments.draft} /{" "}
                          {c.assessments.resultsPublished}
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            className="underline"
                            onClick={() => showLessons(c.courseId)}
                          >
                            Lessons
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PortalSection>
          {open && (
            <PortalSection title="Lessons in this course">
              {actionError && <ErrorState message={actionError} />}
              {!lessons && !actionError && <LoadingState />}
              {lessons && lessons.length === 0 && <EmptyState title="No lessons in this course" />}
              {lessons && lessons.length > 0 && (
                <>
                  {CAN_UNPUBLISH.includes(role) && (
                    <label className="mb-3 block text-sm">
                      Reason for unpublishing (goes in the audit log)
                      <input
                        className="mt-1 w-full border border-line p-2"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={500}
                      />
                    </label>
                  )}
                  <ul className="divide-y divide-line text-sm">
                    {lessons.map((l) => (
                      <li
                        key={l.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <span>
                          {l.moduleTitle} · {l.title}{" "}
                          <span className="text-xs text-ink/50">
                            (
                            {l.approvalStatus === "approved"
                              ? l.isPublished
                                ? "published"
                                : "draft"
                              : l.approvalStatus.replace("_", " ")}
                            )
                          </span>
                        </span>
                        {CAN_UNPUBLISH.includes(role) && l.isPublished && (
                          <button
                            type="button"
                            className="underline"
                            onClick={() => unpublish(l.id)}
                          >
                            Unpublish
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </PortalSection>
          )}
        </>
      )}
    </PortalShell>
  );
}
