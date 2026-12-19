// A64 APL — shared pieces for appeals screens: choosing an assessment or assignment, and choosing an appeal (the learner's own, or any appeal for staff).
// Real routes used here: GET /appeals/mine, GET /appeals, GET /exams/calendar and /trainer-self/course-options (via useAssessmentOptions), GET /me/courses, GET /assignments/course/:id.
import { useEffect, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { useGet } from "../ui51";
import { Banner, asArr, rec, str, type Rec } from "../ui57";
import { Choose1, useAssessmentOptions, type Opt } from "../ui61";

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function AssessmentPick({
  value,
  onChange,
  label = "Which assessment?",
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const a = useAssessmentOptions();
  const opts: Opt[] = a.options;
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={opts}
      none={a.busy ? "Loading…" : opts.length ? "Choose an assessment…" : "No assessments found"}
      wide
    />
  );
}

/** The learner's own assignments across all courses, as a flat list. */
export function useMyAssignmentOptions() {
  const courses = useGet<unknown>("/me/courses");
  const [opts, setOpts] = useState<Opt[]>([]);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (courses.busy) return;
    let live = true;
    Promise.all(
      asArr<Rec>(courses.data).map((c) =>
        apiFetch<unknown>(`/assignments/course/${str(c.courseId ?? c.id)}`)
          .then((r) =>
            asArr<Rec>(r).map((a) => ({
              id: str(a.id),
              label: `${str(a.title)} — ${str(c.title)}`,
            })),
          )
          .catch(() => [] as Opt[]),
      ),
    )
      .then((all) => live && setOpts(all.flat()))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [courses.data, courses.busy]);
  return { opts, busy };
}

export function AssignmentPickMine({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const a = useMyAssignmentOptions();
  return (
    <Choose1
      label="Which assignment?"
      value={value}
      onChange={onChange}
      options={a.opts}
      none={
        a.busy ? "Loading…" : a.opts.length ? "Choose an assignment…" : "You have no assignments"
      }
      wide
    />
  );
}

export type AppealOpt = Opt & { kind: string; status: string };

/** Pick an appeal. Learners see their own; staff see every appeal they are allowed to read. */
export function AppealPick({
  staff,
  value,
  onChange,
  label = "Which appeal?",
}: {
  staff: boolean;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const q = useGet<unknown>(staff ? "/appeals" : "/appeals/mine");
  if (q.err) return <Banner tone="danger">Appeals could not be loaded: {q.err}</Banner>;
  const opts: Opt[] = rowsOf(q.data, "items", "appeals").map((a) => ({
    id: str(a.id),
    label: `${staff ? `${str(rec(a.student).fullName, "Learner")} · ` : ""}${str(a.kind ?? a.type, "Appeal").replace(/_/g, " ")} · ${str(a.status)} · ${str(a.createdAt).slice(0, 10)}`,
  }));
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={opts}
      none={q.busy ? "Loading…" : opts.length ? "Choose an appeal…" : "No appeals yet"}
      wide
    />
  );
}
