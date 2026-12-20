import { defineService } from "../../core/service";
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
/** Accessible, print-ready HTML: lang attribute, one h1, table captions + scoped headers, all text escaped. Contains no scripts or external resources. */
export default defineService<
  {
    title: string;
    lang?: string;
    sections: Array<{
      heading: string;
      paragraphs?: string[];
      table?: { caption: string; headers: string[]; rows: string[][] };
    }>;
  },
  { html: string; bytes: number }
>(
  {
    code: "POE-FOL-019",
    name: "Generate accessible printable views",
    roles: "any",
    covers: ["POE-ACC-016"],
  },
  ({ title, lang = "en", sections }) => {
    const body = sections
      .map(
        (s) =>
          `<section><h2>${esc(s.heading)}</h2>${(s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join("")}${s.table ? `<table><caption>${esc(s.table.caption)}</caption><thead><tr>${s.table.headers.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join("")}</tr>`).join("")}</tbody></table>` : ""}</section>`,
      )
      .join("");
    const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12pt/1.4 serif;max-width:48em;margin:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid #000;padding:.25em}@media print{section{break-inside:avoid}}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`;
    return { html, bytes: html.length };
  },
);
