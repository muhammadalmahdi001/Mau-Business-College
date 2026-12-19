// A61 QUIZ010, QUIZ038, QUIZ044, QUIZ046 — the rules around one quiz: is it a diagnostic, what learners may see afterwards, when feedback is released, and how marks turn into grade bands.
// Real routes (under /registry-quiz): PUT|DELETE /assessments/:id/diagnostic, GET /assessments/:id/diagnostic/cohort,
// GET|PUT|DELETE /assessments/:id/review-policy, PUT /assessments/:id/feedback-release, POST /assessments/:id/feedback-release/now, GET /assessments/:id/feedback-preview?at=,
// GET|PUT /assessments/:id/grade-boundaries, PUT /courses/:id/grade-boundaries, GET /assessments/:id/grade-bands/distribution.
import { useEffect, useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { BarList, TwoStep } from "../ui56";
import { DateTimeField, NumberField, Toggle, num, rec, str } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select } from "../ui60";
import { FactList, iso, local, rowsIn, tx } from "../ui61";
import { Field as Field1 } from "../ui56";
import { QZ } from "./QsTemplates";

/* ---------- diagnostic ---------- */
function Diagnostic({ id }: { id: string }) {
  const cohort = useGet<unknown>(`${QZ}/assessments/${id}/diagnostic/cohort`, [id]);
  const [t, setT] = useState("60");
  const act = useAction(cohort.reload);
  const outcomes = rowsIn(cohort.data, "outcomes");
  const n = Number(t);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Diagnostic quiz"
        note="A diagnostic quiz is taken at the start to find out what each learner already knows. Each learner's result lists the outcomes they are weak in."
        submit="Mark as diagnostic"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!Number.isInteger(n) || n < 1 || n > 99}
        onSubmit={() =>
          act.run(
            `${QZ}/assessments/${id}/diagnostic`,
            "PUT",
            { weakThreshold: n },
            "Marked as a diagnostic quiz.",
          )
        }
      >
        <NumberField
          label="An outcome counts as weak below"
          suffix="%"
          value={t}
          onChange={setT}
          min={1}
          max={99}
          hint="A whole percentage from 1 to 99."
        />
        <TwoStep
          danger
          label="Stop treating it as a diagnostic"
          sure="Yes, stop"
          onYes={() =>
            act.run(
              `${QZ}/assessments/${id}/diagnostic`,
              "DELETE",
              undefined,
              "No longer a diagnostic quiz.",
            )
          }
        />
      </FormCard>
      <Panel
        title="Where the class is weak"
        note="How many learners fell below the threshold on each learning outcome."
      >
        <Loaded q={cohort}>
          {(d) => (
            <>
              <Tally items={[{ k: "Learners who sat it", v: num(rec(d).learners) }]} />
              {outcomes.length ? (
                <BarList
                  items={outcomes.map((o) => ({
                    label: `${tx(o, "label", "key")} (avg ${num(o.averagePercent)}%)`,
                    value: num(o.weakLearners),
                  }))}
                  total={Math.max(1, num(rec(d).learners))}
                />
              ) : (
                <p className="text-sm text-ink/60">
                  Nobody has sat this quiz yet, or it is not marked as a diagnostic.
                </p>
              )}
            </>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- what learners see ---------- */
const ANSWERS = [
  { id: "never", label: "Never show the correct answers" },
  { id: "after_attempt", label: "After each attempt" },
  { id: "after_close", label: "Only after the quiz closes" },
];
function Review({ id }: { id: string }) {
  const policy = useGet<unknown>(`${QZ}/assessments/${id}/review-policy`, [id]);
  const p = rec(policy.data);
  const [showAnswers, setShowAnswers] = useState("after_close");
  const [showScore, setShowScore] = useState(true);
  const [showFeedback, setShowFeedback] = useState(true);
  useEffect(() => {
    if (p.showAnswers) {
      setShowAnswers(str(p.showAnswers));
      setShowScore(p.showScore !== false);
      setShowFeedback(p.showFeedback !== false);
    }
  }, [policy.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(policy.reload);
  return (
    <FormCard
      title="What learners can see after an attempt"
      note={
        p.showAnswers
          ? "A rule is set for this quiz."
          : "No rule is set, so the course default applies."
      }
      submit="Save this rule"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      onSubmit={() =>
        act.run(
          `${QZ}/assessments/${id}/review-policy`,
          "PUT",
          { showAnswers, showScore, showFeedback },
          "Rule saved.",
        )
      }
    >
      <Select
        label="Correct answers"
        value={showAnswers}
        onChange={setShowAnswers}
        options={ANSWERS}
      />
      <Toggle label="Show the score" on={showScore} onChange={setShowScore} />
      <Toggle label="Show written feedback" on={showFeedback} onChange={setShowFeedback} />
      {!!p.showAnswers && (
        <TwoStep
          label="Go back to the course default"
          sure="Yes, remove the rule"
          onYes={() =>
            act.run(`${QZ}/assessments/${id}/review-policy`, "DELETE", undefined, "Rule removed.")
          }
        />
      )}
    </FormCard>
  );
}

function Release({ id }: { id: string }) {
  const [at, setAt] = useState("");
  const [look, setLook] = useState(local(new Date().toISOString()));
  const prev = useGet<unknown>(
    look
      ? `${QZ}/assessments/${id}/feedback-preview?at=${encodeURIComponent(iso(look) ?? "")}`
      : null,
    [id, look],
  );
  const act = useAction(prev.reload);
  const v = rec(prev.data);
  return (
    <div className="space-y-3">
      <FormCard
        title="When feedback is released"
        note="Hold marks and comments back until you have finished marking, then release them to everyone at once."
        submit="Schedule the release"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!at}
        onSubmit={() =>
          act.run(
            `${QZ}/assessments/${id}/feedback-release`,
            "PUT",
            { releaseAt: iso(at) },
            "Release time saved.",
          )
        }
      >
        <DateTimeField label="Release at" value={at} onChange={setAt} />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="text-sm text-navy underline"
            onClick={() =>
              act.run(
                `${QZ}/assessments/${id}/feedback-release`,
                "PUT",
                { releaseAt: null },
                "The scheduled release was cleared.",
              )
            }
          >
            Clear the scheduled time
          </button>
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              act.run(
                `${QZ}/assessments/${id}/feedback-release/now`,
                "POST",
                undefined,
                "Feedback released now.",
              )
            }
          >
            Release it now
          </Go>
        </div>
      </FormCard>
      <Panel
        title="Check what a learner would see"
        note="Pick a moment to see whether answers, score and feedback would be visible then."
      >
        <DateTimeField label="At" value={look} onChange={setLook} />
        <Loaded q={prev}>
          {() => (
            <FactList data={Object.fromEntries(Object.entries(v).filter(([k]) => k !== "at"))} />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- grade bands ---------- */
type Band = Record<string, string>;
const DEFAULT_BANDS: Band[] = [
  { label: "Distinction", min: "80", max: "100" },
  { label: "Credit", min: "65", max: "79" },
  { label: "Pass", min: "50", max: "64" },
  { label: "Refer", min: "0", max: "49" },
];
function bandProblem(b: Band[]): string {
  if (b.length < 2) return "Add at least two bands.";
  const rows = b.map((x) => ({
    label: x.label ?? "",
    min: x.min ?? "",
    max: x.max ?? "",
    lo: Number(x.min),
    hi: Number(x.max),
  }));
  if (
    rows.some(
      (r) =>
        !r.label.trim() || r.min === "" || r.max === "" || Number.isNaN(r.lo) || Number.isNaN(r.hi),
    )
  )
    return "Every band needs a name, a lowest and a highest mark.";
  if (rows.some((r) => r.lo > r.hi || r.lo < 0 || r.hi > 100))
    return "Marks run from 0 to 100, lowest first.";
  const s = [...rows].sort((a, c) => a.lo - c.lo);
  for (let i = 1; i < s.length; i++) {
    if (s[i].lo <= s[i - 1].hi) return `“${s[i - 1].label}” and “${s[i].label}” overlap.`;
    if (s[i].lo > s[i - 1].hi + 1)
      return `Marks ${s[i - 1].hi + 1} to ${s[i].lo - 1} are in no band.`;
  }
  if (s[0].lo !== 0) return "The lowest band must start at 0.";
  if (s[s.length - 1].hi !== 100) return "The highest band must end at 100.";
  return "";
}
function Bands({ id }: { id: string }) {
  const cur = useGet<unknown>(`${QZ}/assessments/${id}/grade-boundaries`, [id]);
  const dist = useGet<unknown>(`${QZ}/assessments/${id}/grade-bands/distribution`, [id]);
  const set = rec(cur.data);
  const saved = useMemo(
    () =>
      rowsIn(set, "bands").map((b) => ({
        label: str(b.label),
        min: String(b.min ?? ""),
        max: String(b.max ?? ""),
      })),
    [cur.data],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const [name, setName] = useState("Quiz bands");
  const [bands, setBands] = useState<Band[]>(DEFAULT_BANDS);
  useEffect(() => {
    if (saved.length) {
      setBands(saved);
      setName(str(set.name, "Quiz bands"));
    }
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(() => {
    cur.reload();
    dist.reload();
  });
  const problem = bandProblem(bands);
  const rows = rowsIn(dist.data, "distribution");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Grade bands"
        note="Bands must cover every mark from 0 to 100 with no gaps and no overlaps."
        submit="Save the bands"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem || !name.trim()}
        onSubmit={() =>
          act.run(
            `${QZ}/assessments/${id}/grade-boundaries`,
            "PUT",
            {
              name: name.trim(),
              bands: bands.map((b) => ({
                label: b.label.trim(),
                min: Number(b.min),
                max: Number(b.max),
              })),
            },
            "Bands saved for this quiz.",
          )
        }
      >
        <Field1 label="Name of this set" value={name} onChange={setName} max={60} />
        <RowGrid
          label="Bands"
          rows={bands}
          onChange={setBands}
          blank={{ label: "", min: "", max: "" }}
          max={12}
          addLabel="Add a band"
          columns={[
            { key: "label", head: "Band" },
            { key: "min", head: "From (%)", type: "number", width: "6rem" },
            { key: "max", head: "To (%)", type: "number", width: "6rem" },
          ]}
        />
        {problem ? (
          <p className="text-xs text-red-700">{problem}</p>
        ) : (
          <p className="text-xs text-forest">The bands cover every mark from 0 to 100.</p>
        )}
      </FormCard>
      <Panel title="How the class fell into the bands" note="Each learner's best attempt.">
        <Loaded q={dist} empty={<p className="text-sm text-ink/60">Save bands first.</p>}>
          {(d) =>
            rows.length ? (
              <>
                <Tally
                  items={[
                    { k: "Set", v: str(rec(d).set) || "—" },
                    { k: "Learners", v: num(rec(d).learners) },
                  ]}
                />
                <BarList
                  items={rows.map((r) => ({
                    label: `${tx(r, "label")} (${num(r.min)}–${num(r.max)})`,
                    value: num(r.count),
                  }))}
                  total={Math.max(1, num(rec(d).learners))}
                />
              </>
            ) : (
              <p className="text-sm text-ink/60">
                No bands are set for this quiz or its course yet.
              </p>
            )
          }
        </Loaded>
      </Panel>
    </div>
  );
}

export default function QsRules({ assessmentId }: { assessmentId: string }) {
  return (
    <div className="space-y-6">
      <Diagnostic id={assessmentId} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Review id={assessmentId} />
        <Release id={assessmentId} />
      </div>
      <Bands id={assessmentId} />
    </div>
  );
}
