// B3 HRM-024 — pick an HR report, filter it, read it on screen or download it as CSV.
// Routes called: GET /registry-b3-hr/reports, /reports/departments, /reports/runs, /reports/:key, /reports/:key/csv
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { DataTable, Empty, Hint, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Figure, FigureRow } from "../ui56";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-hr";
type Entry = { key: string; title: string; about: string };
type Report = {
  key: string;
  title: string;
  about: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
  summary: { label: string; value: string | number | null }[];
};
type Run = { id: string; report: string; rows: number; exported: boolean; by: string; at: string };

export default function HrReportsScreen() {
  const [tab, setTab] = useState("run");
  return (
    <div className="space-y-4">
      <PageHeader
        title="HR reports"
        intro="Pick a report, narrow it if you need to, and read it here or download it. Every run and download is recorded."
      />
      <Tabs
        label="HR reports"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "run", label: "Run a report" },
          { id: "history", label: "Who ran what" },
        ]}
      />
      {tab === "run" && (
        <TabPanel id="run">
          <Runner />
        </TabPanel>
      )}
      {tab === "history" && (
        <TabPanel id="history">
          <History />
        </TabPanel>
      )}
    </div>
  );
}

function Runner() {
  const catalogue = useGet<Entry[]>(`${BASE}/reports`);
  const depts = useGet<string[]>(`${BASE}/reports/departments`);
  const [key, setKey] = useState("");
  const [department, setDepartment] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [shown, setShown] = useState<{ key: string; qs: string } | null>(null);
  const qs = new URLSearchParams({
    ...(department ? { department } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  }).toString();
  const bad = from && to && from > to ? "The start date is after the end date." : "";
  return (
    <>
      <Card title="Choose a report">
        <Loaded q={catalogue} empty={<Empty>No reports are available.</Empty>}>
          {(rows) => (
            <div className="space-y-3">
              <SelectField
                label="Report"
                value={key}
                onChange={(v) => {
                  setKey(v);
                  setShown(null);
                }}
                blank="Choose a report…"
                options={rows.map((r) => ({ id: r.key, label: r.title }))}
                hint={rows.find((r) => r.key === key)?.about}
              />
              <Loaded q={depts}>
                {(d) => (
                  <SelectField
                    label="Department"
                    value={department}
                    onChange={setDepartment}
                    blank="Whole institution"
                    options={d.map((x) => ({ id: x, label: x }))}
                  />
                )}
              </Loaded>
              <div className="grid gap-3 sm:grid-cols-2">
                <DateBox
                  label="From"
                  value={from}
                  onChange={setFrom}
                  hint="Used by turnover and attendance."
                />
                <DateBox label="To" value={to} onChange={setTo} />
              </div>
              {bad && (
                <p role="alert" className="text-sm text-red-700">
                  {bad}
                </p>
              )}
              <ActionButton
                disabled={!key || !!bad}
                why={!key ? "Choose a report first." : bad}
                onClick={() => setShown({ key, qs })}
              >
                Show report
              </ActionButton>
            </div>
          )}
        </Loaded>
      </Card>
      {shown && <Result reportKey={shown.key} qs={shown.qs} />}
    </>
  );
}

function Result({ reportKey, qs }: { reportKey: string; qs: string }) {
  const q = useGet<Report>(`${BASE}/reports/${reportKey}${qs ? `?${qs}` : ""}`, [reportKey, qs]);
  const [err, setErr] = useState("");
  const download = async () => {
    setErr("");
    try {
      const out = await apiFetch<{ filename: string; csv: string }>(
        `${BASE}/reports/${reportKey}/csv${qs ? `?${qs}` : ""}`,
      );
      const url = URL.createObjectURL(new Blob([out.csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr((e as Error).message || "Could not prepare the download.");
    }
  };
  return (
    <Loaded q={q}>
      {(r) => (
        <Card
          title={r.title}
          action={
            <ActionButton kind="plain" onClick={() => void download()}>
              Download CSV
            </ActionButton>
          }
        >
          <FigureRow>
            {r.summary.map((s) => (
              <Figure key={s.label} label={s.label} value={s.value ?? "—"} />
            ))}
          </FigureRow>
          <div className="mt-3">
            {r.rows.length === 0 ? (
              <Empty>Nothing matches these filters.</Empty>
            ) : (
              <DataTable
                caption={r.title}
                rows={r.rows}
                rowKey={(_, i) => String(i)}
                columns={r.columns.map((c) => ({
                  key: c.key,
                  head: c.label,
                  cell: (row: Record<string, string | number | null>) => row[c.key] ?? "—",
                  sort: (row: Record<string, string | number | null>) => row[c.key] ?? "",
                }))}
              />
            )}
          </div>
          <Notice err={err} />
        </Card>
      )}
    </Loaded>
  );
}

function History() {
  const runs = useGet<Run[]>(`${BASE}/reports/runs`);
  return (
    <Loaded q={runs} empty={<Empty>No report has been run yet.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No report has been run yet.</Empty>
        ) : (
          <>
            <Hint>The last 100 runs. Downloads are marked.</Hint>
            <DataTable
              caption="Report runs"
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                { key: "at", head: "When", cell: (r) => when(r.at), sort: (r) => r.at },
                { key: "by", head: "Run by", cell: (r) => r.by, sort: (r) => r.by },
                { key: "report", head: "Report", cell: (r) => r.report },
                {
                  key: "rows",
                  head: "Rows",
                  cell: (r) => r.rows,
                  align: "right",
                  sort: (r) => r.rows,
                },
                { key: "exp", head: "Downloaded", cell: (r) => (r.exported ? "Yes" : "No") },
              ]}
            />
          </>
        )
      }
    </Loaded>
  );
}
