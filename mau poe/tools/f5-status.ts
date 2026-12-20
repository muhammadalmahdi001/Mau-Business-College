/**
 * Writes the batch F5 column of F1-FEATURE-STATUS.csv: for each of the features built in F5, where a person finds it
 * ("Wired: Review workbench › Evidence review (assessor)"). Run with `npx tsx tools/f5-status.ts`; it is safe to run again.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { ALL_SPECS } from "../src/backend/bff/f5/registry";
import { SCREEN_BY_ID } from "../src/backend/bff/f5/screens";

const FILE = new URL("../F1-FEATURE-STATUS.csv", import.meta.url);

/** A small CSV reader that understands quotes, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export const toCsv = (rows: string[][]): string =>
  rows
    .map((r) => r.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\r\n") + "\r\n";

export function describe(code: string): string | null {
  const f = ALL_SPECS.find((x) => x.code === code);
  if (!f) return null;
  const screen = SCREEN_BY_ID.get(f.screen)!;
  const group = screen.groups.find((g) => g.id === f.group)!;
  return `Wired: ${screen.title} › ${group.title} (${f.personas.join(", ")})`;
}

function main(): void {
  const rows = parseCsv(readFileSync(FILE, "utf8")).filter((r) => r.length > 1);
  const header = rows[0];
  let col = header.indexOf("F5 status");
  if (col < 0) {
    header.push("F5 status");
    col = header.length - 1;
  }
  let set = 0;
  for (const r of rows.slice(1)) {
    while (r.length < header.length) r.push("");
    const text = describe(r[0]);
    r[col] = text ?? r[col];
    if (text) set++;
  }
  writeFileSync(FILE, toCsv(rows));
  console.log(`F5 status written for ${set} features (${rows.length - 1} rows in the register)`);
}

if (process.argv[1] && process.argv[1].endsWith("f5-status.ts")) main();
