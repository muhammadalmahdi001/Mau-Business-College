import { defineService, ensure } from "../../core/service";
export interface ReportTemplate {
  id: string;
  body: string;
  assessmentBody: string;
  columns: Array<{ key: string; label: string; format?: "text" | "date" | "percent" | "number" }>;
  footer?: string;
  title: string;
}
/** Report templates per assessment body: validates a template (unique keys, label length, no unknown placeholders) and renders a report from rows into CSV (RFC 4180 quoting with formula-injection guard) or HTML (escaped). Same data, different body layouts, no code changes. */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fmt = (v: unknown, f?: string) =>
  v === null || v === undefined || v === ""
    ? ""
    : f === "percent"
      ? `${Number(v)}%`
      : f === "date"
        ? String(v).slice(0, 10)
        : String(v);
export default defineService<
  {
    template: ReportTemplate;
    rows: Array<Record<string, unknown>>;
    format: "csv" | "html";
    params?: Record<string, string>;
    generatedAt?: string;
  },
  { valid: boolean; problems: string[]; output?: string; rowCount: number }
>(
  {
    code: "POE-REP-029",
    name: "Support report templates by assessment body",
    roles: [
      "programme_coordinator",
      "registrar",
      "qa_officer",
      "institution_admin",
      "internal_verifier",
    ],
  },
  ({ template: t, rows, format, params = {}, generatedAt }, ctx) => {
    const p: string[] = [];
    const keys = new Set<string>();
    for (const c of t.columns) {
      if (!/^[A-Za-z][\w.]*$/.test(c.key)) p.push(`column key '${c.key}' is invalid`);
      if (keys.has(c.key)) p.push(`duplicate column '${c.key}'`);
      keys.add(c.key);
      if (!c.label.trim() || c.label.length > 60)
        p.push(`column '${c.key}' needs a label of 1-60 characters`);
    }
    if (!t.assessmentBody.trim()) p.push("name the assessment body");
    if (!t.columns.length) p.push("at least one column");
    const ph = (s: string) =>
      s.replace(/\{(\w+)\}/g, (_, k) =>
        k in params
          ? params[k]
          : k === "generatedAt"
            ? (generatedAt ?? ctx.now().toISOString())
            : k === "body"
              ? t.assessmentBody
              : `{${k}}`,
      );
    const unresolved = (ph(t.title) + ph(t.footer ?? "")).match(/\{\w+\}/g);
    if (unresolved) p.push(`unresolved placeholders: ${[...new Set(unresolved)].join(", ")}`);
    if (p.length) return { valid: false, problems: p, rowCount: rows.length };
    ensure(rows.length <= 50000, "too many rows for one report");
    if (format === "csv") {
      const lines = [t.columns.map((c) => csvCell(c.label)).join(",")];
      for (const r of rows)
        lines.push(t.columns.map((c) => csvCell(fmt(r[c.key], c.format))).join(","));
      return {
        valid: true,
        problems: [],
        output: lines.join("\r\n") + "\r\n",
        rowCount: rows.length,
      };
    }
    const th = t.columns.map((c) => `<th scope="col">${esc(c.label)}</th>`).join("");
    const body = rows
      .map(
        (r) =>
          `<tr>${t.columns.map((c) => `<td>${esc(fmt(r[c.key], c.format))}</td>`).join("")}</tr>`,
      )
      .join("");
    return {
      valid: true,
      problems: [],
      output: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(ph(t.title))}</title></head><body><main><h1>${esc(ph(t.title))}</h1><table><caption>${esc(t.assessmentBody)}</caption><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>${t.footer ? `<footer>${esc(ph(t.footer))}</footer>` : ""}</main></body></html>`,
      rowCount: rows.length,
    };
  },
);
