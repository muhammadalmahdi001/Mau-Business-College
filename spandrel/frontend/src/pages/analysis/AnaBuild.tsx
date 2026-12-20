import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { saveText, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Details,
  Empty,
  NumberInput,
  Segmented,
  Select,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { ColPick, MultiCols, Outcome, Workbench, isCat, isDate, isNum, useDataset, useRunner } from "./AnaRun";

/* ───── Charts ───── */
const CHARTS: [string, string, string][] = [
  ["bar", "Bars", "Compare categories"],
  ["hbar", "Horizontal bars", "Long category names"],
  ["grouped_bar", "Grouped bars", "Compare categories split by another"],
  ["stacked_bar", "Stacked bars", "Parts of a whole"],
  ["line", "Line", "Change over time"],
  ["area", "Area", "Volume over time"],
  ["scatter", "Scatter", "Relationship between two numbers"],
  ["histogram", "Histogram", "How values are spread"],
  ["box", "Box plot", "Spread and outliers by group"],
  ["pie", "Pie", "A few shares of a whole"],
  ["heatmap", "Heatmap", "Two categories and a number"],
];
function Svg({ svg, desc, name }: { svg: string; desc?: string; name: string }) {
  return (
    <div className="col gap">
      <div className="svgbox" dangerouslySetInnerHTML={{ __html: svg }} />
      {desc && <div className="muted small">{desc}</div>}
      <div className="row gap-sm">
        <Button size="xs" onClick={() => saveText(svg, `${name}.svg`, "image/svg+xml")}>
          Download picture
        </Button>
      </div>
    </div>
  );
}
export function Charts() {
  const { ds } = useDataset();
  const toast = useToast();
  const rec = useRunner("chart_recommend");
  const ch = useRunner("chart", "/charts");
  const [goal, setGoal] = useState("");
  const [f, setF] = useState({ type: "bar", x: "", y: "", group: "", agg: "sum", title: "", bins: "", sort: "" });
  const build = () =>
    ch.run({
      spec: {
        type: f.type,
        x: f.x || undefined,
        y: f.y || undefined,
        group: f.group || undefined,
        agg: f.agg,
        title: f.title || undefined,
        bins: f.bins ? Number(f.bins) : undefined,
        sort: f.sort || undefined,
      },
    });
  const useRec = (c: any) => {
    const s = c.spec || c;
    setF({
      type: s.type,
      x: s.x || "",
      y: s.y || "",
      group: s.group || "",
      agg: s.agg || "sum",
      title: s.title || "",
      bins: s.bins ? String(s.bins) : "",
      sort: s.sort || "",
    });
    toast.ok("Chart set up: press Draw");
  };
  const items: any[] = rec.out?.result?.recommendations || rec.out?.result?.charts || [];
  const needY = !["histogram", "pie"].includes(f.type) && !["bar", "hbar", "pie"].includes(f.type);
  const res = ch.out?.result;
  return (
    <div className="col gap-lg">
      <Card title="Not sure which chart?" sub="Suggestions based on the columns you have and what you want to show.">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <Select
            label="I want to show"
            value={goal}
            onChange={setGoal}
            options={[
              { value: "", label: "Anything useful" },
              { value: "distribution", label: "How values are spread" },
              { value: "comparison", label: "A comparison" },
              { value: "trend", label: "A change over time" },
              { value: "relationship", label: "A relationship" },
              { value: "composition", label: "Parts of a whole" },
            ]}
          />
          <Button loading={rec.busy} onClick={() => rec.run({ goal: goal || undefined })}>
            Suggest charts
          </Button>
        </div>
        {rec.out &&
          (items.length ? (
            <div className="col gap-sm mt">
              {items.map((c, i) => (
                <div key={i} className="between cite-card">
                  <div>
                    <b>{c.title || c.spec?.title || titleCase(c.spec?.type || c.type)}</b>
                    <div className="muted small">{c.reason || c.why}</div>
                  </div>
                  <Button size="xs" onClick={() => useRec(c)}>
                    Use this
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt">
              <ResultView data={rec.out.result} />
            </div>
          ))}
      </Card>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="Build a chart">
          <div className="col gap">
            <Select
              label="Kind of chart"
              value={f.type}
              onChange={(v) => setF({ ...f, type: v })}
              options={CHARTS.map(([value, label, d]) => ({ value, label: `${label}: ${d}` }))}
            />
            <ColPick
              label={f.type === "histogram" ? "Values" : "Across (x)"}
              value={f.x}
              onChange={(v) => setF({ ...f, x: v })}
              filter={f.type === "histogram" ? isNum : undefined}
            />
            {f.type !== "histogram" && (
              <ColPick
                label="Measure (y)"
                optional
                filter={isNum}
                value={f.y}
                onChange={(v) => setF({ ...f, y: v })}
                hint="Leave empty to count rows."
              />
            )}
            {["grouped_bar", "stacked_bar", "line", "area", "scatter", "box", "heatmap"].includes(f.type) && (
              <ColPick
                label="Split by"
                optional
                filter={isCat}
                value={f.group}
                onChange={(v) => setF({ ...f, group: v })}
              />
            )}
            {f.y && f.type !== "scatter" && (
              <Select
                label="Combine with"
                value={f.agg}
                onChange={(v) => setF({ ...f, agg: v })}
                options={["sum", "mean", "median", "min", "max", "count"].map((p) => ({
                  value: p,
                  label: p === "mean" ? "Average" : titleCase(p),
                }))}
              />
            )}
            {f.type === "histogram" && (
              <TextInput
                label="Bars (optional)"
                inputMode="numeric"
                value={f.bins}
                onChange={(e) => setF({ ...f, bins: e.target.value })}
              />
            )}
            <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <div>
              <Button variant="primary" loading={ch.busy} disabled={!f.x && f.type !== "pie"} onClick={build}>
                Draw
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Chart">
          {res?.svg ? (
            <Svg svg={res.svg} desc={res.description} name={f.title || ds.name} />
          ) : (
            <Empty title="No chart yet" />
          )}
        </Card>
      </div>
      {needY && null}
    </div>
  );
}

/* ───── Ask questions: plain English and SQL ───── */
export function Ask() {
  const { ds } = useDataset();
  const toast = useToast();
  const [part, setPart] = useState("nlq");
  const [q, setQ] = useState("");
  const nlq = useRunner("nlq", "/nlq");
  const [useModel, setUseModel] = useState(false);
  const [sql, setSql] = useState("");
  const run = useRunner("sql", "/sql");
  const chk = useRunner("sql_check", "/sql/check");
  const [draftQ, setDraftQ] = useState("");
  const [plan, setPlan] = useState(false);
  const schema = useAsync(
    () => api.post<any>(`/ana/datasets/${ds.id}/sql/check`, { sql: "SELECT 1" }),
    [ds.id],
    part === "sql",
  );
  const tableName = Object.keys(schema.data?.result?.schema?.tables || {})[0] || "";
  const sqlText = sql || (tableName ? `SELECT * FROM ${tableName} LIMIT 20` : "");
  const draft = useAction(
    async () => {
      const r: any = await api.post(`/ana/datasets/${ds.id}/sql/draft`, { question: draftQ });
      setSql(r.sql);
      toast.ok(r.explained || "Query drafted. Check it before running.");
    },
    { onError: toast.fail },
  );
  const res = nlq.out?.result;
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "nlq", label: "Ask in plain English" },
          { value: "sql", label: "Write a query" },
        ]}
      />
      {part === "nlq" && (
        <>
          <Card
            title="Ask a question about this data"
            sub="For example: “What was total revenue by region?” or “Which product sold the most in June?”"
          >
            <div className="row" style={{ alignItems: "flex-end" }}>
              <TextInput
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && q.trim().length > 2 && nlq.run({ question: q, use_model: useModel })
                }
                style={{ flex: 1 }}
                placeholder="Ask anything about this dataset"
              />
              <Check checked={useModel} onChange={setUseModel}>
                Let the AI interpret
              </Check>
              <Button
                variant="primary"
                loading={nlq.busy}
                disabled={q.trim().length < 3}
                onClick={() => nlq.run({ question: q, use_model: useModel })}
              >
                Ask
              </Button>
            </div>
          </Card>
          {nlq.out && (
            <div className="col gap">
              {res?.answer && (
                <Alert kind="info" title="Answer">
                  {typeof res.answer === "string" ? res.answer : <ResultView data={res.answer} />}
                </Alert>
              )}
              {res?.chart?.svg && (
                <Card title="Chart">
                  <Svg svg={res.chart.svg} desc={res.chart.description} name="answer" />
                </Card>
              )}
              <Card title="How it was worked out">
                <ResultView data={{ ...res, answer: undefined, chart: undefined }} />
              </Card>
            </div>
          )}
        </>
      )}
      {part === "sql" && (
        <div className="col gap">
          <Card
            title="Draft a query from a question"
            sub="Drafts are checked against your columns; values are never pasted into the text."
          >
            <div className="row" style={{ alignItems: "flex-end" }}>
              <TextInput
                value={draftQ}
                onChange={(e) => setDraftQ(e.target.value)}
                placeholder="e.g. average revenue per region"
                style={{ flex: 1 }}
              />
              <Button loading={draft.busy} disabled={draftQ.trim().length < 3} onClick={() => draft.run()}>
                Draft
              </Button>
            </div>
          </Card>
          <Card
            title="Query"
            sub={`Read-only SELECT statements on a private copy of the data. The table is called ${tableName || "…"}.`}
          >
            <div className="col gap">
              <TextArea mono tall value={sqlText} onChange={(e) => setSql(e.target.value)} style={{ minHeight: 140 }} />
              <div className="row gap-sm">
                <Button
                  variant="primary"
                  loading={run.busy}
                  onClick={() => run.run({ sql: sqlText, explain_plan: plan })}
                >
                  Run
                </Button>
                <Button loading={chk.busy} onClick={() => chk.run({ sql: sqlText })}>
                  Check without running
                </Button>
                <Check checked={plan} onChange={setPlan}>
                  Show how it is executed
                </Check>
              </div>
            </div>
          </Card>
          {chk.out && (
            <Card title="Check">
              <ResultView data={chk.out.result} />
            </Card>
          )}
          {run.out && (
            <Card
              title={`${run.out.result?.row_count ?? run.out.result?.rows?.length ?? ""} rows`}
              actions={
                run.out.result?.columns && run.out.result?.rows ? (
                  <Button
                    size="xs"
                    onClick={() =>
                      saveText(
                        [
                          run.out!.result.columns.join(","),
                          ...run.out!.result.rows.map((r: any[]) =>
                            r
                              .map((v) =>
                                /[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : (v ?? ""),
                              )
                              .join(","),
                          ),
                        ].join("\n"),
                        "query-result.csv",
                        "text/csv",
                      )
                    }
                  >
                    Download CSV
                  </Button>
                ) : undefined
              }
            >
              {run.out.result?.explained && <div className="muted small mb">{run.out.result.explained}</div>}
              {run.out.result?.columns ? (
                <div className="table-wrap">
                  <Table
                    compact
                    rows={run.out.result.rows}
                    rowKey={(_r: any, i) => String(i)}
                    cols={run.out.result.columns.map((c: string, j: number) => ({
                      key: c,
                      head: c,
                      render: (r: any[]) => (r[j] === null ? <span className="muted">—</span> : String(r[j])),
                    }))}
                  />
                </div>
              ) : (
                <ResultView data={run.out.result} />
              )}
              {run.out.result?.lint?.length > 0 && (
                <Details summary={`${run.out.result.lint.length} suggestions`}>
                  <ResultView data={run.out.result.lint} />
                </Details>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

/* ───── Clean and reshape ───── */
interface Step {
  type: string;
  [k: string]: any;
}
const STEP_LABEL: Record<string, string> = {
  filter: "Keep only some rows",
  derive: "Add a calculated column",
  drop: "Remove columns",
  select: "Keep only some columns",
  rename: "Rename a column",
  cast: "Change a column's type",
  trim: "Tidy spaces",
  dedupe: "Remove duplicate rows",
  fillna: "Fill missing values",
  sort: "Sort rows",
  drop_missing: "Remove rows with gaps",
  limit: "Keep the first rows",
  group_agg: "Summarise by group",
};
function describeStep(s: Step) {
  switch (s.type) {
    case "filter":
      return `Keep rows where ${s.expr}`;
    case "derive":
      return `Add “${s.name}” = ${s.expr}`;
    case "drop":
      return `Remove ${(s.columns || []).join(", ")}`;
    case "select":
      return `Keep only ${(s.columns || []).join(", ")}`;
    case "rename":
      return Object.entries(s.mapping || {})
        .map(([a, b]) => `${a} → ${b}`)
        .join(", ");
    case "cast":
      return `${s.column} becomes ${s.to}`;
    case "trim":
      return `Tidy spaces in ${(s.columns || [s.column]).filter(Boolean).join(", ") || "all text columns"}`;
    case "dedupe":
      return s.columns?.length ? `Remove duplicates by ${s.columns.join(", ")}` : "Remove fully duplicate rows";
    case "fillna":
      return `Fill ${s.column} with ${s.strategy}`;
    case "sort":
      return `Sort by ${(s.by || []).map((b: any) => `${b.column}${b.desc ? " (high to low)" : ""}`).join(", ")}`;
    case "drop_missing":
      return s.columns?.length ? `Remove rows missing ${s.columns.join(", ")}` : "Remove rows with any gap";
    case "limit":
      return `Keep the first ${s.n} rows`;
    case "group_agg":
      return `Summarise ${(s.aggs || []).map((a: any) => `${a.fn} of ${a.column || "rows"}`).join(", ")} by ${(s.by || []).join(", ")}`;
    default:
      return titleCase(s.type);
  }
}
export function Transform() {
  const { ds, reload } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const [steps, setSteps] = useState<Step[]>([]);
  const [kind, setKind] = useState("filter");
  const [f, setF] = useState<Record<string, any>>({
    columns: [],
    expr: "",
    name: "",
    mapping_from: "",
    mapping_to: "",
    column: "",
    to: "float",
    strategy: "median",
    by: "",
    desc: false,
    n: 100,
    fn: "sum",
    agg_col: "",
  });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const [prev, setPrev] = useState<any>(null);
  const [newName, setNewName] = useState(`${ds.name} (cleaned)`);
  const sug = useRunner("transform_suggest", "/transform/suggest");
  const help = useAsync(() => api.get<any>("/ana/transform/steps"), []);
  const add = () => {
    let s: Step | null = null;
    if (kind === "filter") s = { type: "filter", expr: f.expr };
    if (kind === "derive") s = { type: "derive", name: f.name, expr: f.expr };
    if (kind === "drop" || kind === "select") s = { type: kind, columns: f.columns };
    if (kind === "rename") s = { type: "rename", mapping: { [f.mapping_from]: f.mapping_to } };
    if (kind === "cast") s = { type: "cast", column: f.column, to: f.to };
    if (kind === "trim") s = { type: "trim", ...(f.columns.length ? { columns: f.columns } : {}) };
    if (kind === "dedupe" || kind === "drop_missing")
      s = { type: kind, ...(f.columns.length ? { columns: f.columns } : {}) };
    if (kind === "fillna") s = { type: "fillna", column: f.column, strategy: f.strategy };
    if (kind === "sort") s = { type: "sort", by: [{ column: f.column, desc: f.desc }] };
    if (kind === "limit") s = { type: "limit", n: Number(f.n) };
    if (kind === "group_agg")
      s = { type: "group_agg", by: f.columns, aggs: [{ column: f.agg_col || undefined, fn: f.fn }] };
    if (s) {
      setSteps([...steps, s]);
      setPrev(null);
    }
  };
  const ready = (
    {
      filter: f.expr,
      derive: f.name && f.expr,
      drop: f.columns.length,
      select: f.columns.length,
      rename: f.mapping_from && f.mapping_to,
      cast: f.column,
      trim: true,
      dedupe: true,
      fillna: f.column,
      sort: f.column,
      drop_missing: true,
      limit: f.n > 0,
      group_agg: f.columns.length,
    } as any
  )[kind];
  const preview = useAction(
    async () => setPrev(await api.post(`/ana/datasets/${ds.id}/transform`, { steps, save: "preview" })),
    { onError: toast.fail },
  );
  const save = useAction(
    async (mode: string) => {
      if (
        !(await confirm({
          title: mode === "version" ? "Save as a new version?" : "Save as a new dataset?",
          body:
            mode === "version"
              ? "The earlier version stays available, so you can always go back."
              : "The original is left untouched.",
          confirm: "Save",
        }))
      )
        return;
      const r: any = await api.post(`/ana/datasets/${ds.id}/transform`, {
        steps,
        save: mode,
        new_name: mode === "new_dataset" ? newName : undefined,
      });
      toast.ok("Saved");
      setSteps([]);
      setPrev(null);
      if (mode === "version") reload();
      else if (r.dataset?.id || r.dataset_id)
        window.location.assign(`/analysis/datasets/${r.dataset?.id || r.dataset_id}`);
    },
    { onError: toast.fail },
  );
  const sugg: any[] = sug.out?.result?.suggestions || sug.out?.result?.steps || [];
  return (
    <div className="col gap-lg">
      <Card
        title="Suggested clean-up"
        sub="Based on what the data looks like. Add only the ones you agree with."
        actions={
          <Button size="xs" loading={sug.busy} onClick={() => sug.run({})}>
            Look for problems
          </Button>
        }
      >
        {sug.out ? (
          sugg.length ? (
            <div className="col gap-sm">
              {sugg.map((s, i) => (
                <div key={i} className="between cite-card">
                  <div>
                    <b>{s.title || describeStep(s.step || s)}</b>
                    <div className="muted small">{s.why || s.reason}</div>
                  </div>
                  <Button
                    size="xs"
                    onClick={() => {
                      setSteps([...steps, s.step || s]);
                      setPrev(null);
                    }}
                  >
                    Add to plan
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Alert kind="ok" title="Nothing obvious to fix" />
          )
        ) : (
          <div className="muted">Press “Look for problems” to get suggestions.</div>
        )}
      </Card>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="Add a step">
          <div className="col gap">
            <Select
              label="What do you want to do?"
              value={kind}
              onChange={setKind}
              options={Object.entries(STEP_LABEL).map(([value, label]) => ({ value, label }))}
            />
            {(kind === "filter" || kind === "derive") && (
              <>
                {kind === "derive" && (
                  <TextInput label="New column name" value={f.name} onChange={(e) => set("name", e.target.value)} />
                )}
                <TextInput
                  label={kind === "filter" ? "Keep rows where" : "Calculation"}
                  value={f.expr}
                  onChange={(e) => set("expr", e.target.value)}
                  placeholder={kind === "filter" ? "revenue > 1000 AND region = 'Nairobi'" : "revenue - cost"}
                  hint="Use your column names, + − × ÷, comparisons, AND / OR."
                />
              </>
            )}
            {["drop", "select", "trim", "dedupe", "drop_missing"].includes(kind) && (
              <MultiCols
                label="Columns"
                hint={["trim", "dedupe", "drop_missing"].includes(kind) ? "Leave empty for all columns." : undefined}
                value={f.columns}
                onChange={(v) => set("columns", v)}
              />
            )}
            {kind === "group_agg" && (
              <>
                <MultiCols label="Group by" value={f.columns} onChange={(v) => set("columns", v)} />
                <div className="grid g2">
                  <Select
                    label="Calculate"
                    value={f.fn}
                    onChange={(v) => set("fn", v)}
                    options={["sum", "mean", "median", "min", "max", "count"].map((p) => ({
                      value: p,
                      label: p === "mean" ? "Average" : titleCase(p),
                    }))}
                  />
                  <ColPick label="Of" optional filter={isNum} value={f.agg_col} onChange={(v) => set("agg_col", v)} />
                </div>
              </>
            )}
            {kind === "rename" && (
              <div className="grid g2">
                <ColPick label="Column" value={f.mapping_from} onChange={(v) => set("mapping_from", v)} />
                <TextInput label="New name" value={f.mapping_to} onChange={(e) => set("mapping_to", e.target.value)} />
              </div>
            )}
            {kind === "cast" && (
              <div className="grid g2">
                <ColPick label="Column" value={f.column} onChange={(v) => set("column", v)} />
                <Select
                  label="Becomes"
                  value={f.to}
                  onChange={(v) => set("to", v)}
                  options={[
                    { value: "int", label: "Whole number" },
                    { value: "float", label: "Decimal number" },
                    { value: "date", label: "Date" },
                    { value: "category", label: "Category" },
                    { value: "string", label: "Text" },
                  ]}
                />
              </div>
            )}
            {kind === "fillna" && (
              <div className="grid g2">
                <ColPick label="Column" value={f.column} onChange={(v) => set("column", v)} />
                <Select
                  label="Fill with"
                  value={f.strategy}
                  onChange={(v) => set("strategy", v)}
                  options={[
                    { value: "median", label: "Median" },
                    { value: "mean", label: "Average" },
                    { value: "mode", label: "Most common" },
                    { value: "forward_fill", label: "Previous row" },
                  ]}
                />
              </div>
            )}
            {kind === "sort" && (
              <div className="grid g2">
                <ColPick label="Sort by" value={f.column} onChange={(v) => set("column", v)} />
                <div style={{ paddingTop: 24 }}>
                  <Check checked={f.desc} onChange={(v) => set("desc", v)}>
                    High to low
                  </Check>
                </div>
              </div>
            )}
            {kind === "limit" && (
              <NumberInput label="Rows to keep" value={f.n} min={1} onChange={(v) => set("n", Number(v))} />
            )}
            <div>
              <Button variant="primary" disabled={!ready} onClick={add}>
                Add to plan
              </Button>
            </div>
            <AsyncView state={help}>
              {(h) =>
                h.functions ? (
                  <Details summary="Functions you can use in calculations">
                    <ResultView data={h.functions} />
                  </Details>
                ) : null
              }
            </AsyncView>
          </div>
        </Card>
        <Card
          title={`Plan (${steps.length} step${steps.length === 1 ? "" : "s"})`}
          actions={
            steps.length ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setSteps([]);
                  setPrev(null);
                }}
              >
                Clear
              </Button>
            ) : undefined
          }
        >
          {steps.length ? (
            <div className="col gap">
              {steps.map((s, i) => (
                <div key={i} className="between cite-card">
                  <span>
                    <Badge>{i + 1}</Badge> {describeStep(s)}
                  </span>
                  <button
                    className="linklike"
                    onClick={() => {
                      setSteps(steps.filter((_, j) => j !== i));
                      setPrev(null);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="row gap-sm wrap">
                <Button loading={preview.busy} onClick={() => preview.run()}>
                  Preview
                </Button>
                <Button variant="primary" disabled={!prev} onClick={() => save.run("version")}>
                  Save as a new version
                </Button>
              </div>
              <div className="row" style={{ alignItems: "flex-end" }}>
                <TextInput
                  label="Or save as a separate dataset"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{ flex: 1 }}
                />
                <Button disabled={!prev || !newName.trim()} onClick={() => save.run("new_dataset")}>
                  Save copy
                </Button>
              </div>
            </div>
          ) : (
            <Empty title="No steps yet">Build a plan one step at a time. Nothing changes until you save it.</Empty>
          )}
        </Card>
      </div>
      {prev && (
        <Card title="Preview of the result">
          <ResultView data={prev.preview ? { steps: prev.steps || prev.log, preview: prev.preview } : prev} />
        </Card>
      )}
    </div>
  );
}

/* ───── Formulas ───── */
const OPS: [string, string][] = [
  ["sum", "Total"],
  ["average", "Average"],
  ["count", "Count"],
  ["min", "Smallest"],
  ["max", "Largest"],
  ["median", "Middle value"],
  ["stdev", "Spread (standard deviation)"],
  ["percent_change", "Percent change"],
  ["share_of_total", "Share of total"],
  ["rank", "Rank"],
  ["running_total", "Running total"],
  ["weighted_average", "Weighted average"],
  ["growth_rate", "Yearly growth rate"],
];
export function Formulas() {
  const toast = useToast();
  const { ds } = useDataset();
  const gen = useRunner("formula_generate", "/formulas/generate");
  const ver = useRunner("formula_verify", "/formulas/verify");
  const [op, setOp] = useState("sum");
  const [column, setColumn] = useState("");
  const [wcol, setWcol] = useState("");
  const [wop, setWop] = useState("=");
  const [wval, setWval] = useState("");
  const [wt, setWt] = useState("");
  const [formula, setFormula] = useState("");
  const [expected, setExpected] = useState("");
  const intent = () => ({
    op,
    column,
    where:
      wcol && wval !== "" ? [{ column: wcol, op: wop, value: isNaN(Number(wval)) ? wval : Number(wval) }] : undefined,
    weights: op === "weighted_average" ? wt : undefined,
  });
  const copy = (t: string) => {
    navigator.clipboard?.writeText(t);
    toast.ok("Formula copied");
  };
  const g = gen.out?.result;
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card
          title="Get a spreadsheet formula"
          sub="Say what you want to work out. The formula is tested on this data before you see it."
        >
          <div className="col gap">
            <Select
              label="I want the"
              value={op}
              onChange={setOp}
              options={OPS.map(([value, label]) => ({ value, label }))}
            />
            <ColPick label="Of column" value={column} onChange={setColumn} filter={isNum} />
            {op === "weighted_average" && <ColPick label="Weighted by" filter={isNum} value={wt} onChange={setWt} />}
            <div className="grid g3">
              <ColPick label="Only where (optional)" optional value={wcol} onChange={setWcol} />
              <Select
                label="is"
                value={wop}
                onChange={setWop}
                options={[
                  { value: "=", label: "equal to" },
                  { value: "!=", label: "not equal to" },
                  { value: ">", label: "more than" },
                  { value: "<", label: "less than" },
                  { value: ">=", label: "at least" },
                  { value: "<=", label: "at most" },
                ]}
              />
              <TextInput label="Value" value={wval} onChange={(e) => setWval(e.target.value)} />
            </div>
            <div>
              <Button
                variant="primary"
                loading={gen.busy}
                disabled={!column}
                onClick={() => gen.run({ intent: intent() })}
              >
                Write the formula
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Formula">
          {g ? (
            <div className="col gap">
              <div className="row between">
                <code style={{ fontSize: 15 }}>{g.formula}</code>
                <Button size="xs" onClick={() => copy(g.formula)}>
                  Copy
                </Button>
              </div>
              {g.value !== undefined && (
                <div>
                  <div className="field-label">Result on this data</div>
                  <b>{String(g.value)}</b>
                </div>
              )}
              {g.explanation && <div className="muted">{g.explanation}</div>}
              <ResultView data={{ ...g, formula: undefined, value: undefined, explanation: undefined }} />
            </div>
          ) : (
            <Empty title="No formula yet" />
          )}
        </Card>
      </div>
      <Workbench
        title="Check a formula you already have"
        sub="Looks for wrong functions, bad references and checks the value."
        runner={ver}
        onRun={() => ver.run({ formula, expected: expected ? Number(expected) : undefined })}
        disabled={!formula.trim()}
        runLabel="Check"
        form={
          <>
            <TextInput
              label="Formula"
              value={formula}
              onChange={(e) => setFormula(e.target.value)}
              placeholder="=SUM(D2:D9)"
            />
            <TextInput
              label="Value you expect (optional)"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
            />
            <div className="muted small">
              Columns of {ds.name} are named by their header, e.g.{" "}
              {ds.schema
                .slice(0, 2)
                .map((c) => c.name)
                .join(", ")}
              .
            </div>
          </>
        }
      />
    </div>
  );
}
export { isDate, Table };
