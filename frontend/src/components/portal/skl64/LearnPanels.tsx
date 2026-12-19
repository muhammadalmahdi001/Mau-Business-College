// A64 SKL — building skills: practice tools with instant checks, short skill lessons, mastery by skill, code runners, and reports.
// Real routes (under /registry-skl42): POST /helpers/spreadsheet, /helpers/reference, /helpers/document, /helpers/journal, /helpers/break-even, /helpers/dataset, /helpers/code-screen,
// GET /lessons/:id, GET /lessons/:id/progress, GET /lesson/:id, POST /lesson/:id/complete, GET /mastery/mine, GET /mastery/student/:id, GET /mastery/cohort/:id,
// GET|POST /runners, POST /runners/:id/enabled, GET /report.
import { useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { AutoTable, Choose1, FactList, useCourseList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { S } from "./sklRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

type Tool =
  | "spreadsheet"
  | "reference"
  | "document"
  | "journal"
  | "break-even"
  | "dataset"
  | "code";

export function ToolsPanel() {
  const [tool, setTool] = useState<Tool>("spreadsheet");
  return (
    <div className="space-y-4">
      <Banner>
        Practice with instant checks, before you hand anything in. Nothing here is marked or saved.
      </Banner>
      <Select
        label="Choose a tool"
        value={tool}
        onChange={(v) => setTool(v as Tool)}
        options={[
          { id: "spreadsheet", label: "Spreadsheet: try formulas" },
          { id: "reference", label: "Referencing: format a source" },
          { id: "document", label: "Document: check structure" },
          { id: "journal", label: "Accounting: check journal entries" },
          { id: "break-even", label: "Business: break-even point" },
          { id: "dataset", label: "Data: describe a set of numbers" },
          { id: "code", label: "Code: quick safety check" },
        ]}
      />
      {tool === "spreadsheet" && <SheetTool />}
      {tool === "reference" && <ReferenceTool />}
      {tool === "document" && <DocumentTool />}
      {tool === "journal" && <JournalTool />}
      {tool === "break-even" && <BreakEvenTool />}
      {tool === "dataset" && <DatasetTool />}
      {tool === "code" && <CodeTool />}
    </div>
  );
}

const COLS = ["A", "B", "C", "D"];
const ROWS = [1, 2, 3, 4, 5, 6];

function SheetTool() {
  const [cells, setCells] = useState<Record<string, string>>({});
  const res = useResult<Rec>();
  const out = rec(rec(res.data).values ?? res.data);
  const body: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(cells))
    if (v.trim())
      body[k] = v.trim().startsWith("=") || Number.isNaN(Number(v)) ? v.trim() : Number(v);
  return (
    <Panel
      title="Spreadsheet"
      note="Type numbers or formulas like =SUM(A1:A3) or =B1*C1, then check."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-8" />
              {COLS.map((c) => (
                <th key={c} scope="col" className="border border-line bg-sand p-1">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r}>
                <th scope="row" className="border border-line bg-sand p-1">
                  {r}
                </th>
                {COLS.map((c) => {
                  const k = `${c}${r}`;
                  return (
                    <td key={k} className="border border-line p-0">
                      <input
                        aria-label={`Cell ${k}`}
                        value={cells[k] ?? ""}
                        onChange={(e) => setCells({ ...cells, [k]: e.target.value })}
                        className="min-h-[44px] w-full px-1"
                      />
                      {res.data && out[k] !== undefined && cells[k]?.startsWith("=") && (
                        <span className="block bg-green-50 px-1 text-xs">= {String(out[k])}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Go
        busy={res.busy}
        disabled={Object.keys(body).length === 0}
        onClick={() => void res.run(S.postHelpersSpreadsheet, "POST", { cells: body })}
      >
        Work out the formulas
      </Go>
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data && !Object.keys(out).length && <ResultView data={res.data} caption="Result" />}
    </Panel>
  );
}

function ReferenceTool() {
  const [style, setStyle] = useState("apa");
  const [kind, setKind] = useState("book");
  const [f, setF] = useState<Record<string, string>>({});
  const res = useResult<Rec>();
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const authors = (f.authors ?? "")
    .split(";")
    .map((a) => a.trim())
    .filter(Boolean);
  const y = Number(f.year);
  const problem =
    authors.length === 0
      ? "Add an author (Surname, Initials)."
      : !Number.isInteger(y) || y < 1400 || y > new Date().getFullYear() + 1
        ? "Type the year as four digits."
        : !(f.title ?? "").trim()
          ? "Add the title."
          : "";
  return (
    <FormCard
      title="Format a reference"
      submit="Show me"
      busy={res.busy}
      err={res.err}
      disabled={!!problem}
      onSubmit={() =>
        res.run(S.postHelpersReference, "POST", {
          style,
          source: {
            kind,
            authors,
            year: y,
            title: f.title.trim(),
            ...(f.publisher ? { publisher: f.publisher } : {}),
            ...(f.journal ? { journal: f.journal } : {}),
            ...(f.url ? { url: f.url } : {}),
          },
        })
      }
    >
      {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
      <Select
        label="Style"
        value={style}
        onChange={setStyle}
        options={[
          { id: "apa", label: "APA" },
          { id: "harvard", label: "Harvard" },
          { id: "ieee", label: "IEEE" },
        ]}
      />
      <Select
        label="Kind of source"
        value={kind}
        onChange={setKind}
        options={[
          { id: "book", label: "Book" },
          { id: "journal", label: "Journal article" },
          { id: "web", label: "Web page" },
        ]}
      />
      <Field
        label="Authors"
        value={f.authors ?? ""}
        onChange={(v) => set("authors", v)}
        hint="Surname, Initials; separate several with a semicolon."
      />
      <Field
        label="Year"
        value={f.year ?? ""}
        onChange={(v) => set("year", v.replace(/[^0-9]/g, ""))}
      />
      <Field label="Title" value={f.title ?? ""} onChange={(v) => set("title", v)} />
      {kind === "book" && (
        <Field label="Publisher" value={f.publisher ?? ""} onChange={(v) => set("publisher", v)} />
      )}
      {kind === "journal" && (
        <Field label="Journal" value={f.journal ?? ""} onChange={(v) => set("journal", v)} />
      )}
      {kind === "web" && (
        <Field label="Web address" value={f.url ?? ""} onChange={(v) => set("url", v)} />
      )}
      {res.data && (
        <State tone="ok">
          {str(rec(res.data).reference ?? rec(res.data).text) || JSON.stringify(res.data)}
        </State>
      )}
    </FormCard>
  );
}

function DocumentTool() {
  const [text, setText] = useState("");
  const res = useResult<Rec>();
  return (
    <Panel
      title="Check a document"
      note="Paste your writing. It counts words, headings and lists and points out structure problems. The text is not saved."
    >
      <Field label="Your text" value={text} onChange={setText} area rows={8} max={100000} />
      <Go
        busy={res.busy}
        disabled={text.trim().length < 10}
        onClick={() => void res.run(S.postHelpersDocument, "POST", { text })}
      >
        Check it
      </Go>
      {text.trim().length < 10 && <p className="text-xs text-ink/60">Paste at least a sentence.</p>}
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data && <FactList data={res.data} />}
    </Panel>
  );
}

type Line = Record<string, string>;
type Entry = { date: string; narration: string; lines: Line[] };

function JournalTool() {
  const [entries, setEntries] = useState<Entry[]>([
    {
      date: "",
      narration: "",
      lines: [
        { account: "", debit: "", credit: "" },
        { account: "", debit: "", credit: "" },
      ],
    },
  ]);
  const res = useResult<Rec>();
  const upd = (i: number, e: Entry) => setEntries(entries.map((x, j) => (j === i ? e : x)));
  const tot = (e: Entry, k: "debit" | "credit") =>
    e.lines.reduce((s, l) => s + (Number(l[k]) || 0), 0);
  const body = entries.map((e) => ({
    ...(e.date ? { date: e.date } : {}),
    ...(e.narration ? { narration: e.narration } : {}),
    lines: e.lines
      .filter((l) => l.account.trim())
      .map((l) => ({
        account: l.account.trim(),
        ...(l.debit ? { debit: Number(l.debit) } : {}),
        ...(l.credit ? { credit: Number(l.credit) } : {}),
      })),
  }));
  const bad = body.some((e) => e.lines.length < 2);
  return (
    <div className="space-y-3">
      <Banner>
        Enter each journal entry. Total debits must equal total credits. The check tells you which
        entries do not balance.
      </Banner>
      {entries.map((e, i) => (
        <Panel key={i} title={`Entry ${i + 1}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Date (optional)"
              value={e.date}
              onChange={(v) => upd(i, { ...e, date: v })}
              max={20}
            />
            <Field
              label="Narration (optional)"
              value={e.narration}
              onChange={(v) => upd(i, { ...e, narration: v })}
              max={200}
            />
          </div>
          <RowGrid
            label="Lines"
            columns={[
              { key: "account", head: "Account", width: "w-1/2" },
              { key: "debit", head: "Debit", type: "number" },
              { key: "credit", head: "Credit", type: "number" },
            ]}
            rows={e.lines}
            onChange={(lines) => upd(i, { ...e, lines })}
            blank={{ account: "", debit: "", credit: "" }}
            max={20}
            addLabel="Add a line"
          />
          <p
            className={`text-xs ${tot(e, "debit") === tot(e, "credit") ? "text-green-800" : "text-amber-800"}`}
          >
            Debits {tot(e, "debit")} · Credits {tot(e, "credit")}
            {tot(e, "debit") === tot(e, "credit") ? " — balanced" : " — not balanced yet"}
          </p>
        </Panel>
      ))}
      <div className="flex flex-wrap gap-2">
        <Go
          quiet
          disabled={entries.length >= 100}
          onClick={() =>
            setEntries([
              ...entries,
              {
                date: "",
                narration: "",
                lines: [
                  { account: "", debit: "", credit: "" },
                  { account: "", debit: "", credit: "" },
                ],
              },
            ])
          }
        >
          Add an entry
        </Go>
        <Go
          busy={res.busy}
          disabled={bad}
          onClick={() => void res.run(S.postHelpersJournal, "POST", { entries: body })}
        >
          Check my entries
        </Go>
      </div>
      {bad && (
        <p className="text-xs text-ink/60">
          Every entry needs at least two lines with account names.
        </p>
      )}
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data && <ResultView data={res.data} caption="Result" />}
    </div>
  );
}

function BreakEvenTool() {
  const [fixed, setFixed] = useState("");
  const [price, setPrice] = useState("");
  const [variable, setVariable] = useState("");
  const res = useResult<Rec>();
  const f = Number(fixed),
    p = Number(price),
    v = Number(variable);
  const problem = [fixed, price, variable].some(
    (x) => x === "" || !Number.isFinite(Number(x)) || Number(x) < 0,
  )
    ? "Fill in all three amounts (zero or more)."
    : p <= v
      ? "The selling price must be higher than the cost to make one, or you never break even."
      : "";
  const r = rec(res.data);
  return (
    <FormCard
      title="Break-even point"
      submit="Work it out"
      busy={res.busy}
      err={res.err}
      disabled={!!problem}
      onSubmit={() =>
        res.run(S.postHelpersBreakEven, "POST", { fixedCosts: f, price: p, variableCost: v })
      }
    >
      {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
      <NumBox label="Fixed costs (rent, salaries…)" value={fixed} onChange={setFixed} min={0} />
      <NumBox
        label="Selling price of one item"
        value={price}
        onChange={setPrice}
        min={0}
        step={0.01}
      />
      <NumBox
        label="Cost to make one item"
        value={variable}
        onChange={setVariable}
        min={0}
        step={0.01}
      />
      {res.data && (
        <Stats>
          {Object.entries(r)
            .filter(([, x]) => typeof x === "number")
            .slice(0, 4)
            .map(([k, x]) => (
              <Stat
                key={k}
                label={k.replace(/([A-Z])/g, " $1").toLowerCase()}
                value={String(Math.round((x as number) * 100) / 100)}
              />
            ))}
        </Stats>
      )}
    </FormCard>
  );
}

function DatasetTool() {
  const [text, setText] = useState("");
  const res = useResult<Rec>();
  const nums = text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  const bad = nums.some((x) => !Number.isFinite(x));
  const problem =
    nums.length < 2
      ? "Type at least two numbers."
      : nums.length > 5000
        ? "At most 5000 numbers."
        : bad
          ? "Some entries are not numbers."
          : "";
  return (
    <FormCard
      title="Describe a data set"
      submit="Describe it"
      busy={res.busy}
      err={res.err}
      disabled={!!problem}
      onSubmit={() => res.run(S.postHelpersDataset, "POST", { dataset: nums })}
    >
      {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
      <Field
        label="Numbers"
        value={text}
        onChange={setText}
        area
        rows={4}
        hint="Separate with spaces, commas or new lines."
      />
      {res.data && <FactList data={res.data} />}
    </FormCard>
  );
}

function CodeTool() {
  const acts = useGet<unknown>(`${S.getActivities}?kind=programming`);
  const [aid, setAid] = useState("");
  const [code, setCode] = useState("");
  const res = useResult<Rec>();
  const r = rec(res.data);
  const issues = asArr<unknown>(r.problems ?? r.issues).map(String);
  return (
    <Panel
      title="Quick safety check"
      note="Checks your code for things that are not allowed before you run it. It does not run the code."
    >
      <Choose1
        label="Which programming activity?"
        value={aid}
        onChange={setAid}
        options={rowsOf(acts.data, "items", "activities").map((a) => ({
          id: str(a.id),
          label: str(a.title),
        }))}
        none="Choose…"
        wide
      />
      <Field label="Your code" value={code} onChange={setCode} area rows={8} max={200000} />
      <Go
        busy={res.busy}
        disabled={!aid || !code.trim()}
        onClick={() => void res.run(S.postHelpersCodeScreen, "POST", { activityId: aid, code })}
      >
        Check my code
      </Go>
      {(!aid || !code.trim()) && (
        <p className="text-xs text-ink/60">Choose the activity and paste your code.</p>
      )}
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data &&
        (issues.length ? (
          <State tone="warn">
            <ul className="list-disc pl-5">
              {issues.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </State>
        ) : (
          <State tone="ok">Nothing disallowed was found.</State>
        ))}
    </Panel>
  );
}

const TRACKS = [
  { id: "digital-literacy", label: "Digital literacy" },
  { id: "research", label: "Research skills" },
  { id: "information-evaluation", label: "Judging information" },
];

export function SkillLessonsPanel() {
  const [track, setTrack] = useState("digital-literacy");
  const [open, setOpen] = useState("");
  const cat = useGet<unknown>(S.getLessons(track), [track]);
  const prog = useGet<unknown>(S.getLessonsProgress(track), [track]);
  const rows = rowsOf(cat.data, "lessons", "items");
  const p = rec(prog.data);
  return (
    <div className="space-y-4">
      <Banner>
        Short lessons on skills every learner needs, each ending with a few questions. Finish a
        lesson to tick it off.
      </Banner>
      <Segmented
        name="skill-track"
        value={track}
        onChange={(v) => {
          setTrack(v);
          setOpen("");
        }}
        options={TRACKS}
      />
      <Loaded q={prog}>
        {() => (
          <Meter
            value={num(p.percent ?? p.completed)}
            max={p.percent !== undefined ? 100 : Math.max(1, num(p.total, rows.length))}
            label={
              p.percent !== undefined
                ? `${Math.round(num(p.percent))}% of this track done`
                : `${num(p.completed)} of ${num(p.total, rows.length)} lessons done`
            }
          />
        )}
      </Loaded>
      <Loaded q={cat}>
        {() =>
          rows.length === 0 ? (
            <Empty>No lessons in this track.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((l) => (
                <li key={str(l.id)}>
                  <button
                    type="button"
                    aria-expanded={open === str(l.id)}
                    onClick={() => setOpen(open === str(l.id) ? "" : str(l.id))}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded border border-line bg-white px-3 text-left text-sm"
                  >
                    <span>{str(l.title)}</span>
                    {bool(l.done ?? l.completed) ? (
                      <StatusPill status="completed" />
                    ) : (
                      <span className="text-xs text-ink/60">
                        {num(l.minutes) ? `${num(l.minutes)} min` : ""}
                      </span>
                    )}
                  </button>
                  {open === str(l.id) && (
                    <div className="mt-2">
                      <LessonView
                        id={str(l.id)}
                        onDone={() => {
                          prog.reload();
                          cat.reload();
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function LessonView({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useGet<unknown>(S.getLesson(id), [id]);
  const [answers, setAnswers] = useState<number[]>([]);
  const res = useResult<Rec>();
  const l = rec(q.data);
  const quiz = asArr<Rec>(l.quiz ?? l.questions);
  const r = rec(res.data);
  return (
    <Panel title={str(l.title)}>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <p className="whitespace-pre-wrap text-sm">{str(l.body ?? l.content)}</p>
            {quiz.map((qq, i) => (
              <fieldset key={i} className="rounded border border-line bg-white p-3">
                <legend className="px-1 text-sm font-medium">
                  {i + 1}. {str(qq.prompt ?? qq.question)}
                </legend>
                {asArr<unknown>(qq.options).map((o, k) => (
                  <label key={k} className="flex min-h-[44px] items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name={`ls-${id}-${i}`}
                      checked={answers[i] === k}
                      onChange={() => {
                        const a = [...answers];
                        a[i] = k;
                        setAnswers(a);
                      }}
                    />
                    {typeof o === "string" ? o : str(rec(o).text)}
                  </label>
                ))}
              </fieldset>
            ))}
            <Go
              busy={res.busy}
              disabled={quiz.length > 0 && quiz.some((_, i) => answers[i] === undefined)}
              onClick={async () => {
                const x = await res.run(S.postLessonComplete(id), "POST", {
                  answers: quiz.map((_, i) => answers[i] ?? 0),
                });
                if (x) onDone();
              }}
            >
              {quiz.length ? "Check my answers" : "Mark as done"}
            </Go>
            {res.err && <State tone="danger">{res.err}</State>}
            {res.data && (
              <State tone={bool(r.passed ?? r.completed) ? "ok" : "warn"}>
                {bool(r.passed ?? r.completed)
                  ? "Well done. Lesson complete."
                  : "Not quite. Read the lesson again and try once more."}
                {r.score !== undefined && ` Score ${num(r.score)}.`}
              </State>
            )}
          </div>
        )}
      </Loaded>
    </Panel>
  );
}

type View = "mine" | "student" | "cohort";

export function MasteryPanel({ staff }: { staff: boolean }) {
  const [view, setView] = useState<View>(staff ? "cohort" : "mine");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const path =
    view === "mine"
      ? S.getMasteryMine
      : view === "student"
        ? student
          ? S.getMasteryStudent(student.id)
          : null
        : courseId
          ? S.getMasteryCohort(courseId)
          : null;
  const q = useGet<unknown>(path, [view, student?.id, courseId]);
  const rows = rowsOf(q.data, "skills", "items", "students", "rows");
  return (
    <div className="space-y-4">
      <Banner>
        Mastery shows how strong each skill is, from many practice attempts, not from one lucky try.
        A skill moves up as the evidence builds.
      </Banner>
      {staff && (
        <Segmented<View>
          name="mastery-view"
          value={view}
          onChange={setView}
          options={[
            { id: "cohort", label: "A whole course" },
            { id: "student", label: "One learner" },
          ]}
        />
      )}
      {view === "student" && <StudentFinder value={student} onChange={setStudent} />}
      {view === "cohort" && (
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Choose a course…"
          wide
        />
      )}
      {path && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No practice evidence yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r, i) => (
                  <li key={i} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(r.skill ?? r.name ?? r.studentName).replace(/_/g, " ")}
                      </span>
                      <span className="text-xs text-ink/60">{str(r.level ?? r.band)}</span>
                    </div>
                    {(r.mastery !== undefined || r.percent !== undefined) && (
                      <Meter
                        value={num(r.mastery ?? r.percent)}
                        max={100}
                        label={`${Math.round(num(r.mastery ?? r.percent))}%`}
                      />
                    )}
                    {r.attempts !== undefined && (
                      <p className="text-xs text-ink/60">{num(r.attempts)} attempts</p>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function RunnersPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(S.getRunners, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [langs, setLangs] = useState("");
  const [secret, setSecret] = useState("");
  const rows = rowsOf(list.data, "items", "runners");
  const langList = langs
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const problem =
    name.trim().length < 2
      ? "Give the runner a name."
      : !/^https:\/\/[^\s/]+\.[^\s/]+/.test(endpoint)
        ? "The address must start with https://."
        : langList.length > 10
          ? "At most 10 languages."
          : langList.some((l) => l.length > 20)
            ? "A language name is at most 20 letters."
            : secret.length > 60
              ? "The secret reference is at most 60 letters."
              : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        A code runner is an outside service that runs learners’ programs safely and sends back the
        results. Only register services you control. The secret reference names a key held on the
        server; never type the key itself here.
      </Banner>
      <FormCard
        title="Register a runner"
        submit="Register"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            S.postRunners,
            "POST",
            {
              name: name.trim(),
              endpoint: endpoint.trim(),
              ...(langList.length ? { languages: langList } : {}),
              ...(secret.trim() ? { secretRef: secret.trim() } : {}),
            },
            "Runner registered.",
          );
          if (ok) {
            setName("");
            setEndpoint("");
            setLangs("");
            setSecret("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Registering is off because: {problem}</p>}
        <Field label="Name" value={name} onChange={setName} max={60} />
        <Field
          label="Web address"
          value={endpoint}
          onChange={setEndpoint}
          placeholder="https://runner.example.org"
        />
        <Field
          label="Languages (optional)"
          value={langs}
          onChange={setLangs}
          placeholder="python, javascript"
        />
        <Field
          label="Name of the secret key on the server (optional)"
          value={secret}
          onChange={setSecret}
          max={60}
        />
      </FormCard>
      <Section title="Runners">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No runner is registered.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(r.name)}</span>
                      <span className="block text-xs text-ink/60">
                        {str(r.endpoint)} ·{" "}
                        {asArr<unknown>(r.languages).join(", ") || "any language"}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={bool(r.enabled) ? "active" : "off"} />
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            S.postRunnersEnabled(str(r.id)),
                            "POST",
                            { enabled: !bool(r.enabled) },
                            bool(r.enabled) ? "Switched off." : "Switched on.",
                          )
                        }
                      >
                        {bool(r.enabled) ? "Switch off" : "Switch on"}
                      </Go>
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function PracticeReportPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(`${S.getReport}${courseId ? `?courseId=${courseId}` : ""}`, [courseId]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const r = rec(q.data);
  const rows = rowsOf(r.rows ?? r.activities ?? q.data, "rows", "activities", "items");
  async function get(format: string) {
    setBusy(format);
    setErr("");
    try {
      await downloadFrom(
        `${S.getReport}?format=${format}${courseId ? `&courseId=${courseId}` : ""}`,
        `practice-report.${format}`,
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="space-y-4">
      <Banner>
        How practice is going: how many learners tried each activity and how they did. Download it
        for a meeting.
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="All my courses"
        wide
      />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Activities", v: rows.length },
                ...Object.entries(rec(r.totals))
                  .slice(0, 3)
                  .map(([k, v]) => ({
                    k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                    v: String(v),
                  })),
              ]}
            />
            <AutoTable
              caption="Practice report"
              rows={rows}
              empty="No practice has been done yet."
              max={5}
            />
          </div>
        )}
      </Loaded>
      <div className="flex flex-wrap gap-2">
        <Go quiet busy={busy === "csv"} onClick={() => void get("csv")}>
          Download as a spreadsheet (CSV)
        </Go>
        <Go quiet busy={busy === "xlsx"} onClick={() => void get("xlsx")}>
          Download as Excel
        </Go>
      </div>
      {err && <State tone="danger">{err}</State>}
      <p className="text-xs text-ink/60">{stamp(new Date().toISOString())}</p>
    </div>
  );
}
