// A small, correct CSV reader and writer: quoted fields, escaped quotes, newlines inside quotes, and delimiter detection.

export function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const candidates = [",", ";", "\t", "|"];
  let best = ",";
  let bestCount = -1;
  for (const d of candidates) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** Returns {header: string[], rows: string[][]}. Blank lines are skipped. */
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell !== "")) rows.push(row);
  const header = (rows.shift() || []).map((h) => h.trim());
  return { header, rows, delimiter };
}

const needsQuotes = (value) => /[",\n\r]/.test(value);

export function toCsv(header, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return "";
    const text = String(v);
    return needsQuotes(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [header.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n");
}
