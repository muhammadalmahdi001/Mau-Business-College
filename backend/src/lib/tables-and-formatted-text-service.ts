// A43 CNT011 — tables and formatted text: turns markdown/CSV into an accessible table (header row, scope, caption), validates it and returns the HTML to insert.
import {
  parseTable,
  validateTable,
  renderTable,
  markdownToHtml,
  sanitizeHtml,
  type Table,
} from "./a43-cnt-rules.js";
import { fail } from "./a43-kit.js";
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cur = "",
    q = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (q) {
      if (c === '"' && csv[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && csv[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}
export function build(input: {
  source: "markdown" | "csv";
  content: string;
  caption?: string;
  align?: ("left" | "right" | "center")[];
}) {
  let t: Table;
  if (input.source === "csv") {
    const r = parseCsv(input.content);
    if (r.length < 2) fail(400, "A table needs a header row and at least one data row.");
    t = {
      header: r[0].map((c) => c.trim()),
      rows: r.slice(1).map((x) => x.map((c) => c.trim())),
      align: r[0].map((_, i) => input.align?.[i] ?? "left"),
    };
  } else t = parseTable(input.content);
  t.caption = input.caption?.trim() || undefined;
  const v = validateTable(t);
  return { table: t, valid: v.ok, problems: v.problems, html: sanitizeHtml(renderTable(t)).html };
}
export function formatText(markdown: string) {
  return { html: sanitizeHtml(markdownToHtml(markdown)).html };
}
