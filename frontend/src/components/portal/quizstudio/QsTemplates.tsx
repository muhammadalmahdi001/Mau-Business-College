// A61 QUIZ004, QUIZ013 — quiz templates (settings and a random-draw plan saved once, new draft quizzes made from them) and question pools (named sets a draw rule picks from).
// Real routes (under /registry-quiz): GET|POST /templates, PUT|DELETE /templates/:id, POST /templates/:id/instantiate,
// GET|POST /units/:id/pools, PUT /pools/:id/questions, DELETE /pools/:id, GET /assessments/:id/draw-check.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import {
  Banner,
  NumberField,
  Toggle,
  DateTimeField,
  asArr,
  clip,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, Panel, Tally, idOf, stampOf } from "../ui59";
import { Aside, Block, FormCard, RowGrid, Select, TickGroup } from "../ui60";
import { Choose1, iso, intOr, rowsIn, useCourseList, useAssessmentOptions } from "../ui61";
import { useQuestions } from "../qbank/QbShared";

export const QZ = "/registry-quiz";
const GRADING = [
  { id: "HIGHEST", label: "Best attempt counts" },
  { id: "AVERAGE", label: "Average of attempts" },
  { id: "LATEST", label: "Latest attempt counts" },
  { id: "FIRST", label: "First attempt counts" },
];
const NAV = [
  { id: "FREE", label: "Learners may move back and forth" },
  { id: "FORWARD_ONLY", label: "Forward only" },
];
const MARKING = [
  { id: "IMMEDIATE", label: "Marked as soon as it is submitted" },
  { id: "DEFERRED", label: "Marked later by the trainer" },
];
const VISIBLE = [
  { id: "IMMEDIATE", label: "Immediately" },
  { id: "AFTER_CLOSE", label: "After the quiz closes" },
  { id: "ON_RELEASE", label: "When the trainer releases them" },
  { id: "HIDDEN", label: "Not shown to learners" },
];
const LEVELS = [
  { id: "", label: "Any difficulty" },
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

type Draft = {
  name: string;
  description: string;
  instructions: string;
  durationMinutes: string;
  maxAttempts: string;
  passMarkPercent: string;
  totalMarks: string;
  questionsPerPage: string;
  retakeCooldownMins: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showFeedbackAfterSubmit: boolean;
  gradingMethod: string;
  navigationMode: string;
  markingMode: string;
  resultVisibility: string;
  diagnostic: boolean;
  rules: Record<string, string>[];
};
const blankDraft = (): Draft => ({
  name: "",
  description: "",
  instructions: "",
  durationMinutes: "30",
  maxAttempts: "1",
  passMarkPercent: "50",
  totalMarks: "100",
  questionsPerPage: "",
  retakeCooldownMins: "",
  shuffleQuestions: true,
  shuffleOptions: true,
  showFeedbackAfterSubmit: true,
  gradingMethod: "HIGHEST",
  navigationMode: "FREE",
  markingMode: "IMMEDIATE",
  resultVisibility: "IMMEDIATE",
  diagnostic: false,
  rules: [],
});

function draftOf(t: Rec): Draft {
  const s = rec(t.settings);
  const d = blankDraft();
  return {
    ...d,
    name: str(t.name),
    description: str(t.description),
    instructions: str(s.instructions),
    durationMinutes: s.durationMinutes !== undefined ? String(s.durationMinutes) : "",
    maxAttempts: s.maxAttempts !== undefined ? String(s.maxAttempts) : "",
    passMarkPercent: s.passMarkPercent !== undefined ? String(s.passMarkPercent) : "",
    totalMarks: s.totalMarks !== undefined ? String(s.totalMarks) : "",
    questionsPerPage: s.questionsPerPage !== undefined ? String(s.questionsPerPage) : "",
    retakeCooldownMins: s.retakeCooldownMins !== undefined ? String(s.retakeCooldownMins) : "",
    shuffleQuestions: s.shuffleQuestions === true,
    shuffleOptions: s.shuffleOptions === true,
    showFeedbackAfterSubmit: s.showFeedbackAfterSubmit === true,
    gradingMethod: str(s.gradingMethod, "HIGHEST"),
    navigationMode: str(s.navigationMode, "FREE"),
    markingMode: str(s.markingMode, "IMMEDIATE"),
    resultVisibility: str(s.resultVisibility, "IMMEDIATE"),
    diagnostic: t.diagnostic === true,
    rules: asArr<Rec>(t.ruleBlueprint).map((r) => ({
      count: String(r.count ?? ""),
      topic: str(r.topic),
      difficulty: str(r.difficulty),
      poolId: str(r.poolId),
    })),
  };
}

/** The settings and draw rules in the exact shape the server checks. Returns what is wrong in plain words when it cannot be sent. */
function bodyOf(d: Draft, poolIds: string[]): { body?: Rec; problem?: string } {
  if (!d.name.trim()) return { problem: "Give the template a name." };
  const settings: Rec = {
    shuffleQuestions: d.shuffleQuestions,
    shuffleOptions: d.shuffleOptions,
    showFeedbackAfterSubmit: d.showFeedbackAfterSubmit,
    gradingMethod: d.gradingMethod,
    navigationMode: d.navigationMode,
    markingMode: d.markingMode,
    resultVisibility: d.resultVisibility,
  };
  if (d.instructions.trim()) settings.instructions = d.instructions.trim();
  const ints: [keyof Draft, string, number, number, string][] = [
    ["durationMinutes", "durationMinutes", 1, 600, "Time allowed is 1 to 600 minutes."],
    ["maxAttempts", "maxAttempts", 1, 20, "Attempts are 1 to 20."],
    ["passMarkPercent", "passMarkPercent", 0, 100, "Pass mark is 0 to 100 percent."],
    ["totalMarks", "totalMarks", 1, 1000, "Total marks are 1 to 1000."],
    ["questionsPerPage", "questionsPerPage", 1, 100, "Questions per page are 1 to 100."],
    [
      "retakeCooldownMins",
      "retakeCooldownMins",
      0,
      10080,
      "Wait before a retake is 0 to 10080 minutes.",
    ],
  ];
  for (const [f, k, lo, hi, msg] of ints) {
    const raw = String(d[f]);
    if (raw.trim() === "") continue;
    const n = intOr(raw);
    if (n === null || n < lo || n > hi) return { problem: msg };
    settings[k] = n;
  }
  const rules: Rec[] = [];
  for (const [i, r] of d.rules.entries()) {
    const n = intOr(r.count ?? "");
    if (n === null || n < 1 || n > 200)
      return { problem: `Draw rule ${i + 1}: how many questions must be 1 to 200.` };
    if (r.poolId && !poolIds.includes(r.poolId))
      return { problem: `Draw rule ${i + 1}: that pool is not in the list.` };
    rules.push({
      count: n,
      ...(r.topic?.trim() ? { topic: r.topic.trim() } : {}),
      ...(r.difficulty ? { difficulty: r.difficulty } : {}),
      ...(r.poolId ? { poolId: r.poolId } : {}),
    });
  }
  if (rules.length > 20) return { problem: "At most 20 draw rules." };
  return {
    body: {
      name: d.name.trim(),
      description: d.description.trim() || null,
      settings,
      ruleBlueprint: rules,
      diagnostic: d.diagnostic,
    },
  };
}

function TemplateForm({
  initial,
  poolOptions,
  onSave,
  busy,
  err,
  msg,
  submit,
  onCancel,
}: {
  initial: Draft;
  poolOptions: { id: string; label: string }[];
  onSave: (b: Rec) => void;
  busy: boolean;
  err: string;
  msg: string;
  submit: string;
  onCancel?: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const built = bodyOf(
    d,
    poolOptions.map((p) => p.id),
  );
  return (
    <FormCard
      title={submit === "Save changes" ? "Edit template" : "New template"}
      submit={submit}
      busy={busy}
      msg={msg}
      err={err}
      disabled={!built.body}
      onSubmit={() => built.body && onSave(built.body)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Template name"
          value={d.name}
          onChange={(v) => set("name", v)}
          max={80}
          required
        />
        <Field
          label="What it is for"
          value={d.description}
          onChange={(v) => set("description", v)}
          max={500}
        />
      </div>
      <Field
        label="Instructions shown to learners"
        area
        rows={3}
        value={d.instructions}
        onChange={(v) => set("instructions", v)}
        max={5000}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField
          label="Time allowed"
          suffix="minutes"
          value={d.durationMinutes}
          onChange={(v) => set("durationMinutes", v)}
          min={1}
          max={600}
        />
        <NumberField
          label="Attempts allowed"
          value={d.maxAttempts}
          onChange={(v) => set("maxAttempts", v)}
          min={1}
          max={20}
        />
        <NumberField
          label="Pass mark"
          suffix="%"
          value={d.passMarkPercent}
          onChange={(v) => set("passMarkPercent", v)}
          min={0}
          max={100}
        />
        <NumberField
          label="Total marks"
          value={d.totalMarks}
          onChange={(v) => set("totalMarks", v)}
          min={1}
          max={1000}
        />
        <NumberField
          label="Questions per page"
          value={d.questionsPerPage}
          onChange={(v) => set("questionsPerPage", v)}
          min={1}
          max={100}
          hint="Leave empty for one page."
        />
        <NumberField
          label="Wait before a retake"
          suffix="minutes"
          value={d.retakeCooldownMins}
          onChange={(v) => set("retakeCooldownMins", v)}
          min={0}
          max={10080}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="When there are several attempts"
          value={d.gradingMethod}
          onChange={(v) => set("gradingMethod", v)}
          options={GRADING}
        />
        <Select
          label="Moving between questions"
          value={d.navigationMode}
          onChange={(v) => set("navigationMode", v)}
          options={NAV}
        />
        <Select
          label="Marking"
          value={d.markingMode}
          onChange={(v) => set("markingMode", v)}
          options={MARKING}
        />
        <Select
          label="Learners see results"
          value={d.resultVisibility}
          onChange={(v) => set("resultVisibility", v)}
          options={VISIBLE}
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Toggle
          label="Shuffle question order"
          on={d.shuffleQuestions}
          onChange={(v) => set("shuffleQuestions", v)}
        />
        <Toggle
          label="Shuffle answer options"
          on={d.shuffleOptions}
          onChange={(v) => set("shuffleOptions", v)}
        />
        <Toggle
          label="Show feedback after submitting"
          on={d.showFeedbackAfterSubmit}
          onChange={(v) => set("showFeedbackAfterSubmit", v)}
        />
        <Toggle
          label="Use as a diagnostic quiz"
          on={d.diagnostic}
          onChange={(v) => set("diagnostic", v)}
          hint="Results show which outcomes each learner is weak in."
        />
      </div>
      <RowGrid
        label="Random draw plan"
        hint="Each row draws that many questions at random from a pool, a topic or a difficulty. Leave the plan empty to pick questions by hand."
        rows={d.rules}
        onChange={(r) => set("rules", r)}
        blank={{ count: "5", topic: "", difficulty: "", poolId: "" }}
        max={20}
        addLabel="Add a draw rule"
        columns={[
          { key: "count", head: "How many", type: "number", width: "6rem" },
          {
            key: "poolId",
            head: "From pool",
            type: "select",
            options: [{ id: "", label: "Whole bank" }, ...poolOptions],
          },
          { key: "topic", head: "Topic (optional)", placeholder: "e.g. Safety" },
          { key: "difficulty", head: "Difficulty", type: "select", options: LEVELS },
        ]}
      />
      {built.problem && <p className="text-xs text-red-700">{built.problem}</p>}
      {onCancel && (
        <button type="button" className="text-sm underline" onClick={onCancel}>
          Cancel
        </button>
      )}
    </FormCard>
  );
}

function Instantiate({ t, onDone }: { t: Rec; onDone: () => void }) {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("FORMATIVE_QUIZ");
  const [at, setAt] = useState("");
  const act = useAction(onDone);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      <Field label="Quiz title" value={title} onChange={setTitle} max={160} />
      <Select
        label="Kind"
        value={type}
        onChange={setType}
        options={[
          { id: "FORMATIVE_QUIZ", label: "Practice quiz (formative)" },
          { id: "CAT", label: "Continuous assessment test" },
        ]}
      />
      <DateTimeField label="Opens (optional)" value={at} onChange={setAt} />
      <Go
        busy={act.busy}
        disabled={!courseId || title.trim().length < 3}
        onClick={() =>
          act.run(
            `${QZ}/templates/${idOf(t)}/instantiate`,
            "POST",
            { courseId, title: title.trim(), type, scheduledAt: iso(at) },
            "A draft quiz was created. Add its questions in the Quiz Builder.",
          )
        }
      >
        Create a draft quiz
      </Go>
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
    </div>
  );
}

export function Templates({ unitId }: { unitId: string }) {
  const list = useGet<unknown>(`${QZ}/templates`);
  const pools = useGet<unknown>(unitId ? `${QZ}/units/${unitId}/pools` : null, [unitId]);
  const [editing, setEditing] = useState("");
  const [making, setMaking] = useState("");
  const create = useAction(list.reload);
  const save = useAction(() => {
    list.reload();
    setEditing("");
  });
  const drop = useAction(list.reload);
  const rows = useMemo(() => rowsIn(list.data, "templates", "items"), [list.data]);
  const poolOptions = rowsIn(pools.data, "pools").map((p) => ({
    id: idOf(p),
    label: `${str(p.name)} (${num(p.size)} questions)`,
  }));
  return (
    <div className="space-y-4">
      <Aside>
        A template remembers a quiz's settings and how its questions are drawn. Make a draft quiz
        from it in any of your courses, then add questions in the Quiz Builder.{" "}
        {unitId
          ? "Draw rules can use the question pools of the unit you chose above."
          : "Choose a unit above to use its question pools in draw rules."}
      </Aside>
      <Panel title="My templates">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No templates yet. Make one below."
              title={(r) => str(r.name)}
              status={(r) => (r.diagnostic === true ? "diagnostic" : "")}
              meta={(r) => {
                const s = rec(r.settings);
                return [
                  { k: "Time", v: s.durationMinutes ? `${s.durationMinutes} min` : "" },
                  { k: "Attempts", v: s.maxAttempts ? String(s.maxAttempts) : "" },
                  {
                    k: "Pass mark",
                    v: s.passMarkPercent !== undefined ? `${s.passMarkPercent}%` : "",
                  },
                  { k: "Draw rules", v: String(asArr(r.ruleBlueprint).length || "") },
                  { k: "Saved", v: stampOf(r.createdAt) },
                  { k: "About", v: clip(str(r.description), 120) },
                ];
              }}
              body={(r) =>
                editing === idOf(r) ? (
                  <TemplateForm
                    initial={draftOf(r)}
                    poolOptions={poolOptions}
                    busy={save.busy}
                    err={save.err}
                    msg={save.msg}
                    submit="Save changes"
                    onCancel={() => setEditing("")}
                    onSave={(b) =>
                      save.run(`${QZ}/templates/${idOf(r)}`, "PUT", b, "Template saved.")
                    }
                  />
                ) : making === idOf(r) ? (
                  <Instantiate t={r} onDone={() => setMaking("")} />
                ) : null
              }
              actions={(r) => (
                <>
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => {
                      setMaking(making === idOf(r) ? "" : idOf(r));
                      setEditing("");
                    }}
                  >
                    Make a quiz from it
                  </button>
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => {
                      setEditing(editing === idOf(r) ? "" : idOf(r));
                      setMaking("");
                    }}
                  >
                    Edit
                  </button>
                  <TwoStep
                    danger
                    label="Archive"
                    sure="Yes, archive"
                    onYes={() =>
                      drop.run(
                        `${QZ}/templates/${idOf(r)}`,
                        "DELETE",
                        undefined,
                        "Template archived.",
                      )
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
        {drop.err && (
          <p role="alert" className="text-sm text-red-700">
            {drop.err}
          </p>
        )}
        {drop.msg && (
          <p role="status" className="text-sm text-green-800">
            {drop.msg}
          </p>
        )}
      </Panel>
      <TemplateForm
        initial={blankDraft()}
        poolOptions={poolOptions}
        busy={create.busy}
        err={create.err}
        msg={create.msg}
        submit="Save template"
        onSave={(b) => create.run(`${QZ}/templates`, "POST", b, "Template saved.")}
      />
    </div>
  );
}

/* ---------- pools ---------- */
function PoolEditor({ unitId, pool, onDone }: { unitId: string; pool: Rec; onDone: () => void }) {
  const bank = useQuestions(unitId, "approved");
  const [ids, setIds] = useState<string[] | null>(null);
  const [find, setFind] = useState("");
  const act = useAction(onDone);
  const current = ids ?? asArr<string>(pool.questionIds);
  const shown = bank.questions.filter(
    (q) =>
      !find.trim() ||
      q.prompt.toLowerCase().includes(find.trim().toLowerCase()) ||
      q.topic.toLowerCase().includes(find.trim().toLowerCase()),
  );
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <Field label="Find questions" value={find} onChange={setFind} />
      <div className="max-h-60 overflow-y-auto border border-line">
        <TickGroup
          legend={`Approved questions (${current.length} in this pool)`}
          columns={1}
          value={current}
          onChange={setIds}
          options={shown.slice(0, 200).map((q) => ({
            id: q.id,
            label: clip(q.prompt, 110),
            note: [q.topic, q.difficulty].filter(Boolean).join(" · "),
          }))}
        />
      </div>
      <Go
        busy={act.busy}
        disabled={ids === null}
        onClick={() =>
          act.run(
            `${QZ}/pools/${idOf(pool)}/questions`,
            "PUT",
            { questionIds: current },
            "Pool updated.",
          )
        }
      >
        Save the pool's questions
      </Go>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </div>
  );
}

export function Pools({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId, "approved");
  const list = useGet<unknown>(`${QZ}/units/${unitId}/pools`, [unitId]);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState("");
  const create = useAction(() => {
    list.reload();
    setName("");
    setPicked([]);
  });
  const drop = useAction(list.reload);
  const rows = rowsIn(list.data, "pools", "items");
  const assess = useAssessmentOptions();
  const [assessmentId, setAssessmentId] = useState("");
  const check = useGet<unknown>(
    assessmentId ? `${QZ}/assessments/${assessmentId}/draw-check` : null,
    [assessmentId],
  );
  const short = rowsIn(rec(check.data).shortfalls ? rec(check.data) : null, "shortfalls");
  return (
    <div className="space-y-4">
      <Aside>
        A pool is a named set of approved questions. A draw rule in a quiz or template can take,
        say, five questions at random from the “Safety basics” pool, so every learner gets a
        different but fair paper.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Pools in this unit">
          <Loaded q={list}>
            {() => (
              <ItemList
                rows={rows}
                empty="No pools yet."
                title={(r) => str(r.name)}
                meta={(r) => [
                  { k: "Questions", v: String(num(r.size)) },
                  { k: "Made", v: stampOf(r.createdAt) },
                ]}
                body={(r) =>
                  open === idOf(r) ? (
                    <PoolEditor
                      unitId={unitId}
                      pool={r}
                      onDone={() => {
                        list.reload();
                        setOpen("");
                      }}
                    />
                  ) : null
                }
                actions={(r) => (
                  <>
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                    >
                      Change its questions
                    </button>
                    <TwoStep
                      danger
                      label="Archive"
                      sure="Yes, archive"
                      onYes={() =>
                        drop.run(`${QZ}/pools/${idOf(r)}`, "DELETE", undefined, "Pool archived.")
                      }
                    />
                  </>
                )}
              />
            )}
          </Loaded>
          {drop.err && (
            <p role="alert" className="text-sm text-red-700">
              {drop.err}
            </p>
          )}
        </Panel>
        <FormCard
          title="Make a pool"
          submit="Make the pool"
          busy={create.busy}
          msg={create.msg}
          err={create.err}
          disabled={name.trim().length < 2 || !picked.length}
          onSubmit={() =>
            create.run(
              `${QZ}/units/${unitId}/pools`,
              "POST",
              { name: name.trim(), questionIds: picked },
              "Pool made.",
            )
          }
        >
          <Field label="Pool name" value={name} onChange={setName} max={80} />
          <div className="max-h-64 overflow-y-auto border border-line">
            <TickGroup
              legend={`Approved questions (${picked.length} ticked)`}
              columns={1}
              value={picked}
              onChange={setPicked}
              options={bank.questions.slice(0, 200).map((q) => ({
                id: q.id,
                label: clip(q.prompt, 110),
                note: [q.topic, q.difficulty].filter(Boolean).join(" · "),
              }))}
            />
          </div>
        </FormCard>
      </div>
      <Panel
        title="Will a quiz's draw rules find enough questions?"
        note="Checks every random-draw rule on a quiz against the pools and the bank."
      >
        <Choose1
          label="Quiz"
          value={assessmentId}
          onChange={setAssessmentId}
          options={assess.options}
          none="Choose a quiz…"
        />
        {assessmentId && (
          <Loaded q={check}>
            {(d) => {
              const o = rec(d);
              return short.length ? (
                <Banner tone="warn" title="Some rules cannot be met">
                  {short.map((s, i) => (
                    <p key={i}>
                      Rule {num(s.rule ?? i + 1)}: needs {num(s.need ?? s.count)}, found{" "}
                      {num(s.have ?? s.available)}.
                    </p>
                  ))}
                </Banner>
              ) : (
                <>
                  <Tally items={[{ k: "Draw rules", v: num(o.rules) }]} />
                  <Banner tone="ok">
                    {num(o.rules)
                      ? "Every rule has enough questions to draw from."
                      : "This quiz has no draw rules."}
                  </Banner>
                </>
              );
            }}
          </Loaded>
        )}
      </Panel>
    </div>
  );
}

export default function QsTemplates({ unitId }: { unitId: string }) {
  return (
    <div className="space-y-6">
      <Block title="Templates" hint="Reusable settings and draw plans.">
        <Templates unitId={unitId} />
      </Block>
      <Block title="Question pools" hint="Named sets of approved questions for random draws.">
        <Pools unitId={unitId} />
      </Block>
    </div>
  );
}
