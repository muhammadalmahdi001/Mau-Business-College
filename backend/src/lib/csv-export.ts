// A15 (SEC011, SEC043, DATA) — one place that turns rows into a downloadable CSV.
// Three exports (data-export, KUCCPS, regulatory reports) used csv-stringify directly, which
//  * does not neutralise spreadsheet formulas (a student called "=HYPERLINK(...)" ran when staff opened the file),
//  * wrote Content-Disposition from raw data (results export put the assessment title in the header, so an accented
//    or non-Latin title made Node throw ERR_INVALID_CHAR and the download failed with a 500).
// Pure: no database, no Express runtime import.
import type { Response } from "express";
import { toCsv } from "./quiz-engine.js";
import { contentDisposition } from "./content-disposition.js";

export type CsvCell = string | number | boolean | Date | null | undefined;

export function cellValue(v: CsvCell): string | number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === "boolean") return v ? "true" : "false";
  return v;
}

/** Rows keyed by column name -> CSV text with a header line. Columns default to the first row's keys. */
export function objectsToCsv(rows: Record<string, CsvCell>[], columns?: string[]): string {
  const cols = columns ?? (rows[0] ? Object.keys(rows[0]) : []);
  if (cols.length === 0) return "";
  return toCsv([cols, ...rows.map((r) => cols.map((c) => cellValue(r[c])))]);
}

/** ASCII-only, header-safe file name built from free text such as an assessment title. */
export function csvFileName(base: string, ext = "csv"): string {
  const slug = base
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "export"}.${ext.replace(/[^a-z0-9]/gi, "") || "csv"}`;
}

export function sendCsv(res: Response, fileName: string, csv: string): void {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", contentDisposition("attachment", fileName));
  res.setHeader("Cache-Control", "no-store"); // personal data: never kept by a shared cache
  res.send(csv);
}
