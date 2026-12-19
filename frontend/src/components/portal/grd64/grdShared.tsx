// A64 GRD — shared pieces for grading screens: choosing an assessment, one submission of it, or a learner (by user).
// Real routes used here: GET /exams/assessments/:id/submissions (marking staff), GET /exam-ops via useAssessmentOptions (GET /exams/calendar).
import { useGet } from "../ui51";
import { Banner, asArr, rec, str, type Rec } from "../ui57";
import { Choose1, useAssessmentOptions, type Opt } from "../ui61";

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function AssessmentChoice({
  value,
  onChange,
  label = "Which assessment?",
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const a = useAssessmentOptions();
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={a.options}
      none={
        a.busy ? "Loading…" : a.options.length ? "Choose an assessment…" : "No assessments found"
      }
      wide
    />
  );
}

export type SubRow = {
  id: string;
  userId: string;
  name: string;
  number: string;
  score: number | null;
  label: string;
};

export function useSubmissions(assessmentId: string, reloadKey = 0) {
  const q = useGet<unknown>(
    assessmentId ? `/exams/assessments/${assessmentId}/submissions` : null,
    [assessmentId, reloadKey],
  );
  const rows: SubRow[] = rowsOf(q.data, "items", "submissions").map((s) => {
    const st = rec(s.student);
    const name = str(s.studentName ?? st.fullName ?? s.fullName);
    const number = str(s.studentNumber ?? st.studentNumber);
    const score = s.score === null || s.score === undefined ? null : Number(s.score);
    return {
      id: str(s.id),
      userId: str(s.studentUserId ?? st.userId ?? s.userId),
      name,
      number,
      score,
      label: `${name || "Learner"}${number ? ` (${number})` : ""}${score !== null ? ` — ${score}` : ""}`,
    };
  });
  return { rows, busy: q.busy, err: q.err, reload: q.reload };
}

export function SubmissionChoice({
  assessmentId,
  value,
  onChange,
  reloadKey = 0,
  label = "Which hand-in?",
  by = "submission",
}: {
  assessmentId: string;
  value: string;
  onChange: (id: string, row?: SubRow) => void;
  reloadKey?: number;
  label?: string;
  by?: "submission" | "user";
}) {
  const s = useSubmissions(assessmentId, reloadKey);
  if (s.err) return <Banner tone="danger">Hand-ins could not be loaded: {s.err}</Banner>;
  const opts: Opt[] = s.rows.map((r) => ({ id: by === "user" ? r.userId : r.id, label: r.label }));
  return (
    <Choose1
      label={label}
      value={value}
      onChange={(id) =>
        onChange(
          id,
          s.rows.find((r) => (by === "user" ? r.userId : r.id) === id),
        )
      }
      options={opts}
      none={s.busy ? "Loading…" : opts.length ? "Choose…" : "No hand-ins yet"}
      wide
    />
  );
}

export const pct = (n: unknown) => `${Math.round(Number(n) || 0)}%`;
