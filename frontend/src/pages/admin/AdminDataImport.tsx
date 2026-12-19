import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge, Table } from "../../components/portal/Primitives";
import { apiFetch, apiFetchBlob, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/command-centre", label: "Command Centre" },
  { to: "/admin/admissions", label: "Admissions" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/staff", label: "Staff Management" },
  { to: "/admin/academic-calendar", label: "Academic Calendar" },
  { to: "/admin/timetable-admin", label: "Timetable Management" },
  { to: "/admin/communication", label: "Communication Centre" },
  { to: "/admin/permission-audit", label: "Permission Audit" },
  { to: "/admin/security", label: "Security Centre" },
  { to: "/admin/reports", label: "Report Builder" },
  { to: "/admin/admin-assistant", label: "AI Admin Assistant" },
  { to: "/admin/ai-governance", label: "AI Governance Centre" },
  { to: "/admin/registry", label: "Registry Actions" },
  { to: "/admin/statistics", label: "Academic Statistics" },
  { to: "/admin/qualifications", label: "Qualification Register" },
  { to: "/admin/exams", label: "Examinations" },
  { to: "/admin/results-approval", label: "Results Approval" },
  { to: "/admin/curriculum", label: "Curriculum" },
  { to: "/admin/library", label: "Digital Library" },
  { to: "/admin/library-admin", label: "Library Administration" },
  { to: "/admin/finance", label: "Finance" },
  { to: "/admin/ledger", label: "General Ledger" },
  { to: "/admin/receivable-payable", label: "AR / AP" },
  { to: "/admin/installments", label: "Installment Plans" },
  { to: "/admin/budgets", label: "Budgets" },
  { to: "/admin/inventory", label: "Inventory" },
  { to: "/admin/financial-planning", label: "Financial Planning" },
  { to: "/admin/fee-structure", label: "Fee Structure" },
  { to: "/admin/procurement", label: "Procurement & Assets" },
  { to: "/admin/compliance", label: "Compliance & QA" },
  { to: "/admin/qa-governance", label: "QA Governance" },
  { to: "/admin/course-evaluations", label: "Course & Trainer Evaluations" },
  { to: "/admin/internal-audits", label: "Internal Audits" },
  { to: "/admin/corrective-actions", label: "Corrective Actions" },
  { to: "/admin/complaints", label: "Complaints" },
  { to: "/admin/governance", label: "Governance" },
  { to: "/admin/integrity", label: "Academic Integrity" },
  { to: "/admin/appeals", label: "Appeals" },
  { to: "/admin/rpl", label: "RPL Applications" },
  { to: "/admin/graduation", label: "Graduation Audit" },
  { to: "/admin/kuccps", label: "KUCCPS Exchange" },
  { to: "/admin/users", label: "Users & RBAC" },
  { to: "/admin/audit-log", label: "Audit Log" },
  { to: "/admin/operations", label: "Operations & Data Governance" },
  { to: "/admin/departments", label: "Departments & Tasks" },
  { to: "/admin/research", label: "Research & Innovation" },
  { to: "/admin/trainers", label: "Trainers & HR" },
  { to: "/admin/support-tickets", label: "Support Tickets" },
  { to: "/admin/documents", label: "Document Management" },
  { to: "/admin/data-export", label: "Data Export" },
  { to: "/admin/data-import", label: "Data Import" },
  { to: "/admin/integrations", label: "Integration Centre" },
  { to: "/admin/role-permissions", label: "Role Permissions" },
  { to: "/admin/semesters", label: "Semester Management" },
  { to: "/admin/programme-accreditation", label: "Programme Accreditation" },
  { to: "/admin/credit-transfer", label: "Credit Transfer" },
  { to: "/admin/exam-security", label: "Exam Security" },
  { to: "/admin/similarity-checking", label: "Similarity Checking" },
  { to: "/admin/knowledge-base", label: "Knowledge Base" },
  { to: "/admin/notifications", label: "Notifications" },
  { to: "/admin/workflows", label: "Workflow Engine" },
  { to: "/admin/institutional-analytics", label: "Institutional Analytics" },
  { to: "/admin/decision-centre", label: "Executive Decision Centre" },
];

type Preview = {
  totalRows: number;
  headers: string[];
  preview: Record<string, string>[];
  expectedFields: string[];
  // A19
  columns?: { name: string; required: boolean; help: string }[];
  mapping?: Record<string, string | null>;
  missingRequired?: string[];
  unmatchedHeaders?: string[];
  summary?: {
    total: number;
    ready: number;
    invalid: number;
    duplicateInFile: number;
    duplicateExisting: number;
  };
  issues?: { row: number; key: string; problems: string[] }[];
  duplicates?: { row: number; firstSeenOnRow: number }[];
  alreadyExist?: { row: number; reason: string }[];
  roleChanges?: { line: number; email: string; from: string; to: string }[];
  userChanges?: { line: number; email: string; field: string; before: string; after: string }[]; // A37 DATA012
};

type ImportResult = {
  sessionId: string;
  totalRows: number;
  successRows: number;
  errorRows: number;
  errors: { row?: number; message?: string; error?: string }[];
  errorsCsv?: string | null;
  resumeCsv?: string | null; // A37 DATA019
  approvalRequired?: boolean; // A37 DATA021
  message?: string;
};

type Session = {
  id: string;
  importType: string;
  fileName: string;
  totalRows: number;
  successRows: number;
  errorRows: number;
  status: string;
  createdAt: string;
  importedByUser?: { email: string; name?: string | null };
};

const importTypes = [
  "students",
  "results",
  "staff",
  "courses",
  "questions",
  "trainers",
  "cohorts",
  "curriculum",
  "content",
  "assignments",
  "grades",
  "attendance",
  "competencies",
  "userupdates",
] as const; // A37 adds trainers … userupdates

export default function AdminDataImport() {
  const userName = useCurrentUserName();
  const [importType, setImportType] = useState<(typeof importTypes)[number]>("students");
  const [fileName, setFileName] = useState("");
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({}); // A19: manual column choices
  const [policy, setPolicy] = useState<"skip_bad" | "abort_on_error">("skip_bad"); // A37 DATA019
  const [approvedId, setApprovedId] = useState(""); // A37 DATA021: session id of an approved import
  const [note, setNote] = useState<string | null>(null);

  async function download(path: string, name: string) {
    try {
      const { blob, filename } = await apiFetchBlob(path);
      openOrDownloadBlob(blob, filename ?? name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    }
  }

  function loadSessions() {
    apiFetch<Session[]>("/data-import/sessions")
      .then(setSessions)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load import sessions."),
      );
  }
  useEffect(loadSessions, []);

  function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ""));
    reader.readAsText(file);
  }

  async function doPreview(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPreview(null);
    setResult(null);
    if (!csvText.trim()) {
      setError("Choose or paste a CSV first.");
      return;
    }
    setBusy("preview");
    try {
      const p = await apiFetch<Preview>("/data-import/preview", {
        method: "POST",
        body: JSON.stringify({ importType, csvText, mapping }),
      });
      setPreview(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not preview CSV.");
    } finally {
      setBusy(null);
    }
  }

  async function doImport() {
    setError(null);
    setBusy("import");
    try {
      const r = await apiFetch<ImportResult>("/data-import", {
        method: "POST",
        body: JSON.stringify({
          importType,
          csvText,
          mapping,
          policy,
          fileName: fileName || `${importType}.csv`,
        }),
      });
      if (r.approvalRequired) {
        setNote(
          `${r.message} Session ${r.sessionId}. When it is approved, paste that id under "Run an approved import".`,
        );
        setApprovedId(r.sessionId);
        setResult(null);
      } else {
        setResult(r);
        setNote(null);
      }
      loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setBusy(null);
    }
  }

  async function runApproved() {
    // A37 DATA021: the server runs the file that was approved, not anything sent now
    setError(null);
    setBusy("import");
    try {
      const r = await apiFetch<ImportResult>("/data-import", {
        method: "POST",
        body: JSON.stringify({ approvalSessionId: approvedId.trim() }),
      });
      setResult(r);
      setNote(null);
      loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run the approved import.");
    } finally {
      setBusy(null);
    }
  }
  async function rollbackSession(id: string) {
    // A37 DATA020
    setError(null);
    try {
      const r = await apiFetch<{ removed: number; reverted: number }>(
        `/registry-data37/sessions/${id}/rollback`,
        { method: "POST" },
      );
      setNote(`Rolled back: ${r.removed} record(s) removed, ${r.reverted} change(s) reverted.`);
      loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not roll back.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Data import</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Bulk-load students, results, staff or courses from a CSV. Preview the first rows before
        committing — nothing is written until you click "Run import". Admin-only.
      </p>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}
      {note && <p className="mt-4 text-sm text-ink/70">{note}</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="1. Choose file and preview">
          <form onSubmit={doPreview} className="space-y-3">
            <select
              aria-label="Import type"
              value={importType}
              onChange={(e) => {
                setImportType(e.target.value as typeof importType);
                setMapping({});
                setPreview(null);
              }}
              className="input"
            >
              {importTypes.map((t) => (
                <option key={t} value={t}>
                  {t[0].toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
            <label className="block text-xs">
              If some rows have problems:{" "}
              <select
                className="input"
                value={policy}
                onChange={(e) => setPolicy(e.target.value as typeof policy)}
              >
                <option value="skip_bad">Import the good rows and report the rest</option>
                <option value="abort_on_error">
                  Stop — import nothing if any row has a problem
                </option>
              </select>
            </label>
            <button
              type="button"
              className="text-sm underline"
              onClick={() =>
                download(
                  `/data-import/templates/${importType}.csv`,
                  `${importType}-import-template.csv`,
                )
              }
            >
              Download the {importType} template
            </button>
            <input
              aria-label="Choose a CSV file"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              className="input"
            />
            <textarea
              aria-label="…or paste CSV text directly, header row first"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={6}
              placeholder="…or paste CSV text directly, header row first"
              className="input font-mono text-xs"
            />
            <button
              type="submit"
              disabled={busy === "preview"}
              className="btn-primary disabled:opacity-50"
            >
              {busy === "preview" ? "Reading…" : "Preview"}
            </button>
          </form>

          {preview && (
            <div className="mt-6 border-t border-line pt-4">
              <p className="text-sm text-ink/70">
                {preview.totalRows} data row{preview.totalRows === 1 ? "" : "s"} detected. Expected
                columns for <strong>{importType}</strong>: {preview.expectedFields.join(", ")}
              </p>
              {preview.summary && (
                <p className="mt-3 text-sm">
                  <Badge tone={preview.summary.ready === preview.summary.total ? "ok" : "warn"}>
                    {preview.summary.ready} of {preview.summary.total} ready
                  </Badge>{" "}
                  <span className="text-ink/60">
                    {preview.summary.invalid} with problems · {preview.summary.duplicateInFile}{" "}
                    repeated in the file · {preview.summary.duplicateExisting} already in the
                    portal. Rows that are not ready are skipped and listed in an error report.
                  </span>
                </p>
              )}
              {preview.columns && preview.mapping && (
                <div className="mt-3 space-y-2">
                  <p className="text-sm font-medium">Column mapping</p>
                  {preview.columns.map((c) => (
                    <label key={c.name} className="flex items-center gap-2 text-xs">
                      <span className="w-40">
                        {c.name}
                        {c.required ? " *" : ""}
                      </span>
                      <select
                        className="input"
                        value={mapping[c.name] ?? preview.mapping?.[c.name] ?? ""}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, [c.name]: e.target.value || null }))
                        }
                      >
                        <option value="">(not in file)</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <p className="text-xs text-ink/50">
                    After changing a column, press Preview again.
                  </p>
                </div>
              )}
              {!!preview.missingRequired?.length && (
                <p className="mt-3 text-sm text-red-700">
                  Map these columns before importing: {preview.missingRequired.join(", ")}
                </p>
              )}
              {!!preview.roleChanges?.length && (
                <p className="mt-3 text-sm text-amber-700">
                  {preview.roleChanges.length} existing account(s) will change role, e.g.{" "}
                  {preview.roleChanges[0].email}: {preview.roleChanges[0].from} →{" "}
                  {preview.roleChanges[0].to}. Each change is audit-logged.
                </p>
              )}
              {!!preview.userChanges?.length && (
                <ul
                  className="mt-3 space-y-1 text-xs text-ink/70"
                  aria-label="Changes this file would make"
                >
                  {preview.userChanges.slice(0, 15).map((c, i) => (
                    <li key={i}>
                      Line {c.line} · {c.email} · {c.field}: {c.before || "(empty)"} → {c.after}
                    </li>
                  ))}
                </ul>
              )}
              {!!preview.issues?.length && (
                <ul className="mt-3 space-y-1 text-xs text-ink/60">
                  {preview.issues.slice(0, 10).map((i) => (
                    <li key={i.row}>
                      Line {i.row}: {i.problems.join("; ")}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                <Table
                  columns={preview.headers}
                  rows={preview.preview.map((row) => preview.headers.map((h) => row[h] ?? ""))}
                />
              </div>
              <button
                onClick={doImport}
                disabled={busy === "import" || !!preview.missingRequired?.length}
                className="btn-primary mt-4 disabled:opacity-50"
              >
                {busy === "import" ? "Importing…" : `Run import (${preview.totalRows} rows)`}
              </button>
            </div>
          )}

          {result && (
            <div className="mt-6 border-t border-line pt-4 text-sm">
              <p>
                <Badge tone={result.errorRows === 0 ? "ok" : "warn"}>
                  {result.successRows} succeeded / {result.errorRows} failed
                </Badge>
              </p>
              {result.errors.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-ink/60">
                  {result.errors.map((e, i) => (
                    <li key={i}>
                      {e.row !== undefined ? `Row ${e.row}: ` : ""}
                      {e.message ?? e.error ?? "Unknown error"}
                    </li>
                  ))}
                </ul>
              )}
              {result.errorsCsv && (
                <button
                  type="button"
                  className="mt-3 text-sm underline"
                  onClick={() => download(result.errorsCsv as string, "import-errors.csv")}
                >
                  Download the full error report
                </button>
              )}
              {result.resumeCsv && (
                <button
                  type="button"
                  className="mt-3 ml-4 text-sm underline"
                  onClick={() => download(result.resumeCsv as string, "rows-to-fix.csv")}
                >
                  Download the rows to fix and upload again
                </button>
              )}
            </div>
          )}
        </PortalSection>

        <PortalSection title="Run an approved import">
          <p className="text-xs text-ink/60">
            Imports of grades, results, staff and user updates wait for a second person's approval
            when that setting is on. Approvers decide under Registry operations → Data governance.
          </p>
          <input
            aria-label="Import session id"
            className="input mt-2"
            placeholder="Import session id"
            value={approvedId}
            onChange={(e) => setApprovedId(e.target.value)}
          />
          <button
            type="button"
            className="btn-primary mt-2 disabled:opacity-50"
            disabled={!approvedId.trim() || busy === "import"}
            onClick={runApproved}
          >
            Run the approved import
          </button>
        </PortalSection>

        <PortalSection title="Recent import sessions">
          {sessions && sessions.length === 0 && (
            <p className="text-sm text-ink/50">No imports yet.</p>
          )}
          <ul className="divide-y divide-line">
            {sessions?.map((s) => (
              <li key={s.id} className="py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    {s.importType} — {s.fileName}
                  </span>
                  <Badge
                    tone={s.status === "completed" ? (s.errorRows > 0 ? "warn" : "ok") : "neutral"}
                  >
                    {s.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink/45">
                  {new Date(s.createdAt).toLocaleString()} · {s.successRows}/{s.totalRows} succeeded
                  {s.importedByUser
                    ? ` · by ${s.importedByUser.name ?? s.importedByUser.email}`
                    : ""}
                </p>
                {s.status === "completed" && (
                  <button
                    type="button"
                    className="mt-1 text-xs underline"
                    onClick={() => rollbackSession(s.id)}
                  >
                    Roll back this import
                  </button>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
