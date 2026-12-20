import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Button,
  Card,
  Check,
  Empty,
  NumberInput,
  Segmented,
  Select,
  Table,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";

const STYLE_OPTS = [
  ["apa7", "APA 7th"],
  ["harvard", "Harvard"],
  ["mla9", "MLA 9th"],
  ["chicago", "Chicago"],
  ["ieee", "IEEE"],
  ["vancouver", "Vancouver"],
].map(([value, label]) => ({ value, label }));

/** Turns "1, 2 3\n4" into numbers. Returns null when anything is not a number. */
export function parseNums(s: string): number[] | null {
  const parts = s.split(/[\s,;]+/).filter(Boolean);
  const out = parts.map(Number);
  return out.length && out.every((n) => Number.isFinite(n)) ? out : null;
}
function parseRows(s: string): number[][] | null {
  const rows = s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => parseNums(l));
  return rows.length && rows.every((r) => r) ? (rows as number[][]) : null;
}

/* ───── Method advisor ───── */
export function MethodAdvisor({ projectId }: { projectId?: string }) {
  const toast = useToast();
  const [part, setPart] = useState("design");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "design", label: "Choose a design" },
          { value: "size", label: "Sample size" },
          { value: "scale", label: "Questionnaire quality" },
          { value: "ethics", label: "Ethics checklist" },
        ]}
      />
      {part === "design" && <Design projectId={projectId} />}
      {part === "size" && <SampleSize />}
      {part === "scale" && <ScaleQuality />}
      {part === "ethics" && <Ethics />}
      {toast && null}
    </div>
  );
}
function Design({ projectId }: { projectId?: string }) {
  const toast = useToast();
  const [f, setF] = useState({
    rq_type: "relationship",
    data_preference: "any",
    access: "moderate",
    population_size: "",
    timeline_weeks: "",
    budget_kes: "",
    sensitive: false,
    generalise: false,
    can_manipulate: false,
    existing_data: false,
    literature_exists: false,
  });
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () => {
      const b: any = { ...f, project_id: projectId };
      for (const k of ["population_size", "timeline_weeks", "budget_kes"]) {
        if (b[k] === "") delete b[k];
        else b[k] = Number(b[k]);
      }
      setRes(await api.post("/res/method/recommend", b));
      if (projectId) toast.ok("Recommendation saved to the project");
    },
    { onError: toast.fail },
  );
  const recs: any[] = res?.recommendations || [];
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="About your study" sub="Answer what you know; leave the rest blank.">
        <div className="col gap">
          <Select
            label="What kind of question are you asking?"
            value={f.rq_type}
            onChange={(v) => setF({ ...f, rq_type: v })}
            options={[
              { value: "descriptive", label: "Describe something (what is happening?)" },
              { value: "comparative", label: "Compare groups" },
              { value: "relationship", label: "Relate two or more things" },
              { value: "causal", label: "Find out what causes what" },
              { value: "exploratory", label: "Explore something new" },
              { value: "evaluative", label: "Evaluate a programme or practice" },
            ]}
          />
          <div className="grid g2">
            <Select
              label="Kind of data"
              value={f.data_preference}
              onChange={(v) => setF({ ...f, data_preference: v })}
              options={[
                { value: "any", label: "No preference" },
                { value: "quantitative", label: "Numbers" },
                { value: "qualitative", label: "Words and observations" },
                { value: "mixed", label: "Both" },
              ]}
            />
            <Select
              label="Access to participants"
              value={f.access}
              onChange={(v) => setF({ ...f, access: v })}
              options={[
                { value: "easy", label: "Easy" },
                { value: "moderate", label: "Moderate" },
                { value: "hard", label: "Hard" },
              ]}
            />
          </div>
          <div className="grid g3">
            <TextInput
              label="Population size"
              inputMode="numeric"
              value={f.population_size}
              onChange={(e) => setF({ ...f, population_size: e.target.value })}
            />
            <TextInput
              label="Weeks available"
              inputMode="numeric"
              value={f.timeline_weeks}
              onChange={(e) => setF({ ...f, timeline_weeks: e.target.value })}
            />
            <TextInput
              label="Budget (KES)"
              inputMode="numeric"
              value={f.budget_kes}
              onChange={(e) => setF({ ...f, budget_kes: e.target.value })}
            />
          </div>
          <div className="col gap-sm">
            <Check checked={f.sensitive} onChange={(v) => setF({ ...f, sensitive: v })}>
              The topic is sensitive
            </Check>
            <Check checked={f.generalise} onChange={(v) => setF({ ...f, generalise: v })}>
              I want to generalise to the whole population
            </Check>
            <Check checked={f.can_manipulate} onChange={(v) => setF({ ...f, can_manipulate: v })}>
              I can assign people to different conditions
            </Check>
            <Check checked={f.existing_data} onChange={(v) => setF({ ...f, existing_data: v })}>
              Suitable data already exists
            </Check>
            <Check checked={f.literature_exists} onChange={(v) => setF({ ...f, literature_exists: v })}>
              There is plenty of earlier research
            </Check>
          </div>
          <div>
            <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
              Recommend a design
            </Button>
          </div>
        </div>
      </Card>
      <div className="col gap">
        {recs.length ? (
          recs.map((r, i) => (
            <Card
              key={i}
              title={`${i + 1}. ${r.label}`}
              sub={r.fit != null ? `Fit ${Math.round(r.fit * (r.fit <= 1 ? 100 : 1))}%` : undefined}
              glow={i === 0}
            >
              <div className="col gap-sm small">
                {r.why && <div>{Array.isArray(r.why) ? r.why.join(" ") : r.why}</div>}
                {r.sampling && (
                  <div>
                    <b>Sampling.</b> {r.sampling}
                  </div>
                )}
                {!!r.instruments?.length && (
                  <div>
                    <b>Instruments.</b> {r.instruments.join(", ")}
                  </div>
                )}
                {r.analysis && (
                  <div>
                    <b>Analysis.</b> {r.analysis}
                  </div>
                )}
                {!!r.cautions?.length && <Alert kind="warn">{r.cautions.join(" ")}</Alert>}
              </div>
            </Card>
          ))
        ) : res ? (
          <ResultView data={res} />
        ) : (
          <Empty title="Nothing yet">Fill in what you know about the study and ask for a recommendation.</Empty>
        )}
      </div>
    </div>
  );
}
function SampleSize() {
  const toast = useToast();
  const [m, setM] = useState("cochran");
  const [f, setF] = useState<Record<string, string>>({
    population: "",
    margin: "0.05",
    confidence: "0.95",
    p: "0.5",
    effect_size: "0.5",
    alpha: "0.05",
    power: "0.8",
    p1: "",
    p2: "",
    r: "0.3",
    predictors: "3",
    nonresponse: "0.1",
  });
  const [res, setRes] = useState<any>(null);
  const fields: Record<string, [string, string][]> = {
    cochran: [
      ["population", "Population size (optional)"],
      ["margin", "Margin of error"],
      ["confidence", "Confidence"],
      ["p", "Expected proportion"],
    ],
    yamane: [
      ["population", "Population size"],
      ["margin", "Margin of error"],
    ],
    krejcie_morgan: [["population", "Population size"]],
    two_means: [
      ["effect_size", "Effect size (Cohen's d)"],
      ["alpha", "Significance level"],
      ["power", "Power"],
    ],
    two_proportions: [
      ["p1", "Proportion in group 1"],
      ["p2", "Proportion in group 2"],
      ["alpha", "Significance level"],
      ["power", "Power"],
    ],
    correlation: [
      ["r", "Correlation you expect"],
      ["alpha", "Significance level"],
      ["power", "Power"],
    ],
    regression: [
      ["effect_size", "Effect size (f²)"],
      ["predictors", "Number of predictors"],
      ["alpha", "Significance level"],
      ["power", "Power"],
    ],
  };
  const run = useAction(
    async () => {
      const b: any = { method: m };
      for (const [k] of fields[m]) if (f[k] !== "") b[k] = Number(f[k]);
      if (f.nonresponse !== "") b.nonresponse = Number(f.nonresponse);
      setRes(await api.post("/res/method/sample-size", b));
    },
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="How many participants do you need?">
        <div className="col gap">
          <Select
            label="Approach"
            value={m}
            onChange={(v) => {
              setM(v);
              setRes(null);
            }}
            options={[
              { value: "cochran", label: "Survey, large population (Cochran)" },
              { value: "yamane", label: "Survey, known population (Yamane)" },
              { value: "krejcie_morgan", label: "Survey, table lookup (Krejcie–Morgan)" },
              { value: "two_means", label: "Compare two averages" },
              { value: "two_proportions", label: "Compare two percentages" },
              { value: "correlation", label: "Detect a correlation" },
              { value: "regression", label: "Regression" },
            ]}
          />
          <div className="grid g2">
            {fields[m].map(([k, l]) => (
              <TextInput
                key={k}
                label={l}
                inputMode="decimal"
                value={f[k]}
                onChange={(e) => setF({ ...f, [k]: e.target.value })}
              />
            ))}
            <TextInput
              label="Expected non-response"
              inputMode="decimal"
              hint="e.g. 0.1 for 10%"
              value={f.nonresponse}
              onChange={(e) => setF({ ...f, nonresponse: e.target.value })}
            />
          </div>
          <div>
            <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
              Calculate
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">{res ? <ResultView data={res} /> : <Empty title="No result yet" />}</Card>
    </div>
  );
}
function ScaleQuality() {
  const toast = useToast();
  const [rows, setRows] = useState("");
  const [labels, setLabels] = useState("");
  const [res, setRes] = useState<any>(null);
  const [rat, setRat] = useState("");
  const [rl, setRl] = useState("");
  const [cv, setCv] = useState<any>(null);
  const alpha = useAction(
    async () => {
      const r = parseRows(rows);
      if (!r) throw new Error("Enter numbers only: one respondent per line, one column per question.");
      setRes(
        await api.post("/res/method/cronbach", {
          rows: r,
          labels: labels.trim() ? labels.split(",").map((s) => s.trim()) : undefined,
        }),
      );
    },
    { onError: toast.fail },
  );
  const valid = useAction(
    async () => {
      const r = parseRows(rat);
      if (!r) throw new Error("Enter numbers only: one expert per line, one column per item.");
      setCv(
        await api.post("/res/method/content-validity", {
          ratings: r,
          labels: rl.trim() ? rl.split(",").map((s) => s.trim()) : undefined,
        }),
      );
    },
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Reliability (Cronbach's alpha)"
        sub="Do the questions in a scale measure the same thing? One respondent per line, answers separated by spaces or commas."
      >
        <div className="col gap">
          <TextArea
            mono
            tall
            value={rows}
            onChange={(e) => setRows(e.target.value)}
            placeholder={"4 5 4 3\n3 3 4 3\n5 5 5 4"}
          />
          <TextInput
            label="Question names (optional, comma separated)"
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
          />
          <div>
            <Button variant="primary" loading={alpha.busy} disabled={!rows.trim()} onClick={() => alpha.run()}>
              Calculate
            </Button>
          </div>
          {res && <ResultView data={res} />}
        </div>
      </Card>
      <Card
        title="Content validity"
        sub="Expert ratings of how relevant each item is (usually 1–4). One expert per line."
      >
        <div className="col gap">
          <TextArea
            mono
            tall
            value={rat}
            onChange={(e) => setRat(e.target.value)}
            placeholder={"4 3 4 2\n4 4 3 2\n3 4 4 1"}
          />
          <TextInput
            label="Item names (optional, comma separated)"
            value={rl}
            onChange={(e) => setRl(e.target.value)}
          />
          <div>
            <Button variant="primary" loading={valid.busy} disabled={!rat.trim()} onClick={() => valid.run()}>
              Calculate
            </Button>
          </div>
          {cv && <ResultView data={cv} />}
        </div>
      </Card>
    </div>
  );
}
function Ethics() {
  const r = useAsync(() => api.post<any>("/res/method/ethics", {}), []);
  return (
    <AsyncView state={r}>
      {(d) => (
        <Card
          title="Before you collect any data"
          sub="Work through these with your supervisor and attach the approvals to your proposal."
        >
          <ResultView data={d} />
        </Card>
      )}
    </AsyncView>
  );
}

/* ───── Statistics ───── */
const TESTS: { value: string; label: string; need: string }[] = [
  { value: "descriptives", label: "Summarise one set of numbers", need: "x" },
  { value: "t_test", label: "t-test (compare averages)", need: "xy?" },
  { value: "mann_whitney", label: "Mann–Whitney (compare two groups, not normal)", need: "xy" },
  { value: "anova", label: "One-way ANOVA (three or more groups)", need: "groups" },
  { value: "chi_square", label: "Chi-square (counts in categories)", need: "table" },
  { value: "pearson", label: "Pearson correlation", need: "xy" },
  { value: "spearman", label: "Spearman rank correlation", need: "xy" },
  { value: "regression", label: "Regression", need: "reg" },
];
export function StatsLab({ projectId }: { projectId?: string }) {
  const toast = useToast();
  const [part, setPart] = useState("run");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "run", label: "Run a test" },
          { value: "choose", label: "Which test should I use?" },
          ...(projectId ? [{ value: "saved", label: "Saved results" }] : []),
        ]}
      />
      {part === "run" && <RunTest projectId={projectId} />}
      {part === "choose" && <ChooseTest />}
      {part === "saved" && projectId && <SavedStats projectId={projectId} />}
      {toast && null}
    </div>
  );
}
function RunTest({ projectId }: { projectId?: string }) {
  const toast = useToast();
  const [test, setTest] = useState("t_test");
  const need = TESTS.find((t) => t.value === test)!.need;
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [groups, setGroups] = useState("");
  const [table, setTable] = useState("");
  const [preds, setPreds] = useState("");
  const [paired, setPaired] = useState(false);
  const [welch, setWelch] = useState(false);
  const [mu, setMu] = useState("0");
  const [label, setLabel] = useState("");
  const [res, setRes] = useState<any>(null);
  const build = () => {
    const d: any = {};
    if (need === "x" || need === "xy" || need === "xy?") {
      const a = parseNums(x);
      if (!a) throw new Error("Enter the first set of numbers, separated by spaces, commas or new lines.");
      d.x = a;
    }
    if (need === "xy" || need === "xy?") {
      const b = parseNums(y);
      if (need === "xy" && !b) throw new Error("Enter the second set of numbers.");
      if (b) d.y = b;
    }
    if (test === "t_test") {
      d.paired = paired;
      d.equal_var = !welch;
      if (!d.y) d.mu = Number(mu) || 0;
    }
    if (need === "groups") {
      const g = parseRows(groups);
      if (!g || g.length < 2) throw new Error("Enter at least two groups, one per line.");
      d.groups = g;
    }
    if (need === "table") {
      const t = parseRows(table);
      if (!t || t.length < 2) throw new Error("Enter a table of counts, one row per line.");
      d.table = t;
    }
    if (need === "reg") {
      const p = parseRows(preds);
      const yy = parseNums(y);
      if (!p || !yy) throw new Error("Enter the predictors (one column per line) and the outcome.");
      d.predictors = p;
      d.y = yy;
    }
    return d;
  };
  const run = useAction(
    async () => {
      const data = build();
      setRes(
        projectId
          ? await api.post(`/res/projects/${projectId}/stats`, {
              test,
              data,
              label: label.trim() || TESTS.find((t) => t.value === test)!.label,
            })
          : await api.post("/res/stats/run", { test, data }),
      );
      if (projectId) toast.ok("Result saved to the project");
    },
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Your data" sub="Paste numbers straight from a spreadsheet.">
        <div className="col gap">
          <Select
            label="Test"
            value={test}
            onChange={(v) => {
              setTest(v);
              setRes(null);
            }}
            options={TESTS.map(({ value, label }) => ({ value, label }))}
          />
          {(need === "x" || need === "xy" || need === "xy?") && (
            <TextArea
              mono
              label={need === "x" ? "Numbers" : "First group / variable"}
              value={x}
              onChange={(e) => setX(e.target.value)}
              placeholder="12 15 11 18 14"
            />
          )}
          {(need === "xy" || need === "xy?") && (
            <TextArea
              mono
              label={
                need === "xy?" ? "Second group (leave empty to compare with a fixed value)" : "Second group / variable"
              }
              value={y}
              onChange={(e) => setY(e.target.value)}
            />
          )}
          {test === "t_test" && (
            <div className="col gap-sm">
              <Check checked={paired} onChange={setPaired}>
                The two groups are the same people measured twice
              </Check>
              <Check checked={welch} onChange={setWelch}>
                Allow the groups to have different spread
              </Check>
              {!y.trim() && (
                <TextInput label="Compare with this value" value={mu} onChange={(e) => setMu(e.target.value)} />
              )}
            </div>
          )}
          {need === "groups" && (
            <TextArea
              mono
              tall
              label="Groups (one per line)"
              value={groups}
              onChange={(e) => setGroups(e.target.value)}
              placeholder={"12 14 11\n18 17 19\n15 16 14"}
            />
          )}
          {need === "table" && (
            <TextArea
              mono
              tall
              label="Counts (one row per line)"
              value={table}
              onChange={(e) => setTable(e.target.value)}
              placeholder={"30 20\n25 35"}
            />
          )}
          {need === "reg" && (
            <>
              <TextArea
                mono
                tall
                label="Predictors (one predictor per line)"
                value={preds}
                onChange={(e) => setPreds(e.target.value)}
              />
              <TextArea mono label="Outcome" value={y} onChange={(e) => setY(e.target.value)} />
            </>
          )}
          {projectId && (
            <TextInput label="Name for this result" value={label} onChange={(e) => setLabel(e.target.value)} />
          )}
          <div>
            <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
              Run
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">
        {res ? (
          <ResultView data={res} />
        ) : (
          <Empty title="No result yet">Choose a test, add your numbers and run it.</Empty>
        )}
      </Card>
    </div>
  );
}
function ChooseTest() {
  const toast = useToast();
  const [f, setF] = useState({
    outcome: "continuous",
    predictors: "categorical",
    groups: 2,
    paired: false,
    normal: "unknown",
  });
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () =>
      setRes(
        await api.post("/res/method/choose-test", {
          outcome: f.outcome,
          predictors: f.predictors,
          groups: f.groups,
          paired: f.paired,
          normal: f.normal === "unknown" ? undefined : f.normal === "yes",
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Describe your data">
        <div className="col gap">
          <Select
            label="What are you measuring (the outcome)?"
            value={f.outcome}
            onChange={(v) => setF({ ...f, outcome: v })}
            options={[
              { value: "continuous", label: "A number (marks, income, time)" },
              { value: "ordinal", label: "A ranking or rating (Likert)" },
              { value: "categorical", label: "A category (yes/no, department)" },
            ]}
          />
          <Select
            label="What are you comparing or relating it to?"
            value={f.predictors}
            onChange={(v) => setF({ ...f, predictors: v })}
            options={[
              { value: "none", label: "Nothing; just one group" },
              { value: "categorical", label: "Groups" },
              { value: "continuous", label: "Another number" },
              { value: "mixed", label: "Several things, mixed" },
            ]}
          />
          {f.predictors === "categorical" && (
            <NumberInput
              label="How many groups?"
              value={f.groups}
              min={2}
              max={20}
              onChange={(v) => setF({ ...f, groups: Number(v) })}
            />
          )}
          <Check checked={f.paired} onChange={(v) => setF({ ...f, paired: v })}>
            The same people appear in every group
          </Check>
          <Select
            label="Are the numbers roughly bell-shaped?"
            value={f.normal}
            onChange={(v) => setF({ ...f, normal: v })}
            options={[
              { value: "unknown", label: "I do not know" },
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
          />
          <div>
            <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
              Suggest a test
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Suggestion">{res ? <ResultView data={res} /> : <Empty title="No suggestion yet" />}</Card>
    </div>
  );
}
function SavedStats({ projectId }: { projectId: string }) {
  const toast = useToast();
  const list = useAsync(() => api.get<any[]>(`/res/projects/${projectId}/stats`), [projectId]);
  const [aud, setAud] = useState("student");
  const [open, setOpen] = useState<any>(null);
  const explain = useAction(
    async (rid: string) =>
      setOpen({ id: rid, text: await api.post(`/res/projects/${projectId}/stats/${rid}/explain`, { audience: aud }) }),
    { onError: toast.fail },
  );
  return (
    <AsyncView state={list}>
      {(rows) =>
        rows.length ? (
          <div className="col gap">
            <Select
              label="Explain results for"
              value={aud}
              onChange={setAud}
              options={[
                { value: "student", label: "A fellow student" },
                { value: "supervisor", label: "My supervisor" },
                { value: "layperson", label: "A general reader" },
              ]}
            />
            {rows.map((r) => (
              <Card
                key={r.id}
                title={r.label || titleCase(r.test)}
                actions={
                  <Button size="xs" loading={explain.busy} onClick={() => explain.run(r.id)}>
                    Explain in words
                  </Button>
                }
              >
                <ResultView data={r.result || r} />
                {open?.id === r.id && (
                  <div className="mt">
                    <Alert kind="info" title="In plain language">
                      <ResultView data={open.text} />
                    </Alert>
                  </div>
                )}
              </Card>
            ))}
          </div>
        ) : (
          <Empty title="No saved results">Run a test from the Run a test tab to keep its result here.</Empty>
        )
      }
    </AsyncView>
  );
}

/* ───── Citations ───── */
export function CitationTool() {
  const toast = useToast();
  const [style, setStyle] = useState("apa7");
  const [f, setF] = useState({
    type: "journal",
    title: "",
    authors: "",
    year: "",
    container: "",
    volume: "",
    issue: "",
    pages: "",
    doi: "",
    url: "",
    publisher: "",
  });
  const [page, setPage] = useState("");
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () => {
      const authors = f.authors
        .split(";")
        .map((a) => a.trim())
        .filter(Boolean)
        .map((a) => {
          const [family, given] = a.split(",").map((x) => x.trim());
          return { family, given: given || "" };
        });
      const reference: any = {
        type: f.type,
        title: f.title,
        authors,
        year: f.year ? Number(f.year) : undefined,
        container: f.container || undefined,
        volume: f.volume || undefined,
        issue: f.issue || undefined,
        pages: f.pages || undefined,
        doi: f.doi || undefined,
        url: f.url || undefined,
        publisher: f.publisher || undefined,
      };
      setRes(await api.post("/res/citations/format", { reference, style, page: page || undefined }));
    },
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Format a reference">
        <div className="col gap">
          <div className="grid g2">
            <Select label="Style" value={style} onChange={setStyle} options={STYLE_OPTS} />
            <Select
              label="Kind of source"
              value={f.type}
              onChange={(v) => setF({ ...f, type: v })}
              options={[
                { value: "journal", label: "Journal article" },
                { value: "book", label: "Book" },
                { value: "chapter", label: "Book chapter" },
                { value: "report", label: "Report" },
                { value: "thesis", label: "Thesis" },
                { value: "web", label: "Web page" },
                { value: "conference", label: "Conference paper" },
              ]}
            />
          </div>
          <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <TextInput
            label="Authors"
            hint="Family name, given name; next author…  e.g. Mwangi, Grace; Otieno, Peter"
            value={f.authors}
            onChange={(e) => setF({ ...f, authors: e.target.value })}
          />
          <div className="grid g3">
            <TextInput label="Year" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} />
            <TextInput
              label="Journal or book title"
              value={f.container}
              onChange={(e) => setF({ ...f, container: e.target.value })}
            />
            <TextInput
              label="Publisher"
              value={f.publisher}
              onChange={(e) => setF({ ...f, publisher: e.target.value })}
            />
          </div>
          <div className="grid g3">
            <TextInput label="Volume" value={f.volume} onChange={(e) => setF({ ...f, volume: e.target.value })} />
            <TextInput label="Issue" value={f.issue} onChange={(e) => setF({ ...f, issue: e.target.value })} />
            <TextInput label="Pages" value={f.pages} onChange={(e) => setF({ ...f, pages: e.target.value })} />
          </div>
          <div className="grid g2">
            <TextInput label="DOI" value={f.doi} onChange={(e) => setF({ ...f, doi: e.target.value })} />
            <TextInput label="Web address" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
          </div>
          <TextInput
            label="Page for in-text citation (optional)"
            value={page}
            onChange={(e) => setPage(e.target.value)}
          />
          <div>
            <Button variant="primary" loading={run.busy} disabled={!f.title.trim()} onClick={() => run.run()}>
              Format
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Formatted">
        {res ? (
          <div className="col gap">
            <div>
              <div className="field-label">Reference list entry</div>
              <div className="prose" style={{ whiteSpace: "pre-wrap" }}>
                {res.reference}
              </div>
            </div>
            <div>
              <div className="field-label">In the text</div>
              <div>{res.in_text}</div>
            </div>
            {res.narrative && (
              <div>
                <div className="field-label">As part of a sentence</div>
                <div>{res.narrative}</div>
              </div>
            )}
          </div>
        ) : (
          <Empty title="Nothing formatted yet" />
        )}
      </Card>
    </div>
  );
}
export { Table };
