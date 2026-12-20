import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  NumberInput,
  Segmented,
  Select,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { ColPick, MultiCols, Outcome, Workbench, isCat, isDate, isNum, useDataset, useRunner } from "./AnaRun";

/* ───── Overall analysis ───── */
export function Auto() {
  const { ds } = useDataset();
  const toast = useToast();
  const [goal, setGoal] = useState("");
  const [dateCol, setDateCol] = useState("");
  const plan = useAsync(
    () => api.get<any>(`/ana/datasets/${ds.id}/plan`, { goal: goal || undefined, date_column: dateCol || undefined }),
    [ds.id, goal, dateCol],
  );
  const r = useRunner("auto", "/analyse");
  return (
    <div className="col gap-lg">
      <Card
        title="Analyse this dataset for me"
        sub="The platform looks at the kind of data you have and runs the analyses that make sense, then summarises what it found."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="What are you hoping to learn?"
            value={goal}
            onChange={setGoal}
            options={[
              { value: "", label: "Get a general picture" },
              { value: "distribution", label: "How values are spread" },
              { value: "comparison", label: "How groups differ" },
              { value: "trend", label: "How things change over time" },
              { value: "relationship", label: "How things relate" },
            ]}
          />
          {ds.schema.some(isDate) && (
            <ColPick label="Date column" optional filter={isDate} value={dateCol} onChange={setDateCol} />
          )}
          <Button
            variant="primary"
            loading={r.busy}
            onClick={() => r.run({ goal: goal || undefined, date_column: dateCol || undefined }, "Overall analysis")}
          >
            Analyse
          </Button>
        </div>
        <AsyncView state={plan}>
          {(p) => (
            <div className="mt">
              <div className="field-label">What will be done</div>
              <div className="col gap-sm mt-sm">
                {(p.steps || []).map((s: any, i: number) => (
                  <div key={i} className="between small">
                    <span>
                      <b>{titleCase(String(s.kind).replace(/_/g, " "))}</b>{" "}
                      <span className="muted">{s.why || s.reason || ""}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </AsyncView>
      </Card>
      {r.out && <Outcome out={r.out} title="Findings" />}
      {toast && null}
    </div>
  );
}

/* ───── Describe ───── */
export function Describe() {
  const [mode, setMode] = useState("describe");
  const [cols, setCols] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [by, setBy] = useState<string[]>([]);
  const [col, setCol] = useState("");
  const [bins, setBins] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [norm, setNorm] = useState("");
  const [method, setMethod] = useState("pearson");
  const kind = {
    describe: "describe",
    groups: "group_describe",
    freq: "frequency",
    cross: "crosstab",
    corr: "correlation",
  }[mode]!;
  const r = useRunner(kind);
  const go = () => {
    if (mode === "describe") r.run({ columns: cols });
    if (mode === "groups") r.run({ value, by });
    if (mode === "freq") r.run({ column: col, bins: bins ? Number(bins) : undefined });
    if (mode === "cross") r.run({ a, b, normalize: norm || undefined });
    if (mode === "corr") r.run({ columns: cols, method });
  };
  const ready =
    mode === "describe" ||
    mode === "corr" ||
    (mode === "groups" && value && by.length) ||
    (mode === "freq" && col) ||
    (mode === "cross" && a && b);
  return (
    <div className="col gap-lg">
      <Segmented
        value={mode}
        onChange={(v) => {
          setMode(v);
          r.clear();
        }}
        options={[
          { value: "describe", label: "Summary of every column" },
          { value: "groups", label: "By group" },
          { value: "freq", label: "Counts" },
          { value: "cross", label: "Cross-tab" },
          { value: "corr", label: "Correlations" },
        ]}
      />
      <Workbench
        title="Describe the data"
        runner={r}
        onRun={go}
        disabled={!ready}
        runLabel="Show"
        form={
          <>
            {mode === "describe" && (
              <MultiCols
                label="Columns"
                hint="Leave all unselected to include every column."
                value={cols}
                onChange={setCols}
              />
            )}
            {mode === "groups" && (
              <>
                <ColPick label="Measure" filter={isNum} value={value} onChange={setValue} />
                <MultiCols label="Split by" filter={isCat} value={by} onChange={setBy} />
              </>
            )}
            {mode === "freq" && (
              <>
                <ColPick label="Column" value={col} onChange={setCol} />
                <TextInput
                  label="Group numbers into this many bands (numeric columns)"
                  inputMode="numeric"
                  value={bins}
                  onChange={(e) => setBins(e.target.value)}
                />
              </>
            )}
            {mode === "cross" && (
              <>
                <ColPick label="Rows" filter={isCat} value={a} onChange={setA} />
                <ColPick label="Columns" filter={isCat} value={b} onChange={setB} />
                <Select
                  label="Show as"
                  value={norm}
                  onChange={setNorm}
                  options={[
                    { value: "", label: "Counts" },
                    { value: "row", label: "% of each row" },
                    { value: "col", label: "% of each column" },
                    { value: "all", label: "% of the total" },
                  ]}
                />
              </>
            )}
            {mode === "corr" && (
              <>
                <MultiCols
                  label="Numeric columns"
                  hint="Leave all unselected to use every numeric column."
                  filter={isNum}
                  value={cols}
                  onChange={setCols}
                />
                <Select
                  label="Method"
                  value={method}
                  onChange={setMethod}
                  options={[
                    { value: "pearson", label: "Pearson (straight-line)" },
                    { value: "spearman", label: "Spearman (ranks)" },
                  ]}
                />
              </>
            )}
          </>
        }
      />
    </div>
  );
}

/* ───── Quality and missing data ───── */
export function Quality() {
  const { ds, reload } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const [part, setPart] = useState("quality");
  const q = useRunner("quality");
  const m = useRunner("missing");
  const [key, setKey] = useState("");
  const [f, setF] = useState({ column: "", strategy: "median", group_by: "", flag: true });
  const [prev, setPrev] = useState<any>(null);
  const withMissing = ds.schema;
  const impute = useAction(
    async (save: string) => {
      if (
        save !== "preview" &&
        !(await confirm({
          title: "Fill the gaps?",
          body:
            save === "version"
              ? "A new version of the dataset is saved; the earlier version stays available."
              : "A copy of the dataset is created.",
          confirm: "Fill gaps",
        }))
      )
        return;
      const r: any = await api.post(`/ana/datasets/${ds.id}/impute`, {
        column: f.column,
        strategy: f.strategy,
        group_by: f.group_by || undefined,
        flag: f.flag,
        save,
      });
      if (save === "preview") setPrev(r);
      else {
        toast.ok("Gaps filled");
        setPrev(null);
        reload();
      }
    },
    { onError: toast.fail },
  );
  const grp = f.strategy.startsWith("group_");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "quality", label: "Data quality" },
          { value: "missing", label: "Missing values" },
          { value: "fill", label: "Fill gaps" },
        ]}
      />
      {part === "quality" && (
        <Workbench
          title="How good is this data?"
          sub="Scores completeness, validity, consistency, uniqueness, timeliness and accuracy."
          runner={q}
          onRun={() => q.run({ key: key || undefined })}
          runLabel="Assess quality"
          form={
            <ColPick
              label="Column that should be unique (optional)"
              optional
              value={key}
              onChange={setKey}
              hint="For example a student number or invoice number."
            />
          }
        />
      )}
      {part === "missing" && (
        <Workbench
          title="Where is data missing?"
          sub="Finds blanks, hidden placeholders such as “N/A” or 999, and whether the gaps look random."
          runner={m}
          onRun={() => m.run({})}
          runLabel="Look for gaps"
          form={<div className="muted small">Runs on every column.</div>}
        />
      )}
      {part === "fill" && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <Card
            title="Fill missing values"
            sub="Every filled cell can be flagged in a new column, so nothing is hidden."
          >
            <div className="col gap">
              <ColPick label="Column to fill" value={f.column} onChange={(v) => setF({ ...f, column: v })} />
              <Select
                label="Fill with"
                value={f.strategy}
                onChange={(v) => setF({ ...f, strategy: v })}
                options={[
                  { value: "median", label: "Median (numbers)" },
                  { value: "mean", label: "Average (numbers)" },
                  { value: "mode", label: "Most common value" },
                  { value: "forward_fill", label: "Previous row's value" },
                  { value: "group_median", label: "Median of the same group" },
                  { value: "group_mean", label: "Average of the same group" },
                ]}
              />
              {grp && (
                <ColPick
                  label="Group by"
                  filter={isCat}
                  value={f.group_by}
                  onChange={(v) => setF({ ...f, group_by: v })}
                />
              )}
              <Check checked={f.flag} onChange={(v) => setF({ ...f, flag: v })}>
                Add a column marking which cells were filled
              </Check>
              <div className="row gap-sm">
                <Button
                  loading={impute.busy}
                  disabled={!f.column || (grp && !f.group_by)}
                  onClick={() => impute.run("preview")}
                >
                  Preview
                </Button>
                <Button variant="primary" disabled={!prev} onClick={() => impute.run("version")}>
                  Save as a new version
                </Button>
                <Button disabled={!prev} onClick={() => impute.run("new_dataset")}>
                  Save as a copy
                </Button>
              </div>
            </div>
          </Card>
          <Card title="Preview">
            {prev ? (
              <ResultView data={prev.preview ? { summary: prev.summary || prev.info, preview: prev.preview } : prev} />
            ) : (
              <div className="muted">Choose a column and preview what would change.</div>
            )}
          </Card>
        </div>
      )}
      {withMissing && null}
    </div>
  );
}

/* ───── Outliers and patterns ───── */
export function Patterns() {
  const [mode, setMode] = useState("outliers");
  const [cols, setCols] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [k, setK] = useState("");
  const [grp, setGrp] = useState("");
  const [iqr, setIqr] = useState(1.5);
  const out = useRunner("outliers");
  const pat = useRunner("patterns");
  const cl = useRunner("clusters");
  const r = mode === "outliers" ? out : mode === "patterns" ? pat : cl;
  const go = () => {
    if (mode === "outliers") out.run({ columns: cols, multivariate: multi, group_by: grp || undefined, iqr_k: iqr });
    if (mode === "patterns") pat.run({});
    if (mode === "clusters") cl.run({ columns: cols, k: k ? Number(k) : undefined });
  };
  return (
    <div className="col gap-lg">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "outliers", label: "Unusual values" },
          { value: "patterns", label: "Patterns" },
          { value: "clusters", label: "Natural groupings" },
        ]}
      />
      <Workbench
        title={
          mode === "outliers" ? "Find unusual values" : mode === "patterns" ? "Find patterns" : "Find natural groupings"
        }
        sub={
          mode === "outliers"
            ? "Several methods are used and agree before a value is flagged."
            : mode === "patterns"
              ? "Associations, dependencies between columns, and where values are concentrated."
              : "Groups rows that resemble each other. The number of groups is chosen from the data unless you set it."
        }
        runner={r}
        onRun={go}
        runLabel="Run"
        form={
          <>
            {mode !== "patterns" && (
              <MultiCols
                label="Numeric columns"
                hint="Leave all unselected to use every numeric column."
                filter={isNum}
                value={cols}
                onChange={setCols}
              />
            )}
            {mode === "outliers" && (
              <>
                <ColPick label="Compare within groups of" optional filter={isCat} value={grp} onChange={setGrp} />
                <NumberInput
                  label="How strict (IQR multiplier)"
                  value={iqr}
                  min={1}
                  max={5}
                  step={0.5}
                  onChange={(v) => setIqr(Number(v))}
                />
                <Check checked={multi} onChange={setMulti}>
                  Also look for unusual combinations across columns
                </Check>
              </>
            )}
            {mode === "clusters" && (
              <TextInput
                label="Number of groups (optional)"
                inputMode="numeric"
                value={k}
                onChange={(e) => setK(e.target.value)}
              />
            )}
          </>
        }
      />
    </div>
  );
}

/* ───── Trends and forecasts ───── */
export function Trends() {
  const { ds } = useDataset();
  const [mode, setMode] = useState("trend");
  const [f, setF] = useState({
    date_col: ds.schema.find(isDate)?.name || "",
    value_col: "",
    period: "month",
    how: "sum",
    window: "",
    horizon: 6,
    level: 0.95,
    use_hf: false,
    group_col: "",
    group_val: "",
  });
  const t = useRunner("trend");
  const fc = useRunner("forecast");
  const r = mode === "trend" ? t : fc;
  const models = useAsync(() => api.get<any>("/ana/forecast/models"), [], mode === "forecast");
  const go = () => {
    const group = f.group_col && f.group_val ? { column: f.group_col, value: f.group_val } : undefined;
    if (mode === "trend")
      t.run({
        date_col: f.date_col || undefined,
        value_col: f.value_col,
        period: f.period,
        how: f.how,
        window: f.window ? Number(f.window) : undefined,
        group,
      });
    else
      fc.run({
        date_col: f.date_col,
        value_col: f.value_col || undefined,
        period: f.period,
        how: f.value_col ? f.how : "count",
        horizon: f.horizon,
        level: f.level,
        use_hf: f.use_hf,
        group,
      });
  };
  return (
    <div className="col gap-lg">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "trend", label: "Is it going up or down?" },
          { value: "forecast", label: "What comes next?" },
        ]}
      />
      <Workbench
        title={mode === "trend" ? "Trend over time" : "Forecast"}
        sub={
          mode === "trend"
            ? "Tests whether there is a real trend, how fast it grows, where it changed direction and whether it repeats seasonally."
            : "Several methods are tested on the past; the one that predicts best is used, with a range of likely values."
        }
        runner={r}
        onRun={go}
        runLabel={mode === "trend" ? "Analyse trend" : "Forecast"}
        disabled={(!f.date_col && mode === "forecast") || (mode === "trend" && !f.value_col)}
        form={
          <>
            <ColPick
              label="Date column"
              filter={isDate}
              value={f.date_col}
              onChange={(v) => setF({ ...f, date_col: v })}
            />
            <ColPick
              label={mode === "forecast" ? "Measure (leave empty to count rows)" : "Measure"}
              optional={mode === "forecast"}
              filter={isNum}
              value={f.value_col}
              onChange={(v) => setF({ ...f, value_col: v })}
            />
            <div className="grid g2">
              <Select
                label="Group data by"
                value={f.period}
                onChange={(v) => setF({ ...f, period: v })}
                options={["day", "week", "month", "quarter", "year"].map((p) => ({ value: p, label: titleCase(p) }))}
              />
              <Select
                label="Combine with"
                value={f.how}
                onChange={(v) => setF({ ...f, how: v })}
                options={["sum", "mean", "median", "min", "max", "count"].map((p) => ({
                  value: p,
                  label: p === "mean" ? "Average" : titleCase(p),
                }))}
              />
            </div>
            <div className="grid g2">
              <ColPick
                label="Only one group (optional)"
                optional
                filter={isCat}
                value={f.group_col}
                onChange={(v) => setF({ ...f, group_col: v })}
              />
              {f.group_col && (
                <TextInput
                  label="Which one?"
                  value={f.group_val}
                  onChange={(e) => setF({ ...f, group_val: e.target.value })}
                />
              )}
            </div>
            {mode === "trend" && (
              <TextInput
                label="Smoothing window (periods, optional)"
                inputMode="numeric"
                value={f.window}
                onChange={(e) => setF({ ...f, window: e.target.value })}
              />
            )}
            {mode === "forecast" && (
              <>
                <div className="grid g2">
                  <NumberInput
                    label="Periods ahead"
                    value={f.horizon}
                    min={1}
                    max={60}
                    onChange={(v) => setF({ ...f, horizon: Number(v) })}
                  />
                  <Select
                    label="Range of likely values"
                    value={String(f.level)}
                    onChange={(v) => setF({ ...f, level: Number(v) })}
                    options={[
                      { value: "0.8", label: "80%" },
                      { value: "0.9", label: "90%" },
                      { value: "0.95", label: "95%" },
                    ]}
                  />
                </div>
                <AsyncView state={models}>
                  {(m) =>
                    m.huggingface?.available ? (
                      <Check checked={f.use_hf} onChange={(v) => setF({ ...f, use_hf: v })}>
                        Also try the pretrained time-series model
                      </Check>
                    ) : (
                      <div className="muted small">
                        The pretrained time-series model is not installed; classical methods are used.
                      </div>
                    )
                  }
                </AsyncView>
              </>
            )}
          </>
        }
      />
    </div>
  );
}

/* ───── Compare ───── */
export function Compare() {
  const [mode, setMode] = useState("groups");
  const [f, setF] = useState<Record<string, any>>({
    value: "",
    by: "",
    outcome: "",
    success: "",
    date_col: "",
    a1: "",
    a2: "",
    b1: "",
    b2: "",
    how: "sum",
    entity_col: "",
    entity: "",
    higher: true,
  });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const kinds: Record<string, string> = {
    groups: "compare_groups",
    props: "compare_proportions",
    periods: "compare_periods",
    bench: "benchmark",
  };
  const r = useRunner(kinds[mode]);
  const go = () => {
    if (mode === "groups") r.run({ value: f.value, by: f.by });
    if (mode === "props") r.run({ outcome: f.outcome, by: f.by, success: f.success === "" ? undefined : f.success });
    if (mode === "periods")
      r.run({ value: f.value, date_col: f.date_col, how: f.how, period_a: [f.a1, f.a2], period_b: [f.b1, f.b2] });
    if (mode === "bench")
      r.run({ value: f.value, entity_col: f.entity_col, entity: f.entity, higher_is_better: f.higher, how: f.how });
  };
  const ok =
    mode === "groups"
      ? f.value && f.by
      : mode === "props"
        ? f.outcome && f.by
        : mode === "periods"
          ? f.value && f.date_col && f.a1 && f.a2 && f.b1 && f.b2
          : f.value && f.entity_col && f.entity;
  return (
    <div className="col gap-lg">
      <Segmented
        value={mode}
        onChange={(v) => {
          setMode(v);
          r.clear();
        }}
        options={[
          { value: "groups", label: "Groups" },
          { value: "props", label: "Rates" },
          { value: "periods", label: "Two periods" },
          { value: "bench", label: "Against peers" },
        ]}
      />
      <Workbench
        title="Compare"
        sub={
          {
            groups: "Picks the right test for the number of groups and reports how big the difference is.",
            props: "For yes/no outcomes such as pass rates or attendance.",
            periods: "Is this period different from that one?",
            bench: "Where does one unit stand among the others?",
          }[mode]
        }
        runner={r}
        onRun={go}
        disabled={!ok}
        runLabel="Compare"
        form={
          <>
            {mode === "groups" && (
              <>
                <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
                <ColPick label="Compare these groups" filter={isCat} value={f.by} onChange={(v) => set("by", v)} />
              </>
            )}
            {mode === "props" && (
              <>
                <ColPick label="Outcome" value={f.outcome} onChange={(v) => set("outcome", v)} />
                <TextInput
                  label="Which value counts as success? (optional)"
                  value={f.success}
                  onChange={(e) => set("success", e.target.value)}
                  placeholder="e.g. Pass"
                />
                <ColPick label="Compare these groups" filter={isCat} value={f.by} onChange={(v) => set("by", v)} />
              </>
            )}
            {mode === "periods" && (
              <>
                <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
                <ColPick label="Date column" filter={isDate} value={f.date_col} onChange={(v) => set("date_col", v)} />
                <div className="grid g2">
                  <TextInput
                    label="Period A from"
                    type="date"
                    value={f.a1}
                    onChange={(e) => set("a1", e.target.value)}
                  />
                  <TextInput label="to" type="date" value={f.a2} onChange={(e) => set("a2", e.target.value)} />
                  <TextInput
                    label="Period B from"
                    type="date"
                    value={f.b1}
                    onChange={(e) => set("b1", e.target.value)}
                  />
                  <TextInput label="to" type="date" value={f.b2} onChange={(e) => set("b2", e.target.value)} />
                </div>
                <Select
                  label="Combine with"
                  value={f.how}
                  onChange={(v) => set("how", v)}
                  options={["sum", "mean", "median", "count"].map((p) => ({
                    value: p,
                    label: p === "mean" ? "Average" : titleCase(p),
                  }))}
                />
              </>
            )}
            {mode === "bench" && (
              <>
                <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
                <ColPick
                  label="Units to compare (e.g. department)"
                  filter={isCat}
                  value={f.entity_col}
                  onChange={(v) => set("entity_col", v)}
                />
                <TextInput
                  label="Which one are you interested in?"
                  value={f.entity}
                  onChange={(e) => set("entity", e.target.value)}
                />
                <Check checked={f.higher} onChange={(v) => set("higher", v)}>
                  Higher is better
                </Check>
              </>
            )}
          </>
        }
      />
    </div>
  );
}

/* ───── Statistical tests ───── */
export function Tests() {
  const [test, setTest] = useState("auto");
  const [f, setF] = useState<Record<string, any>>({
    value: "",
    by: "",
    a: "",
    b: "",
    x: "",
    y: "",
    mu: "0",
    predictors: [] as string[],
    outcome: "",
    predictor: "",
    alpha: 0.05,
  });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const r = useRunner("stat_test", "/stats/test");
  const toast = useToast();
  const [ss, setSs] = useState<any>(null);
  const [pw, setPw] = useState({
    method: "cochran",
    margin: "0.05",
    confidence: "0.95",
    effect_size: "0.5",
    power: "0.8",
  });
  const size = useAction(async () => setSs(await api.get("/ana/stats/sample-size", pw)), { onError: toast.fail });
  const need: Record<string, string[]> = {
    auto: ["outcome", "predictor"],
    t_test: ["value", "by"],
    mann_whitney: ["value", "by"],
    anova: ["value", "by"],
    paired_t: ["a", "b"],
    one_sample_t: ["value"],
    chi_square: ["a", "b"],
    pearson: ["x", "y"],
    spearman: ["x", "y"],
    regression: ["predictors", "y"],
    normality: ["value"],
  };
  const go = () => {
    const p: any = { test, alpha: f.alpha };
    for (const k of need[test]) p[k] = f[k];
    if (test === "one_sample_t") p.mu = Number(f.mu);
    r.run(p);
  };
  const ready = need[test].every((k) => (Array.isArray(f[k]) ? f[k].length : f[k]));
  return (
    <div className="col gap-lg">
      <Workbench
        title="Statistical test"
        sub="Pick the test yourself, or let the platform choose from the kinds of columns you give it."
        runner={r}
        onRun={go}
        disabled={!ready}
        runLabel="Run test"
        form={
          <>
            <Select
              label="Test"
              value={test}
              onChange={(v) => {
                setTest(v);
                r.clear();
              }}
              options={[
                { value: "auto", label: "Choose for me" },
                { value: "t_test", label: "Compare two groups' averages (t-test)" },
                { value: "mann_whitney", label: "Compare two groups, not bell-shaped (Mann–Whitney)" },
                { value: "anova", label: "Compare three or more groups (ANOVA)" },
                { value: "paired_t", label: "Before and after, same people (paired t-test)" },
                { value: "one_sample_t", label: "Compare an average with a target" },
                { value: "chi_square", label: "Link between two categories (chi-square)" },
                { value: "pearson", label: "Correlation (straight-line)" },
                { value: "spearman", label: "Correlation (ranks)" },
                { value: "regression", label: "Regression" },
                { value: "normality", label: "Is it bell-shaped?" },
              ]}
            />
            {test === "auto" && (
              <>
                <ColPick label="What you want to explain" value={f.outcome} onChange={(v) => set("outcome", v)} />
                <ColPick label="What might explain it" value={f.predictor} onChange={(v) => set("predictor", v)} />
              </>
            )}
            {["t_test", "mann_whitney", "anova"].includes(test) && (
              <>
                <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
                <ColPick label="Groups" filter={isCat} value={f.by} onChange={(v) => set("by", v)} />
              </>
            )}
            {["paired_t"].includes(test) && (
              <>
                <ColPick label="Before" filter={isNum} value={f.a} onChange={(v) => set("a", v)} />
                <ColPick label="After" filter={isNum} value={f.b} onChange={(v) => set("b", v)} />
              </>
            )}
            {test === "one_sample_t" && (
              <>
                <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
                <TextInput label="Target value" value={f.mu} onChange={(e) => set("mu", e.target.value)} />
              </>
            )}
            {test === "normality" && (
              <ColPick label="Measure" filter={isNum} value={f.value} onChange={(v) => set("value", v)} />
            )}
            {test === "chi_square" && (
              <>
                <ColPick label="First category" filter={isCat} value={f.a} onChange={(v) => set("a", v)} />
                <ColPick label="Second category" filter={isCat} value={f.b} onChange={(v) => set("b", v)} />
              </>
            )}
            {["pearson", "spearman"].includes(test) && (
              <>
                <ColPick label="First measure" filter={isNum} value={f.x} onChange={(v) => set("x", v)} />
                <ColPick label="Second measure" filter={isNum} value={f.y} onChange={(v) => set("y", v)} />
              </>
            )}
            {test === "regression" && (
              <>
                <MultiCols
                  label="Predictors"
                  filter={isNum}
                  value={f.predictors}
                  onChange={(v) => set("predictors", v)}
                />
                <ColPick label="Outcome" filter={isNum} value={f.y || ""} onChange={(v) => set("y", v)} />
              </>
            )}
            <Select
              label="Significance level"
              value={String(f.alpha)}
              onChange={(v) => set("alpha", Number(v))}
              options={[
                { value: "0.01", label: "1%" },
                { value: "0.05", label: "5% (usual)" },
                { value: "0.1", label: "10%" },
              ]}
            />
          </>
        }
      />
      <Card title="How much data do I need?" sub="Plan a sample size before collecting data.">
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Study type"
            value={pw.method}
            onChange={(v) => setPw({ ...pw, method: v })}
            options={[
              { value: "cochran", label: "Survey" },
              { value: "two_means", label: "Compare two averages" },
              { value: "correlation", label: "Correlation" },
              { value: "regression", label: "Regression" },
            ]}
          />
          <TextInput
            label="Margin of error"
            value={pw.margin}
            onChange={(e) => setPw({ ...pw, margin: e.target.value })}
          />
          <TextInput
            label="Confidence"
            value={pw.confidence}
            onChange={(e) => setPw({ ...pw, confidence: e.target.value })}
          />
          <TextInput
            label="Effect size"
            value={pw.effect_size}
            onChange={(e) => setPw({ ...pw, effect_size: e.target.value })}
          />
          <TextInput label="Power" value={pw.power} onChange={(e) => setPw({ ...pw, power: e.target.value })} />
          <Button loading={size.busy} onClick={() => size.run()}>
            Calculate
          </Button>
        </div>
        {ss && (
          <div className="mt">
            <ResultView data={ss} />
          </div>
        )}
      </Card>
    </div>
  );
}
export { Badge, Alert };
