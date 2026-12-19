// A61 QBN — pieces every question-bank tab uses: the questions of one unit, a picker over them, and a short label for each.
// Real route: GET /exams/questions/:unitId (a bare array; totals travel in the X-Total-Count header).
import { useMemo } from "react";
import { useGet } from "../ui51";
import { asArr, clip, rec, str, type Rec } from "../ui57";
import { Choose1, type Opt } from "../ui61";

export const QB = "/registry-qbn";

export type Question = {
  id: string;
  prompt: string;
  type: string;
  difficulty: string;
  topic: string;
  tags: string[];
  marks: number;
  approved: boolean;
  retired: boolean;
  options: string[];
  correct: string;
};

/** The questions of one unit, newest first, as plain records. */
export function useQuestions(
  unitId: string,
  status: "all" | "approved" | "pending" | "retired" = "all",
) {
  const q = useGet<unknown>(
    unitId ? `/exams/questions/${unitId}?status=${status}&take=300` : null,
    [unitId, status],
  );
  const questions = useMemo<Question[]>(
    () =>
      asArr<Rec>(q.data, "items", "questions").map((r) => ({
        id: str(r.id),
        prompt: str(r.prompt),
        type: str(r.type),
        difficulty: str(r.difficulty),
        topic: str(r.topic),
        tags: Array.isArray(r.tags) ? (r.tags as unknown[]).map(String) : [],
        marks: Number(r.marks ?? 0),
        options: Array.isArray(r.options) ? (r.options as unknown[]).map(String) : [],
        correct: str(r.correctAnswer),
        approved: !!r.approvedById || r.approved === true || str(r.status) === "approved",
        retired: !!r.archivedAt || str(r.status) === "retired",
      })),
    [q.data],
  );
  const name = (id: string) =>
    clip(
      questions.find((x) => x.id === id)?.prompt || "A question that is no longer in the bank",
      110,
    );
  return { ...q, questions, name };
}

/** A picker over the questions of a unit; each line shows the start of the question and its type. */
export function QuestionPick({
  questions,
  value,
  onChange,
  label = "Question",
  hint,
}: {
  questions: Question[];
  value: string;
  onChange: (v: string) => void;
  label?: string;
  hint?: string;
}) {
  const options: Opt[] = questions.map((q) => ({
    id: q.id,
    label: `${clip(q.prompt, 80)}${q.type ? ` · ${q.type}` : ""}${q.retired ? " · retired" : ""}`,
  }));
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      none={questions.length ? "Choose a question…" : "This unit has no questions yet"}
      hint={hint}
      wide
    />
  );
}

export const readFlag = (r: unknown) => str(rec(r).flag);
