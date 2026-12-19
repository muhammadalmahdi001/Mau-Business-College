// A62 AI — shared by the AI content desk: a course scope with lessons to base the work on, a result shown as readable text, and a "draft" label.
import { useState, type ReactNode } from "react";
import { Banner, asArr, clip, rec, str, type Rec } from "../ui57";
import { TickGroup } from "../ui60";
import { Select } from "../ui60";
import { useCourseList } from "../ui61";
import { ResultView, useOutline, type Outline } from "../ui62";

export type Scope = { courseId: string; outline: Outline };

/** Course picker that hands its children the course and its outline. */
export function CourseScope({ children }: { children: (s: Scope) => ReactNode }) {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const { outline, err } = useOutline(courseId);
  return (
    <div className="space-y-4">
      <Select
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none={courses.busy ? "Loading courses…" : "Choose a course"}
      />
      {err && <Banner tone="danger">{err}</Banner>}
      {courseId ? (
        children({ courseId, outline })
      ) : (
        <p className="text-sm text-ink/60">Choose a course to begin.</p>
      )}
    </div>
  );
}

/** Which lessons the AI should read. Empty means the whole course. */
export function LessonTicks({
  outline,
  value,
  onChange,
  max = 50,
}: {
  outline: Outline;
  value: string[];
  onChange: (v: string[]) => void;
  max?: number;
}) {
  return (
    <div>
      <TickGroup
        legend={`Base it on these lessons (leave empty for the whole course; up to ${max})`}
        options={outline.lessons.map((l) => ({
          id: l.id,
          label: `${l.moduleTitle ? `${l.moduleTitle} · ` : ""}${l.title}`,
        }))}
        value={value}
        onChange={(v) => onChange(v.slice(0, max))}
      />
      <p className="text-xs text-ink/60">
        {value.length
          ? `${value.length} lesson${value.length === 1 ? "" : "s"} chosen.`
          : "The whole course will be used."}
      </p>
    </div>
  );
}

/** AI output is always a draft until a person has read it. */
export function DraftNote() {
  return (
    <Banner tone="warn" title="This is a machine-written draft">
      Read it carefully and correct it before learners see it. Nothing is published until you
      approve it.
    </Banner>
  );
}

/** A generated result: readable text when there is some, otherwise tables and facts. */
export function Generated({ data, text }: { data: unknown; text?: string[] }) {
  if (data === null || data === undefined) return null;
  const o = rec(data);
  const body = str(text?.map((k) => o[k]).find((v) => typeof v === "string" && v) ?? "");
  const cards = asArr<Rec>(o.cards ?? o.items ?? o.flashcards);
  return (
    <div className="space-y-2">
      <DraftNote />
      {body && (
        <div className="max-h-96 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-sm">
          {body}
        </div>
      )}
      {cards.length > 0 && !body && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {cards.slice(0, 40).map((c, i) => (
            <li key={i} className="border border-line bg-white p-3 text-sm">
              <p className="font-medium">{clip(str(c.front ?? c.question ?? c.term), 160)}</p>
              <p className="mt-1 text-ink/80">
                {clip(str(c.back ?? c.answer ?? c.definition), 300)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <ResultView data={data} skip={[...(text ?? []), "cards", "items", "flashcards"]} />
    </div>
  );
}
