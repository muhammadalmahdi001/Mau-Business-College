import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useTitle } from "../../lib/hooks";
import { fmtNum, fmtRel, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  DropZone,
  Empty,
  Modal,
  NumberInput,
  PageHead,
  Segmented,
  Select,
  Table,
  Tabs,
  TagInput,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { CLASSES } from "./DatasetView";

function parseTable(text: string): { header: string[]; rows: string[][] } | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const delim = lines[0].includes("\t") ? "\t" : ",";
  const cut = (l: string) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""));
  return { header: cut(lines[0]), rows: lines.slice(1).map(cut) };
}

function AddDataset({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [mode, setMode] = useState("file");
  const [file, setFile] = useState<File | null>(null);
  const [paste, setPaste] = useState("");
  const [f, setF] = useState({ name: "", description: "", classification: "internal" });
  const [tags, setTags] = useState<string[]>([]);
  const t = mode === "paste" ? parseTable(paste) : null;
  const go = useAction(
    async () => {
      let r: any;
      if (mode === "file")
        r = await api.upload("/ana/datasets", file!, {
          name: f.name || undefined,
          description: f.description,
          classification: f.classification,
          tags: tags.join(","),
        });
      else
        r = await api.post("/ana/datasets/records", {
          name: f.name,
          description: f.description,
          classification: f.classification,
          header: t!.header,
          rows: t!.rows,
        });
      const d = r.dataset || r;
      toast.ok("Dataset added");
      nav(`/analysis/datasets/${d.id}`);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Add a dataset"
      sub="Excel workbooks, CSV and tab-separated files, JSON, and tables pasted from a spreadsheet."
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={go.busy}
            disabled={mode === "file" ? !file : !t || f.name.trim().length < 2}
            onClick={() => go.run()}
          >
            Add dataset
          </Button>
        </>
      }
    >
      <div className="col gap">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "file", label: "Upload a file" },
            { value: "paste", label: "Paste a table" },
          ]}
        />
        {mode === "file" ? (
          <DropZone
            accept=".csv,.tsv,.txt,.xlsx,.xlsm,.json"
            title="Drop a file here"
            hint="Title rows, blank lines and total rows are detected and set aside; you see what was changed."
            onFile={(x) => {
              setFile(x);
              if (!f.name) setF({ ...f, name: x.name.replace(/\.[^.]+$/, "") });
            }}
            file={file}
          />
        ) : (
          <>
            <TextArea
              mono
              tall
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder={
                "Copy cells from a spreadsheet and paste them here.\nThe first line must be the column names."
              }
            />
            {paste.trim() &&
              (t ? (
                <div className="muted small">
                  {t.header.length} columns, {t.rows.length} rows detected.
                </div>
              ) : (
                <Alert kind="warn">Needs a header line and at least one row.</Alert>
              ))}
          </>
        )}
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextArea
          label="What is it?"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        <div className="grid g2">
          <Select
            label="How sensitive is it?"
            value={f.classification}
            onChange={(v) => setF({ ...f, classification: v })}
            options={CLASSES}
          />
          {mode === "file" && <TagInput label="Tags" value={tags} onChange={setTags} />}
        </div>
        {["confidential", "restricted"].includes(f.classification) && (
          <Alert kind="info">
            Sensitive datasets are only visible to you and the people you share them with, and every access is recorded.
          </Alert>
        )}
      </div>
    </Modal>
  );
}

function Datasets() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const [adding, setAdding] = useState(false);
  const list = useAsync(() => api.get<any[]>("/ana/datasets", { q: dq || undefined }), [dq]);
  return (
    <div className="col gap-lg">
      <div className="row">
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search your datasets"
          style={{ flex: 1 }}
        />
        <Button variant="primary" onClick={() => setAdding(true)}>
          Add dataset
        </Button>
      </div>
      <AsyncView state={list}>
        {(rows) =>
          rows.length ? (
            <div className="grid g3">
              {rows.map((d) => (
                <Link key={d.id} to={`/analysis/datasets/${d.id}`} className="tile">
                  <div className="between">
                    <Badge>{titleCase(d.classification)}</Badge>
                    <span className="muted small">{d.role === "owner" ? "Yours" : "Shared with you"}</span>
                  </div>
                  <h3 style={{ margin: "10px 0 4px" }}>{d.name}</h3>
                  <div className="muted small">
                    {fmtNum(d.rows, 0)} rows · {d.columns} columns · version {d.current_version}
                  </div>
                  <div className="muted small mt-sm">Updated {fmtRel(d.updated_at)}</div>
                </Link>
              ))}
            </div>
          ) : (
            <Empty
              title={dq ? "No dataset matches" : "No datasets yet"}
              action={
                !dq ? (
                  <Button variant="primary" onClick={() => setAdding(true)}>
                    Add your first dataset
                  </Button>
                ) : undefined
              }
            >
              Add a spreadsheet and the platform will tell you what is in it, what is wrong with it, and what it shows.
            </Empty>
          )
        }
      </AsyncView>
      {adding && <AddDataset onClose={() => setAdding(false)} />}
    </div>
  );
}

/* ───── Calculators that need no dataset ───── */
function useCalc(path: string) {
  const toast = useToast();
  const [res, setRes] = useState<any>(null);
  const a = useAction(
    async (b: any) => {
      const r: any = await api.post(`/ana/finance/${path}`, b);
      setRes(r.result);
    },
    { onError: toast.fail },
  );
  return { res, run: a.run, busy: a.busy };
}
const nums = (s: string) =>
  s
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
function Calculators() {
  const [part, setPart] = useState("ratios");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "ratios", label: "Financial ratios" },
          { value: "cash", label: "Investment appraisal" },
          { value: "loan", label: "Loan schedule" },
          { value: "be", label: "Break-even" },
        ]}
      />
      {part === "ratios" && <Ratios />}
      {part === "cash" && <Cash />}
      {part === "loan" && <Loan />}
      {part === "be" && <BreakEven />}
    </div>
  );
}
const RATIO_FIELDS: [string, string][] = [
  ["revenue", "Revenue"],
  ["cogs", "Cost of sales"],
  ["opex", "Operating expenses"],
  ["salaries", "Salaries"],
  ["interest", "Interest paid"],
  ["tax", "Tax"],
  ["net_income", "Net profit (if known)"],
  ["cash", "Cash"],
  ["receivables", "Receivables"],
  ["inventory", "Inventory"],
  ["current_assets", "Current assets"],
  ["current_liabilities", "Current liabilities"],
  ["total_assets", "Total assets"],
  ["total_liabilities", "Total liabilities"],
  ["equity", "Equity"],
  ["payables", "Payables"],
];
function Ratios() {
  const c = useCalc("ratios");
  const [v, setV] = useState<Record<string, string>>({});
  const [days, setDays] = useState(365);
  const values = Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== "")
      .map(([k, x]) => [k, Number(x)]),
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Statement figures"
        sub="Enter what you have. Ratios that need a missing figure are listed rather than guessed."
      >
        <div className="col gap">
          <div className="grid g2">
            {RATIO_FIELDS.map(([k, l]) => (
              <TextInput
                key={k}
                label={l}
                inputMode="decimal"
                value={v[k] || ""}
                onChange={(e) => setV({ ...v, [k]: e.target.value })}
              />
            ))}
          </div>
          <NumberInput
            label="Days in the period"
            value={days}
            min={28}
            max={366}
            onChange={(x) => setDays(Number(x))}
          />
          <div>
            <Button
              variant="primary"
              loading={c.busy}
              disabled={!Object.keys(values).length}
              onClick={() => c.run({ values, days })}
            >
              Calculate
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Ratios">{c.res ? <ResultView data={c.res} /> : <Empty title="No result yet" />}</Card>
    </div>
  );
}
function Cash() {
  const c = useCalc("cash-projection");
  const [flows, setFlows] = useState("");
  const [rate, setRate] = useState("0.12");
  const f = nums(flows);
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Is this investment worth it?"
        sub="Enter the cash flow for each year. Start with the money going out as a negative number."
      >
        <div className="col gap">
          <TextArea
            mono
            value={flows}
            onChange={(e) => setFlows(e.target.value)}
            placeholder="-500000 150000 180000 200000 220000"
          />
          <TextInput
            label="Discount rate"
            hint="0.12 means 12% a year"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
          <div>
            <Button
              variant="primary"
              loading={c.busy}
              disabled={f.length < 2 || f.some(isNaN)}
              onClick={() => c.run({ flows: f, rate: Number(rate) })}
            >
              Appraise
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">{c.res ? <ResultView data={c.res} /> : <Empty title="No result yet" />}</Card>
    </div>
  );
}
function Loan() {
  const c = useCalc("amortisation");
  const [f, setF] = useState({ principal: "", rate: "", periods: "", per_year: 12 });
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Loan repayments">
        <div className="col gap">
          <TextInput
            label="Amount borrowed (KES)"
            inputMode="decimal"
            value={f.principal}
            onChange={(e) => setF({ ...f, principal: e.target.value })}
          />
          <TextInput
            label="Yearly interest rate"
            hint="0.14 means 14%"
            inputMode="decimal"
            value={f.rate}
            onChange={(e) => setF({ ...f, rate: e.target.value })}
          />
          <div className="grid g2">
            <TextInput
              label="Number of payments"
              inputMode="numeric"
              value={f.periods}
              onChange={(e) => setF({ ...f, periods: e.target.value })}
            />
            <Select
              label="Paid"
              value={String(f.per_year)}
              onChange={(v) => setF({ ...f, per_year: Number(v) })}
              options={[
                { value: "12", label: "Monthly" },
                { value: "4", label: "Quarterly" },
                { value: "2", label: "Twice a year" },
                { value: "1", label: "Yearly" },
              ]}
            />
          </div>
          <div>
            <Button
              variant="primary"
              loading={c.busy}
              disabled={!f.principal || !f.rate || !f.periods}
              onClick={() =>
                c.run({
                  principal: Number(f.principal),
                  annual_rate: Number(f.rate),
                  periods: Number(f.periods),
                  per_year: f.per_year,
                })
              }
            >
              Work out the schedule
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Schedule">{c.res ? <ResultView data={c.res} /> : <Empty title="No result yet" />}</Card>
    </div>
  );
}
function BreakEven() {
  const c = useCalc("break-even");
  const [f, setF] = useState({ fixed: "", price: "", variable: "", target: "0", expected: "" });
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Break-even">
        <div className="col gap">
          <TextInput
            label="Fixed costs for the period (KES)"
            inputMode="decimal"
            value={f.fixed}
            onChange={(e) => setF({ ...f, fixed: e.target.value })}
          />
          <div className="grid g2">
            <TextInput
              label="Selling price per unit"
              inputMode="decimal"
              value={f.price}
              onChange={(e) => setF({ ...f, price: e.target.value })}
            />
            <TextInput
              label="Variable cost per unit"
              inputMode="decimal"
              value={f.variable}
              onChange={(e) => setF({ ...f, variable: e.target.value })}
            />
          </div>
          <div className="grid g2">
            <TextInput
              label="Profit you want (optional)"
              inputMode="decimal"
              value={f.target}
              onChange={(e) => setF({ ...f, target: e.target.value })}
            />
            <TextInput
              label="Units you expect to sell (optional)"
              inputMode="numeric"
              value={f.expected}
              onChange={(e) => setF({ ...f, expected: e.target.value })}
            />
          </div>
          <div>
            <Button
              variant="primary"
              loading={c.busy}
              disabled={!f.fixed || !f.price || !f.variable}
              onClick={() =>
                c.run({
                  fixed: Number(f.fixed),
                  price: Number(f.price),
                  variable: Number(f.variable),
                  target_profit: Number(f.target) || 0,
                  expected_units: f.expected ? Number(f.expected) : undefined,
                })
              }
            >
              Calculate
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">{c.res ? <ResultView data={c.res} /> : <Empty title="No result yet" />}</Card>
    </div>
  );
}

/* ───── Spreadsheet tools ───── */
function SheetTools() {
  const toast = useToast();
  const [formula, setFormula] = useState("");
  const [cells, setCells] = useState("");
  const [res, setRes] = useState<any>(null);
  const [file, setFile] = useState<File | null>(null);
  const [aud, setAud] = useState<any>(null);
  const evalF = useAction(
    async () => {
      const m: Record<string, number | string> = {};
      for (const line of cells
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)) {
        const [k, ...r] = line.split(/[=:]/);
        const v = r.join("=").trim();
        if (k && v !== "") m[k.trim().toUpperCase()] = isNaN(Number(v)) ? v : Number(v);
      }
      setRes(await api.post("/ana/formulas/evaluate", { formula, cells: m }));
    },
    { onError: toast.fail },
  );
  const audit = useAction(async () => setAud(await api.upload("/ana/spreadsheet/audit", file!)), {
    onError: toast.fail,
  });
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Try a formula"
        sub="Type a spreadsheet formula and the values of the cells it uses, and see the answer."
      >
        <div className="col gap">
          <TextInput
            label="Formula"
            value={formula}
            onChange={(e) => setFormula(e.target.value)}
            placeholder="=SUM(A1:A3)*B1"
          />
          <TextArea
            mono
            label="Cell values, one per line"
            value={cells}
            onChange={(e) => setCells(e.target.value)}
            placeholder={"A1 = 10\nA2 = 20\nA3 = 30\nB1 = 1.16"}
          />
          <div>
            <Button variant="primary" loading={evalF.busy} disabled={!formula.trim()} onClick={() => evalF.run()}>
              Calculate
            </Button>
          </div>
          {res && <ResultView data={res} />}
        </div>
      </Card>
      <Card
        title="Check a workbook"
        sub="Upload an Excel file to look for formula errors, numbers typed over formulas, broken ranges and hidden content."
      >
        <div className="col gap">
          <DropZone accept=".xlsx,.xlsm" title="Drop an Excel workbook" onFile={setFile} file={file} />
          <div>
            <Button variant="primary" loading={audit.busy} disabled={!file} onClick={() => audit.run()}>
              Audit workbook
            </Button>
          </div>
          {aud && <ResultView data={aud} />}
        </div>
      </Card>
    </div>
  );
}

/* ───── Learn ───── */
function Learn() {
  const [term, setTerm] = useState("");
  const dt = useDebounced(term, 300);
  const g = useAsync(() => api.get<any>("/ana/glossary", { term: dt || undefined }), [dt]);
  return (
    <div className="col gap-lg">
      <Card
        title="Statistics in plain words"
        sub="Look up a term such as “p-value”, “confidence interval” or “standard deviation”."
      >
        <TextInput value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search for a term" />
      </Card>
      <AsyncView state={g}>
        {(d) => (
          <Card>
            <ResultView data={d} />
          </Card>
        )}
      </AsyncView>
    </div>
  );
}

/* ───── Reports and verification across all datasets ───── */
function Library() {
  const toast = useToast();
  const reports = useAsync(() => api.get<any[]>("/ana/reports"), []);
  const dash = useAsync(() => api.get<any[]>("/ana/dashboards"), []);
  const [file, setFile] = useState<File | null>(null);
  const [ver, setVer] = useState<any>(null);
  const verify = useAction(async () => setVer(await api.upload("/ana/bundles/verify", file!)), { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card title="Reports">
          <AsyncView state={reports}>
            {(rows) => (
              <Table
                compact
                rows={rows}
                rowKey={(r: any) => r.id}
                empty="No reports yet. Build one from a dataset's Reports tab."
                cols={[
                  { key: "t", head: "Report", render: (r: any) => <b>{r.title}</b> },
                  { key: "f", head: "Format", render: (r: any) => titleCase(r.format) },
                  { key: "w", head: "Created", render: (r: any) => fmtRel(r.created_at) },
                  {
                    key: "d",
                    head: "Dataset",
                    render: (r: any) =>
                      r.dataset_id ? <Link to={`/analysis/datasets/${r.dataset_id}`}>Open</Link> : "",
                  },
                ]}
              />
            )}
          </AsyncView>
        </Card>
        <Card title="Dashboards">
          <AsyncView state={dash}>
            {(rows) => (
              <Table
                compact
                rows={rows}
                rowKey={(r: any) => r.id}
                empty="No dashboards yet."
                cols={[
                  { key: "t", head: "Dashboard", render: (r: any) => <b>{r.name}</b> },
                  { key: "n", head: "Tiles", num: true, render: (r: any) => (r.tiles || []).length },
                  {
                    key: "d",
                    head: "Dataset",
                    render: (r: any) => <Link to={`/analysis/datasets/${r.dataset_id}`}>Open</Link>,
                  },
                ]}
              />
            )}
          </AsyncView>
        </Card>
      </div>
      <Card
        title="Check a proof package"
        sub="Upload a package that someone sent you, to confirm none of its files have been altered since it was made."
      >
        <div className="col gap">
          <DropZone accept=".zip" title="Drop a proof package" onFile={setFile} file={file} />
          <div>
            <Button variant="primary" loading={verify.busy} disabled={!file} onClick={() => verify.run()}>
              Check
            </Button>
          </div>
          {ver && <ResultView data={ver} />}
        </div>
      </Card>
    </div>
  );
}

export default function AnalysisPage() {
  useTitle("Analysis");
  const [tab, setTab] = useState("datasets");
  return (
    <div className="page">
      <PageHead
        eyebrow="Analysis"
        title="Data analysis"
        lead="Bring a spreadsheet; find out what is in it, what is wrong with it, what it shows, and what to do next. Every result can be repeated and checked."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "datasets", label: "Datasets" },
          { id: "library", label: "Reports & dashboards" },
          { id: "money", label: "Financial calculators" },
          { id: "sheets", label: "Spreadsheet tools" },
          { id: "learn", label: "Plain-language guide" },
        ]}
      />
      <div className="mt-lg">
        {tab === "datasets" && <Datasets />}
        {tab === "library" && <Library />}
        {tab === "money" && <Calculators />}
        {tab === "sheets" && <SheetTools />}
        {tab === "learn" && <Learn />}
      </div>
    </div>
  );
}
export { Alert };
