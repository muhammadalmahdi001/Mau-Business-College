// A65 GBD — Grade boundaries and review rules. Real routes: GET|PUT /registry-quiz/assessments/:id/grade-boundaries, PUT /registry-quiz/courses/:id/grade-boundaries,
// GET /registry-quiz/assessments/:id/review-rules/mine.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { Choose1, FactList, nice, useAssessmentOptions, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { RQ } from "./registry-quizRoutes";

type Band = { label: string; min: string; max: string };
const DEFAULT: Band[] = [
  { label: "A", min: "70", max: "100" },
  { label: "B", min: "60", max: "69.99" },
  { label: "C", min: "50", max: "59.99" },
  { label: "D", min: "40", max: "49.99" },
  { label: "E", min: "0", max: "39.99" },
];
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

/** Returns the first thing wrong with a set of bands, in plain words, or "". */
export function bandsProblem(name: string, bands: Band[]): string {
  if (!name.trim()) return "Give the set of boundaries a name.";
  if (bands.length === 0) return "Add at least one band.";
  if (bands.length > 12) return "Use at most 12 bands.";
  for (const [i, b] of bands.entries()) {
    if (!b.label.trim()) return `Band ${i + 1} needs a label.`;
    if (b.label.trim().length > 30) return `Band ${i + 1}'s label is too long.`;
    const lo = Number(b.min),
      hi = Number(b.max);
    if (b.min === "" || b.max === "" || Number.isNaN(lo) || Number.isNaN(hi))
      return `Band ${i + 1} needs a lowest and a highest percentage.`;
    if (lo < 0 || hi > 100) return `Band ${i + 1} must stay between 0 and 100.`;
    if (lo > hi) return `Band ${i + 1} starts above where it ends.`;
  }
  const sorted = [...bands].sort((a, b) => Number(a.min) - Number(b.min));
  for (let i = 1; i < sorted.length; i++)
    if (Number(sorted[i].min) <= Number(sorted[i - 1].max))
      return `“${sorted[i - 1].label}” and “${sorted[i].label}” overlap.`;
  if (new Set(bands.map((b) => b.label.trim().toLowerCase())).size !== bands.length)
    return "Two bands share a label.";
  return "";
}

export function GradeBoundariesPanel() {
  const courses = useCourseList();
  const assess = useAssessmentOptions();
  const [scope, setScope] = useState<"course" | "assessment">("course");
  const [course, setCourse] = useState("");
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const current = useGet<unknown>(aid ? RQ.getAssessmentsGradeBoundaries(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("Standard");
  const [bands, setBands] = useState<Band[]>(DEFAULT);
  const target = scope === "course" ? course : aid;
  const problem = !target
    ? scope === "course"
      ? "Choose the course."
      : "Choose the quiz."
    : bandsProblem(name, bands);
  const cur = rec(current.data);
  const curBands = asArr<Rec>(cur.bands);
  const set = (i: number, k: keyof Band) => (v: string) =>
    setBands(bands.map((b, j) => (j === i ? { ...b, [k]: v } : b)));
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        Boundaries turn a percentage into a grade. A quiz's own boundaries win over its course's.
      </Banner>
      <div className="flex gap-2">
        <Go quiet={scope !== "course"} onClick={() => setScope("course")}>
          For a whole course
        </Go>
        <Go quiet={scope !== "assessment"} onClick={() => setScope("assessment")}>
          For one quiz
        </Go>
      </div>
      {scope === "course" ? (
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
      ) : (
        <Choose1
          label="Quiz"
          value={aid}
          onChange={setAid}
          options={assess.options}
          none="Choose a quiz…"
          wide
        />
      )}
      {aid && scope === "assessment" && (
        <Section title="In force for this quiz now">
          <Loaded q={current}>
            {() =>
              curBands.length === 0 ? (
                <Empty>No boundaries apply to this quiz yet.</Empty>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs text-ink/60">{str(cur.name)}</p>
                  <ul className="flex flex-wrap gap-2 text-sm">
                    {curBands.map((b) => (
                      <li key={str(b.label)} className="rounded bg-cream px-3 py-1">
                        <StatusPill status={str(b.label)} /> {num(b.min)}–{num(b.max)}%
                      </li>
                    ))}
                  </ul>
                  <Go
                    quiet
                    onClick={() => {
                      setName(str(cur.name) || "Standard");
                      setBands(
                        curBands.map((b) => ({
                          label: str(b.label),
                          min: String(num(b.min)),
                          max: String(num(b.max)),
                        })),
                      );
                    }}
                  >
                    Edit these
                  </Go>
                </div>
              )
            }
          </Loaded>
        </Section>
      )}
      <Section title="Set the boundaries">
        <Field label="Name of this set" value={name} onChange={setName} max={60} />
        <div className="mt-2 space-y-2">
          {bands.map((b, i) => (
            <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Field
                label={`Band ${i + 1} label`}
                value={b.label}
                onChange={set(i, "label")}
                max={30}
              />
              <Field label="From %" type="number" value={b.min} onChange={set(i, "min")} />
              <Field label="To %" type="number" value={b.max} onChange={set(i, "max")} />
              <TwoStep
                label="Remove"
                sure="Yes"
                danger
                onYes={() => setBands(bands.filter((_, j) => j !== i))}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Go
            quiet
            disabled={bands.length >= 12}
            onClick={() => setBands([...bands, { label: "", min: "", max: "" }])}
          >
            Add a band
          </Go>
          <Go quiet onClick={() => setBands(DEFAULT)}>
            Start again from the usual A–E
          </Go>
        </div>
        {problem && <p className="mt-2 text-xs text-ink/60">Saving is off because: {problem}</p>}
        <div className="mt-2">
          <TwoStep
            label="Save boundaries"
            sure={scope === "course" ? "Yes, apply to the course" : "Yes, apply to the quiz"}
            disabled={!!problem || act.busy}
            onYes={async () => {
              const body = {
                name: name.trim(),
                bands: bands.map((b) => ({
                  label: b.label.trim(),
                  min: Number(b.min),
                  max: Number(b.max),
                })),
              };
              await act.run(
                scope === "course"
                  ? RQ.putCoursesGradeBoundaries(course)
                  : RQ.putAssessmentsGradeBoundaries(aid),
                "PUT",
                body,
                "Boundaries saved.",
              );
            }}
          />
        </div>
      </Section>
    </div>
  );
}

export function ReviewRulesPanel() {
  const assess = useAssessmentOptions();
  const [aid, setAid] = useState("");
  const q = useGet<unknown>(aid ? RQ.getAssessmentsReviewRulesMine(aid) : null, [aid]);
  const d = rec(q.data);
  return (
    <div className="space-y-3">
      <Choose1
        label="Quiz"
        value={aid}
        onChange={setAid}
        options={assess.options}
        none="Choose a quiz…"
        wide
      />
      {aid && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              <Tally
                items={[
                  {
                    k: "Your score",
                    v: d.score === false || d.showScore === false ? "Hidden for now" : "Shown",
                  },
                  {
                    k: "Correct answers",
                    v: d.showCorrect === false || d.answers === false ? "Hidden for now" : "Shown",
                  },
                  { k: "Rule set by the trainer", v: d.policyConfigured ? "Yes" : "Default" },
                ]}
              />
              <FactList data={d} skip={["policyConfigured"]} title="Exactly what the rules say" />
            </div>
          )}
        </Loaded>
      )}
      <p className="text-xs text-ink/60">
        {nice("visibility")} follows when the quiz closes or what the trainer chose.
      </p>
    </div>
  );
}
