// A64 QA — shared pieces for the quality-assurance screens: the kinds of review and their checklists, choosing what is being reviewed, and checklist forms.
// Mirrors backend/src/lib/a34-qa-rules.ts (KINDS, CHANGE_FIELDS). Real routes used here: GET /assignments/course/:courseId, GET /courses/admin/form-options (via hooks).
import { useState } from "react";
import { useGet } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, asArr, str, type Rec } from "../ui57";
import { FormCard } from "../ui60";
import { Choose1, useAssessmentOptions, useCourseList, type Opt } from "../ui61";

export type KindId =
  | "moderation"
  | "rubric"
  | "resource_quality"
  | "accessibility"
  | "integrity_policy"
  | "course_review"
  | "external_examiner";

export const KIND_SPECS: Record<
  KindId,
  { label: string; subjectTypes: string[]; checklist: string[]; dueDays: number }
> = {
  moderation: {
    label: "Marking-guide moderation",
    subjectTypes: ["marking_guide"],
    dueDays: 7,
    checklist: [
      "covers_all_outcomes",
      "marks_sum_to_total",
      "model_answers_clear",
      "alternative_answers_considered",
      "consistent_with_rubric",
    ],
  },
  rubric: {
    label: "Rubric review",
    subjectTypes: ["rubric"],
    dueDays: 7,
    checklist: [
      "criteria_observable",
      "levels_distinct",
      "weights_balanced",
      "aligned_to_outcomes",
      "understandable_to_learners",
    ],
  },
  resource_quality: {
    label: "Learning-resource quality review",
    subjectTypes: ["lesson", "library_resource"],
    dueDays: 10,
    checklist: [
      "accurate",
      "current",
      "copyright_cleared",
      "aligned_to_outcomes",
      "well_structured",
    ],
  },
  accessibility: {
    label: "Accessibility review",
    subjectTypes: ["lesson", "library_resource", "question", "assessment"],
    dueDays: 10,
    checklist: [
      "text_alternatives",
      "readable_structure",
      "contrast_and_colour",
      "captions_or_transcripts",
      "keyboard_and_screen_reader",
    ],
  },
  course_review: {
    label: "Course review",
    subjectTypes: ["course"],
    dueDays: 14,
    checklist: [
      "outcomes_covered",
      "content_current",
      "assessments_aligned",
      "learner_feedback_acted_on",
      "accessible_and_inclusive",
    ],
  },
  external_examiner: {
    label: "External examiner report",
    subjectTypes: ["course", "assessment"],
    dueDays: 14,
    checklist: [
      "standards_appropriate",
      "marking_consistent",
      "feedback_to_learners_adequate",
      "assessment_fit_for_outcomes",
      "no_discrepancies_unresolved",
    ],
  },
  integrity_policy: {
    label: "Academic-integrity policy review",
    subjectTypes: ["policy"],
    dueDays: 14,
    checklist: [
      "definitions_clear",
      "penalties_proportionate",
      "appeals_route_stated",
      "evidence_standard_stated",
      "consistent_with_regulator",
    ],
  },
};

export const SUBJECT_LABEL: Record<string, string> = {
  marking_guide: "A marking guide (an assignment)",
  rubric: "A rubric (an assignment)",
  lesson: "A lesson",
  library_resource: "A library resource",
  question: "A question",
  assessment: "An assessment",
  course: "A course",
  policy: "A policy",
};

export const humanise = (s: string) => {
  const t = s.replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const kindOptions: Opt[] = (Object.keys(KIND_SPECS) as KindId[]).map((k) => ({
  id: k,
  label: KIND_SPECS[k].label,
}));

export const kindLabel = (k: string) => KIND_SPECS[k as KindId]?.label ?? humanise(k);

/** Choose what is being reviewed. Courses, assessments and assignments come from lists; other things are chosen by their reference. */
export function SubjectPick({
  subjectType,
  value,
  onChange,
}: {
  subjectType: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const courses = useCourseList();
  const assessments = useAssessmentOptions();
  const [courseId, setCourseId] = useState("");
  const needAssignments = subjectType === "marking_guide" || subjectType === "rubric";
  const list = useGet<unknown>(
    needAssignments && courseId ? `/assignments/course/${courseId}` : null,
    [courseId, needAssignments],
  );

  if (subjectType === "course")
    return (
      <Choose1
        label="Which course?"
        value={value}
        onChange={onChange}
        options={courses.options}
        none={courses.busy ? "Loading…" : "Choose a course…"}
        wide
      />
    );
  if (subjectType === "assessment")
    return (
      <Choose1
        label="Which assessment?"
        value={value}
        onChange={onChange}
        options={assessments.options}
        none={assessments.busy ? "Loading…" : "Choose an assessment…"}
        wide
      />
    );
  if (needAssignments)
    return (
      <div className="space-y-3">
        <Choose1
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            onChange("");
          }}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {courseId && (
          <Choose1
            label="Assignment"
            value={value}
            onChange={onChange}
            options={asArr<Rec>(list.data).map((a) => ({ id: str(a.id), label: str(a.title) }))}
            none="Choose an assignment…"
            wide
          />
        )}
      </div>
    );
  return (
    <Field
      label={`Reference of ${SUBJECT_LABEL[subjectType]?.toLowerCase() ?? "the item"}`}
      value={value}
      onChange={onChange}
      hint="Copy the reference from the page where the item is shown (the long code at the end of its address)."
    />
  );
}

export type Checks = Record<string, boolean>;

/** A tick-list form shared by every kind of review. */
export function ChecklistForm({
  kind,
  title,
  busy,
  msg,
  err,
  onSubmit,
  children,
  extraProblem = "",
}: {
  kind: KindId;
  title: string;
  busy: boolean;
  msg: string;
  err: string;
  onSubmit: (checklist: Checks, note: string | null) => unknown;
  children?: React.ReactNode;
  extraProblem?: string;
}) {
  const spec = KIND_SPECS[kind];
  const [checks, setChecks] = useState<Checks>({});
  const [note, setNote] = useState("");
  const failed = spec.checklist.filter((c) => !checks[c]);
  const problem =
    extraProblem ||
    (note.length > 1000
      ? "The note is over 1000 letters."
      : failed.length > 0 && !note.trim()
        ? "Some items are not ticked. Say in the note what needs to change."
        : "");
  return (
    <FormCard
      title={title}
      submit="Submit the review"
      busy={busy}
      msg={msg}
      err={err}
      disabled={!!problem}
      onSubmit={() =>
        onSubmit(
          Object.fromEntries(spec.checklist.map((c) => [c, !!checks[c]])),
          note.trim() || null,
        )
      }
    >
      {problem && <p className="text-xs text-ink/60">Submit is off because: {problem}</p>}
      {children}
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Tick what is true</legend>
        {spec.checklist.map((c) => (
          <Check
            key={c}
            label={humanise(c)}
            checked={!!checks[c]}
            onChange={(v) => setChecks({ ...checks, [c]: v })}
          />
        ))}
      </fieldset>
      <Field
        label={failed.length ? "What needs to change" : "A note (optional)"}
        value={note}
        onChange={setNote}
        area
        rows={3}
        max={1000}
      />
    </FormCard>
  );
}

export function NoReview({ what }: { what: string }) {
  return <Banner>Open one of your reviews on the “My reviews” tab to {what}.</Banner>;
}

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
