// RFC 4180 CSV: quoted fields, escaped quotes, embedded commas/newlines.
import { VErr } from "../util.mjs";
export function parseCsv(text) {
  const rows = [];
  let row = [],
    f = "",
    q = false,
    i = 0;
  const s = String(text).replace(/^\uFEFF/, "");
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"' && f === "") q = true;
    else if (c === ",") {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(f);
      f = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else f += c;
  }
  if (q) throw new VErr("CSV has an unterminated quoted field");
  row.push(f);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}
export const toCsv = (rows) =>
  rows
    .map((r) =>
      r
        .map((v) => {
          const t = v == null ? "" : String(v);
          return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
        })
        .join(","),
    )
    .join("\n") + "\n";
export function parseTable(text) {
  const r = parseCsv(text);
  if (r.length < 2) throw new VErr("CSV needs a header row and at least one data row");
  const head = r[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return r.slice(1).map((row, n) => {
    if (row.length > head.length)
      throw new VErr(`row ${n + 2} has ${row.length} fields but the header has ${head.length}`);
    return Object.fromEntries(head.map((h, k) => [h, (row[k] ?? "").trim()]));
  });
}
