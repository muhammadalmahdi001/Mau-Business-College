// A57 — the trainer's AI studio: make flashcards, revision summaries, worked examples, concept comparisons, study notes and a glossary from your course content;
// draft answer options, rubrics, question tags and exam blueprints; approve or reject what AI drafted before any learner sees it; and run checks for duplicates, accessibility and missing coverage.
// Every generator makes a DRAFT that a person approves. Real routes (under /registry-ai46): POST|GET /courses/:id/flashcards|revision-summaries|worked-examples|concept-comparisons|study-notes|glossary,
// GET /courses/:id/glossary/suggest, POST /courses/:id/distractors|rubric-drafts|blueprints|question-classification|coverage-analysis|duplicate-scan|tag-suggestions|quality-checks,
// GET /courses/:id/question-classification/pending|duplicates|tag-suggestions|accessibility-review|coverage-analysis, PUT /courses/:id/question-classification/:id2, PUT /duplicates/:id|/tag-suggestions/:id|/accessibility-review/:id/resolve,
// GET /plan-approvals, /assessment-approvals, PUT /plan-approvals/:id, /assessment-approvals/:id.
// Replaces generated forms for AI008–AI045 and AI088–AI098 on the trainer side.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  CourseSelect,
  Field,
  StatusPill,
  SubHead,
  plural,
  stamp,
  useCall,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  NumberField,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  clip,
  first,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const L = "/registry-ai46";
const TABS = [
  { id: "study", label: "Study material" },
  { id: "glossary", label: "Glossary and translation" },
  { id: "assess", label: "Assessment helpers" },
  { id: "approve", label: "Approvals" },
  { id: "checks", label: "Checks" },
];
type Kind =
  | "flashcards"
  | "revision-summaries"
  | "worked-examples"
  | "concept-comparisons"
  | "study-notes";
const KINDS: { id: Kind; label: string; what: string }[] = [
  { id: "flashcards", label: "Flashcards", what: "Question-and-answer cards for revision." },
  {
    id: "revision-summaries",
    label: "Revision summaries",
    what: "A short summary of a topic with key points.",
  },
  { id: "worked-examples", label: "Worked examples", what: "A problem solved step by step." },
  {
    id: "concept-comparisons",
    label: "Concept comparisons",
    what: "Two ideas side by side: how they differ and when to use each.",
  },
  { id: "study-notes", label: "Study notes", what: "Notes drawn from chosen lessons." },
];

/* ---------- showing any draft as readable text ---------- */
const SKIP =
  /^(id|courseId|createdAt|updatedAt|createdById|status|runId|lessonIds|model|modelId|prompt|tokens|cost)$/i;
function Draft({ item }: { item: Rec }) {
  const head = first(
    item.title,
    item.front,
    item.term,
    item.question,
    item.topic,
    item.name,
    item.a,
  );
  const rows = Object.entries(item).filter(
    ([k, v]) => !SKIP.test(k) && typeof v === "string" && v && v !== head,
  );
  const lists = Object.entries(item).filter(
    ([k, v]) => !SKIP.test(k) && Array.isArray(v) && v.length,
  );
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">{head || "Draft"}</p>
        {first(item.status) && <StatusPill status={first(item.status)} />}
      </div>
      {rows.slice(0, 6).map(([k, v]) => (
        <p key={k} className="mt-1 whitespace-pre-wrap">
          <span className="text-xs text-ink/55">{label(k)}: </span>
          {String(v)}
        </p>
      ))}
      {lists.slice(0, 3).map(([k, v]) => (
        <div key={k} className="mt-1">
          <p className="text-xs text-ink/55">{label(k)}</p>
          <ul className="list-disc pl-5">
            {(v as unknown[]).slice(0, 10).map((x, i) => (
              <li key={i}>
                {typeof x === "string"
                  ? x
                  : first(
                      rec(x).text,
                      rec(x).step,
                      rec(x).title,
                      rec(x).point,
                      rec(x).label,
                      JSON.stringify(x),
                    )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </li>
  );
}
const itemsOf = (d: unknown): Rec[] =>
  asArr<Rec>(
    d,
    "items",
    "cards",
    "deck",
    "drafts",
    "summaries",
    "examples",
    "comparisons",
    "notes",
    "terms",
    "rows",
  );

/* ---------- study material ---------- */
function Maker({ courseId, kind }: { courseId: string; kind: Kind }) {
  const list = useGet<Rec>(`${L}/courses/${courseId}/${kind}`);
  const make = useCall<Rec>();
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("10");
  const [bullets, setBullets] = useState("6");
  const [level, setLevel] = useState("intermediate");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const body: Record<string, unknown> =
    kind === "flashcards"
      ? { topic: topic.trim() || undefined, count: Number(count) }
      : kind === "revision-summaries"
        ? { topic: topic.trim(), bullets: Number(bullets) }
        : kind === "worked-examples"
          ? { topic: topic.trim(), level }
          : kind === "concept-comparisons"
            ? { a: a.trim(), b: b.trim() }
            : {};
  const ready =
    kind === "concept-comparisons"
      ? a.trim().length > 1 && b.trim().length > 1
      : kind === "flashcards" || kind === "study-notes"
        ? true
        : topic.trim().length > 2;
  const rows = itemsOf(list.data);
  return (
    <div className="space-y-4">
      <Card title={`Make ${label(kind).toLowerCase()}`}>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void make
              .call(`${L}/courses/${courseId}/${kind}`, "POST", body)
              .then(() => list.reload());
          }}
        >
          {kind === "concept-comparisons" ? (
            <>
              <Field label="First idea" value={a} onChange={setA} max={80} required />
              <Field label="Second idea" value={b} onChange={setB} max={80} required />
            </>
          ) : kind !== "study-notes" ? (
            <Field
              label={kind === "flashcards" ? "Topic (optional)" : "Topic"}
              value={topic}
              onChange={setTopic}
              max={120}
              required={kind !== "flashcards"}
              hint="Leave empty to use the whole course."
            />
          ) : null}
          {kind === "flashcards" && (
            <NumberField
              label="How many cards"
              value={count}
              onChange={setCount}
              min={3}
              max={40}
            />
          )}
          {kind === "revision-summaries" && (
            <NumberField
              label="Key points"
              value={bullets}
              onChange={setBullets}
              min={3}
              max={12}
            />
          )}
          {kind === "worked-examples" && (
            <Pick
              label="Level"
              value={level}
              onChange={setLevel}
              options={[
                { id: "beginner", label: "Beginner" },
                { id: "intermediate", label: "Intermediate" },
                { id: "advanced", label: "Advanced" },
              ]}
            />
          )}
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <button className="btn-primary disabled:opacity-50" disabled={make.busy || !ready}>
              {make.busy ? "Drafting…" : "Draft with AI"}
            </button>
            <Hint>The result is a draft. Learners see it only after you approve it.</Hint>
          </div>
          {make.err && (
            <p role="alert" className="text-sm text-red-700 sm:col-span-2">
              {make.err}
            </p>
          )}
        </form>
      </Card>
      {make.data && (
        <Banner tone="ok" title="Draft made">
          {str(make.data.message, "It appears below. Check it, then approve it under Approvals.")}
        </Banner>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing made yet for this course.</Empty>
          ) : (
            <div>
              <SubHead title={`${plural(rows.length, "item")} so far`} />
              <ul className="mt-2 grid gap-3 md:grid-cols-2">
                {rows.slice(0, 30).map((r, i) => (
                  <Draft key={str(r.id, String(i))} item={r} />
                ))}
              </ul>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function StudyTab({ courseId }: { courseId: string }) {
  const [kind, setKind] = usePersisted("a57.studio.kind", "flashcards");
  const k = KINDS.find((x) => x.id === kind) ?? KINDS[0];
  return (
    <div className="space-y-4">
      <Segmented
        name="What to make"
        value={k.id}
        onChange={setKind as (v: Kind) => void}
        options={KINDS.map((x) => ({ id: x.id, label: x.label }))}
      />
      <p className="text-sm text-ink/70">{k.what}</p>
      <Maker key={`${courseId}-${k.id}`} courseId={courseId} kind={k.id} />
    </div>
  );
}

/* ---------- glossary and translation ---------- */
function GlossaryTab({ courseId }: { courseId: string }) {
  const sug = useGet<Rec>(`${L}/courses/${courseId}/glossary/suggest`);
  const gl = useGet<Rec>(`${L}/courses/${courseId}/glossary`);
  const [chosen, setChosen] = useState<string[]>([]);
  const make = useAction(() => {
    setChosen([]);
    gl.reload();
  });
  const terms = asArr<Rec | string>(sug.data, "terms", "suggestions", "items").map((t) =>
    typeof t === "string" ? t : first(rec(t).term, rec(t).name),
  );
  const defs = itemsOf(gl.data);
  const [text, setText] = useState("");
  const [to, setTo] = useState("sw");
  const [protect, setProtect] = useState("");
  const tr = useCall<Rec>();
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Terms learners may not know">
          <Loaded q={sug}>
            {() =>
              terms.length === 0 ? (
                <Hint>No difficult terms found. Publish more lessons first.</Hint>
              ) : (
                <div className="space-y-2">
                  <ul className="grid max-h-60 gap-1 overflow-y-auto sm:grid-cols-2">
                    {terms.map((t) => (
                      <li key={t}>
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={chosen.includes(t)}
                            onChange={(e) =>
                              setChosen(
                                e.target.checked ? [...chosen, t] : chosen.filter((x) => x !== t),
                              )
                            }
                          />
                          {t}
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className="btn-primary disabled:opacity-50"
                      disabled={make.busy || chosen.length === 0}
                      onClick={() =>
                        make.run(
                          `${L}/courses/${courseId}/glossary`,
                          "POST",
                          { terms: chosen },
                          "Definitions drafted.",
                        )
                      }
                    >
                      Define {plural(chosen.length, "term")}
                    </button>
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setChosen(terms.slice(0, 30))}
                    >
                      Select all
                    </button>
                  </div>
                  <Notice msg={make.msg} err={make.err} />
                </div>
              )
            }
          </Loaded>
        </Card>
        <Card title="Glossary so far">
          <Loaded q={gl}>
            {() =>
              defs.length === 0 ? (
                <Hint>No definitions yet.</Hint>
              ) : (
                <dl className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
                  {defs.map((d, i) => (
                    <div key={i} className="py-1.5">
                      <dt className="font-medium">{first(d.term)}</dt>
                      <dd className="text-ink/80">{first(d.definition, d.meaning)}</dd>
                    </div>
                  ))}
                </dl>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Card title="Translate lesson text">
        <form
          className="grid gap-3 lg:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void tr.call(`${L}/courses/${courseId}/translations`, "POST", {
              text: text.trim(),
              to,
              protect: protect
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean),
            });
          }}
        >
          <div className="space-y-3">
            <Field label="Text" value={text} onChange={setText} area rows={6} max={5000} required />
            <div className="grid gap-3 sm:grid-cols-2">
              <Pick
                label="Translate into"
                value={to}
                onChange={setTo}
                options={[
                  { id: "sw", label: "Kiswahili" },
                  { id: "fr", label: "French" },
                  { id: "ar", label: "Arabic" },
                  { id: "so", label: "Somali" },
                  { id: "en", label: "English" },
                ]}
              />
              <Field
                label="Keep as written"
                value={protect}
                onChange={setProtect}
                hint="Comma-separated terms, for example: IFRS, VAT."
              />
            </div>
            <button
              className="btn-primary disabled:opacity-50"
              disabled={tr.busy || text.trim().length < 5}
            >
              {tr.busy ? "Translating…" : "Translate"}
            </button>
            {tr.err && (
              <p role="alert" className="text-sm text-red-700">
                {tr.err}
              </p>
            )}
          </div>
          <div>
            {tr.data ? (
              <div className="space-y-2">
                <ToneBadge text="Draft — a speaker of the language should check it" tone="warn" />
                <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap bg-paper p-3 text-sm">
                  {first(tr.data.text, tr.data.translated, tr.data.result)}
                </pre>
              </div>
            ) : (
              <Hint>The translation appears here.</Hint>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

/* ---------- assessment helpers ---------- */
function Distractors({ courseId }: { courseId: string }) {
  const [stem, setStem] = useState("");
  const [correct, setCorrect] = useState("");
  const [count, setCount] = useState("3");
  const gen = useCall<Rec>();
  const opts = asArr<string | Rec>(gen.data, "distractors", "options", "items");
  return (
    <Card title="Wrong-answer options for a multiple-choice question">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void gen.call(`${L}/courses/${courseId}/distractors`, "POST", {
            stem: stem.trim(),
            correct: correct.trim(),
            count: Number(count),
          });
        }}
      >
        <Field label="Question" value={stem} onChange={setStem} area rows={3} max={2000} required />
        <Field label="Correct answer" value={correct} onChange={setCorrect} max={500} required />
        <NumberField
          label="How many wrong options"
          value={count}
          onChange={setCount}
          min={2}
          max={5}
        />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={gen.busy || stem.trim().length < 8 || !correct.trim()}
        >
          Suggest options
        </button>
        {gen.err && (
          <p role="alert" className="text-sm text-red-700">
            {gen.err}
          </p>
        )}
      </form>
      {opts.length > 0 && (
        <ol className="mt-3 list-[upper-alpha] space-y-1 pl-6 text-sm">
          {opts.map((o, i) => (
            <li key={i}>{typeof o === "string" ? o : first(rec(o).text, rec(o).option)}</li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function Rubric({ courseId }: { courseId: string }) {
  const [task, setTask] = useState("");
  const [marks, setMarks] = useState("20");
  const [criteria, setCriteria] = useState("4");
  const gen = useCall<Rec>();
  const rows = asArr<Rec>(gen.data, "criteria", "rows", "items");
  return (
    <Card title="Marking rubric for a task">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void gen.call(`${L}/courses/${courseId}/rubric-drafts`, "POST", {
            task: task.trim(),
            totalMarks: Number(marks),
            criteria: Number(criteria),
          });
        }}
      >
        <Field label="The task" value={task} onChange={setTask} area rows={4} max={4000} required />
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField label="Total marks" value={marks} onChange={setMarks} min={5} max={200} />
          <NumberField label="Criteria" value={criteria} onChange={setCriteria} min={2} max={8} />
        </div>
        <button
          className="btn-primary disabled:opacity-50"
          disabled={gen.busy || task.trim().length < 10}
        >
          Draft rubric
        </button>
        {gen.err && (
          <p role="alert" className="text-sm text-red-700">
            {gen.err}
          </p>
        )}
      </form>
      {rows.length > 0 && (
        <div className="mt-3">
          <DataTable
            caption="Draft rubric"
            rows={rows}
            rowKey={(r, i) => str(r.id, String(i))}
            pageSize={10}
            columns={[
              {
                key: "c",
                head: "Criterion",
                cell: (r) => (
                  <span className="font-medium">{first(r.name, r.criterion, r.title)}</span>
                ),
              },
              {
                key: "d",
                head: "What good looks like",
                cell: (r) => clip(first(r.description, r.descriptor, r.excellent), 120),
              },
              {
                key: "m",
                head: "Marks",
                cell: (r) => num(r.marks, num(r.maxMarks)),
                sort: (r) => num(r.marks, num(r.maxMarks)),
                align: "right",
              },
            ]}
          />
        </div>
      )}
    </Card>
  );
}

function Classify({ courseId }: { courseId: string }) {
  const pending = useGet<Rec>(`${L}/courses/${courseId}/question-classification/pending`);
  const run = useAction(() => pending.reload());
  const decide = useAction(() => pending.reload());
  const rows = asArr<Rec>(pending.data, "items", "rows", "pending");
  return (
    <Card
      title="Tag questions by thinking level and difficulty"
      action={
        <button
          type="button"
          className="btn-secondary disabled:opacity-50"
          disabled={run.busy}
          onClick={() =>
            run.run(
              `${L}/courses/${courseId}/question-classification`,
              "POST",
              { onlyUnclassified: true },
              "Questions classified.",
            )
          }
        >
          Classify untagged questions
        </button>
      }
    >
      <Notice msg={run.msg} err={run.err || decide.err} />
      <Loaded q={pending}>
        {() =>
          rows.length === 0 ? (
            <Hint>No tags are waiting for your decision.</Hint>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {rows.map((r, i) => {
                const id = str(r.id, str(r.questionId));
                return (
                  <li key={id || i} className="py-2 text-sm">
                    <p>{clip(first(r.stem, r.question, r.text), 140)}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink/70">
                      Suggested: <ToneBadge text={first(r.bloom, "—")} tone="neutral" />{" "}
                      <ToneBadge text={first(r.difficulty, "—")} tone="neutral" /> {first(r.topic)}
                    </p>
                    <p className="mt-1 flex gap-3">
                      <button
                        type="button"
                        className="text-navy underline"
                        disabled={decide.busy}
                        onClick={() =>
                          decide.run(
                            `${L}/courses/${courseId}/question-classification/${id}`,
                            "PUT",
                            {
                              accept: true,
                              bloom: first(r.bloom) || undefined,
                              difficulty: first(r.difficulty) || undefined,
                              topic: first(r.topic) || undefined,
                            },
                            "Accepted.",
                          )
                        }
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="text-ink/60 underline"
                        disabled={decide.busy}
                        onClick={() =>
                          decide.run(
                            `${L}/courses/${courseId}/question-classification/${id}`,
                            "PUT",
                            { accept: false },
                            "Rejected.",
                          )
                        }
                      >
                        Reject
                      </button>
                    </p>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </Card>
  );
}

function Blueprint({ courseId }: { courseId: string }) {
  const [title, setTitle] = useState("");
  const [qs, setQs] = useState("20");
  const [marks, setMarks] = useState("50");
  const [mix, setMix] = useState({ remember: "30", apply: "40", analyse: "30" });
  const gen = useCall<Rec>();
  const total = Object.values(mix).reduce((s, v) => s + Number(v || 0), 0);
  const bp = gen.data;
  const rows = asArr<Rec>(bp, "rows", "plan", "sections", "items");
  return (
    <Card title="Exam blueprint">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void gen.call(`${L}/courses/${courseId}/blueprints`, "POST", {
            title: title.trim() || undefined,
            totalQuestions: Number(qs),
            totalMarks: Number(marks),
            bloomMix: Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, Number(v)])),
          });
        }}
      >
        <Field label="Title" value={title} onChange={setTitle} max={150} />
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField label="Questions" value={qs} onChange={setQs} min={1} max={200} />
          <NumberField label="Total marks" value={marks} onChange={setMarks} min={1} max={500} />
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Mix by thinking level (%)</legend>
          <div className="mt-1 grid gap-3 sm:grid-cols-3">
            {(["remember", "apply", "analyse"] as const).map((k) => (
              <NumberField
                key={k}
                label={label(k)}
                value={mix[k]}
                onChange={(v) => setMix({ ...mix, [k]: v })}
                min={0}
                max={100}
              />
            ))}
          </div>
          {total !== 100 && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              The mix adds to {total}%. It should be 100%.
            </p>
          )}
        </fieldset>
        <button className="btn-primary disabled:opacity-50" disabled={gen.busy || total !== 100}>
          Propose a blueprint
        </button>
        {gen.err && (
          <p role="alert" className="text-sm text-red-700">
            {gen.err}
          </p>
        )}
      </form>
      {bp &&
        (rows.length ? (
          <div className="mt-3">
            <DataTable
              caption="Blueprint"
              rows={rows}
              rowKey={(r, i) => str(r.id, String(i))}
              columns={[
                {
                  key: "t",
                  head: "Part",
                  cell: (r) => first(r.topic, r.outcome, r.title, r.bloom),
                },
                {
                  key: "q",
                  head: "Questions",
                  cell: (r) => num(r.questions, num(r.count)),
                  align: "right",
                },
                { key: "m", head: "Marks", cell: (r) => num(r.marks), align: "right" },
              ]}
            />
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink/70">
            {str(bp.message, "Blueprint proposed. Review it under Approvals.")}
          </p>
        ))}
    </Card>
  );
}

function AssessTab({ courseId }: { courseId: string }) {
  return (
    <div className="space-y-4">
      <Cols>
        <Distractors courseId={courseId} />
        <Rubric courseId={courseId} />
      </Cols>
      <Classify courseId={courseId} />
      <Blueprint courseId={courseId} />
    </div>
  );
}

/* ---------- approvals ---------- */
function ApprovalList({
  base,
  title,
  hint,
}: {
  base: "plan-approvals" | "assessment-approvals";
  title: string;
  hint: string;
}) {
  const q = useGet<Rec>(`${L}/${base}`);
  const [note, setNote] = useState<Record<string, string>>({});
  const act = useAction(() => q.reload());
  const rows = asArr<Rec>(q.data, "items", "rows", "pending");
  return (
    <Card title={title}>
      <p className="text-sm text-ink/70">{hint}</p>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Hint>Nothing waiting for approval.</Hint>
          ) : (
            <ul className="mt-2 space-y-3">
              {rows.map((r, i) => {
                const id = str(r.id);
                return (
                  <li key={id || i} className="border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-medium">{first(r.title, r.kind, r.type, "AI draft")}</p>
                      <StatusPill status={first(r.status, "pending")} />
                    </div>
                    <p className="text-xs text-ink/60">
                      {first(r.studentName, r.courseTitle)}{" "}
                      {first(r.createdAt) ? `· drafted ${stamp(first(r.createdAt))}` : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-ink/80">
                      {clip(first(r.summary, r.body, r.text, r.draftText), 280)}
                    </p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <div className="min-w-[14rem] flex-1">
                        <Field
                          label="Note"
                          value={note[id] ?? ""}
                          onChange={(v) => setNote({ ...note, [id]: v })}
                          max={300}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-primary disabled:opacity-50"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${L}/${base}/${id}`,
                            "PUT",
                            { decision: "approved", note: note[id]?.trim() || undefined },
                            "Approved.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="btn-secondary disabled:opacity-50"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${L}/${base}/${id}`,
                            "PUT",
                            { decision: "rejected", note: note[id]?.trim() || undefined },
                            "Rejected.",
                          )
                        }
                      >
                        Reject
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </Card>
  );
}

function ApproveTab() {
  return (
    <div className="space-y-4">
      <Banner
        tone="neutral"
        title="Nothing AI writes reaches learners until a person approves it."
      />
      <Cols>
        <ApprovalList
          base="plan-approvals"
          title="Study plans and learner-facing drafts"
          hint="AI-drafted plans, summaries and feedback for individual learners."
        />
        <ApprovalList
          base="assessment-approvals"
          title="Assessment drafts"
          hint="Questions, rubrics and blueprints that AI helped to draft."
        />
      </Cols>
    </div>
  );
}

/* ---------- checks ---------- */
function CheckBlock({
  courseId,
  title,
  run,
  load,
  decide,
  render,
}: {
  courseId: string;
  title: string;
  run?: { path: string; body?: unknown; ok: string };
  load: string;
  decide?: (
    r: Rec,
  ) => { path: string; yes: unknown; no: unknown; yesLabel: string; noLabel: string } | null;
  render: (r: Rec) => string;
}) {
  const q = useGet<Rec>(`${L}/courses/${courseId}/${load}`);
  const go = useAction(() => q.reload());
  const act = useAction(() => q.reload());
  const rows = asArr<Rec>(
    q.data,
    "items",
    "rows",
    "findings",
    "duplicates",
    "suggestions",
    "issues",
  );
  return (
    <Card
      title={title}
      action={
        run ? (
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            disabled={go.busy}
            onClick={() =>
              go.run(`${L}/courses/${courseId}/${run.path}`, "POST", run.body ?? {}, run.ok)
            }
          >
            {go.busy ? "Running…" : "Run now"}
          </button>
        ) : undefined
      }
    >
      <Notice msg={go.msg} err={go.err || act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Hint>No findings.</Hint>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {rows.map((r, i) => {
                const d = decide?.(r);
                return (
                  <li key={str(r.id, String(i))} className="py-2 text-sm">
                    <p>{render(r)}</p>
                    {d && first(r.status, "open") !== "resolved" && (
                      <p className="mt-1 flex gap-3">
                        <button
                          type="button"
                          className="text-navy underline"
                          disabled={act.busy}
                          onClick={() => act.run(d.path, "PUT", d.yes, "Done.")}
                        >
                          {d.yesLabel}
                        </button>
                        {d.noLabel && (
                          <button
                            type="button"
                            className="text-ink/60 underline"
                            disabled={act.busy}
                            onClick={() => act.run(d.path, "PUT", d.no, "Done.")}
                          >
                            {d.noLabel}
                          </button>
                        )}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </Card>
  );
}

function ChecksTab({ courseId }: { courseId: string }) {
  return (
    <div className="space-y-4">
      <Cols>
        <CheckBlock
          courseId={courseId}
          title="Duplicate content and questions"
          run={{ path: "duplicate-scan", body: { includeQuestions: true }, ok: "Scan finished." }}
          load="duplicates"
          decide={(r) => ({
            path: `${L}/duplicates/${str(r.id)}`,
            yes: { decision: "confirmed" },
            no: { decision: "dismissed" },
            yesLabel: "It is a duplicate",
            noLabel: "Not a duplicate",
          })}
          render={(r) =>
            `${clip(first(r.titleA, r.a, r.left), 60)} ↔ ${clip(first(r.titleB, r.b, r.right), 60)} · ${Math.round(num(r.similarity) <= 1 ? num(r.similarity) * 100 : num(r.similarity))}% alike`
          }
        />
        <CheckBlock
          courseId={courseId}
          title="Accessibility findings (run a review from Lesson Quality)"
          load="accessibility-review"
          decide={(r) => ({
            path: `${L}/accessibility-review/${str(r.id)}/resolve`,
            yes: {},
            no: {},
            yesLabel: "Mark as fixed",
            noLabel: "",
          })}
          render={(r) =>
            `${first(r.lessonTitle, r.lesson, "Lesson")}: ${first(r.issue, r.detail, r.message)}`
          }
        />
      </Cols>
      <Cols>
        <CheckBlock
          courseId={courseId}
          title="Tag suggestions"
          run={{ path: "tag-suggestions", body: {}, ok: "Suggestions ready." }}
          load="tag-suggestions"
          decide={(r) => ({
            path: `${L}/tag-suggestions/${str(r.id)}`,
            yes: { decision: "accepted" },
            no: { decision: "rejected" },
            yesLabel: "Use this tag",
            noLabel: "No",
          })}
          render={(r) =>
            `${first(r.title, r.lesson, r.question, "Item")}: ${asArr<string>(r, "tags").join(", ") || first(r.tag)}`
          }
        />
        <CheckBlock
          courseId={courseId}
          title="Does the course cover its outcomes?"
          run={{ path: "coverage-analysis", body: {}, ok: "Analysis finished." }}
          load="coverage-analysis"
          render={(r) =>
            `${first(r.outcome, r.code, r.title, "Outcome")}: ${num(r.lessons, num(r.coverage))} lessons, ${num(r.questions)} questions${num(r.lessons, num(r.coverage)) === 0 ? " — not covered" : ""}`
          }
        />
      </Cols>
      <Fold title="About these checks">
        <p className="text-sm text-ink/80">
          Checks look only at published content in this course. Run them before a new term, after
          importing material, or before an inspection.
        </p>
      </Fold>
    </div>
  );
}

export default function TrainerAiStudio() {
  const userName = useCurrentUserName();
  const courses = useTrainerCourseOptions();
  const [courseId, setCourseId] = usePersisted("a57.studio.course", "");
  const [tab, setTab] = usePersisted("a57.studio.tab", "study");
  const needs = tab !== "approve";
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="AI studio"
        intro="Let AI draft study material and assessment helpers from your course content. You check everything before learners see it."
      />
      <div className="mt-4">
        <PortalSection title="Draft with AI">
          {needs && (
            <div className="mb-3 max-w-sm">
              <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
            </div>
          )}
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="AI studio sections" />
          <TabPanel id={tab}>
            {needs && !courseId ? (
              <EmptyState title="Choose a course" />
            ) : (
              <>
                {tab === "study" && <StudyTab key={courseId} courseId={courseId} />}
                {tab === "glossary" && <GlossaryTab key={courseId} courseId={courseId} />}
                {tab === "assess" && <AssessTab key={courseId} courseId={courseId} />}
                {tab === "approve" && <ApproveTab />}
                {tab === "checks" && <ChecksTab key={courseId} courseId={courseId} />}
              </>
            )}
          </TabPanel>
        </PortalSection>
      </div>
      <RelatedTools area="trainerLessonQuality" />
    </PortalShell>
  );
}
