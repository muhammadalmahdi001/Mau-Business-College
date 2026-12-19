// A60 RPT001-RPT036 — run an institutional report for a period with filters, read how it is calculated, download the rows, see earlier versions and compare two of them, and manage reporting periods.
// Real routes (under /registry-rpt40): GET /catalogue, POST /run/:key, GET /periods, POST /periods, POST /periods/:code/remove, GET /filters/operators, GET /calculation/:key,
// GET /versions/:key, GET /versions/:key/compare?a=&b=.
import { useEffect, useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  DataTable,
  Hint,
  Toggle,
  asArr,
  bool,
  num,
  rec,
  saveCsv,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, RowGrid, Select, State, listIn, plainFacts } from "../ui60";

const B = "/registry-rpt40";
const REPORT_WORDS: Record<string, { name: string; about: string }> = {
  "integration-health": {
    name: "Integration health",
    about: "How the connected outside services are behaving.",
  },
  "security-audit": { name: "Security audit", about: "Sign-ins, lock-outs and sensitive actions." },
  "accessibility-audit": {
    name: "Accessibility audit",
    about: "How well the platform meets accessibility checks.",
  },
  "data-quality": { name: "Data quality", about: "Missing, duplicate and out-of-range records." },
  "quality-improvement": {
    name: "Quality improvement",
    about: "Findings, actions and how fast they close.",
  },
  appeals: { name: "Appeals", about: "Appeals received, decided and overturned." },
};
const PERIOD_WORDS: Record<string, string> = {
  last_7_days: "Last 7 days",
  last_30_days: "Last 30 days",
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  this_financial_year: "This financial year",
  last_financial_year: "Last financial year",
  year_to_date: "Year to date",
};
const OP_WORDS: Record<string, string> = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  contains: "contains",
  gte: "is at least",
  lte: "is at most",
  between: "is between",
};
export const reportName = (k: string) =>
  REPORT_WORDS[k]?.name ?? k.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
const dateOnly = (v: unknown) =>
  v ? new Date(str(v)).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";

/* ---------- versions ---------- */
function Versions({ reportKey }: { reportKey: string }) {
  const q = useGet<unknown>(`${B}/versions/${encodeURIComponent(reportKey)}`);
  const cmp = useCall<Rec>();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const rows = listIn(q.data);
  const opts = rows.map((r) => ({
    id: String(num(r.version)),
    label: `Version ${num(r.version)} · ${stampOf(r.createdAt)}`,
  }));
  return (
    <Block
      title="Earlier versions"
      hint="A new version is saved when the figures or the settings change. The same report run twice does not make a second version."
    >
      <Loaded q={q}>
        {() => (
          <>
            <DataTable
              caption="Versions of this report"
              rows={rows}
              rowKey={(r) => String(num(r.version))}
              pageSize={6}
              empty="No versions have been saved yet. Run the report first."
              columns={[
                {
                  key: "v",
                  head: "Version",
                  cell: (r) => `v${num(r.version)}`,
                  sort: (r) => num(r.version),
                },
                {
                  key: "w",
                  head: "Saved",
                  cell: (r) => stampOf(r.createdAt),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "n",
                  head: "Rows",
                  cell: (r) => num(r.rowCount),
                  align: "right",
                  sort: (r) => num(r.rowCount),
                },
              ]}
            />
            {rows.length >= 2 && (
              <div className="flex flex-wrap items-end gap-3">
                <Select
                  label="Compare"
                  value={a}
                  onChange={setA}
                  options={opts}
                  none="Choose a version…"
                />
                <Select
                  label="with"
                  value={b}
                  onChange={setB}
                  options={opts}
                  none="Choose a version…"
                />
                <Go
                  quiet
                  disabled={!a || !b || a === b}
                  busy={cmp.busy}
                  onClick={() =>
                    cmp.call(`${B}/versions/${encodeURIComponent(reportKey)}/compare?a=${a}&b=${b}`)
                  }
                >
                  Compare
                </Go>
              </div>
            )}
            {cmp.err && <Banner tone="danger">{cmp.err}</Banner>}
            {cmp.data && (
              <dl className="divide-y divide-line border border-line bg-white text-sm">
                {plainFacts(cmp.data).map((f) => (
                  <div key={f.k} className="flex justify-between gap-3 p-2">
                    <dt className="text-ink/60">{f.k}</dt>
                    <dd className="font-medium">{f.v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </Loaded>
    </Block>
  );
}

/* ---------- run ---------- */
function Runner() {
  const cat = useGet<unknown>(`${B}/catalogue`);
  const per = useGet<Rec>(`${B}/periods`);
  const ops = useGet<unknown>(`${B}/filters/operators`);
  const run = useCall<Rec>();
  const [key, setKey] = useState("");
  const [period, setPeriod] = useState("");
  const [filters, setFilters] = useState<Record<string, string>[]>([]);
  const [note, setNote] = useState(true);
  const reports = listIn(cat.data).map((r) => pick(r, "key"));
  const presets = asArr<Rec>(per.data, "presets").map((p) => ({
    id: pick(p, "code"),
    label: PERIOD_WORDS[pick(p, "code")] ?? pick(p, "code"),
  }));
  const custom = asArr<Rec>(per.data, "custom").map((p) => ({
    id: pick(p, "code"),
    label: pick(p, "label"),
  }));
  const cur = rec(rec(per.data).current);
  const operators = (Array.isArray(ops.data) ? ops.data : asArr<string>(ops.data, "operators")).map(
    String,
  );
  useEffect(() => {
    if (!period && cur.code) setPeriod(str(cur.code));
  }, [period, cur.code]);
  const table = rec(run.data?.table ?? run.data);
  const columns = asArr<Rec>(table, "columns").map((c) => ({
    key: str(c.key),
    label: str(c.label, str(c.key)),
  }));
  const rows = asArr<Rec>(table, "rows");
  const calc = rec(run.data?.calculation);
  const body = {
    ...(period ? { period } : {}),
    filters: filters
      .filter((f) => f.field)
      .map((f) => ({
        field: f.field.trim(),
        op: f.op || "eq",
        value:
          f.op === "in"
            ? (f.value ?? "")
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean)
            : f.op === "between"
              ? (f.value ?? "").split(",").map((x) => x.trim())
              : /^-?\d+(\.\d+)?$/.test((f.value ?? "").trim())
                ? Number(f.value)
                : (f.value ?? "").trim(),
      })),
  };
  const badBetween = filters.some(
    (f) => f.op === "between" && (f.value ?? "").split(",").length !== 2,
  );
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Reports" value={reports.length} />
        <Figure
          label="Period now"
          value={str(cur.label) || PERIOD_WORDS[str(cur.code)] || "Last 30 days"}
        />
        <Figure label="Custom periods" value={custom.length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <FormCard
          title="Choose a report"
          submit="Run report"
          busy={run.busy}
          err={run.err}
          disabled={!key || badBetween}
          onSubmit={() => run.call(`${B}/run/${encodeURIComponent(key)}`, "POST", body)}
        >
          <Loaded q={cat}>
            {() => (
              <ul className="space-y-1" role="radiogroup" aria-label="Report">
                {reports.map((r) => (
                  <li key={r}>
                    <label
                      className={`flex cursor-pointer items-start gap-2 border p-2 text-sm ${key === r ? "border-navy bg-cream" : "border-line bg-white"}`}
                    >
                      <input
                        type="radio"
                        name="a60-report"
                        className="mt-1"
                        checked={key === r}
                        onChange={() => setKey(r)}
                      />
                      <span>
                        <span className="font-medium">{reportName(r)}</span>
                        <span className="block text-xs text-ink/60">
                          {REPORT_WORDS[r]?.about ?? ""}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </Loaded>
          <Select
            label="Period"
            value={period}
            onChange={setPeriod}
            options={[...presets, ...custom]}
          />
          <RowGrid
            label="Only include rows where"
            columns={[
              { key: "field", head: "Column", placeholder: columns[0]?.key ?? "status" },
              {
                key: "op",
                head: "Is",
                type: "select",
                options: (operators.length ? operators : Object.keys(OP_WORDS)).map((o) => ({
                  id: o,
                  label: OP_WORDS[o] ?? o,
                })),
              },
              { key: "value", head: "Value", placeholder: "closed" },
            ]}
            rows={filters}
            onChange={setFilters}
            blank={{ field: "", op: "eq", value: "" }}
            max={8}
            addLabel="Add a filter"
          />
          {badBetween && <Hint>“Is between” needs two values separated by a comma.</Hint>}
          {columns.length > 0 && (
            <Hint>Columns in this report: {columns.map((c) => c.key).join(", ")}.</Hint>
          )}
        </FormCard>
        <div className="space-y-3">
          {!run.data && !run.busy && (
            <Aside>Choose a report and press Run. Every run is recorded in the access log.</Aside>
          )}
          {run.data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg">{str(table.title) || reportName(key)}</h3>
                  <p className="text-xs text-ink/60">
                    {rows.length} rows · made {stampOf(table.generatedAt)}
                    {str(rec(run.data).periodLabel) ? ` · ${str(rec(run.data).periodLabel)}` : ""}
                  </p>
                </div>
                <Go
                  quiet
                  disabled={!rows.length}
                  onClick={() =>
                    saveCsv(
                      `${key}-${period || "report"}.csv`,
                      columns.map((c) => c.label),
                      rows.map((r) =>
                        columns.map((c) =>
                          typeof r[c.key] === "object"
                            ? JSON.stringify(r[c.key])
                            : (r[c.key] as string | number | null),
                        ),
                      ),
                    )
                  }
                >
                  Download as a spreadsheet
                </Go>
              </div>
              {str(table.note) && <Banner>{str(table.note)}</Banner>}
              <DataTable
                caption={str(table.title) || reportName(key)}
                rows={rows}
                rowKey={(_, i) => String(i)}
                pageSize={10}
                empty="No rows for this period and these filters."
                columns={columns.map((c) => ({
                  key: c.key,
                  head: c.label,
                  cell: (r: Rec) =>
                    typeof r[c.key] === "boolean"
                      ? r[c.key]
                        ? "Yes"
                        : "No"
                      : str(r[c.key]) || "—",
                  sort: (r: Rec) => str(r[c.key]),
                }))}
              />
              <Toggle label="Show how this is calculated" on={note} onChange={setNote} />
              {note && Object.keys(calc).length > 0 && (
                <div className="border-l-4 border-navy/40 bg-cream/50 p-3 text-sm">
                  <p className="font-medium">How it is calculated</p>
                  <p className="mt-1 whitespace-pre-wrap">{str(calc.formula)}</p>
                  {asArr<string>(calc, "sources").length > 0 && (
                    <p className="mt-1 text-xs text-ink/60">
                      Built from: {asArr<string>(calc, "sources").join(", ")}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {key && run.data && <Versions reportKey={key} />}
      <Hint>
        Download as PDF or Excel is available from the report page of the examinations office.
      </Hint>
    </div>
  );
}

/* ---------- periods ---------- */
function Periods() {
  const q = useGet<Rec>(`${B}/periods`);
  const act = useAction(q.reload);
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [current, setCurrent] = useState(false);
  const presets = asArr<Rec>(q.data, "presets");
  const custom = asArr<Rec>(q.data, "custom");
  const cur = rec(rec(q.data).current);
  const problems: string[] = [];
  if (!/^[a-z0-9_-]{3,30}$/i.test(code.trim()))
    problems.push("The code needs 3 to 30 letters, digits, dashes or underscores.");
  if (label.trim().length < 3) problems.push("Give the period a label.");
  if (!from || !to) problems.push("Choose both dates.");
  else if (to < from) problems.push("It must end after it starts.");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <FigureRow>
            <Figure
              label="Period in use by default"
              value={str(cur.label) || PERIOD_WORDS[str(cur.code)] || "—"}
              hint={cur.from ? `${dateOnly(cur.from)} to ${dateOnly(cur.to)}` : undefined}
            />
            <Figure label="Ready-made periods" value={presets.length} />
            <Figure label="Your own periods" value={custom.length} />
          </FigureRow>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Block title="Ready-made periods" hint="These move with today's date.">
            <DataTable
              caption="Ready-made periods"
              rows={presets}
              rowKey={(r) => pick(r, "code")}
              empty="None."
              pageSize={10}
              columns={[
                {
                  key: "n",
                  head: "Period",
                  cell: (r) => PERIOD_WORDS[pick(r, "code")] ?? pick(r, "code"),
                },
                { key: "f", head: "From", cell: (r) => dateOnly(r.from) },
                { key: "t", head: "To", cell: (r) => dateOnly(r.to) },
              ]}
            />
          </Block>
          <Block title="Your periods" hint="Terms, intakes or financial years of your own.">
            <ItemList
              rows={custom}
              empty="You have not added a period."
              title={(r) => pick(r, "label")}
              status={(r) => (bool(r.isCurrent) ? "default" : "")}
              meta={(r) => [
                { k: "Code", v: pick(r, "code") },
                { k: "From", v: dateOnly(r.startsOn) },
                { k: "To", v: dateOnly(r.endsOn) },
              ]}
              actions={(r) => (
                <TwoStep
                  label="Remove"
                  danger
                  sure="Yes, remove"
                  onYes={() =>
                    act.run(
                      `${B}/periods/${encodeURIComponent(pick(r, "code"))}/remove`,
                      "POST",
                      undefined,
                      "Period removed.",
                    )
                  }
                />
              )}
            />
          </Block>
        </div>
        <FormCard
          title="Add a period"
          submit="Add period"
          busy={act.busy}
          disabled={problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/periods`,
              "POST",
              {
                code: code.trim(),
                label: label.trim(),
                startsOn: from,
                endsOn: to,
                isCurrent: current,
              },
              "Period added.",
            );
            if (ok) {
              setCode("");
              setLabel("");
              setFrom("");
              setTo("");
              setCurrent(false);
            }
          }}
        >
          <Field
            label="Code"
            value={code}
            onChange={setCode}
            required
            max={30}
            hint="Short, no spaces, such as 2026-t2."
          />
          <Field
            label="Label"
            value={label}
            onChange={setLabel}
            required
            max={80}
            hint="What people see, such as Term 2, 2026."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts" type="date" value={from} onChange={setFrom} required />
            <Field label="Ends" type="date" value={to} onChange={setTo} required />
          </div>
          <Toggle label="Use as the default period" on={current} onChange={setCurrent} />
          {problems.length > 0 && <Hint>{problems[0]}</Hint>}
        </FormCard>
      </div>
      <State tone="neutral">Only administrators can add or remove periods.</State>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

export default function ReportRunner() {
  const [part, setPart] = useState<"run" | "periods">("run");
  const parts = useMemo(
    () => [
      { id: "run" as const, label: "Run a report" },
      { id: "periods" as const, label: "Periods" },
    ],
    [],
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Reports">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "run" ? <Runner /> : <Periods />}
    </div>
  );
}
