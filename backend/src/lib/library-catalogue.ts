// A6b (LIB001, LIB016, LIB017, LIB018) — catalogue filtering, categories and subject discovery. Pure (no database imports).
//
// Gap closed: filters were only type/licence/subject and ran in the route; there was no author, ISBN or year filter,
// no way to list the categories or subjects that exist (so "subject-based discovery" meant guessing a subject word),
// and the subject filter matched a bare substring with no normalisation.
import { normaliseIsbn } from "./library-metadata.js";

export type CatalogueRow = {
  id: string;
  title: string;
  author: string | null;
  type: string;
  subject: string | null;
  licence: string | null;
  addedAt: Date | string;
  metadata?: unknown;
};

export type CatalogueFilter = {
  type?: string;
  licence?: string;
  subject?: string;
  author?: string;
  isbn?: string;
  yearFrom?: number;
  yearTo?: number;
};

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const yearNum = (v: unknown): number | undefined => {
  const s = str(v);
  return s && /^\d{4}$/.test(s) ? Number(s) : undefined;
};

/** Reads the filters from a query string, ignoring junk (an invalid year simply is not applied). */
export function parseCatalogueFilter(q: Record<string, unknown>): CatalogueFilter {
  const f: CatalogueFilter = {};
  const type = str(q.type);
  if (type) f.type = type.toLowerCase();
  const licence = str(q.licence);
  if (licence) f.licence = licence.toLowerCase();
  const subject = str(q.subject);
  if (subject) f.subject = subject.toLowerCase();
  const author = str(q.author);
  if (author) f.author = author.toLowerCase();
  const isbn = str(q.isbn);
  if (isbn) f.isbn = normaliseIsbn(isbn);
  const yf = yearNum(q.yearFrom ?? q.year);
  if (yf !== undefined) f.yearFrom = yf;
  const yt = yearNum(q.yearTo ?? q.year);
  if (yt !== undefined) f.yearTo = yt;
  if (f.yearFrom !== undefined && f.yearTo !== undefined && f.yearFrom > f.yearTo)
    [f.yearFrom, f.yearTo] = [f.yearTo, f.yearFrom];
  return f;
}

export const hasFilter = (f: CatalogueFilter) => Object.keys(f).length > 0;

function metaString(r: CatalogueRow, key: string): string | undefined {
  const m = r.metadata as Record<string, unknown> | null | undefined;
  const v = m?.[key];
  return typeof v === "string" ? v : undefined;
}

/** Year used for filtering: metadata year, else the year of publicationDate; resources with neither never match a year filter. */
export function resourceYear(r: CatalogueRow): number | undefined {
  return (
    yearNum(metaString(r, "year")) ??
    yearNum(metaString(r, "publicationDate")?.match(/\b(\d{4})\b/)?.[1])
  );
}

export function matchesFilter(r: CatalogueRow, f: CatalogueFilter): boolean {
  if (f.type && r.type !== f.type) return false;
  if (f.licence && (r.licence ?? "") !== f.licence) return false;
  if (f.subject && !(r.subject ?? "").toLowerCase().includes(f.subject)) return false;
  if (f.author && !(r.author ?? "").toLowerCase().includes(f.author)) return false;
  if (f.isbn) {
    const have = metaString(r, "isbn");
    if (!have || normaliseIsbn(have) !== f.isbn) return false;
  }
  if (f.yearFrom !== undefined || f.yearTo !== undefined) {
    const y = resourceYear(r);
    if (y === undefined) return false;
    if (f.yearFrom !== undefined && y < f.yearFrom) return false;
    if (f.yearTo !== undefined && y > f.yearTo) return false;
  }
  return true;
}

export function applyFilter<T extends CatalogueRow>(
  rows: T[],
  f: CatalogueFilter,
  limit = 100,
): T[] {
  return rows.filter((r) => matchesFilter(r, f)).slice(0, limit);
}

export type Facets = {
  types: { value: string; count: number }[];
  licences: { value: string; count: number }[];
  subjects: { value: string; count: number }[];
  years: { min: number; max: number } | null;
};

const tally = (vals: (string | null | undefined)[]) => {
  const m = new Map<string, { value: string; count: number }>();
  for (const v of vals) {
    const t = (v ?? "").trim();
    if (!t) continue;
    const key = t.toLowerCase();
    const cur = m.get(key);
    if (cur) cur.count++;
    else m.set(key, { value: t, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
};

/** Categories (type), licence classes and subjects that actually exist, with counts, so screens offer real choices. */
export function buildFacets(rows: CatalogueRow[]): Facets {
  const years = rows.map(resourceYear).filter((y): y is number => y !== undefined);
  return {
    types: tally(rows.map((r) => r.type)),
    licences: tally(rows.map((r) => r.licence)),
    subjects: tally(rows.map((r) => r.subject)),
    years: years.length ? { min: Math.min(...years), max: Math.max(...years) } : null,
  };
}

/** Escapes LIKE wildcards so a search for "100%" or "a_b" is literal. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
