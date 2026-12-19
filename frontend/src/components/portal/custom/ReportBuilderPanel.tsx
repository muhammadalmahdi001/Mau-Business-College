// A60 EXTN010 — report builder: choose what to report on, tick the columns, add filters in plain words, pick a sort, save it, run it and download the rows.
// Real routes (under /registry-extn44): GET /report-entities, GET|POST /reports, GET /reports/:id/run?limit=, DELETE /reports/:id.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, DataTable, Hint, Toggle, asArr, bool, saveCsv, str, type Rec } from "../ui57";
import { Go, ItemList, idOf, pick, stampOf } from "../ui59";
import { Block, FormCard, RowGrid, Select, TickGroup, listIn } from "../ui60";

const B = "/registry-extn44";
const OPS = [
  { id: "eq", label: "is" },
  { id: "ne", label: "is not" },
  { id: "contains", label: "contains" },
  { id: "gt", label: "is more than" },
  { id: "gte", label: "is at least" },
  { id: "lt", label: "is less than" },
  { id: "lte", label: "is at most" },
  { id: "in", label: "is one of (comma list)" },
];
const ENTITY_WORDS: Record<string, string> = {
  students: "Students",
  courses: "Courses",
  enrolments: "Enrolments",
  submissions: "Submissions",
};
const COLUMN_WORDS: Record<string, string> = {
  regNo: "Registration number",
  fullName: "Full name",
  intake: "Intake",
  programmeId: "Programme",
  status: "Status",
  title: "Title",
  code: "Code",
  unitId: "Unit",
  createdAt: "Created",
  studentId: "Student",
  semester: "Term",
  finalGrade: "Final grade",
  assignmentId: "Assignment",
  studentUserId: "Student",
  score: "Score",
  isLate: "Late",
  submittedAt: "Submitted",
};
const colWord = (c: string) => COLUMN_WORDS[c] ?? c;

function Results({ report, onClose }: { report: Rec; onClose: () => void }) {
  const run = useGet<Rec>(`${B}/reports/${encodeURIComponent(idOf(report))}/run?limit=500`);
  const cols = asArr<string>(run.data, "columns").map(String);
  const rows = asArr<Rec>(run.data, "rows");
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <Loaded q={run}>
        {() => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                {rows.length === 500
                  ? "The first 500 rows are shown."
                  : rows.length === 1
                    ? "1 row."
                    : `${rows.length} rows.`}
              </p>
              <div className="flex gap-2">
                <Go
                  quiet
                  onClick={() =>
                    saveCsv(
                      `${pick(report, "name").replace(/\W+/g, "-").toLowerCase() || "report"}.csv`,
                      cols.map(colWord),
                      rows.map((r) =>
                        cols.map((c) =>
                          typeof r[c] === "object"
                            ? JSON.stringify(r[c])
                            : (r[c] as string | number | null),
                        ),
                      ),
                    )
                  }
                  disabled={!rows.length}
                >
                  Download rows
                </Go>
                <Go quiet onClick={onClose}>
                  Close
                </Go>
              </div>
            </div>
            <DataTable
              caption={`Rows of ${pick(report, "name")}`}
              rows={rows}
              rowKey={(_, i) => String(i)}
              pageSize={10}
              empty="No rows match the filters."
              columns={cols.map((c) => ({
                key: c,
                head: colWord(c),
                cell: (r: Rec) =>
                  typeof r[c] === "boolean" ? (r[c] ? "Yes" : "No") : str(r[c]) || "—",
                sort: (r: Rec) => str(r[c]),
              }))}
            />
          </>
        )}
      </Loaded>
    </div>
  );
}

export default function ReportBuilderPanel() {
  const ents = useGet<unknown>(`${B}/report-entities`);
  const list = useGet<unknown>(`${B}/reports`);
  const act = useAction(list.reload);
  const probe = useCall<Rec>();
  const [open, setOpen] = useState("");
  const [name, setName] = useState("");
  const [entity, setEntity] = useState("students");
  const [cols, setCols] = useState<string[]>([]);
  const [filters, setFilters] = useState<Record<string, string>[]>([]);
  const [sort, setSort] = useState("");
  const [shared, setShared] = useState(false);
  const entities = listIn(ents.data).map((e) => ({
    entity: pick(e, "entity"),
    columns: asArr<string>(e, "columns").map(String),
  }));
  const current = entities.find((e) => e.entity === entity);
  const available = current?.columns ?? [];
  const reports = listIn(list.data);
  const problems: string[] = [];
  if (name.trim().length < 3) problems.push("Name the report.");
  if (!cols.length) problems.push("Tick at least one column.");
  for (const f of filters)
    if (f.field && !(f.value ?? "").trim())
      problems.push(`The filter on “${colWord(f.field)}” needs a value.`);
  const body = useMemo(
    () => ({
      name: name.trim(),
      entity,
      columns: cols,
      filters: filters
        .filter((f) => f.field)
        .map((f) => ({
          field: f.field,
          op: f.op || "eq",
          value:
            f.op === "in"
              ? (f.value ?? "")
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
              : /^-?\d+(\.\d+)?$/.test((f.value ?? "").trim())
                ? Number(f.value)
                : f.value === "true"
                  ? true
                  : f.value === "false"
                    ? false
                    : (f.value ?? "").trim(),
        })),
      ...(sort ? { sortBy: sort } : {}),
      shared,
    }),
    [name, entity, cols, filters, sort, shared],
  );
  void probe;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Saved reports" value={reports.length} />
        <Figure
          label="Shared with colleagues"
          value={reports.filter((r) => bool(r.shared)).length}
        />
        <Figure label="Things you can report on" value={entities.length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <FormCard
          title="Build a report"
          submit="Save report"
          busy={act.busy}
          disabled={problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/reports`,
              "POST",
              body,
              "Report saved. You can run it from the list.",
            );
            if (ok) {
              setName("");
              setCols([]);
              setFilters([]);
              setSort("");
            }
          }}
        >
          <Field label="Name" value={name} onChange={setName} required max={100} />
          <Loaded q={ents}>
            {() => (
              <>
                <Select
                  label="Report on"
                  value={entity}
                  onChange={(v) => {
                    setEntity(v);
                    setCols([]);
                    setFilters([]);
                    setSort("");
                  }}
                  options={entities.map((e) => ({
                    id: e.entity,
                    label: ENTITY_WORDS[e.entity] ?? e.entity,
                  }))}
                />
                <TickGroup
                  legend="Columns to show"
                  options={available.map((c) => ({ id: c, label: colWord(c) }))}
                  value={cols}
                  onChange={setCols}
                  columns={2}
                />
                <RowGrid
                  label="Only include rows where"
                  columns={[
                    {
                      key: "field",
                      head: "Column",
                      type: "select",
                      options: [
                        { id: "", label: "Choose…" },
                        ...available.map((c) => ({ id: c, label: colWord(c) })),
                      ],
                    },
                    { key: "op", head: "Is", type: "select", options: OPS },
                    { key: "value", head: "Value", placeholder: "open" },
                  ]}
                  rows={filters}
                  onChange={setFilters}
                  blank={{ field: "", op: "eq", value: "" }}
                  max={8}
                  addLabel="Add a filter"
                />
                <Select
                  label="Sort by"
                  value={sort}
                  onChange={setSort}
                  none="No particular order"
                  options={available.map((c) => ({ id: c, label: colWord(c) }))}
                />
              </>
            )}
          </Loaded>
          <Toggle
            label="Share with colleagues"
            on={shared}
            onChange={setShared}
            hint="They can run it but not change or delete it."
          />
          {problems.length > 0 && <Hint>{problems[0]}</Hint>}
        </FormCard>
        <Block title="Your reports and shared ones">
          <Loaded q={list}>
            {() => (
              <ItemList
                rows={reports}
                empty="No reports have been saved."
                title={(r) => pick(r, "name")}
                status={(r) => (bool(r.shared) ? "shared" : "")}
                meta={(r) => [
                  { k: "On", v: ENTITY_WORDS[pick(r, "entity")] ?? pick(r, "entity") },
                  { k: "Columns", v: asArr<string>(r, "columns").map(colWord).join(", ") },
                  { k: "Filters", v: asArr(r, "filters").length },
                  { k: "Saved", v: stampOf(r.createdAt) },
                ]}
                body={(r) =>
                  open === idOf(r) ? <Results report={r} onClose={() => setOpen("")} /> : null
                }
                actions={(r) => (
                  <>
                    <Go onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                      {open === idOf(r) ? "Hide rows" : "Run"}
                    </Go>
                    <TwoStep
                      label="Delete"
                      danger
                      sure="Yes, delete"
                      onYes={() =>
                        act.run(
                          `${B}/reports/${encodeURIComponent(idOf(r))}`,
                          "DELETE",
                          undefined,
                          "Report deleted.",
                        )
                      }
                    />
                  </>
                )}
              />
            )}
          </Loaded>
          {probe.err && <Banner tone="danger">{probe.err}</Banner>}
          <Notice msg={act.msg} err={act.err} />
          <Hint>
            You can keep up to 50 reports. Only the person who made a report can delete it. Every
            run is recorded.
          </Hint>
        </Block>
      </div>
    </div>
  );
}
