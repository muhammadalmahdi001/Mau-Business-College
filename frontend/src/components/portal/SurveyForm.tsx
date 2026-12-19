// A56 — one survey form for every kind of feedback (lesson, trainer, resource, satisfaction, assessment, custom).
// Question types match the backend (a35-fdb-rules): likert, rating, nps, single, multi, text. Answers are sent as
// [{ questionId, value }] where value is a number (likert, rating, nps), a string (single, text) or a list of strings (multi).
import { useMemo, useState } from "react";
import { Check, Field, Scale } from "./ui56";
import { Notice } from "./ui51";

export type SurveyQuestion = {
  id: string;
  type: string;
  prompt: string;
  options?: string[] | null;
  required?: boolean;
};
export type AnswerValue = number | string | string[] | null;

export const LIKERT = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];

/** True when a question has an answer the server will accept. */
export function isAnswered(_q: SurveyQuestion, v: AnswerValue | undefined): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** Lists the required questions that still have no answer. */
export function missingQuestions(
  qs: SurveyQuestion[],
  answers: Record<string, AnswerValue>,
): SurveyQuestion[] {
  return qs.filter((q) => q.required !== false && !isAnswered(q, answers[q.id]));
}

function QuestionInput({
  q,
  value,
  onChange,
  index,
}: {
  q: SurveyQuestion;
  value: AnswerValue | undefined;
  onChange: (v: AnswerValue) => void;
  index: number;
}) {
  const label = `${index + 1}. ${q.prompt}${q.required === false ? " (optional)" : ""}`;
  if (q.type === "likert") {
    return (
      <fieldset>
        <legend className="text-sm font-medium">{label}</legend>
        <div className="mt-2 grid gap-1 sm:grid-cols-5">
          {LIKERT.map((l, i) => (
            <label
              key={l}
              className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1 border px-2 py-1 text-center text-xs ${value === i + 1 ? "border-navy bg-navy text-white" : "border-line bg-white hover:border-navy"}`}
            >
              <input
                type="radio"
                className="sr-only"
                name={q.id}
                checked={value === i + 1}
                onChange={() => onChange(i + 1)}
              />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (q.type === "rating")
    return (
      <Scale
        label={label}
        name={q.id}
        value={typeof value === "number" ? value : null}
        onChange={onChange}
        low="Poor"
        high="Excellent"
      />
    );
  if (q.type === "nps") {
    return (
      <fieldset>
        <legend className="text-sm font-medium">{label}</legend>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-ink/60">Not likely</span>
          {Array.from({ length: 11 }, (_, i) => i).map((n) => (
            <label
              key={n}
              className={`flex h-10 w-9 cursor-pointer items-center justify-center border text-sm ${value === n ? "border-navy bg-navy text-white" : "border-line bg-white hover:border-navy"}`}
            >
              <input
                type="radio"
                className="sr-only"
                name={q.id}
                checked={value === n}
                onChange={() => onChange(n)}
              />
              {n}
            </label>
          ))}
          <span className="ml-1 text-xs text-ink/60">Very likely</span>
        </div>
      </fieldset>
    );
  }
  if (q.type === "single") {
    return (
      <fieldset>
        <legend className="text-sm font-medium">{label}</legend>
        <div className="mt-1 space-y-1">
          {(q.options ?? []).map((o) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <input type="radio" name={q.id} checked={value === o} onChange={() => onChange(o)} />
              {o}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (q.type === "multi") {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <fieldset>
        <legend className="text-sm font-medium">{label}</legend>
        <div className="mt-1 space-y-1">
          {(q.options ?? []).map((o) => (
            <Check
              key={o}
              label={o}
              checked={chosen.includes(o)}
              onChange={(on) => onChange(on ? [...chosen, o] : chosen.filter((x) => x !== o))}
            />
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <Field
      label={label}
      area
      rows={3}
      max={1000}
      value={typeof value === "string" ? value : ""}
      onChange={onChange}
    />
  );
}

export default function SurveyForm({
  questions,
  onSubmit,
  busy,
  err,
  submitLabel = "Send my answers",
  intro,
  readOnly,
}: {
  questions: SurveyQuestion[];
  onSubmit?: (answers: { questionId: string; value: AnswerValue }[]) => void | Promise<void>;
  busy?: boolean;
  err?: string;
  submitLabel?: string;
  intro?: string;
  readOnly?: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const missing = useMemo(() => missingQuestions(questions, answers), [questions, answers]);
  const filled = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (missing.length || readOnly) return;
        const payload = questions
          .filter((q) => isAnswered(q, answers[q.id]))
          .map((q) => ({ questionId: q.id, value: answers[q.id] as AnswerValue }));
        await onSubmit?.(payload);
      }}
    >
      {intro && <p className="text-sm text-ink/70">{intro}</p>}
      {questions.map((q, i) => (
        <QuestionInput
          key={q.id}
          q={q}
          index={i}
          value={answers[q.id]}
          onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="btn-primary disabled:opacity-50"
          disabled={busy || readOnly || missing.length > 0}
        >
          {busy ? "Sending…" : submitLabel}
        </button>
        <span className="text-xs text-ink/60" role="status">
          {filled} of {questions.length} answered
          {missing.length ? ` · ${missing.length} required still to go` : ""}
        </span>
      </div>
      <Notice err={err} />
    </form>
  );
}
