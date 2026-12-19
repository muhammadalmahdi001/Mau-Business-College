import { boundTable } from "./b12-rules.js";
import { exportPolicyNow } from "./b12-guards.js";
// A40 RPT031 — a small dependency-free PDF writer for tabular reports (A4 landscape, Helvetica, repeating header row, page numbers). Text only, WinAnsi-safe (other characters become "?"). Enough for a printable report; not a layout engine.
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const safe = (s: string) =>
  s.replace(
    /[^\x20-\x7e]/g,
    (c) =>
      (
        ({
          "–": "-",
          "—": "-",
          "’": "'",
          "‘": "'",
          "“": '"',
          "”": '"',
          "…": "...",
          "×": "x",
          "÷": "/",
          "≥": ">=",
          "≤": "<=",
        }) as Record<string, string>
      )[c] ?? "?",
  );
export function tablePdf(
  title: string,
  subtitle: string,
  columns0: string[],
  rows0: string[][],
): Buffer {
  const { columns, rows } = boundTable(
    columns0,
    rows0,
    exportPolicyNow().maxRows,
    exportPolicyNow().dropColumns,
  ); // B12 RPT-012
  const W = 842,
    H = 595,
    M = 36,
    rowH = 14,
    bodyRows = Math.floor((H - 2 * M - 60) / rowH),
    colW = (W - 2 * M) / Math.max(columns.length, 1),
    maxChars = Math.max(4, Math.floor(colW / 4.6));
  const cut = (s: string) => {
    const t = safe(s);
    return t.length > maxChars ? t.slice(0, maxChars - 1) + "." : t;
  };
  const pages: string[][][] = [];
  for (let i = 0; i < Math.max(rows.length, 1); i += bodyRows)
    pages.push(rows.slice(i, i + bodyRows));
  const objs: string[] = [];
  const add = (s: string) => {
    objs.push(s);
    return objs.length;
  };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  const font = add(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ),
    bold = add(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ),
    kids: number[] = [];
  pages.forEach((pageRows, pi) => {
    let c = `BT /F2 14 Tf ${M} ${H - M} Td (${esc(safe(title))}) Tj ET\nBT /F1 8 Tf ${M} ${H - M - 14} Td (${esc(safe(subtitle))}) Tj ET\n`;
    let y = H - M - 40;
    c += `0.9 g ${M} ${y - 3} ${W - 2 * M} ${rowH} re f 0 g\n`;
    columns.forEach((h, ci) => {
      c += `BT /F2 8 Tf ${M + ci * colW + 2} ${y} Td (${esc(cut(h))}) Tj ET\n`;
    });
    y -= rowH;
    pageRows.forEach((r, ri) => {
      if (ri % 2) c += `0.96 g ${M} ${y - 3} ${W - 2 * M} ${rowH} re f 0 g\n`;
      r.forEach((cell, ci) => {
        c += `BT /F1 8 Tf ${M + ci * colW + 2} ${y} Td (${esc(cut(cell))}) Tj ET\n`;
      });
      y -= rowH;
    });
    c += `BT /F1 7 Tf ${W - M - 60} ${M - 12} Td (Page ${pi + 1} of ${pages.length}) Tj ET\n`;
    const content = add(`<< /Length ${Buffer.byteLength(c, "latin1")} >>\nstream\n${c}endstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
