import { useEffect, useRef, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Table, Badge } from "../../components/portal/Primitives";
import ConfirmDialog from "../../components/portal/ConfirmDialog";
import FormField from "../../components/portal/FormField";
import { LoadingState } from "../../components/portal/StateViews";
import {
  apiFetch,
  apiFetchBlob,
  openOrDownloadBlob,
  newIdempotencyKey,
  useCurrentUserName,
} from "../../lib/api";
import { A19_LINKS } from "../../lib/a19-links";

// A29 — one screen for the sync contract (backend lib/sync-contract-rules.ts, routes/sync-contract.ts).
type Entity = {
  entity: string;
  label: string;
  key: string;
  columns: string[];
  required: string[];
  importable: boolean;
  whyNotImportable?: string;
};
type Contract = {
  version: string;
  maxRowsPerUpload: number;
  entities: Entity[];
  flow: string[];
  stubbed: string;
};
type RowError = { row: number; key: string; field: string; message: string };
type Summary = {
  entity: string;
  dryRun: boolean;
  received: number;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
  errors: RowError[];
  replayed?: boolean;
};
type Run = {
  id: string;
  kind: string;
  entity: string;
  at: string;
  by: string;
  count: number;
  updated: number;
  rejected: number;
};

const links = [{ to: "/admin/dashboard", label: "Dashboard" }, ...A19_LINKS];

export default function AdminSyncContract() {
  const userName = useCurrentUserName();
  const [contract, setContract] = useState<Contract | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [entity, setEntity] = useState("students");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [checkedText, setCheckedText] = useState<string | null>(null); // the exact text the dry run saw
  const [key, setKey] = useState(newIdempotencyKey());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [textErr, setTextErr] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadRuns = () =>
    apiFetch<{ runs: Run[] }>("/sync/history")
      .then((d) => setRuns(d.runs))
      .catch(() => undefined);
  useEffect(() => {
    apiFetch<Contract>("/sync/contract")
      .then(setContract)
      .catch((e) => setErr(e instanceof Error ? e.message : "Could not load the contract."));
    loadRuns();
  }, []);

  const spec = contract?.entities.find((e) => e.entity === entity);
  const isJson = text.trim().startsWith("{");

  async function download(format: "csv" | "json") {
    setErr(null);
    try {
      const { blob, filename } = await apiFetchBlob(`/sync/export/${entity}?format=${format}`);
      openOrDownloadBlob(blob, filename ?? `sync-${entity}.${format}`);
      loadRuns();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Export failed.");
    }
  }

  function body(dryRun: boolean) {
    let envelope: unknown;
    if (isJson) {
      try {
        envelope = JSON.parse(text);
      } catch {
        return null;
      }
    }
    return JSON.stringify({
      dryRun,
      idempotencyKey: key,
      ...(isJson ? { envelope } : { csv: text }),
    });
  }

  async function run(dryRun: boolean) {
    setErr(null);
    setTextErr(undefined);
    if (!text.trim()) {
      setTextErr("Paste CSV or JSON, or choose a file.");
      return;
    }
    const b = body(dryRun);
    if (b === null) {
      setTextErr("That looks like JSON but cannot be read. Check for a missing bracket or quote.");
      return;
    }
    setBusy(true);
    try {
      const s = await apiFetch<Summary>(`/sync/import/${entity}`, { method: "POST", body: b });
      setSummary(s);
      if (dryRun) setCheckedText(text);
      else {
        setCheckedText(null);
        setKey(newIdempotencyKey());
        loadRuns();
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : "Import failed.";
      if (/^Send exactly|dryRun|CSV|JSON|file/i.test(m)) setTextErr(m);
      else setErr(m);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  function errorReport() {
    if (!summary) return;
    // Built from the rows already on screen; a leading = + - @ is neutralised so a spreadsheet never runs a bad cell.
    const q = (v: string | number) =>
      `"${String(v)
        .replace(/"/g, '""')
        .replace(/^([=+\-@])/, "'$1")}"`;
    const csv = [
      "row,key,field,message",
      ...summary.errors.map((e) => [e.row, e.key, e.field, e.message].map(q).join(",")),
    ].join("\n");
    openOrDownloadBlob(new Blob([csv], { type: "text/csv" }), `sync-errors-${entity}.csv`);
  }

  const dryRunIsCurrent = checkedText !== null && checkedText === text && summary?.dryRun === true;
  const canApply =
    dryRunIsCurrent && !!summary && summary.rejected < summary.received && !!spec?.importable;

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Record exchange</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Export or import student, staff, enrolment, results and competency records in one versioned
        format. Every import is checked first (dry run), reports each bad row, and applies only once
        even if sent twice.
      </p>
      {err && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {err}
        </p>
      )}
      {!contract && !err && <LoadingState />}

      {contract && (
        <>
          <div className="mt-6 grid gap-6">
            <PortalSection title="1. Choose the record type">
              <FormField id="sync-entity" label="Record type">
                {(p) => (
                  <select
                    {...p}
                    className="input"
                    value={entity}
                    onChange={(e) => {
                      setEntity(e.target.value);
                      setSummary(null);
                      setCheckedText(null);
                      setKey(newIdempotencyKey());
                    }}
                  >
                    {contract.entities.map((e) => (
                      <option key={e.entity} value={e.entity}>
                        {e.label}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
              {spec && (
                <div className="mt-3 text-sm text-ink/70">
                  <p>
                    Key: <code>{spec.key}</code>. Columns: <code>{spec.columns.join(", ")}</code>.
                    Required on import:{" "}
                    {spec.required.length ? (
                      <code>{spec.required.join(", ")}</code>
                    ) : (
                      "none (export only)"
                    )}
                    .
                  </p>
                  {!spec.importable && (
                    <p className="mt-2 text-ink/60">
                      <Badge tone="neutral">Export only</Badge> {spec.whyNotImportable}
                    </p>
                  )}
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" className="btn-secondary" onClick={() => download("csv")}>
                  Download CSV
                </button>
                <button type="button" className="btn-secondary" onClick={() => download("json")}>
                  Download JSON (versioned)
                </button>
              </div>
              <p className="mt-2 text-[11px] text-ink/50">
                Contract version {contract.version}. Up to {contract.maxRowsPerUpload} rows per
                upload. {contract.stubbed}
              </p>
            </PortalSection>

            {spec?.importable && (
              <PortalSection title="2. Check, then apply an import">
                <div className="grid gap-3">
                  <FormField
                    id="sync-file"
                    label="Choose a CSV or JSON file"
                    hint="Or paste the text below."
                  >
                    {(p) => (
                      <input
                        {...p}
                        ref={fileRef}
                        type="file"
                        accept=".csv,.json,text/csv,application/json"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          setFileName(f.name);
                          setText(await f.text());
                          setSummary(null);
                          setCheckedText(null);
                          setKey(newIdempotencyKey());
                          setTextErr(undefined);
                        }}
                      />
                    )}
                  </FormField>
                  <FormField
                    id="sync-text"
                    label={fileName ? `Contents of ${fileName}` : "CSV or JSON"}
                    error={textErr}
                    required
                  >
                    {(p) => (
                      <textarea
                        {...p}
                        rows={8}
                        className="input font-mono text-xs"
                        value={text}
                        onChange={(e) => {
                          setText(e.target.value);
                          setSummary(null);
                          setCheckedText(null);
                          setKey(newIdempotencyKey());
                        }}
                      />
                    )}
                  </FormField>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="btn-primary disabled:opacity-60"
                      disabled={busy}
                      onClick={() => run(true)}
                    >
                      {busy ? "Checking…" : "Check only (dry run)"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary disabled:opacity-50"
                      disabled={busy || !canApply}
                      onClick={() => setConfirming(true)}
                      title={canApply ? "" : "Run a clean check on this exact text first."}
                    >
                      Apply import
                    </button>
                  </div>
                </div>

                {summary && (
                  <div className="mt-5">
                    <p className="text-sm">
                      <Badge tone={summary.dryRun ? "neutral" : "ok"}>
                        {summary.replayed
                          ? "Already applied earlier"
                          : summary.dryRun
                            ? "Dry run: nothing saved"
                            : "Applied"}
                      </Badge>{" "}
                      {summary.received} received, {summary.created} new, {summary.updated} updated,{" "}
                      {summary.unchanged} unchanged, <strong>{summary.rejected} rejected</strong>.
                    </p>
                    {summary.errors.length > 0 && (
                      <>
                        <Table
                          columns={["Row", "Key", "Field", "Problem"]}
                          rows={summary.errors
                            .slice(0, 100)
                            .map((e) => [String(e.row || "file"), e.key, e.field, e.message])}
                        />
                        {summary.errors.length > 100 && (
                          <p className="mt-2 text-[11px] text-ink/50">
                            Showing 100 of {summary.errors.length}. The CSV has them all.
                          </p>
                        )}
                        <button type="button" className="btn-secondary mt-3" onClick={errorReport}>
                          Download error report (CSV)
                        </button>
                      </>
                    )}
                  </div>
                )}
              </PortalSection>
            )}

            <PortalSection title="Recent exchanges">
              {runs.length === 0 ? (
                <p className="text-sm text-ink/60">No exports or imports yet.</p>
              ) : (
                <Table
                  columns={["When", "Kind", "Record type", "By", "Rows", "Updated", "Rejected"]}
                  rows={runs.map((r) => [
                    new Date(r.at).toLocaleString(),
                    r.kind,
                    r.entity,
                    r.by,
                    String(r.count),
                    r.kind === "import" ? String(r.updated) : "",
                    r.kind === "import" ? String(r.rejected) : "",
                  ])}
                />
              )}
            </PortalSection>
          </div>

          <ConfirmDialog
            open={confirming}
            busy={busy}
            title="Apply this import?"
            confirmLabel="Apply"
            onConfirm={() => run(false)}
            onCancel={() => setConfirming(false)}
          >
            {summary
              ? `${summary.updated} ${entity} records will change and ${summary.rejected} rows will be skipped. Sending the same import again will not apply it twice.`
              : ""}
          </ConfirmDialog>
        </>
      )}
    </PortalShell>
  );
}
