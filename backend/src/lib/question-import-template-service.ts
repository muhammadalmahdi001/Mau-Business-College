// A33 QBN025 — question import templates: a downloadable CSV template with an example row, the column guide, and a dry-run validator that reports every bad row before anything is saved.
import { IMPORT_COLUMNS, importTemplateCsv, rowsFromCsv } from "./a33-qbn-rules.js";

export const importTemplate = () => ({
  filename: "question-import-template.csv",
  csv: importTemplateCsv(),
});
export const importColumnGuide = () => ({
  columns: [...IMPORT_COLUMNS],
  notes: [
    "type: mcq | short_answer | essay",
    "correct: for mcq the letter (A–D) or the exact option text",
    "tags: separate with semicolons",
    "marks defaults to 1; difficulty defaults to medium",
    "up to 500 questions per file",
  ],
});
export function validateImport(csv: string) {
  const r = rowsFromCsv(csv);
  return { valid: r.rows.length, errors: r.errors, ok: r.errors.length === 0 && r.rows.length > 0 };
}
