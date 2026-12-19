// A58 DATA — the data desk: bring records in from a spreadsheet in clear steps (pick what you are importing, download the template, load the file, match columns, check it, import),
// see every earlier import with its errors and a way to roll it back or resume it, approve imports that need a second person, and compare the college's counts with an old system before a migration.
// Real routes: GET /data-import/templates/:entity.csv, POST /data-import/preview, POST /data-import, GET /data-import/sessions, GET /data-import/sessions/:id/errors.csv;
// under /registry-data37: GET /entities, GET /sessions/:id/resume.csv|/sessions/:id/rollback-status, POST /sessions/:id/rollback, GET /approvals/pending|/approvals/mine, POST /approvals/:id/decide|/approvals/switch,
// POST /migration/validate, GET /migration/validations.
// The server decides who may import which kind of record. Replaces generated forms for DATA005–DATA033.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  TabPanel,
  Tabs,
  useAction,
  useGet,
  when,
} from "../../components/portal/ui51";
import {
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
  SubHead,
  TwoStep,
  plural,
  useCall,
} from "../../components/portal/ui56";
import {
  Banner,
  DataTable,
  Empty,
  Fold,
  Hint,
  NumberField,
  PageHeader,
  Segmented,
  StackedBar,
  Steps,
  ToneBadge,
  asArr,
  bool,
  downloadFrom,
  first,
  label,
  num,
  parseCsv,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Choose, Dot, Explain } from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const D = "/data-import";
const R = "/registry-data37";
const TABS = [
  { id: "import", label: "Import a file" },
  { id: "history", label: "Earlier imports" },
  { id: "approve", label: "Approvals" },
  { id: "migrate", label: "Migration check" },
];

type Entity = {
  entity: string;
  label: string;
  columns: { name: string; required?: boolean; example?: string; help?: string }[];
};
type Preview = {
  totalRows?: number;
  headers?: string[];
  preview?: Rec[];
  columns?: Entity["columns"];
  mapping?: Record<string, string | null>;
  missingRequired?: string[];
  unmatchedHeaders?: string[];
  summary?: Rec;
  issues?: { row: number; key: string; problems: string[] }[];
  duplicates?: { row: number; firstSeenOnRow: number }[];
  alreadyExist?: { row: number; reason: string }[];
};

/* ---------- import wizard ---------- */
function ImportTab({ onDone }: { onDone: () => void }) {
  const ents = useGet<unknown>(`${R}/entities`);
  const [entity, setEntity] = useState("");
  const [fileName, setFileName] = useState("");
  const [csv, setCsv] = useState("");
  const [override, setOverride] = useState<Record<string, string | null>>({});
  const [policy, setPolicy] = useState<"skip_bad" | "abort_on_error">("skip_bad");
  const prev = useCall<Preview>();
  const run = useCall<Rec>();
  const [readErr, setReadErr] = useState("");
  const list = asArr<Entity>(ents.data, "entities", "items");
  const chosen = list.find((e) => e.entity === entity);
  const p = prev.data;
  const sum = rec(p?.summary);
  const missing = p?.missingRequired ?? [];
  const issues = p?.issues ?? [];
  const result = rec(run.data);
  const staged =
    run.data && !result.sessionId && !!first(result.id, result.sessionId, result.status);
  const step = !entity
    ? 0
    : !csv
      ? 1
      : !p
        ? 2
        : result.sessionId || staged
          ? 5
          : missing.length
            ? 3
            : 4;
  const rows = csv ? parseCsv(csv).length - 1 : 0;
  const readFile = async (f: File | undefined) => {
    setReadErr("");
    prev.setData(null);
    run.setData(null);
    setOverride({});
    if (!f) return;
    if (f.size > 5_000_000) {
      setReadErr("The file is larger than 5 MB. Split it into smaller files.");
      return;
    }
    setFileName(f.name);
    setCsv(await f.text());
  };
  const check = (mapping = override) =>
    prev.call(`${D}/preview`, "POST", { importType: entity, csvText: csv, mapping });
  const merged = { ...(p?.mapping ?? {}), ...override };
  return (
    <div className="space-y-4">
      <Steps
        items={[
          { id: "a", title: "Choose what you are importing", state: step > 0 ? "done" : "current" },
          {
            id: "b",
            title: "Download the template and load your file",
            state: step > 1 ? "done" : step === 1 ? "current" : "locked",
          },
          {
            id: "c",
            title: "Check the file",
            state: step > 2 ? "done" : step === 2 ? "current" : "locked",
          },
          {
            id: "d",
            title: "Match any columns we could not",
            state: step > 3 ? "done" : step === 3 ? "current" : "locked",
            note: missing.length ? `Needed: ${missing.join(", ")}` : undefined,
          },
          {
            id: "e",
            title: "Import",
            state: step > 4 ? "done" : step === 4 ? "current" : "locked",
          },
        ]}
      />
      <Loaded q={ents}>
        {() => (
          <Card title="1. What are you importing?">
            <Choose
              labelText="Kind of record"
              value={entity}
              onChange={(v) => {
                setEntity(v);
                setCsv("");
                setFileName("");
                prev.setData(null);
                run.setData(null);
                setOverride({});
              }}
              options={list.map((e) => ({ id: e.entity, label: e.label }))}
              none="Choose…"
              hint={list.length === 0 ? "Your role may not import anything." : undefined}
            />
            {chosen && (
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  Your file needs these columns ({chosen.columns.filter((c) => c.required).length}{" "}
                  required):
                </p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {chosen.columns.map((c) => (
                    <li key={c.name}>
                      <span className="font-medium">{label(c.name)}</span>
                      {c.required && <span className="ml-1 text-xs text-red-700">required</span>}
                      {c.help && <span className="block text-xs text-ink/60">{c.help}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}
      </Loaded>
      {entity && (
        <Card title="2. Your file">
          <div className="space-y-3">
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                downloadFrom(
                  `${D}/templates/${encodeURIComponent(entity)}.csv`,
                  `${entity}-template.csv`,
                )
              }
            >
              Download the template
            </button>
            <div>
              <label htmlFor="a58-file" className="block text-sm font-medium">
                CSV file (up to 5 MB, 10,000 rows)
              </label>
              <input
                id="a58-file"
                type="file"
                accept=".csv,text/csv"
                className="mt-1 block text-sm"
                onChange={(e) => readFile(e.target.files?.[0])}
              />
            </div>
            {readErr && (
              <p role="alert" className="text-sm text-red-700">
                {readErr}
              </p>
            )}
            {csv && (
              <>
                <p className="text-sm">
                  {fileName}: {plural(Math.max(0, rows), "row")} found.
                </p>
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={prev.busy}
                  onClick={() => check({})}
                >
                  {prev.busy ? "Checking…" : "Check the file"}
                </button>
              </>
            )}
            {prev.err && (
              <p role="alert" className="text-sm text-red-700">
                {prev.err}
              </p>
            )}
          </div>
        </Card>
      )}
      {p && (
        <>
          <Card title="3. What we found">
            <FigureRow>
              <Figure label="Rows" value={num(p.totalRows)} />
              <Figure
                label="Ready to import"
                value={num(first(sum.ready, sum.valid, sum.importable))}
                tone="ok"
              />
              <Figure label="Problems" value={issues.length} tone={issues.length ? "warn" : "ok"} />
              <Figure
                label="Already exist or repeat"
                value={(p.alreadyExist?.length ?? 0) + (p.duplicates?.length ?? 0)}
                tone={(p.alreadyExist?.length ?? 0) + (p.duplicates?.length ?? 0) ? "warn" : "ok"}
              />
            </FigureRow>
            {missing.length > 0 && (
              <Banner tone="danger" title="Some required columns were not found">
                Match them below before you can import.
              </Banner>
            )}
            {(p.unmatchedHeaders?.length ?? 0) > 0 && (
              <Hint>Columns we ignored: {p.unmatchedHeaders?.join(", ")}.</Hint>
            )}
          </Card>
          <Fold title="4. How your columns were matched" open={missing.length > 0}>
            <div className="grid gap-3 sm:grid-cols-2">
              {(p.columns ?? chosen?.columns ?? []).map((c) => {
                const cur = merged[c.name] ?? "";
                return (
                  <Choose
                    key={c.name}
                    labelText={`${label(c.name)}${c.required ? " *" : ""}`}
                    value={cur ?? ""}
                    onChange={(v) => setOverride((o) => ({ ...o, [c.name]: v || null }))}
                    options={(p.headers ?? []).map((h) => ({ id: h, label: h }))}
                    none="(not in my file)"
                  />
                );
              })}
            </div>
            <div className="mt-3">
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={prev.busy}
                onClick={() => check(override)}
              >
                Check again with these matches
              </button>
            </div>
          </Fold>
          {issues.length > 0 && (
            <Fold title={`Rows with problems (${issues.length})`}>
              <DataTable
                caption="Rows with problems"
                rows={issues}
                rowKey={(r) => String(r.row)}
                pageSize={8}
                columns={[
                  { key: "r", head: "Row", align: "right", cell: (r) => r.row, sort: (r) => r.row },
                  { key: "k", head: "Identifier", cell: (r) => r.key || "—" },
                  { key: "p", head: "Problem", cell: (r) => r.problems.join("; ") },
                ]}
              />
            </Fold>
          )}
          {(p.alreadyExist?.length ?? 0) > 0 && (
            <Fold title={`Records that already exist (${p.alreadyExist?.length})`}>
              <ul className="list-disc pl-5 text-sm">
                {p.alreadyExist?.slice(0, 20).map((r) => (
                  <li key={r.row}>
                    Row {r.row}: {r.reason}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          {!!p.preview?.length && (
            <Fold title="First rows of your file">
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      {Object.keys(p.preview[0]).map((h) => (
                        <th
                          key={h}
                          className="border border-line bg-cream px-2 py-1 text-left font-medium"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {p.preview.map((r, i) => (
                      <tr key={i}>
                        {Object.keys(p.preview?.[0] ?? {}).map((h) => (
                          <td key={h} className="border border-line px-2 py-1">
                            {str(r[h])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
          <Card title="5. Import">
            <div className="space-y-3">
              <Segmented
                name="What to do with bad rows"
                value={policy}
                onChange={setPolicy}
                options={[
                  { id: "skip_bad", label: "Skip bad rows, import the rest" },
                  { id: "abort_on_error", label: "Import nothing if any row is bad" },
                ]}
              />
              <TwoStep
                label="Import this file"
                sure={`Yes, import ${plural(num(p.totalRows), "row")}`}
                disabled={run.busy || missing.length > 0}
                onYes={async () => {
                  const out = await run.call(`${D}`, "POST", {
                    importType: entity,
                    csvText: csv,
                    fileName,
                    mapping: merged,
                    policy,
                  });
                  if (out) onDone();
                }}
              />
              {run.err && (
                <p role="alert" className="text-sm text-red-700">
                  {run.err}
                </p>
              )}
            </div>
          </Card>
        </>
      )}
      {!!result.sessionId && (
        <Card title="Import finished" tone={num(result.errorRows) ? "warn" : "ok"}>
          <StackedBar
            label="Import outcome"
            parts={[
              { label: "Imported", value: num(result.successRows), tone: "ok" },
              {
                label: "Skipped",
                value: num(result.errorRows),
                tone: num(result.errorRows) ? "warn" : "neutral",
              },
            ]}
          />
          <div className="mt-3 flex flex-wrap gap-4 text-sm">
            {!!result.errorsCsv && (
              <button
                type="button"
                className="underline"
                onClick={() =>
                  downloadFrom(
                    `/data-import/sessions/${str(result.sessionId)}/errors.csv`,
                    "import-errors.csv",
                  )
                }
              >
                Download the skipped rows with reasons
              </button>
            )}
            {!!result.resumeCsv && (
              <button
                type="button"
                className="underline"
                onClick={() =>
                  downloadFrom(`${R}/sessions/${str(result.sessionId)}/resume.csv`, "resume.csv")
                }
              >
                Download a file to fix and re-import
              </button>
            )}
          </div>
          {asArr<Rec>(result.errors).length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-xs">
              {asArr<Rec>(result.errors)
                .slice(0, 10)
                .map((e) => (
                  <li key={str(e.row)}>
                    Row {str(e.row)}: {str(first(e.message, e.error))}
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}
      {staged && (
        <Banner tone="warn" title="This import needs a second person's approval">
          It was saved and is waiting under Approvals. Nothing has been changed yet.
        </Banner>
      )}
    </div>
  );
}

/* ---------- history ---------- */
function Rollback({ id, reload }: { id: string; reload: () => void }) {
  const st = useCall<Rec>();
  const act = useAction(reload);
  const s = rec(st.data);
  return (
    <div className="mt-2 space-y-2 text-sm">
      <div className="flex flex-wrap gap-4">
        <button
          type="button"
          className="underline"
          onClick={() =>
            downloadFrom(
              `/data-import/sessions/${encodeURIComponent(id)}/errors.csv`,
              "import-errors.csv",
            )
          }
        >
          Skipped rows (CSV)
        </button>
        <button
          type="button"
          className="underline"
          onClick={() =>
            downloadFrom(`${R}/sessions/${encodeURIComponent(id)}/resume.csv`, "resume.csv")
          }
        >
          Fix-and-resume file
        </button>
        <button
          type="button"
          className="underline"
          disabled={st.busy}
          onClick={() => st.call(`${R}/sessions/${encodeURIComponent(id)}/rollback-status`)}
        >
          Can this be undone?
        </button>
      </div>
      {st.err && (
        <p role="alert" className="text-red-700">
          {st.err}
        </p>
      )}
      {st.data && (
        <div className="border border-line bg-cream/60 p-3">
          <p>
            {bool(first(s.canRollback, s.possible))
              ? `${plural(num(first(s.created, s.records, s.willRemove)), "record")} would be removed.`
              : str(first(s.reason, s.note, "This import cannot be undone."))}
          </p>
          {bool(first(s.canRollback, s.possible)) && (
            <div className="mt-2">
              <TwoStep
                danger
                label="Undo this import"
                sure="Yes, remove what it created"
                disabled={act.busy}
                onYes={() =>
                  act.run(
                    `${R}/sessions/${encodeURIComponent(id)}/rollback`,
                    "POST",
                    undefined,
                    "The import was undone.",
                  )
                }
              />
            </div>
          )}
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </div>
  );
}

function HistoryTab({ version }: { version: number }) {
  const q = useGet<unknown>(`${D}/sessions`, [version]);
  const rows = asArr<Rec>(q.data);
  const total = rows.reduce((s, r) => s + num(r.totalRows), 0);
  const ok = rows.reduce((s, r) => s + num(r.successRows), 0);
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Recent imports" value={rows.length} />
        <Figure label="Rows imported" value={ok} tone="ok" />
        <Figure label="Rows skipped" value={total - ok} tone={total - ok ? "warn" : "ok"} />
        <Figure label="Success rate" value={total ? `${Math.round((ok / total) * 100)}%` : "—"} />
      </FigureRow>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No imports yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                const rate = num(r.totalRows)
                  ? Math.round((num(r.successRows) / num(r.totalRows)) * 100)
                  : 0;
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        {label(str(r.importType))} · {str(r.fileName)}
                      </p>
                      <ToneBadge text={str(r.status)} />
                    </div>
                    <p className="mt-1 text-xs text-ink/60">
                      {when(str(r.createdAt))} · by {str(rec(r.importedByUser).email, "someone")} ·{" "}
                      {num(r.successRows)} of {num(r.totalRows)} rows
                    </p>
                    <div className="mt-1">
                      <Meter
                        value={rate}
                        label={`${rate}% imported`}
                        tone={rate === 100 ? "ok" : rate >= 80 ? "warn" : "danger"}
                      />
                    </div>
                    <button
                      type="button"
                      className="mt-2 text-xs underline"
                      aria-expanded={open === id}
                      onClick={() => setOpen(open === id ? "" : id)}
                    >
                      {open === id ? "Hide options" : "Errors, resume and undo"}
                    </button>
                    {open === id && <Rollback id={id} reload={q.reload} />}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- approvals ---------- */
function ApproveTab() {
  const pending = useGet<unknown>(`${R}/approvals/pending`);
  const mine = useGet<unknown>(`${R}/approvals/mine`);
  const act = useAction(() => {
    pending.reload();
    mine.reload();
  });
  const sw = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  const p = asArr<Rec>(pending.data);
  const m = asArr<Rec>(mine.data);
  return (
    <div className="space-y-4">
      <Explain title="Why approvals exist">
        Imports that change staff or accounts can be set to wait for a second person. The approver
        sees what is in the file and decides; the first person then runs exactly the approved file.
      </Explain>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title="Waiting for my decision" />
      <Loaded q={pending}>
        {() =>
          p.length === 0 ? (
            <Empty>Nothing is waiting for you.</Empty>
          ) : (
            <ul className="space-y-2">
              {p.map((r) => {
                const id = str(r.id);
                const n = note[id] ?? "";
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <p className="font-medium">
                      {label(str(first(r.importType, r.entity)))} · {str(r.fileName)}
                    </p>
                    <p className="text-xs text-ink/60">
                      {num(r.totalRows)} rows · asked {when(str(first(r.createdAt, r.requestedAt)))}
                    </p>
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Note (required to reject)"
                        value={n}
                        onChange={(v) => setNote((x) => ({ ...x, [id]: v }))}
                        max={500}
                      />
                      <div className="flex gap-4">
                        <TwoStep
                          label="Approve"
                          sure="Yes, approve"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${R}/approvals/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { approve: true, note: n },
                              "Approved. The sender can now run it.",
                            )
                          }
                        />
                        <TwoStep
                          danger
                          label="Reject"
                          sure="Yes, reject"
                          disabled={act.busy || n.trim().length < 3}
                          onYes={() =>
                            act.run(
                              `${R}/approvals/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { approve: false, note: n },
                              "Rejected.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <SubHead title="Imports I sent for approval" />
      <Loaded q={mine}>
        {() =>
          m.length === 0 ? (
            <Empty>You have not sent any.</Empty>
          ) : (
            <DataTable
              caption="Imports I sent for approval"
              rows={m}
              rowKey={(r) => str(r.id)}
              columns={[
                {
                  key: "t",
                  head: "Records",
                  cell: (r) => label(str(first(r.importType, r.entity))),
                },
                { key: "f", head: "File", cell: (r) => str(r.fileName) },
                {
                  key: "s",
                  head: "Decision",
                  cell: (r) => <ToneBadge text={str(first(r.status, r.decision, "waiting"))} />,
                },
                { key: "n", head: "Note", cell: (r) => str(first(r.note, r.decisionNote)) || "—" },
              ]}
            />
          )
        }
      </Loaded>
      <Card title="Require approval for sensitive imports">
        <div className="space-y-3">
          <p className="text-sm">
            When on, imports of staff and account changes wait for a second person. Turn it on for
            production.
          </p>
          <div className="flex gap-3">
            <button
              className="btn-primary disabled:opacity-50"
              disabled={sw.busy}
              onClick={() =>
                sw.run(`${R}/approvals/switch`, "POST", { on: true }, "Approval is required.")
              }
            >
              Require approval
            </button>
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={sw.busy}
              onClick={() =>
                sw.run(`${R}/approvals/switch`, "POST", { on: false }, "Approval is not required.")
              }
            >
              Do not require it
            </button>
          </div>
          <Notice msg={sw.msg} err={sw.err} />
        </div>
      </Card>
    </div>
  );
}

/* ---------- migration check ---------- */
function MigrateTab() {
  const ents = useGet<unknown>(`${R}/entities`);
  const hist = useGet<unknown>(`${R}/migration/validations`);
  const run = useCall<Rec>();
  const [src, setSrc] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const list = asArr<Entity>(ents.data, "entities", "items");
  const past = asArr<Rec>(hist.data);
  const out = rec(run.data);
  const lines = asArr<Rec>(out, "lines", "checks", "results");
  const sourceCounts = Object.fromEntries(
    Object.entries(counts)
      .filter(([, v]) => v !== "")
      .map(([k, v]) => [k, Number(v)]),
  );
  return (
    <div className="space-y-4">
      <Explain title="Before you move to a new system">
        Enter how many records of each kind the old system holds. We compare them with what is in
        the college now and show where they differ.
      </Explain>
      <Card title="Compare counts with an old system">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const r = await run.call(`${R}/migration/validate`, "POST", {
              sourceLabel: src,
              sourceCounts,
            });
            if (r) hist.reload();
          }}
        >
          <Field
            label="Name of the old system"
            value={src}
            onChange={setSrc}
            required
            hint="For example Old student database, Oct 2026."
          />
          <div className="grid gap-3 sm:grid-cols-3">
            {list.map((e) => (
              <NumberField
                key={e.entity}
                label={e.label}
                value={counts[e.entity] ?? ""}
                onChange={(v) => setCounts((c) => ({ ...c, [e.entity]: v }))}
                min={0}
              />
            ))}
          </div>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={run.busy || src.trim().length < 2 || Object.keys(sourceCounts).length === 0}
          >
            {run.busy ? "Comparing…" : "Compare"}
          </button>
          {run.err && (
            <p role="alert" className="text-sm text-red-700">
              {run.err}
            </p>
          )}
        </form>
      </Card>
      {run.data && (
        <Card title="Result" tone={bool(first(out.matches, out.ok, out.passed)) ? "ok" : "warn"}>
          {lines.length > 0 ? (
            <DataTable
              caption="Migration comparison"
              rows={lines}
              rowKey={(r, i) => str(first(r.entity, r.kind), String(i))}
              columns={[
                { key: "e", head: "Records", cell: (r) => label(str(first(r.entity, r.kind))) },
                {
                  key: "s",
                  head: "Old system",
                  align: "right",
                  cell: (r) => num(first(r.source, r.expected)),
                },
                {
                  key: "t",
                  head: "College now",
                  align: "right",
                  cell: (r) => num(first(r.target, r.actual, r.found)),
                },
                {
                  key: "d",
                  head: "Difference",
                  align: "right",
                  cell: (r) => {
                    const d =
                      num(first(r.target, r.actual, r.found)) - num(first(r.source, r.expected));
                    return (
                      <span className={d ? "font-medium text-red-700" : "text-forest"}>
                        {d > 0 ? `+${d}` : d}
                      </span>
                    );
                  },
                },
              ]}
            />
          ) : (
            <pre className="max-h-64 overflow-auto bg-cream p-2 text-xs">
              {JSON.stringify(out, null, 2)}
            </pre>
          )}
        </Card>
      )}
      <SubHead title="Earlier comparisons" />
      <Loaded q={hist}>
        {() =>
          past.length === 0 ? (
            <Empty>No comparisons yet.</Empty>
          ) : (
            <DataTable
              caption="Earlier migration comparisons"
              rows={past}
              rowKey={(r, i) => str(r.id, String(i))}
              pageSize={8}
              columns={[
                { key: "s", head: "Old system", cell: (r) => str(first(r.sourceLabel, r.label)) },
                {
                  key: "r",
                  head: "Result",
                  cell: (r) => (
                    <Dot
                      tone={bool(first(r.ok, r.passed, r.matches)) ? "ok" : "warn"}
                      text={
                        bool(first(r.ok, r.passed, r.matches)) ? "Matched" : "Differences found"
                      }
                    />
                  ),
                },
                { key: "at", head: "When", cell: (r) => when(str(r.createdAt)) },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

export default function AdminDataDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.datadesk.tab", "import");
  const [version, setVersion] = useState(0);
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Data desk"
        intro="Bring records into the college from a spreadsheet, see what every import did and undo it if needed, approve sensitive imports, and check counts against an old system."
      />
      <div className="mt-4">
        <PortalSection title="Import and migration">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Data desk sections" />
          <TabPanel id={tab}>
            {tab === "import" && <ImportTab onDone={() => setVersion((v) => v + 1)} />}
            {tab === "history" && <HistoryTab version={version} />}
            {tab === "approve" && <ApproveTab />}
            {tab === "migrate" && <MigrateTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
