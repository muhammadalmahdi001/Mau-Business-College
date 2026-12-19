// A61 QUIZ025, QUIZ029, QUIZ032 — three kinds of question beyond multiple choice: drag-and-drop matching, code questions that run tests, and formula questions
// where every learner gets different numbers. Each form is checked in plain words before it is sent, and each can be tried out first.
// Real routes (under /registry-quiz): POST /units/:id/dragdrop-questions, POST /questions/:id/dragdrop/preview, GET /questions/:id/dragdrop/report,
// POST /units/:id/code-questions, POST /units/:id/formula-questions, POST /formula/preview, GET /questions/:id/formula/served/:userId.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Check, useCall } from "../ui56";
import { Banner, NumberField, rec, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Panel } from "../ui59";
import { Aside, FormCard, LineList, RowGrid, Select } from "../ui60";
import { AutoTable, FactList, intOr, realOr, rowsIn, tx } from "../ui61";
import { QuestionPick, useQuestions } from "../qbank/QbShared";
import { QZ } from "./QsTemplates";

const LEVELS = [
  { id: "", label: "Not set" },
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

function Basics({
  prompt,
  setPrompt,
  marks,
  setMarks,
  difficulty,
  setDifficulty,
  topic,
  setTopic,
}: {
  prompt: string;
  setPrompt: (v: string) => void;
  marks: string;
  setMarks: (v: string) => void;
  difficulty: string;
  setDifficulty: (v: string) => void;
  topic: string;
  setTopic: (v: string) => void;
}) {
  return (
    <>
      <Field
        label="The question"
        area
        rows={3}
        value={prompt}
        onChange={setPrompt}
        max={4000}
        required
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField label="Marks" value={marks} onChange={setMarks} min={1} max={100} />
        <Select label="Difficulty" value={difficulty} onChange={setDifficulty} options={LEVELS} />
        <Field label="Topic" value={topic} onChange={setTopic} max={100} />
      </div>
    </>
  );
}
const markProblem = (m: string) => {
  const n = intOr(m);
  return n === null || n < 1 || n > 100 ? "Marks are a whole number from 1 to 100." : "";
};
const common = (prompt: string, marks: string, difficulty: string, topic: string): Rec => ({
  prompt: prompt.trim(),
  marks: intOr(marks) ?? 1,
  ...(difficulty ? { difficulty } : {}),
  topic: topic.trim() || null,
});

/* ---------- drag and drop ---------- */
function DragDrop({ unitId }: { unitId: string }) {
  const [prompt, setPrompt] = useState("");
  const [marks, setMarks] = useState("4");
  const [difficulty, setDifficulty] = useState("");
  const [topic, setTopic] = useState("");
  const [explanation, setExplanation] = useState("");
  const [items, setItems] = useState<string[]>(["", ""]);
  const [targets, setTargets] = useState<string[]>(["", ""]);
  const [pairs, setPairs] = useState<Record<string, string>[]>([]);
  const [partial, setPartial] = useState(true);
  const act = useAction();
  const it = items.map((x) => x.trim()).filter(Boolean);
  const tg = targets.map((x) => x.trim()).filter(Boolean);
  const dup = new Set(it).size !== it.length || new Set(tg).size !== tg.length;
  const goodPairs = pairs.filter((p) => it.includes(p.item) && tg.includes(p.target));
  const problem =
    prompt.trim().length < 5
      ? "Write the question."
      : markProblem(marks) ||
        (it.length < 2
          ? "Add at least two items to drag."
          : tg.length < 2
            ? "Add at least two places to drop them."
            : dup
              ? "Each item and each place must be different."
              : goodPairs.length !== it.length
                ? "Match every item to the place where it belongs."
                : new Set(goodPairs.map((p) => p.item)).size !== it.length
                  ? "Each item can only be matched once."
                  : "");
  return (
    <FormCard
      title="Drag-and-drop matching"
      note="Learners drag each item to the place it belongs."
      submit="Add to the bank"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={() =>
        act.run(
          `${QZ}/units/${unitId}/dragdrop-questions`,
          "POST",
          {
            ...common(prompt, marks, difficulty, topic),
            explanation: explanation.trim() || null,
            config: {
              items: it,
              targets: tg,
              pairs: goodPairs.map((p) => ({ item: p.item, target: p.target })),
              partialCredit: partial,
            },
          },
          "The question is in the bank, waiting for approval.",
        )
      }
    >
      <Basics
        {...{ prompt, setPrompt, marks, setMarks, difficulty, setDifficulty, topic, setTopic }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <LineList
          label="Items to drag"
          items={items}
          onChange={setItems}
          max={12}
          addLabel="Add an item"
          placeholder="e.g. Voltmeter"
        />
        <LineList
          label="Places to drop them"
          items={targets}
          onChange={setTargets}
          max={8}
          addLabel="Add a place"
          placeholder="e.g. Measures voltage"
        />
      </div>
      <RowGrid
        label="Where each item belongs"
        hint="Every item needs one place."
        rows={pairs.length ? pairs : it.map((x) => ({ item: x, target: "" }))}
        onChange={setPairs}
        blank={{ item: it[0] ?? "", target: tg[0] ?? "" }}
        max={12}
        addLabel="Add a match"
        columns={[
          {
            key: "item",
            head: "Item",
            type: "select",
            options: [{ id: "", label: "Choose…" }, ...it.map((x) => ({ id: x, label: x }))],
          },
          {
            key: "target",
            head: "Belongs in",
            type: "select",
            options: [{ id: "", label: "Choose…" }, ...tg.map((x) => ({ id: x, label: x }))],
          },
        ]}
      />
      <Check
        label="Give part marks for each item placed correctly"
        checked={partial}
        onChange={setPartial}
      />
      <Field
        label="Explanation shown after marking (optional)"
        area
        rows={2}
        value={explanation}
        onChange={setExplanation}
        max={2000}
      />
      {problem && <p className="text-xs text-red-700">{problem}</p>}
    </FormCard>
  );
}

function DragDropTry({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const dd = bank.questions.filter((q) => q.type === "dragdrop");
  const [qid, setQid] = useState("");
  const [answer, setAnswer] = useState<Record<string, string>>({});
  const t = useCall<unknown>();
  const report = useGet<unknown>(qid ? `${QZ}/questions/${qid}/dragdrop/report` : null, [qid]);
  const pairs = rowsIn(rec(report.data), "items");
  return (
    <Panel
      title="Try a drag-and-drop question"
      note="Enter a sample answer to see what mark it would get. Then read how real learners have done on each item."
    >
      <QuestionPick
        questions={dd}
        value={qid}
        onChange={(v) => {
          setQid(v);
          setAnswer({});
          t.setData(null);
        }}
      />
      {qid && (
        <>
          <Loaded q={report}>
            {() => {
              const names = pairs.map((p) => tx(p, "item", "name")).filter(Boolean);
              return (
                <div className="space-y-3">
                  {names.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {names.map((n) => (
                        <div key={n}>
                          <label className="block text-sm font-medium">
                            Where does “{n}” go?
                            <input
                              className="input mt-1 w-full"
                              value={answer[n] ?? ""}
                              onChange={(e) => setAnswer({ ...answer, [n]: e.target.value })}
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}
                  <Go
                    busy={t.busy}
                    onClick={() =>
                      t.call(`${QZ}/questions/${qid}/dragdrop/preview`, "POST", { answer })
                    }
                  >
                    Score this sample answer
                  </Go>
                  {t.err && (
                    <p role="alert" className="text-sm text-red-700">
                      {t.err}
                    </p>
                  )}
                  {t.data !== null && <FactList data={t.data} />}
                  <AutoTable
                    rows={pairs}
                    caption="How learners did on each item"
                    only={["item", "right", "percentRight"]}
                    heads={{ right: "Placed correctly", percentRight: "% correct" }}
                    empty="Nobody has answered this question yet."
                  />
                </div>
              );
            }}
          </Loaded>
        </>
      )}
    </Panel>
  );
}

/* ---------- code ---------- */
const LANGS = ["python", "javascript", "java", "c", "cpp", "php", "sql", "bash"].map((l) => ({
  id: l,
  label: l === "cpp" ? "C++" : l.charAt(0).toUpperCase() + l.slice(1),
}));
function CodeQuestion({ unitId }: { unitId: string }) {
  const [prompt, setPrompt] = useState("");
  const [marks, setMarks] = useState("10");
  const [difficulty, setDifficulty] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("python");
  const [starter, setStarter] = useState("");
  const [model, setModel] = useState("");
  const [tests, setTests] = useState<Record<string, string>[]>([
    { name: "", input: "", expected: "", hidden: "false" },
  ]);
  const [checks, setChecks] = useState<Record<string, string>[]>([]);
  const act = useAction();
  const goodTests = tests.filter((t) => t.input.trim() !== "" || t.expected.trim() !== "");
  const goodChecks = checks.filter((c) => c.pattern.trim());
  let badPattern = "";
  for (const c of goodChecks) {
    try {
      new RegExp(c.pattern);
    } catch {
      badPattern = `“${c.pattern}” is not a valid pattern.`;
    }
  }
  const problem =
    prompt.trim().length < 5
      ? "Write the question."
      : markProblem(marks) ||
        (!goodTests.length && !goodChecks.length
          ? "Add at least one test or one code check."
          : goodTests.some((t) => !t.expected.trim())
            ? "Every test needs the output it should give."
            : badPattern);
  return (
    <FormCard
      title="Code question"
      note="Learners write code. It is marked by running your tests and by checking the code for patterns you require or forbid. Hidden tests are not shown to learners."
      submit="Add to the bank"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={() =>
        act.run(
          `${QZ}/units/${unitId}/code-questions`,
          "POST",
          {
            ...common(prompt, marks, difficulty, topic),
            modelAnswer: model.trim() || null,
            code: {
              language,
              ...(starter.trim() ? { starter } : {}),
              tests: goodTests.map((t) => ({
                ...(t.name.trim() ? { name: t.name.trim() } : {}),
                input: t.input,
                expected: t.expected,
                hidden: t.hidden === "true",
              })),
              staticChecks: goodChecks.map((c) => ({
                pattern: c.pattern,
                description: c.description.trim() || c.pattern,
                ...(realOr(c.weight) !== null ? { weight: realOr(c.weight) } : {}),
                mustNotMatch: c.mustNotMatch === "true",
              })),
            },
          },
          "The question is in the bank, waiting for approval.",
        )
      }
    >
      <Basics
        {...{ prompt, setPrompt, marks, setMarks, difficulty, setDifficulty, topic, setTopic }}
      />
      <Select label="Language" value={language} onChange={setLanguage} options={LANGS} />
      <Field
        label="Starter code shown to the learner (optional)"
        area
        rows={5}
        value={starter}
        onChange={setStarter}
        max={5000}
      />
      <RowGrid
        label="Tests"
        hint="Each test gives the code some input and states the output it must print."
        rows={tests}
        onChange={setTests}
        blank={{ name: "", input: "", expected: "", hidden: "false" }}
        max={20}
        addLabel="Add a test"
        columns={[
          { key: "name", head: "Name", placeholder: "Adds two numbers" },
          { key: "input", head: "Input" },
          { key: "expected", head: "Must output" },
          { key: "hidden", head: "Hidden", type: "tick", width: "4rem" },
        ]}
      />
      <RowGrid
        label="Code checks"
        hint="A pattern the code must contain, or must not. For example a loop, or a banned shortcut."
        rows={checks}
        onChange={setChecks}
        blank={{ pattern: "", description: "", weight: "1", mustNotMatch: "false" }}
        max={20}
        addLabel="Add a check"
        columns={[
          { key: "pattern", head: "Pattern" },
          { key: "description", head: "What it checks" },
          { key: "weight", head: "Weight", type: "number", width: "5rem" },
          { key: "mustNotMatch", head: "Forbidden", type: "tick", width: "5rem" },
        ]}
      />
      <Field
        label="Model answer (optional, for markers)"
        area
        rows={4}
        value={model}
        onChange={setModel}
        max={5000}
      />
      {problem && <p className="text-xs text-red-700">{problem}</p>}
    </FormCard>
  );
}

/* ---------- formula ---------- */
function FormulaQuestion({ unitId }: { unitId: string }) {
  const [prompt, setPrompt] = useState(
    "A rectangle is {a} m by {b} m. What is its area in square metres?",
  );
  const [marks, setMarks] = useState("3");
  const [difficulty, setDifficulty] = useState("");
  const [topic, setTopic] = useState("");
  const [explanation, setExplanation] = useState("");
  const [expr, setExpr] = useState("a * b");
  const [vars, setVars] = useState<Record<string, string>[]>([
    { name: "a", min: "2", max: "12", step: "1" },
    { name: "b", min: "2", max: "9", step: "1" },
  ]);
  const [tol, setTol] = useState("0");
  const [tolType, setTolType] = useState("abs");
  const [unit, setUnit] = useState("");
  const [decimals, setDecimals] = useState("");
  const act = useAction();
  const prev = useCall<unknown>();
  const varMap = useMemo(() => {
    const m: Record<string, { min: number; max: number; step: number }> = {};
    for (const v of vars) {
      const a = realOr(v.min),
        b = realOr(v.max),
        s = realOr(v.step);
      if (v.name.trim() && a !== null && b !== null && s !== null)
        m[v.name.trim()] = { min: a, max: b, step: s };
    }
    return m;
  }, [vars]);
  const names = vars.map((v) => v.name.trim()).filter(Boolean);
  const badVar = vars.find(
    (v) =>
      v.name.trim() &&
      (!/^[A-Za-z_]\w*$/.test(v.name.trim()) ||
        realOr(v.min) === null ||
        realOr(v.max) === null ||
        (realOr(v.step) ?? 0) <= 0 ||
        (realOr(v.max) ?? 0) < (realOr(v.min) ?? 0)),
  );
  const missing = names.filter((n) => !prompt.includes(`{${n}}`));
  const problem =
    prompt.trim().length < 5
      ? "Write the question."
      : markProblem(marks) ||
        (!expr.trim()
          ? "Write the formula for the answer."
          : !names.length
            ? "Add at least one number that changes."
            : badVar
              ? `Check the range for “${badVar.name}”: it needs a lowest, a highest and a step above zero.`
              : new Set(names).size !== names.length
                ? "Each name can be used once."
                : "");
  const formula: Rec = {
    expr: expr.trim(),
    vars: varMap,
    tolerance: realOr(tol) ?? 0,
    toleranceType: tolType,
    ...(unit.trim() ? { unit: unit.trim() } : {}),
    ...(intOr(decimals) !== null ? { decimals: intOr(decimals) } : {}),
  };
  const samples = rowsIn(prev.data, "samples", "items", "versions");
  return (
    <div className="space-y-3">
      <FormCard
        title="Formula question"
        note="Write the question with names in curly brackets, like {a}. Each learner gets their own numbers, and the answer is worked out from your formula."
        submit="Add to the bank"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            `${QZ}/units/${unitId}/formula-questions`,
            "POST",
            {
              ...common(prompt, marks, difficulty, topic),
              explanation: explanation.trim() || null,
              formula,
            },
            "The question is in the bank, waiting for approval.",
          )
        }
      >
        <Basics
          {...{ prompt, setPrompt, marks, setMarks, difficulty, setDifficulty, topic, setTopic }}
        />
        <Field
          label="Formula for the answer"
          value={expr}
          onChange={setExpr}
          hint="Use the names below with + − * / ( ) and functions such as sqrt(x)."
          max={240}
        />
        <RowGrid
          label="Numbers that change"
          rows={vars}
          onChange={setVars}
          blank={{ name: "", min: "1", max: "10", step: "1" }}
          max={10}
          addLabel="Add a number"
          columns={[
            { key: "name", head: "Name", width: "6rem" },
            { key: "min", head: "Lowest", type: "number" },
            { key: "max", head: "Highest", type: "number" },
            { key: "step", head: "Step", type: "number" },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-4">
          <NumberField label="Allowed error" value={tol} onChange={setTol} min={0} step={0.01} />
          <Select
            label="Error measured as"
            value={tolType}
            onChange={setTolType}
            options={[
              { id: "abs", label: "A fixed amount" },
              { id: "percent", label: "A percentage" },
            ]}
          />
          <Field
            label="Unit (optional)"
            value={unit}
            onChange={setUnit}
            max={20}
            placeholder="m²"
          />
          <NumberField
            label="Decimal places"
            value={decimals}
            onChange={setDecimals}
            min={0}
            max={10}
          />
        </div>
        <Field
          label="Explanation shown after marking (optional)"
          area
          rows={2}
          value={explanation}
          onChange={setExplanation}
          max={2000}
        />
        {missing.length > 0 && (
          <Banner tone="warn">
            The question does not use {missing.map((m) => `{${m}}`).join(", ")}, so learners will
            not see those numbers.
          </Banner>
        )}
        {problem && <p className="text-xs text-red-700">{problem}</p>}
      </FormCard>
      <Panel title="See the versions learners would get">
        <Go
          quiet
          busy={prev.busy}
          disabled={!!problem}
          onClick={() =>
            prev.call(`${QZ}/formula/preview`, "POST", {
              prompt: prompt.trim(),
              formula,
              samples: 5,
            })
          }
        >
          Show 5 sample versions
        </Go>
        {prev.err && (
          <p role="alert" className="text-sm text-red-700">
            {prev.err}
          </p>
        )}
        {prev.data !== null &&
          (samples.length ? (
            <ul className="space-y-2 text-sm">
              {samples.map((s, i) => (
                <li key={i} className="border border-line p-2">
                  <p>{tx(s, "prompt", "text", "question")}</p>
                  <p className="text-xs text-ink/60">
                    Answer: {String(s.answer ?? s.expected ?? s.result ?? "—")}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <FactList data={prev.data} />
          ))}
      </Panel>
    </div>
  );
}

function Served({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const dir = useDirectory();
  const fq = bank.questions.filter((q) => q.type === "formula");
  const [qid, setQid] = useState("");
  const [who, setWho] = useState("");
  const q = useGet<unknown>(qid && who ? `${QZ}/questions/${qid}/formula/served/${who}` : null, [
    qid,
    who,
  ]);
  return (
    <Panel
      title="Which version did a learner get?"
      note="For a query or an appeal: shows the exact numbers and answer one learner was given."
    >
      <QuestionPick questions={fq} value={qid} onChange={setQid} />
      <PersonPicker
        labelText="Learner"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
        roles={["STUDENT"]}
      />
      {qid && who && <Loaded q={q}>{(d) => <FactList data={d} />}</Loaded>}
    </Panel>
  );
}

export default function QsQuestionTypes({ unitId }: { unitId: string }) {
  const [kind, setKind] = useState("dragdrop");
  return (
    <div className="space-y-4">
      <Aside>
        New questions go to the unit's bank and wait for approval, like any other question.
        Multiple-choice and written questions are made in the Quiz Builder.
      </Aside>
      <Select
        label="What kind of question"
        value={kind}
        onChange={setKind}
        options={[
          { id: "dragdrop", label: "Drag-and-drop matching" },
          { id: "code", label: "Code with tests" },
          { id: "formula", label: "Formula with changing numbers" },
        ]}
      />
      {kind === "dragdrop" && (
        <>
          <DragDrop unitId={unitId} />
          <DragDropTry unitId={unitId} />
        </>
      )}
      {kind === "code" && <CodeQuestion unitId={unitId} />}
      {kind === "formula" && (
        <>
          <FormulaQuestion unitId={unitId} />
          <Served unitId={unitId} />
        </>
      )}
    </div>
  );
}
