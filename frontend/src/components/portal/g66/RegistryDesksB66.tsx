// A66 — Registry desks B. Real routes called here:
//   registry-rpt40 (mount /api/registry-rpt40)
//     GET  /registry-rpt40/catalogue          the reports a person may run
//     GET  /registry-rpt40/calculation/:id    how one report's figure is worked out
//     POST /registry-rpt40/download/:id       download a report as PDF, Excel or CSV
//     GET  /registry-rpt40/runs/failures      scheduled runs that failed
//     GET  /registry-rpt40/runs/:id           what went wrong with one run
//   registry-dex (mount /api/registry-dex)
//     GET  /registry-dex/jobs                 export jobs of the signed-in person (or everyone's with ?all=true)
//     GET  /registry-dex/jobs/:id             one export job
//   registry-data37 (mount /api/registry-data37)
//     GET  /registry-data37/migration/reconciliations   earlier reconciliations
//     POST /registry-data37/migration/reconcile         compare an old system's CSV extracts with this one
//     GET  /registry-data37/sessions/:id                one import session
//   registry-exams (mount /api/registry-exams)
//     GET  /registry-exams/courses/:id/snapshots        saved copies of a course's assessments
//     GET  /registry-exams/snapshots/:id                what one snapshot held
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, PageHeader, bool, label, num, parseCsv, str, type Rec } from "../ui57";
import { Go, ItemList, Panel, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList, TextFile, postDownload, useCourseList } from "../ui61";
import { Strip, countOf, nameFrom, newestFirst, rowsFrom } from "./kit66";

const RPT = "/registry-rpt40";
const DEX = "/registry-dex";
const DATA = "/registry-data37";
const EXM = "/registry-exams";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

/* ------------------------------------------------------------- reports */

const FORMATS = [
  { id: "pdf", label: "PDF (to read or print)" },
  { id: "xlsx", label: "Excel (to work with)" },
  { id: "csv", label: "CSV (plain table)" },
];

function CataloguePanel() {
  const q = useGet<unknown>(`${RPT}/catalogue`);
  const [pick, setPick] = useState("");
  const [format, setFormat] = useState("pdf");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const calc = useGet<unknown>(pick ? `${RPT}/calculation/${pick}` : null);
  const rows = useMemo(() => rowsFrom(q.data, "reports", "catalogue", "items"), [q.data]);
  const chosen = rows.find((r) => str(r.id) === pick || str(r.key) === pick);
  const idOf = (r: Rec) => str(r.id) || str(r.key);
  const download = async () => {
    setBusy(true);
    setErr("");
    try {
      await postDownload(`${RPT}/download/${pick}`, { format }, `report.${format}`);
    } catch (e) {
      setErr((e as Error).message || "The report could not be made.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Select
            label="Report"
            value={pick}
            onChange={setPick}
            none="Choose a report…"
            options={rows.map((r) => ({
              id: idOf(r),
              label: nameFrom(r, "title", "name", "label") || idOf(r),
            }))}
          />
        )}
      </Loaded>
      {pick && (
        <>
          {chosen && nameFrom(chosen, "description", "summary") && (
            <p className="max-w-2xl text-sm text-ink/70">
              {nameFrom(chosen, "description", "summary")}
            </p>
          )}
          <Panel
            title="How the figures are worked out"
            note="Written so a reader can check the sums."
          >
            <Loaded
              q={calc}
              empty={
                <p className="text-sm text-ink/60">
                  No calculation note has been written for this report.
                </p>
              }
            >
              {(d) => {
                const c = rec0(d);
                return (
                  <div className="space-y-2 text-sm">
                    {nameFrom(c, "formula") && (
                      <p className="border border-line bg-cream/60 p-2 font-mono">
                        {nameFrom(c, "formula")}
                      </p>
                    )}
                    {Array.isArray(c.sources) && (c.sources as unknown[]).length > 0 && (
                      <p>
                        Built from:{" "}
                        {(c.sources as unknown[]).map((s) => label(String(s))).join(", ")}.
                      </p>
                    )}
                    {!c.formula && !c.sources && <FactList data={c} />}
                  </div>
                );
              }}
            </Loaded>
          </Panel>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[14rem]">
              <Select label="File type" value={format} onChange={setFormat} options={FORMATS} />
            </div>
            <Go busy={busy} onClick={() => void download()}>
              Download report
            </Go>
            {err && (
              <span role="alert" className="text-sm text-red-700">
                {err}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function FailuresPanel() {
  const q = useGet<unknown>(`${RPT}/runs/failures`);
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? `${RPT}/runs/${open}` : null);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "runs", "failures", "items"), "failedAt", "createdAt"),
    [q.data],
  );
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <Strip
              items={[{ k: "Failed runs", v: rows.length, tone: rows.length ? "danger" : "ok" }]}
            />
            <ItemList
              rows={rows}
              empty="No scheduled report has failed."
              title={(r) => nameFrom(r, "reportTitle", "title", "report", "name") || "Report run"}
              status={(r) => str(r.status) || "failed"}
              tone={() => "danger"}
              meta={(r) => [
                { k: "Failed", v: when(str(r.failedAt) || str(r.createdAt)) },
                { k: "Reason", v: nameFrom(r, "reason", "error", "message") },
                { k: "Tries", v: r.attempts === undefined ? "" : String(num(r.attempts)) },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                  {open === str(r.id) ? "Hide detail" : "See what went wrong"}
                </Go>
              )}
            />
          </>
        )}
      </Loaded>
      {open && (
        <Panel title="Run detail">
          <Loaded q={one}>{(d) => <FactList data={d} />}</Loaded>
        </Panel>
      )}
    </div>
  );
}

export function ReportHubDesk66() {
  const [tab, setTab] = useState("run");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports and failed runs"
        intro="Download a report, read how its figures are worked out and see which scheduled runs failed."
      />
      <Tabs
        label="Report sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "run", label: "Reports" },
          { id: "fail", label: "Failed runs" },
        ]}
      />
      <TabPanel id={tab}>{tab === "run" ? <CataloguePanel /> : <FailuresPanel />}</TabPanel>
    </div>
  );
}

/* ------------------------------------------------------------- exports */

export function ExportJobsDesk66({ everyone }: { everyone: boolean }) {
  const [all, setAll] = useState(false);
  const jobsPath = `${DEX}/jobs`;
  const q = useGet<unknown>(everyone && all ? `${jobsPath}?all=true` : jobsPath, [all]);
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? `${DEX}/jobs/${open}` : null);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "jobs", "items"), "createdAt", "requestedAt"),
    [q.data],
  );
  const running = rows.filter((r) => /queued|running|pending/i.test(str(r.status))).length;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data export jobs"
        intro="Follow exports you asked for and see when each is ready."
      />
      {everyone && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Show everyone's jobs, not only mine
        </label>
      )}
      <Loaded q={q}>
        {() => (
          <>
            <Strip
              items={[
                { k: "Jobs", v: rows.length },
                { k: "Still working", v: running, tone: running ? "warn" : "ok" },
                {
                  k: "Failed",
                  v: rows.filter((r) => /fail|error/i.test(str(r.status))).length,
                  tone: rows.some((r) => /fail|error/i.test(str(r.status))) ? "danger" : "ok",
                },
              ]}
            />
            <ItemList
              rows={rows}
              empty="No export has been asked for."
              title={(r) => label(nameFrom(r, "kind", "type", "name")) || "Export"}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Asked", v: when(str(r.createdAt) || str(r.requestedAt)) },
                { k: "Ready", v: when(str(r.completedAt)) },
                { k: "Rows", v: r.rowCount === undefined ? "" : String(num(r.rowCount)) },
                { k: "Expires", v: when(str(r.expiresAt)) },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                  {open === str(r.id) ? "Hide" : "Details"}
                </Go>
              )}
            />
          </>
        )}
      </Loaded>
      {open && (
        <Panel title="Job detail">
          <Loaded q={one}>{(d) => <FactList data={d} />}</Loaded>
        </Panel>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- migration */

const ENTITIES = [
  { id: "students", label: "Students" },
  { id: "units", label: "Units" },
  { id: "enrollments", label: "Enrolments" },
  { id: "results", label: "Results" },
];

function csvToRecords(text: string): Rec[] {
  const grid = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (grid.length < 2) return [];
  const heads = grid[0].map((h) => h.trim());
  return grid
    .slice(1)
    .map((r) => Object.fromEntries(heads.map((h, i) => [h, (r[i] ?? "").trim()])) as Rec);
}

function ReconcilePanel() {
  const hist = useGet<unknown>(`${DATA}/migration/reconciliations`);
  const [source, setSource] = useState("");
  const [files, setFiles] = useState<Record<string, { name: string; rows: Rec[] }>>({});
  const [openSession, setOpenSession] = useState("");
  const session = useGet<unknown>(openSession ? `${DATA}/sessions/${openSession}` : null);
  const [result, setResult] = useState<unknown>(null);
  const act = useAction(hist.reload);
  const rows = useMemo(
    () =>
      newestFirst(rowsFrom(hist.data, "reconciliations", "history", "items"), "createdAt", "ranAt"),
    [hist.data],
  );
  const chosen = Object.keys(files);
  const why =
    source.trim().length < 2
      ? "Name the old system (two letters or more)."
      : chosen.length === 0
        ? "Choose at least one extract file."
        : Object.values(files).some((f) => f.rows.length === 0)
          ? "A chosen file has no rows. It needs a header line and data."
          : "";
  const run = async () => {
    const extracts = Object.fromEntries(chosen.map((k) => [k, files[k].rows]));
    const ok = await act.run(
      `${DATA}/migration/reconcile`,
      "POST",
      { sourceLabel: source.trim(), extracts },
      "Reconciliation finished.",
    );
    if (ok) setResult(extracts);
  };
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Compare before you trust a migration">
        Choose a CSV extract from the old system for each kind of record. Nothing is imported; the
        two systems are only compared.
      </Banner>
      <FormCard
        title="Reconcile an old system"
        submit="Compare"
        onSubmit={run}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <Field label="Name of the old system" value={source} onChange={setSource} required />
        <div className="grid gap-3 sm:grid-cols-2">
          {ENTITIES.map((e) => (
            <div key={e.id} className="space-y-1">
              <TextFile
                label={`${e.label} extract (.csv)`}
                accept=".csv"
                onText={(text, name) =>
                  setFiles((f) => ({ ...f, [e.id]: { name, rows: csvToRecords(text) } }))
                }
              />
              {files[e.id] && (
                <p className="text-xs text-ink/60">
                  {files[e.id].name}: {countOf(files[e.id].rows.length, "row")}
                  {" · "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      setFiles((f) => {
                        const n = { ...f };
                        delete n[e.id];
                        return n;
                      })
                    }
                  >
                    Remove
                  </button>
                </p>
              )}
            </div>
          ))}
        </div>
        {why && <p className="text-xs text-ink/60">Compare is off: {why}</p>}
      </FormCard>
      {result !== null && (
        <p className="text-sm text-ink/70">The result appears in the history below.</p>
      )}
      <Loaded q={hist}>
        {() => (
          <Panel title="Earlier reconciliations">
            <ItemList
              rows={rows}
              empty="No migration has been reconciled yet."
              title={(r) => nameFrom(r, "sourceLabel", "source") || "Reconciliation"}
              status={(r) => (bool(r.passed) ? "passed" : str(r.verdict) || str(r.status))}
              meta={(r) => [
                { k: "Run", v: when(str(r.createdAt) || str(r.ranAt)) },
                { k: "By", v: nameFrom(r, "ranByName", "byName") },
                { k: "Verdict", v: label(str(r.verdict)) },
                { k: "Mismatches", v: r.mismatches === undefined ? "" : String(num(r.mismatches)) },
              ]}
              actions={(r) =>
                str(r.sessionId) ? (
                  <Go
                    quiet
                    onClick={() =>
                      setOpenSession(openSession === str(r.sessionId) ? "" : str(r.sessionId))
                    }
                  >
                    Import session
                  </Go>
                ) : null
              }
            />
          </Panel>
        )}
      </Loaded>
      {openSession && (
        <Panel title="Import session">
          <Loaded q={session}>{(d) => <FactList data={d} />}</Loaded>
        </Panel>
      )}
    </div>
  );
}

export function MigrationDesk66() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Migration check"
        intro="Prove that the numbers moved from an old system add up."
      />
      <ReconcilePanel />
    </div>
  );
}

/* ------------------------------------------------------------ snapshots */

export function SnapshotsDesk66() {
  const courses = useCourseList();
  const t = useTeachingCourses();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? `${EXM}/courses/${courseId}/snapshots` : null);
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? `${EXM}/snapshots/${open}` : null);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "snapshots", "items"), "takenAt", "createdAt"),
    [q.data],
  );
  const options = courses.options?.length ? courses.options : t.options;
  const detail = rec0(one.data);
  const items = rowsFrom(
    detail.assessments ?? detail.items ?? detail.contents,
    "assessments",
    "items",
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assessment snapshots"
        intro="Saved copies of a course's assessments, kept so you can show what was set at a point in time."
      />
      <Select
        label="Course"
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setOpen("");
        }}
        none="Choose a course…"
        options={options}
      />
      {courseId && (
        <Loaded q={q}>
          {() => (
            <Panel title="Saved snapshots" note={countOf(rows.length, "snapshot")}>
              <ItemList
                rows={rows}
                empty="No snapshot has been saved for this course."
                title={(r) => nameFrom(r, "label", "name") || "Snapshot"}
                meta={(r) => [
                  { k: "Taken", v: when(str(r.takenAt) || str(r.createdAt)) },
                  { k: "By", v: nameFrom(r, "takenByName", "byName") },
                ]}
                actions={(r) => (
                  <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                    {open === str(r.id) ? "Hide contents" : "See what it held"}
                  </Go>
                )}
              />
            </Panel>
          )}
        </Loaded>
      )}
      {open && (
        <Panel title="What this snapshot held">
          <Loaded q={one}>
            {() =>
              items.length ? (
                <AutoTable rows={items} caption="Snapshot contents" max={6} />
              ) : (
                <FactList data={detail} />
              )
            }
          </Loaded>
        </Panel>
      )}
    </div>
  );
}
