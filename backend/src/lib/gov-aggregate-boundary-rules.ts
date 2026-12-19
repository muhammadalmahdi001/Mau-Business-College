// B3 BRD-021 — the aggregate-only data boundary for board-facing material. Pure: no database, no clock.
// Board papers may carry totals, rates and breakdowns. They may not carry anything that points at one student, applicant,
// staff member or payment. This file decides what counts as that, and says so in plain words.

export const SMALL_CELL_LIMIT = 5;

export type Violation = {
  path: string;
  kind:
    | "identifying_field"
    | "email"
    | "phone"
    | "admission_number"
    | "receipt_number"
    | "national_id"
    | "small_cell"
    | "row_level_list";
  message: string;
};

const FIELD_PATTERNS: { re: RegExp; label: string }[] = [
  {
    re: /(^|_|\b)(student|learner|applicant|trainee)[_\s-]?(id|no|number|name)\b/i,
    label: "a student or applicant identifier",
  },
  { re: /admission[_\s-]?(no|number)/i, label: "an admission number" },
  {
    re: /\b(national[_\s-]?id|id[_\s-]?number|passport)\b/i,
    label: "a national ID or passport number",
  },
  { re: /\bemail\b|e-mail/i, label: "an e-mail address" },
  { re: /\b(phone|mobile|msisdn|telephone)\b/i, label: "a phone number" },
  {
    re: /\b(receipt|transaction|invoice|payment|mpesa|cheque)[_\s-]?(id|no|number|ref|reference|code)\b/i,
    label: "a payment or receipt reference",
  },
  {
    re: /\b(full[_\s-]?name|first[_\s-]?name|last[_\s-]?name|surname)\b/i,
    label: "a person's name",
  },
  { re: /\b(date[_\s-]?of[_\s-]?birth|dob|home[_\s-]?address)\b/i, label: "a personal detail" },
];

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const KE_PHONE = /(?:\+?254|\b0)[17]\d{8}\b/;
const ADMISSION_NO = /\b[A-Z]{1,4}\d{0,3}\/\d{3,6}\/\d{2}\b/;
const RECEIPT_NO = /\b(?:RCP|REC|RCT|INV|PAY|TXN|MPESA)[-\s]?[A-Z0-9]{5,}\b/i;
const NATIONAL_ID = /\b\d{8}\b/;

const VALUE_PATTERNS: { re: RegExp; kind: Violation["kind"]; label: string }[] = [
  { re: EMAIL, kind: "email", label: "an e-mail address" },
  { re: KE_PHONE, kind: "phone", label: "a phone number" },
  { re: ADMISSION_NO, kind: "admission_number", label: "what looks like an admission number" },
  {
    re: RECEIPT_NO,
    kind: "receipt_number",
    label: "what looks like a receipt or transaction reference",
  },
];

const fieldLabel = (key: string): string | null =>
  FIELD_PATTERNS.find((p) => p.re.test(key))?.label ?? null;
const prettyPath = (path: string) =>
  path
    .replace(/^\$\.?/, "")
    .replace(/\.(\d+)(?=\.|$)/g, " row $1")
    .replace(/\./g, " › ") || "the report";

function scanValue(value: unknown, path: string, out: Violation[], depth: number): void {
  if (depth > 8 || out.length >= 200) return;
  if (typeof value === "string") {
    for (const p of VALUE_PATTERNS) {
      if (p.re.test(value)) {
        out.push({ path, kind: p.kind, message: `${prettyPath(path)} contains ${p.label}.` });
        return;
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => scanValue(v, `${path}.${i}`, out, depth + 1));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const label = fieldLabel(k);
      if (label) {
        out.push({
          path: `${path}.${k}`,
          kind: label.includes("e-mail")
            ? "email"
            : label.includes("phone")
              ? "phone"
              : label.includes("admission")
                ? "admission_number"
                : label.includes("payment")
                  ? "receipt_number"
                  : label.includes("national")
                    ? "national_id"
                    : "identifying_field",
          message: `"${k}" in ${prettyPath(path)} is ${label}. Board papers carry totals only.`,
        });
        continue;
      }
      scanValue(v, `${path}.${k}`, out, depth + 1);
    }
  }
}

/** A breakdown table is safe only when every cell that counts people is zero or at least the suppression limit. */
function scanTables(content: Record<string, unknown>, out: Violation[], limit: number): void {
  const tables = Array.isArray(content.tables) ? content.tables : [];
  tables.forEach((t, ti) => {
    if (!t || typeof t !== "object") return;
    const table = t as { name?: unknown; columns?: unknown; rows?: unknown };
    const name =
      typeof table.name === "string" && table.name.trim() ? table.name.trim() : `Table ${ti + 1}`;
    const columns = Array.isArray(table.columns) ? table.columns.map((c) => String(c)) : [];
    const rows = Array.isArray(table.rows) ? table.rows : [];
    if (rows.length > 400)
      out.push({
        path: `$.tables.${ti}`,
        kind: "row_level_list",
        message: `${name} has ${rows.length} rows. A list that long is a record list, not a summary. Group it first.`,
      });
    rows.forEach((row, ri) => {
      if (!Array.isArray(row)) return;
      row.forEach((cell, ci) => {
        const column = columns[ci] ?? `column ${ci + 1}`;
        const countColumn =
          /count|number|total|students|learners|applicants|staff|enrol|headcount|cases/i.test(
            column,
          );
        if (
          countColumn &&
          typeof cell === "number" &&
          Number.isFinite(cell) &&
          cell > 0 &&
          cell < limit
        ) {
          out.push({
            path: `$.tables.${ti}.rows.${ri}.${ci}`,
            kind: "small_cell",
            message: `${name}, row ${ri + 1}, "${column}" is ${cell}. Groups smaller than ${limit} could identify people; merge or hide this group.`,
          });
        }
      });
    });
  });
}

export function scanPayload(content: unknown, limit = SMALL_CELL_LIMIT): Violation[] {
  const out: Violation[] = [];
  if (content === null || content === undefined) return out;
  scanValue(content, "$", out, 0);
  if (content && typeof content === "object" && !Array.isArray(content))
    scanTables(content as Record<string, unknown>, out, limit);
  const seen = new Set<string>();
  return out.filter((v) =>
    seen.has(`${v.path}|${v.kind}`) ? false : (seen.add(`${v.path}|${v.kind}`), true),
  );
}

/** Throws a plain-language error when the payload crosses the boundary. Used before a board-facing record is submitted. */
export function assertAggregateOnly(content: unknown, limit = SMALL_CELL_LIMIT): void {
  const found = scanPayload(content, limit);
  if (found.length === 0) return;
  const first = found
    .slice(0, 3)
    .map((v) => v.message)
    .join(" ");
  const more = found.length > 3 ? ` (${found.length - 3} more.)` : "";
  throw Object.assign(new Error(`This material is not aggregate-only. ${first}${more}`), {
    status: 422,
    violations: found,
  });
}

/** Titles and descriptions travel with a pack even when the file does not: check the text a member sees in the list. */
export function textProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  for (const p of VALUE_PATTERNS)
    if (p.re.test(t))
      return `"${t.slice(0, 60)}" contains ${p.label}. Board papers carry totals only.`;
  if (/\b(student|applicant|learner)s?\s+(list|register|roll|names?)\b/i.test(t))
    return `"${t.slice(0, 60)}" reads like a list of individual students. Board papers carry totals only.`;
  if (/\b(payslip|salary\s+schedule|bank\s+statement|transaction\s+(list|log))\b/i.test(t))
    return `"${t.slice(0, 60)}" reads like a transaction-level or payroll record. Board papers carry totals only.`;
  return null;
}

export function summarise(violations: Violation[]) {
  const byKind: Record<string, number> = {};
  for (const v of violations) byKind[v.kind] = (byKind[v.kind] ?? 0) + 1;
  return { total: violations.length, clean: violations.length === 0, byKind };
}

/** Is a content value shaped the way the report form produces it? Rejects arrays, scalars and oversize payloads before scanning. */
export function contentProblem(content: unknown): string | null {
  if (content === null || content === undefined) return null;
  if (typeof content !== "object" || Array.isArray(content))
    return "Figures must be given as metrics and tables.";
  const size = JSON.stringify(content).length;
  if (size > 200_000) return "The figures are too large. Keep a board paper to summary tables.";
  return null;
}

export function isNationalIdLike(s: string): boolean {
  return NATIONAL_ID.test(s);
}
