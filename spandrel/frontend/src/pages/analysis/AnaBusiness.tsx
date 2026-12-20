import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtNum, fmtPct, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Empty,
  Modal,
  NumberInput,
  Segmented,
  Select,
  Stat,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { ColPick, MultiCols, Outcome, Workbench, isCat, isDate, isNum, useDataset, useRunner } from "./AnaRun";

const AGG_OPTS = [
  { value: "sum", label: "Total" },
  { value: "mean", label: "Average" },
  { value: "median", label: "Middle value" },
  { value: "min", label: "Smallest" },
  { value: "max", label: "Largest" },
  { value: "count", label: "Count of rows" },
  { value: "distinct", label: "Number of different values" },
  { value: "rate", label: "Share of rows that are a success" },
];

interface KpiSpec {
  name: string;
  column?: string;
  agg: string;
  unit?: string;
  direction: string;
  target?: number;
  date_column?: string;
  success?: string;
  description?: string;
}
function KpiForm({ value, onChange }: { value: KpiSpec; onChange: (v: KpiSpec) => void }) {
  const set = (k: keyof KpiSpec, v: any) => onChange({ ...value, [k]: v });
  return (
    <div className="col gap">
      <TextInput
        label="Name"
        value={value.name}
        onChange={(e) => set("name", e.target.value)}
        placeholder="e.g. Total revenue"
      />
      <div className="grid g2">
        <Select label="Measured as" value={value.agg} onChange={(v) => set("agg", v)} options={AGG_OPTS} />
        {value.agg !== "count" && (
          <ColPick label="From column" value={value.column || ""} onChange={(v) => set("column", v)} />
        )}
      </div>
      {value.agg === "rate" && (
        <TextInput
          label="Value that counts as success"
          value={value.success || ""}
          onChange={(e) => set("success", e.target.value)}
          placeholder="e.g. Pass"
        />
      )}
      <div className="grid g3">
        <Select
          label="Better when"
          value={value.direction}
          onChange={(v) => set("direction", v)}
          options={[
            { value: "higher", label: "Higher" },
            { value: "lower", label: "Lower" },
          ]}
        />
        <TextInput
          label="Target (optional)"
          inputMode="decimal"
          value={value.target ?? ""}
          onChange={(e) => set("target", e.target.value === "" ? undefined : Number(e.target.value))}
        />
        <TextInput
          label="Unit (optional)"
          value={value.unit || ""}
          onChange={(e) => set("unit", e.target.value)}
          placeholder="KES, %, students"
        />
      </div>
      <ColPick
        label="Date column (needed to compare periods)"
        optional
        filter={isDate}
        value={value.date_column || ""}
        onChange={(v) => set("date_column", v)}
      />
    </div>
  );
}
const blankKpi = (): KpiSpec => ({ name: "", agg: "sum", direction: "higher" });
const cleanKpi = (k: KpiSpec) => ({
  ...k,
  column: k.agg === "count" ? undefined : k.column,
  success: k.agg === "rate" ? k.success : undefined,
  target: k.target ?? undefined,
  unit: k.unit || undefined,
  date_column: k.date_column || undefined,
});

/* ───── KPIs and dashboards ───── */
export function Indicators() {
  const [part, setPart] = useState("kpi");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "kpi", label: "Key indicators" },
          { value: "drill", label: "Break down" },
          { value: "why", label: "Why did it change?" },
          { value: "dash", label: "Dashboards" },
        ]}
      />
      {part === "kpi" && <Kpis />}
      {part === "drill" && <Drill />}
      {part === "why" && <Why />}
      {part === "dash" && <Dashboards />}
    </div>
  );
}
function Kpis() {
  const { ds } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const [spec, setSpec] = useState<KpiSpec>(blankKpi());
  const [range, setRange] = useState({ start: "", end: "", ps: "", pe: "" });
  const ev = useRunner("kpi", "/kpi");
  const saved = useAsync(() => api.get<any[]>("/ana/kpis", { dataset_id: ds.id }), [ds.id]);
  const [shown, setShown] = useState<Record<string, any>>({});
  const params = () => ({
    kpi: cleanKpi(spec),
    start: range.start || undefined,
    end: range.end || undefined,
    previous: range.ps && range.pe ? [range.ps, range.pe] : undefined,
  });
  const save = useAction(
    async () => {
      await api.post("/ana/kpis", { spec: cleanKpi(spec), dataset_id: ds.id });
      toast.ok("Indicator saved");
      saved.reload();
    },
    { onError: toast.fail },
  );
  const run = useAction(
    async (k: any) => {
      const r: any = await api.post(`/ana/kpis/${k.id}/evaluate`, {
        dataset_id: ds.id,
        start: range.start || undefined,
        end: range.end || undefined,
        previous: range.ps && range.pe ? [range.ps, range.pe] : undefined,
      });
      setShown({ ...shown, [k.id]: r.result });
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (k: any) => {
      if (!(await confirm({ title: `Delete “${k.name}”?`, confirm: "Delete", danger: true }))) return;
      await api.del(`/ana/kpis/${k.id}`);
      saved.reload();
    },
    { onError: toast.fail },
  );
  const ok = spec.name.trim() && (spec.agg === "count" || spec.column);
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="Define an indicator">
          <div className="col gap">
            <KpiForm value={spec} onChange={setSpec} />
            <div className="grid g2">
              <TextInput
                label="From"
                type="date"
                value={range.start}
                onChange={(e) => setRange({ ...range, start: e.target.value })}
              />
              <TextInput
                label="To"
                type="date"
                value={range.end}
                onChange={(e) => setRange({ ...range, end: e.target.value })}
              />
              <TextInput
                label="Compare with: from"
                type="date"
                value={range.ps}
                onChange={(e) => setRange({ ...range, ps: e.target.value })}
              />
              <TextInput
                label="to"
                type="date"
                value={range.pe}
                onChange={(e) => setRange({ ...range, pe: e.target.value })}
              />
            </div>
            <div className="row gap-sm">
              <Button variant="primary" loading={ev.busy} disabled={!ok} onClick={() => ev.run(params())}>
                Calculate
              </Button>
              <Button loading={save.busy} disabled={!ok} onClick={() => save.run()}>
                Save for later
              </Button>
            </div>
          </div>
        </Card>
        <Outcome out={ev.out} />
      </div>
      <Card title="Saved indicators">
        <AsyncView state={saved}>
          {(rows) =>
            rows.length ? (
              <div className="grid g3">
                {rows.map((k) => {
                  const r = shown[k.id];
                  return (
                    <div key={k.id} className="tile">
                      <div className="between">
                        <b>{k.name}</b>
                        <button className="linklike" onClick={() => del.run(k)}>
                          Delete
                        </button>
                      </div>
                      {r ? (
                        <div className="mt-sm">
                          <div style={{ fontSize: 26, fontFamily: "var(--font-display)" }}>
                            {fmtNum(r.value, 2)} <span className="muted small">{r.unit}</span>
                          </div>
                          {r.change_pct != null && (
                            <Badge kind={r.movement === "improving" ? "ok" : r.movement === "worsening" ? "bad" : ""}>
                              {fmtNum(r.change_pct, 1)}% vs earlier
                            </Badge>
                          )}
                          {r.status && (
                            <div className="small mt-sm">{titleCase(String(r.status).replace(/_/g, " "))}</div>
                          )}
                        </div>
                      ) : (
                        <div className="muted small mt-sm">
                          {titleCase(k.spec.agg)}
                          {k.spec.column ? ` of ${k.spec.column}` : ""}
                        </div>
                      )}
                      <div className="mt-sm">
                        <Button size="xs" loading={run.busy} onClick={() => run.run(k)}>
                          Calculate now
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty title="No saved indicators">Define one above and save it to track it.</Empty>
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}
function Drill() {
  const [spec, setSpec] = useState<KpiSpec>(blankKpi());
  const [by, setBy] = useState("");
  const [top, setTop] = useState(20);
  const r = useRunner("drill", "/drill");
  return (
    <Workbench
      title="Break an indicator down"
      sub="See which groups contribute most."
      runner={r}
      onRun={() => r.run({ kpi: cleanKpi(spec), by, top })}
      disabled={!spec.name.trim() || !by || (spec.agg !== "count" && !spec.column)}
      runLabel="Break down"
      form={
        <>
          <KpiForm value={spec} onChange={setSpec} />
          <ColPick label="Break down by" filter={isCat} value={by} onChange={setBy} />
          <NumberInput label="Show the top" value={top} min={3} max={100} onChange={(v) => setTop(Number(v))} />
        </>
      }
    />
  );
}
function Why() {
  const [spec, setSpec] = useState<KpiSpec>(blankKpi());
  const [by, setBy] = useState("");
  const [p, setP] = useState({ a1: "", a2: "", b1: "", b2: "" });
  const r = useRunner("explain_change", "/explain-change");
  return (
    <Workbench
      title="Why did it change?"
      sub="Shows which groups drove the difference between two periods."
      runner={r}
      onRun={() =>
        r.run({ kpi: cleanKpi(spec), date_col: spec.date_column, by, period_a: [p.a1, p.a2], period_b: [p.b1, p.b2] })
      }
      disabled={!spec.name.trim() || !by || !spec.date_column || !p.a1 || !p.a2 || !p.b1 || !p.b2}
      runLabel="Explain the change"
      form={
        <>
          <KpiForm value={spec} onChange={setSpec} />
          <ColPick label="Look for causes in" filter={isCat} value={by} onChange={setBy} />
          <div className="grid g2">
            <TextInput
              label="Earlier period from"
              type="date"
              value={p.a1}
              onChange={(e) => setP({ ...p, a1: e.target.value })}
            />
            <TextInput label="to" type="date" value={p.a2} onChange={(e) => setP({ ...p, a2: e.target.value })} />
            <TextInput
              label="Later period from"
              type="date"
              value={p.b1}
              onChange={(e) => setP({ ...p, b1: e.target.value })}
            />
            <TextInput label="to" type="date" value={p.b2} onChange={(e) => setP({ ...p, b2: e.target.value })} />
          </div>
        </>
      }
    />
  );
}

interface Tile {
  kind: "kpi" | "chart" | "table";
  kpi?: KpiSpec;
  spec?: any;
  by?: string;
  title?: string;
}
function Dashboards() {
  const { ds } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const list = useAsync(() => api.get<any[]>("/ana/dashboards"), []);
  const [open, setOpen] = useState<any>(null);
  const [view, setView] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const render = useAction(
    async (d: any) => {
      setOpen(d);
      setView(await api.post(`/ana/dashboards/${d.id}/render`, {}));
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (d: any) => {
      if (!(await confirm({ title: `Delete “${d.name}”?`, confirm: "Delete", danger: true }))) return;
      await api.del(`/ana/dashboards/${d.id}`);
      setOpen(null);
      setView(null);
      list.reload();
    },
    { onError: toast.fail },
  );
  const mine = (list.data || []).filter((d) => !d.dataset_id || d.dataset_id === ds.id);
  return (
    <div className="col gap-lg">
      <div className="between">
        <div className="muted">
          Dashboards keep a set of indicators and charts together and refresh them from the latest data.
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          New dashboard
        </Button>
      </div>
      <AsyncView state={list}>
        {() =>
          mine.length ? (
            <div className="grid g3">
              {mine.map((d) => (
                <div key={d.id} className="tile" style={{ cursor: "pointer" }} onClick={() => render.run(d)}>
                  <b>{d.name}</b>
                  <div className="muted small mt-sm">{(d.tiles || []).length} tiles</div>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No dashboards for this dataset" />
          )
        }
      </AsyncView>
      {open && view && (
        <Card
          title={open.name}
          actions={
            <div className="row gap-sm">
              <Button size="xs" onClick={() => render.run(open)}>
                Refresh
              </Button>
              <Button size="xs" variant="ghost" onClick={() => del.run(open)}>
                Delete
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(null);
                  setView(null);
                }}
              >
                Close
              </Button>
            </div>
          }
        >
          <DashboardView data={view.result || view} />
        </Card>
      )}
      {adding && (
        <NewDashboard
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
    </div>
  );
}
export function DashboardView({ data }: { data: any }) {
  const tiles: any[] = data.tiles || data.results || (Array.isArray(data) ? data : []);
  return (
    <div className="grid g3">
      {tiles.map((t, i) =>
        t.kind === "chart" ? (
          <div key={i} className="tile" style={{ gridColumn: "span 2" }}>
            <b>{t.title}</b>
            <div className="svgbox" dangerouslySetInnerHTML={{ __html: t.svg }} />
          </div>
        ) : t.kind === "table" ? (
          <div key={i} className="tile" style={{ gridColumn: "span 2" }}>
            <b>{t.name || t.title}</b>
            <ResultView data={t.rows || t} />
          </div>
        ) : (
          <div key={i} className="tile">
            <div className="muted small">{t.name}</div>
            <div style={{ fontSize: 28, fontFamily: "var(--font-display)" }}>
              {fmtNum(t.value, 2)} <span className="muted small">{t.unit}</span>
            </div>
            {t.change_pct != null && (
              <Badge kind={t.movement === "improving" ? "ok" : t.movement === "worsening" ? "bad" : ""}>
                {fmtNum(t.change_pct, 1)}%
              </Badge>
            )}
            {t.target != null && (
              <div className="muted small mt-sm">
                Target {fmtNum(t.target, 2)}
                {t.status ? ` · ${titleCase(String(t.status).replace(/_/g, " "))}` : ""}
              </div>
            )}
          </div>
        ),
      )}
    </div>
  );
}
function NewDashboard({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { ds } = useDataset();
  const toast = useToast();
  const [name, setName] = useState("");
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [kind, setKind] = useState("kpi");
  const [k, setK] = useState<KpiSpec>(blankKpi());
  const [c, setC] = useState({ type: "bar", x: "", y: "", agg: "sum", title: "" });
  const [by, setBy] = useState("");
  const add = () => {
    if (kind === "kpi") setTiles([...tiles, { kind: "kpi", kpi: cleanKpi(k) as KpiSpec }]);
    if (kind === "chart")
      setTiles([
        ...tiles,
        { kind: "chart", spec: { type: c.type, x: c.x, y: c.y || undefined, agg: c.agg, title: c.title || undefined } },
      ]);
    if (kind === "table") setTiles([...tiles, { kind: "table", kpi: cleanKpi(k) as KpiSpec, by }]);
    setK(blankKpi());
  };
  const ready =
    kind === "kpi"
      ? k.name.trim() && (k.agg === "count" || k.column)
      : kind === "chart"
        ? c.x
        : k.name.trim() && by && (k.agg === "count" || k.column);
  const save = useAction(
    async () => {
      await api.post("/ana/dashboards", { dataset_id: ds.id, name, tiles: tiles.map(({ title, ...t }) => t) });
      toast.ok("Dashboard saved");
      onDone();
    },
    { onError: toast.fail },
  );
  const label = (t: Tile) =>
    t.kind === "chart"
      ? `Chart: ${t.spec.title || `${t.spec.type} of ${t.spec.x}`}`
      : t.kind === "table"
        ? `Table: ${t.kpi!.name} by ${t.by}`
        : `Indicator: ${t.kpi!.name}`;
  return (
    <Modal
      title="New dashboard"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={save.busy}
            disabled={name.trim().length < 2 || !tiles.length}
            onClick={() => save.run()}
          >
            Save dashboard
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: "kpi", label: "Indicator" },
            { value: "chart", label: "Chart" },
            { value: "table", label: "Breakdown table" },
          ]}
        />
        {kind === "chart" ? (
          <div className="grid g2">
            <Select
              label="Chart"
              value={c.type}
              onChange={(v) => setC({ ...c, type: v })}
              options={["bar", "hbar", "line", "area", "pie", "histogram", "scatter"].map((v) => ({
                value: v,
                label: titleCase(v),
              }))}
            />
            <ColPick label="Across" value={c.x} onChange={(v) => setC({ ...c, x: v })} />
            <ColPick label="Measure" optional filter={isNum} value={c.y} onChange={(v) => setC({ ...c, y: v })} />
            <TextInput label="Title" value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} />
          </div>
        ) : (
          <>
            <KpiForm value={k} onChange={setK} />
            {kind === "table" && <ColPick label="Break down by" filter={isCat} value={by} onChange={setBy} />}
          </>
        )}
        <div>
          <Button disabled={!ready} onClick={add}>
            Add tile
          </Button>
        </div>
        {tiles.length > 0 && (
          <div className="col gap-sm">
            {tiles.map((t, i) => (
              <div key={i} className="between cite-card">
                <span>{label(t)}</span>
                <button className="linklike" onClick={() => setTiles(tiles.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ───── Finance ───── */
export function Finance() {
  const [part, setPart] = useState("variance");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "variance", label: "Budget against actual" },
          { value: "fees", label: "Fee collection" },
          { value: "lines", label: "Statement lines" },
        ]}
      />
      {part === "variance" && <Variance />}
      {part === "fees" && <Fees />}
      {part === "lines" && <Lines />}
    </div>
  );
}
function Variance() {
  const [f, setF] = useState({ line: "", budget: "", actual: "", kind: "", period: "", pct: 10, abs: 0 });
  const r = useRunner("fin_variance", "/finance/variance");
  return (
    <Workbench
      title="Budget against actual"
      sub="Shows each line's variance, whether it is favourable, and which differences are large enough to matter."
      runner={r}
      onRun={() =>
        r.run({
          line: f.line,
          budget: f.budget,
          actual: f.actual,
          kind: f.kind || undefined,
          period: f.period || undefined,
          material_pct: f.pct,
          material_abs: f.abs,
        })
      }
      disabled={!f.line || !f.budget || !f.actual}
      form={
        <>
          <ColPick label="Account or line" value={f.line} onChange={(v) => setF({ ...f, line: v })} />
          <div className="grid g2">
            <ColPick label="Budget" filter={isNum} value={f.budget} onChange={(v) => setF({ ...f, budget: v })} />
            <ColPick label="Actual" filter={isNum} value={f.actual} onChange={(v) => setF({ ...f, actual: v })} />
          </div>
          <div className="grid g2">
            <ColPick
              label="Income or expense column (optional)"
              optional
              value={f.kind}
              onChange={(v) => setF({ ...f, kind: v })}
            />
            <ColPick
              label="Period column (optional)"
              optional
              value={f.period}
              onChange={(v) => setF({ ...f, period: v })}
            />
          </div>
          <div className="grid g2">
            <NumberInput
              label="Material when over (%)"
              value={f.pct}
              min={0}
              onChange={(v) => setF({ ...f, pct: Number(v) })}
            />
            <NumberInput label="or over (KES)" value={f.abs} min={0} onChange={(v) => setF({ ...f, abs: Number(v) })} />
          </div>
        </>
      }
    />
  );
}
function Fees() {
  const [f, setF] = useState({ student: "", billed: "", paid: "", due: "", asAt: "", group: "" });
  const r = useRunner("fin_fee_ledger", "/finance/fee-ledger");
  return (
    <Workbench
      title="Fee collection"
      sub="How much has been collected, who owes what, how old the arrears are, and how concentrated they are."
      runner={r}
      onRun={() =>
        r.run({
          student: f.student,
          billed: f.billed,
          paid: f.paid,
          due_date: f.due || undefined,
          as_at: f.asAt || undefined,
          group: f.group || undefined,
        })
      }
      disabled={!f.student || !f.billed || !f.paid}
      form={
        <>
          <ColPick label="Student" value={f.student} onChange={(v) => setF({ ...f, student: v })} />
          <div className="grid g2">
            <ColPick
              label="Amount billed"
              filter={isNum}
              value={f.billed}
              onChange={(v) => setF({ ...f, billed: v })}
            />
            <ColPick label="Amount paid" filter={isNum} value={f.paid} onChange={(v) => setF({ ...f, paid: v })} />
          </div>
          <div className="grid g2">
            <ColPick
              label="Due date (for ageing)"
              optional
              filter={isDate}
              value={f.due}
              onChange={(v) => setF({ ...f, due: v })}
            />
            <TextInput
              label="As at"
              type="date"
              value={f.asAt}
              onChange={(e) => setF({ ...f, asAt: e.target.value })}
            />
          </div>
          <ColPick
            label="Group by (e.g. programme)"
            optional
            filter={isCat}
            value={f.group}
            onChange={(v) => setF({ ...f, group: v })}
          />
        </>
      }
    />
  );
}
function Lines() {
  const [col, setCol] = useState("");
  const r = useRunner("fin_lines", "/finance/lines");
  return (
    <Workbench
      title="Map account names to statement lines"
      sub="Recognises names such as “Tuition fees” or “Staff salaries” and places them in standard income and expense lines."
      runner={r}
      onRun={() => r.run({ column: col })}
      disabled={!col}
      form={<ColPick label="Column with account names" value={col} onChange={setCol} />}
    />
  );
}

/* ───── Academic ───── */
export function Academic() {
  const { ds } = useDataset();
  const find = (re: RegExp, f?: (c: any) => boolean) =>
    ds.schema.find((c) => re.test(c.name) && (!f || f(c)))?.name || "";
  const [m, setM] = useState<Record<string, string>>({
    student: find(/student|adm|reg/i),
    score: find(/score|mark|grade|result/i, isNum),
    unit: find(/unit|course|subject|module/i),
    term: find(/term|semester|year/i),
    cohort: find(/cohort|intake/i),
    programme: find(/programme|program/i),
    gender: find(/gender|sex/i),
    attendance: find(/attend/i, isNum),
  });
  const [passMark, setPassMark] = useState(50);
  const r = useRunner("academic", "/academic");
  const set = (k: string, v: string) => setM({ ...m, [k]: v });
  return (
    <Workbench
      title="Academic performance"
      sub="Tell the platform which column is which. It then reports pass rates, grade spread, units that need attention, differences between groups and progression."
      runner={r}
      onRun={() =>
        r.run({ mapping: Object.fromEntries(Object.entries(m).filter(([, v]) => v)), scheme: { pass_mark: passMark } })
      }
      disabled={!m.student || !m.score}
      form={
        <>
          <div className="grid g2">
            <ColPick label="Student" value={m.student} onChange={(v) => set("student", v)} />
            <ColPick label="Score" filter={isNum} value={m.score} onChange={(v) => set("score", v)} />
            <ColPick label="Unit or subject" optional value={m.unit} onChange={(v) => set("unit", v)} />
            <ColPick label="Term or semester" optional value={m.term} onChange={(v) => set("term", v)} />
            <ColPick label="Intake or cohort" optional value={m.cohort} onChange={(v) => set("cohort", v)} />
            <ColPick label="Programme" optional value={m.programme} onChange={(v) => set("programme", v)} />
            <ColPick label="Gender" optional value={m.gender} onChange={(v) => set("gender", v)} />
            <ColPick
              label="Attendance"
              optional
              filter={isNum}
              value={m.attendance}
              onChange={(v) => set("attendance", v)}
            />
          </div>
          <NumberInput label="Pass mark" value={passMark} min={0} max={100} onChange={(v) => setPassMark(Number(v))} />
        </>
      }
    />
  );
}

/* ───── Institution ───── */
export function Institution() {
  const [part, setPart] = useState("retention");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "retention", label: "Retention" },
          { value: "enrol", label: "Enrolment" },
          { value: "cap", label: "Capacity" },
          { value: "port", label: "Programmes" },
          { value: "score", label: "Scorecard" },
        ]}
      />
      {part === "retention" && <Retention />}
      {part === "enrol" && <Enrol />}
      {part === "cap" && <Capacity />}
      {part === "port" && <Portfolio />}
      {part === "score" && <Scorecard />}
    </div>
  );
}
function Retention() {
  const [f, setF] = useState({ student: "", term: "", group: "", done: "" });
  const r = useRunner("inst_retention", "/institution/retention");
  return (
    <Workbench
      title="Who stays, and who leaves?"
      sub="Follows each intake through the terms and shows where attrition happens."
      runner={r}
      onRun={() =>
        r.run({ student: f.student, term: f.term, group: f.group || undefined, completed_flag: f.done || undefined })
      }
      disabled={!f.student || !f.term}
      form={
        <>
          <ColPick label="Student" value={f.student} onChange={(v) => setF({ ...f, student: v })} />
          <ColPick label="Term" value={f.term} onChange={(v) => setF({ ...f, term: v })} />
          <ColPick
            label="Group by (optional)"
            optional
            filter={isCat}
            value={f.group}
            onChange={(v) => setF({ ...f, group: v })}
          />
          <ColPick
            label="Completed flag (optional)"
            optional
            value={f.done}
            onChange={(v) => setF({ ...f, done: v })}
          />
        </>
      }
    />
  );
}
function Enrol() {
  const [f, setF] = useState({ student: "", term: "", group: "" });
  const r = useRunner("inst_enrolment", "/institution/enrolment");
  return (
    <Workbench
      title="Enrolment over time"
      runner={r}
      onRun={() => r.run({ student: f.student, term: f.term, group: f.group || undefined })}
      disabled={!f.student || !f.term}
      form={
        <>
          <ColPick label="Student" value={f.student} onChange={(v) => setF({ ...f, student: v })} />
          <ColPick label="Term" value={f.term} onChange={(v) => setF({ ...f, term: v })} />
          <ColPick
            label="Group by (optional)"
            optional
            filter={isCat}
            value={f.group}
            onChange={(v) => setF({ ...f, group: v })}
          />
        </>
      }
    />
  );
}
function Capacity() {
  const [f, setF] = useState({ unit: "", enrolled: "", capacity: "", low: 50, high: 100 });
  const r = useRunner("inst_capacity", "/institution/capacity");
  return (
    <Workbench
      title="How full are classes and rooms?"
      sub="Flags units that are under-used or over capacity."
      runner={r}
      onRun={() =>
        r.run({ unit: f.unit, enrolled: f.enrolled, capacity: f.capacity, low: f.low / 100, high: f.high / 100 })
      }
      disabled={!f.unit || !f.enrolled || !f.capacity}
      form={
        <>
          <ColPick label="Class, room or programme" value={f.unit} onChange={(v) => setF({ ...f, unit: v })} />
          <div className="grid g2">
            <ColPick label="Enrolled" filter={isNum} value={f.enrolled} onChange={(v) => setF({ ...f, enrolled: v })} />
            <ColPick label="Capacity" filter={isNum} value={f.capacity} onChange={(v) => setF({ ...f, capacity: v })} />
          </div>
          <div className="grid g2">
            <NumberInput
              label="Under-used below (%)"
              value={f.low}
              min={0}
              max={100}
              onChange={(v) => setF({ ...f, low: Number(v) })}
            />
            <NumberInput
              label="Over capacity above (%)"
              value={f.high}
              min={50}
              max={200}
              onChange={(v) => setF({ ...f, high: Number(v) })}
            />
          </div>
        </>
      }
    />
  );
}
function Portfolio() {
  const [prog, setProg] = useState("");
  const [metrics, setMetrics] = useState<{ column: string; agg: string; name: string; direction: string }[]>([]);
  const [m, setM] = useState({ column: "", agg: "mean", direction: "higher" });
  const r = useRunner("inst_portfolio", "/institution/portfolio");
  return (
    <Workbench
      title="Compare programmes"
      sub="Scores every programme on the measures you choose and combines them into one index."
      runner={r}
      onRun={() => r.run({ programme: prog, metrics: metrics.map((x) => ({ ...x })) })}
      disabled={!prog || !metrics.length}
      form={
        <>
          <ColPick label="Programme column" filter={isCat} value={prog} onChange={setProg} />
          <div className="grid g3">
            <ColPick label="Measure" filter={isNum} value={m.column} onChange={(v) => setM({ ...m, column: v })} />
            <Select
              label="Combined by"
              value={m.agg}
              onChange={(v) => setM({ ...m, agg: v })}
              options={AGG_OPTS.slice(0, 5)}
            />
            <Select
              label="Better when"
              value={m.direction}
              onChange={(v) => setM({ ...m, direction: v })}
              options={[
                { value: "higher", label: "Higher" },
                { value: "lower", label: "Lower" },
              ]}
            />
          </div>
          <div>
            <Button
              size="xs"
              disabled={!m.column}
              onClick={() => {
                setMetrics([
                  ...metrics,
                  { ...m, name: `${m.agg === "mean" ? "Average" : titleCase(m.agg)} ${m.column}` },
                ]);
                setM({ ...m, column: "" });
              }}
            >
              Add measure
            </Button>
          </div>
          {metrics.map((x, i) => (
            <div key={i} className="between cite-card">
              <span>
                {x.name} <span className="muted small">({x.direction} is better)</span>
              </span>
              <button className="linklike" onClick={() => setMetrics(metrics.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
          ))}
        </>
      }
    />
  );
}
function Scorecard() {
  const [rows, setRows] = useState<KpiSpec[]>([]);
  const [k, setK] = useState<KpiSpec>(blankKpi());
  const r = useRunner("inst_scorecard", "/institution/scorecard");
  return (
    <Workbench
      title="Scorecard"
      sub="Rates each indicator red, amber or green against its target and gives an overall score."
      runner={r}
      onRun={() => r.run({ kpis: rows.map(cleanKpi) })}
      disabled={!rows.length}
      form={
        <>
          <KpiForm value={k} onChange={setK} />
          <div>
            <Button
              size="xs"
              disabled={!k.name.trim() || k.target == null || (k.agg !== "count" && !k.column)}
              onClick={() => {
                setRows([...rows, k]);
                setK(blankKpi());
              }}
            >
              Add to scorecard
            </Button>
            <span className="muted small"> A target is needed so it can be rated.</span>
          </div>
          {rows.map((x, i) => (
            <div key={i} className="between cite-card">
              <span>
                {x.name} <span className="muted small">target {x.target}</span>
              </span>
              <button className="linklike" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
          ))}
        </>
      }
    />
  );
}
export { Alert, Check, MultiCols, Stat, Table, TextArea, fmtPct };
