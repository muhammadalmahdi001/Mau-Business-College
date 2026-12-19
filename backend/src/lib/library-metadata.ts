// A6b (LIB010, LIB011) — validation and cleaning of library resource metadata. Pure (no database imports).
//
// Gap closed: the catalogue accepted anything for the type-scoped fields (a 3-digit "ISBN", a "DOI" of free text),
// there was no way to edit or remove a resource after cataloguing, and author/publisher could not be corrected.

export const resourceMetadataKeysByType: Record<string, string[]> = {
  ebook: ["isbn", "edition", "publisher", "year"],
  journal: ["volume", "issue", "doi", "publisher", "year"],
  oer: ["license", "format", "year"],
  video: ["durationMinutes", "transcriptUrl", "year"],
  case_study: ["industry", "organisation", "year"],
  government_doc: ["agency", "referenceNumber", "publicationDate", "year"],
};

export const RESOURCE_TYPES = Object.keys(resourceMetadataKeysByType);

/** Strips hyphens/spaces and upper-cases a trailing X. */
export function normaliseIsbn(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidIsbn(raw: string): boolean {
  const s = normaliseIsbn(raw);
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === "X" ? 10 : Number(s[i])) * (10 - i);
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0;
  }
  return false;
}

export function normaliseDoi(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "");
}

export function isValidDoi(raw: string): boolean {
  return /^10\.\d{4,9}\/\S+$/.test(normaliseDoi(raw));
}

export function isValidYear(raw: string, now = new Date()): boolean {
  return /^\d{4}$/.test(raw) && Number(raw) >= 1000 && Number(raw) <= now.getUTCFullYear() + 1;
}

function isHttpUrl(raw: string): boolean {
  try {
    return /^https?:$/.test(new URL(raw).protocol);
  } catch {
    return false;
  }
}

export type MetadataResult = { metadata: Record<string, string> | null; errors: string[] };

/**
 * Keeps only the keys allowed for the type, trims values, normalises ISBN/DOI, and reports every invalid value.
 * Returns metadata null when nothing is left, so the caller can clear the column.
 */
export function cleanMetadata(
  type: string,
  input: Record<string, string> | null | undefined,
  now = new Date(),
): MetadataResult {
  const errors: string[] = [];
  if (!input) return { metadata: null, errors };
  const out: Record<string, string> = {};
  for (const key of resourceMetadataKeysByType[type] ?? []) {
    const value = (input[key] ?? "").toString().trim();
    if (!value) continue;
    if (key === "isbn") {
      if (!isValidIsbn(value)) {
        errors.push(`"${value}" is not a valid ISBN-10 or ISBN-13.`);
        continue;
      }
      out.isbn = normaliseIsbn(value);
    } else if (key === "doi") {
      if (!isValidDoi(value)) {
        errors.push(`"${value}" is not a valid DOI (expected 10.xxxx/...).`);
        continue;
      }
      out.doi = normaliseDoi(value);
    } else if (key === "year") {
      if (!isValidYear(value, now)) {
        errors.push(`"${value}" is not a valid 4-digit year.`);
        continue;
      }
      out.year = value;
    } else if (key === "transcriptUrl") {
      if (!isHttpUrl(value)) {
        errors.push("The transcript link must be an http(s) URL.");
        continue;
      }
      out[key] = value;
    } else if (key === "durationMinutes") {
      if (!/^\d{1,4}$/.test(value) || Number(value) < 1) {
        errors.push("Duration must be a whole number of minutes.");
        continue;
      }
      out[key] = value;
    } else {
      out[key] = value.slice(0, 200);
    }
  }
  return { metadata: Object.keys(out).length ? out : null, errors };
}

export type ResourceEdit = {
  title?: string;
  author?: string | null;
  subject?: string | null;
  fileUrl?: string | null;
  externalUrl?: string | null;
  licence?: string;
  content?: string | null;
  type?: string;
};

/** Trim and blank-to-null normalisation so an emptied box clears the field instead of being ignored. */
export function normaliseEdit(e: ResourceEdit): ResourceEdit {
  const out: ResourceEdit = { ...e };
  for (const k of ["author", "subject", "content", "fileUrl", "externalUrl"] as const) {
    if (k in out && typeof out[k] === "string") {
      const t = (out[k] as string).trim();
      out[k] = t === "" ? null : t;
    }
  }
  if (typeof out.title === "string") out.title = out.title.trim();
  return out;
}
