// A65 QBN — Question quality: how items perform and whether they are fair and accessible. Real routes (under /registry-qbn): GET /questions/:id/reuse|exposure|item-analysis|distractors,
// GET|POST /questions/:id/fairness-review, GET|POST /questions/:id/accessibility-review, GET /units/:id/most-reused|overexposed|weak-items|duplicates|fairness-concerns|accessibility-concerns,
// GET /assessments/:id/coverage. Questions come from GET /exams/questions/:unitId.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, rec, str, type Rec } from "../ui57";
import { FormCard } from "../ui60";
import { AutoTable, Choose1, FactList, useAssessmentOptions } from "../ui61";
import { Section } from "../ui62";
import { UnitPicker } from "../qbk65/QbkBank";
import { N5 } from "./qbnRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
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
const Show = ({ data, caption }: { data: unknown; caption: string }) => {
  const rows = Array.isArray(data) ? (data as Rec[]) : null;
  return rows ? (
    rows.length === 0 ? (
      <Empty>Nothing to report.</Empty>
    ) : (
      <AutoTable rows={rows} caption={caption} skip={["id", "questionId", "unitId"]} />
    )
  ) : (
    <FactList data={data} title={caption} />
  );
};

function useQuestionChoice() {
  const [unit, setUnit] = useState("");
  const [qid, setQid] = useState("");
  const list = useGet<unknown>(unit ? `/exams/questions/${unit}` : null, [unit]);
  const rows = rowsOf(list.data, "items", "questions");
  const picker = (
    <div className="space-y-2">
      <UnitPicker
        value={unit}
        onChange={(v) => {
          setUnit(v);
          setQid("");
        }}
      />
      {unit && (
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>This unit has no questions.</Empty>
            ) : (
              <Choose1
                label="Question"
                value={qid}
                onChange={setQid}
                options={rows.map((q) => ({
                  id: str(q.id),
                  label: str(q.prompt ?? q.text).slice(0, 110) || "Question",
                }))}
                none="Choose a question…"
                wide
              />
            )
          }
        </Loaded>
      )}
    </div>
  );
  return { unit, qid, picker };
}

function Stat({ path, caption, ready }: { path: string; caption: string; ready: boolean }) {
  const q = useGet<unknown>(ready ? path : null, [path]);
  return (
    <Section title={caption}>
      <Loaded q={q}>{() => <Show data={q.data} caption={caption} />}</Loaded>
    </Section>
  );
}

const FAIR = [
  ["no_cultural_bias", "Free of cultural bias"],
  ["no_gender_stereotype", "Free of gender stereotypes"],
  ["no_regional_assumption", "Makes no regional assumptions"],
  ["no_unneeded_idiom", "Avoids needless idioms"],
  ["fair_to_all_candidates", "Fair to all candidates"],
];
const ACCESS = [
  ["plain_language", "Written in plain language"],
  ["no_colour_only_cues", "Does not rely on colour alone"],
  ["alt_text_for_media", "Media has alternative text"],
  ["readable_by_screen_reader", "A screen reader can read it"],
  ["time_allowance_reasonable", "The time allowed is reasonable"],
];

function ReviewForm({ qid, kind }: { qid: string; kind: "fairness" | "accessibility" }) {
  const fair = kind === "fairness";
  const items = fair ? FAIR : ACCESS;
  const [n, setN] = useState(0);
  const last = useGet<unknown>(
    fair ? N5.getQuestionsFairnessReview(qid) : N5.getQuestionsAccessibilityReview(qid),
    [qid, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [ans, setAns] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const missing = items.filter(([k]) => typeof ans[k] !== "boolean").length;
  const failed = items.filter(([k]) => ans[k] === false).length;
  const problem = missing
    ? `Answer all items (${missing} left).`
    : failed && note.trim().length < 10
      ? "Explain the concern (10+ letters)."
      : "";
  const d = rec(last.data);
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Loaded q={last}>
        {() =>
          str(d.outcome) ? (
            <p className="text-sm">
              Latest review:{" "}
              <StatusPill status={str(d.outcome) === "pass" ? "Passed" : "Concerns"} />{" "}
              {stamp(str(d.createdAt))}
              {str(d.note) && ` — ${str(d.note)}`}
            </p>
          ) : (
            <Empty>No review yet.</Empty>
          )
        }
      </Loaded>
      <FormCard
        title={`Review for ${fair ? "fairness" : "accessibility"}`}
        submit="Save the review"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              fair ? N5.postQuestionsFairnessReview(qid) : N5.postQuestionsAccessibilityReview(qid),
              "POST",
              { checklist: ans, note: note.trim() || undefined },
              "Review saved.",
            )
          ) {
            setAns({});
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        {items.map(([k, label]) => (
          <fieldset
            key={k}
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
          >
            <legend className="sr-only">{label}</legend>
            <span className="text-sm">{label}</span>
            <span className="flex gap-3 text-sm">
              <label className="flex min-h-[44px] items-center gap-1">
                <input
                  type="radio"
                  name={`${kind}-${k}`}
                  checked={ans[k] === true}
                  onChange={() => setAns({ ...ans, [k]: true })}
                />{" "}
                Yes
              </label>
              <label className="flex min-h-[44px] items-center gap-1">
                <input
                  type="radio"
                  name={`${kind}-${k}`}
                  checked={ans[k] === false}
                  onChange={() => setAns({ ...ans, [k]: false })}
                />{" "}
                No
              </label>
            </span>
          </fieldset>
        ))}
        <Field
          label={failed ? "What is the concern?" : "Note (optional)"}
          value={note}
          onChange={setNote}
          area
          max={1000}
        />
      </FormCard>
    </div>
  );
}

export function ItemQualityPanel() {
  const { unit, qid, picker } = useQuestionChoice();
  const [tab, setTab] = useState("use");
  const tabs = [
    ["use", "How it performs"],
    ["fair", "Fairness review"],
    ["acc", "Accessibility review"],
  ];
  return (
    <div className="space-y-4">
      <Banner>
        Pick one question to see how it has performed and to review it. Low numbers are a reason to
        look closer, not proof that the question is bad.
      </Banner>
      {picker}
      {unit && qid && (
        <>
          <div role="tablist" aria-label="Question checks" className="flex flex-wrap gap-2">
            {tabs.map(([id, l]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                className={`min-h-[44px] rounded border px-3 text-sm ${tab === id ? "border-forest bg-forest text-white" : "border-line bg-white"}`}
                onClick={() => setTab(id)}
              >
                {l}
              </button>
            ))}
          </div>
          {tab === "use" && (
            <div className="space-y-3">
              <Stat
                path={N5.getQuestionsItemAnalysis(qid)}
                caption="Item analysis (difficulty and discrimination)"
                ready
              />
              <Stat
                path={N5.getQuestionsDistractors(qid)}
                caption="Wrong options: which ones are chosen"
                ready
              />
              <Stat
                path={N5.getQuestionsExposure(qid)}
                caption="How often learners have seen it"
                ready
              />
              <Stat path={N5.getQuestionsReuse(qid)} caption="Where it has been used" ready />
            </div>
          )}
          {tab === "fair" && <ReviewForm qid={qid} kind="fairness" />}
          {tab === "acc" && <ReviewForm qid={qid} kind="accessibility" />}
        </>
      )}
    </div>
  );
}

export function UnitConcernsPanel() {
  const [unit, setUnit] = useState("");
  const [tab, setTab] = useState("weak");
  const tabs: [string, string, (id: string) => string][] = [
    ["weak", "Weak items", N5.getUnitsWeakItems],
    ["over", "Over-exposed", N5.getUnitsOverexposed],
    ["most", "Most reused", N5.getUnitsMostReused],
    ["dup", "Near duplicates", N5.getUnitsDuplicates],
    ["fair", "Fairness concerns", N5.getUnitsFairnessConcerns],
    ["acc", "Accessibility concerns", N5.getUnitsAccessibilityConcerns],
  ];
  const cur = tabs.find((t) => t[0] === tab) ?? tabs[0];
  const q = useGet<unknown>(unit ? cur[2](unit) : null, [unit, tab]);
  return (
    <div className="space-y-4">
      <UnitPicker value={unit} onChange={setUnit} />
      <div role="tablist" aria-label="Unit checks" className="flex flex-wrap gap-2">
        {tabs.map(([id, l]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`min-h-[44px] rounded border px-3 text-sm ${tab === id ? "border-forest bg-forest text-white" : "border-line bg-white"}`}
            onClick={() => setTab(id)}
          >
            {l}
          </button>
        ))}
      </div>
      {unit && <Loaded q={q}>{() => <Show data={q.data} caption={cur[1]} />}</Loaded>}
    </div>
  );
}

export function PaperCoveragePanel() {
  const asm = useAssessmentOptions();
  const [a, setA] = useState("");
  const [share, setShare] = useState("5");
  const s = Math.max(1, Math.min(100, Number(share) || 5));
  const q = useGet<unknown>(a ? `${N5.getAssessmentsCoverage(a)}?minShare=${s}` : null, [a, s]);
  const d = rec(q.data);
  return (
    <div className="space-y-3">
      <Choose1
        label="Assessment"
        value={a}
        onChange={setA}
        options={asm.options}
        none="Choose an assessment…"
        wide
      />
      <Field
        label="Smallest share of marks a topic should have (%)"
        type="number"
        value={share}
        onChange={setShare}
        hint="1 to 100"
      />
      {a && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              {bool(d.ok) || bool(d.valid) ? (
                <p className="text-sm text-green-800">Topics are covered well enough.</p>
              ) : null}
              <Show data={q.data} caption="Coverage of topics" />
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
