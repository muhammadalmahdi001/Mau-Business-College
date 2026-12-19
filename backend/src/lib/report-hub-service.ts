// A40 RPT — the single entry point the screens and the export route use: pick a report, a period and filters, get the table (or a PDF / XLSX / CSV of it) with permissions, version history and access log applied.
import { fail } from "./a35-kit.js";
import { REPORT_KEYS, isReportKey, type Filter } from "./a40-rpt-rules.js";
import { toCsv } from "./a33-assignment-rules.js";
import * as integration from "./integration-health-report-service.js";
import * as security from "./security-audit-report-service.js";
import * as accessibility from "./accessibility-audit-report-service.js";
import * as dataQ from "./data-quality-report-service.js";
import * as improvement from "./quality-improvement-report-service.js";
import * as appealsReport from "./appeal-reporting-service.js";
import { exportPdf } from "./report-pdf-export-service.js";
import { exportXlsx } from "./report-spreadsheet-export-service.js";
import { logAccess } from "./report-access-log-service.js";
import { require as requirePerm } from "./report-distribution-permission-service.js";
import { get as calcDoc } from "./report-calculation-doc-service.js";
type Actor = { id: string; role: string };
const GEN = {
  "integration-health": integration.generate,
  "security-audit": security.generate,
  "accessibility-audit": accessibility.generate,
  "data-quality": dataQ.generate,
  "quality-improvement": improvement.generate,
  appeals: appealsReport.generate,
} as const;
export const catalogue = () => REPORT_KEYS.map((key) => ({ key }));
export async function run(
  actor: Actor,
  key: string,
  o: { period?: string; filters?: Filter[]; prior?: { runId: string; attempt: number } } = {},
) {
  if (!isReportKey(key)) return fail(404, "Unknown report.");
  const r = await GEN[key](actor, o);
  if ("table" in (r as object)) return { ...(r as object), calculation: await calcDoc(key) };
  return r;
}
export async function download(
  actor: Actor,
  key: string,
  format: "pdf" | "xlsx" | "csv",
  o: { period?: string; filters?: Filter[] } = {},
) {
  const r = (await run(actor, key, o)) as {
    table?: import("./a40-rpt-rules.js").ReportTable;
    period?: { label: string };
  };
  if (!r.table) return r;
  if (format === "pdf") return exportPdf(actor, r.table, r.period?.label);
  if (format === "xlsx") return exportXlsx(actor, r.table);
  const ok = await requirePerm(actor, key, "export");
  if (ok !== true) return ok;
  await logAccess(actor, key, "export_csv", `${r.table.rows.length} rows`);
  return {
    filename: `${key}-${r.table.generatedAt.toISOString().slice(0, 10)}.csv`,
    contentType: "text/csv; charset=utf-8",
    buffer: Buffer.from(
      toCsv(
        r.table.columns.map((c) => c.label),
        r.table.rows.map((x) => r.table!.columns.map((c) => x[c.key])),
      ),
      "utf8",
    ),
  };
}
