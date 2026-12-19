// A40 RPT032 — spreadsheet export. Writes a real .xlsx (header row, numbers as numbers, frozen header, sized columns, formula-looking text neutralised) with the built-in writer; checks the role may export, and logs the export.
import { fail } from "./a35-kit.js";
import { tableXlsx } from "./simple-xlsx.js";
import type { ReportTable } from "./a40-rpt-rules.js";
import { require as requirePerm } from "./report-distribution-permission-service.js";
import { logAccess } from "./report-access-log-service.js";
export const render = (t: ReportTable) =>
  tableXlsx(
    t.title,
    t.columns.map((c) => c.label),
    t.rows.map((r) => t.columns.map((c) => r[c.key])),
  );
export async function exportXlsx(actor: { id: string; role: string }, t: ReportTable) {
  if (t.rows.length > 100_000) return fail(413, "Too many rows: add a filter.");
  const ok = await requirePerm(actor, t.key, "export");
  if (ok !== true) return ok;
  const buf = render(t);
  await logAccess(actor, t.key, "export_xlsx", `${t.rows.length} rows`);
  return {
    filename: `${t.key}-${t.generatedAt.toISOString().slice(0, 10)}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: buf,
  };
}
