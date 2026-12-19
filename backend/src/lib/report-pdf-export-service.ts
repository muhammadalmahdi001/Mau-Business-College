// A40 RPT031 — PDF export. Turns any report table into a printable A4-landscape PDF (title, period/generated line, repeating header, page numbers) using the built-in writer; checks the role may export, and logs the export.
import { fail } from "./a35-kit.js";
import { tablePdf } from "./simple-pdf.js";
import type { ReportTable } from "./a40-rpt-rules.js";
import { require as requirePerm } from "./report-distribution-permission-service.js";
import { logAccess } from "./report-access-log-service.js";
const cell = (v: unknown) =>
  v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 16).replace("T", " ") : String(v);
export const render = (t: ReportTable, periodLabel?: string) =>
  tablePdf(
    t.title,
    `${periodLabel ? periodLabel + " · " : ""}Generated ${t.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC${t.note ? " · " + t.note : ""}`,
    t.columns.map((c) => c.label),
    t.rows.map((r) => t.columns.map((c) => cell(r[c.key]))),
  );
export async function exportPdf(
  actor: { id: string; role: string },
  t: ReportTable,
  periodLabel?: string,
) {
  if (t.rows.length > 5000)
    return fail(
      413,
      "Too many rows for a PDF: narrow the period or add a filter, or export to a spreadsheet.",
    );
  const ok = await requirePerm(actor, t.key, "export");
  if (ok !== true) return ok;
  const buf = render(t, periodLabel);
  await logAccess(actor, t.key, "export_pdf", `${t.rows.length} rows`);
  return {
    filename: `${t.key}-${t.generatedAt.toISOString().slice(0, 10)}.pdf`,
    contentType: "application/pdf",
    buffer: buf,
  };
}
