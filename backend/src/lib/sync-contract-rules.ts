// A29 (INTG001/003/004/005/008/010/034, EXM047, GRD041) — one versioned, idempotent hand-off format for the records the
// institution exchanges with the main portal, the academic-records system and spreadsheets.
// External systems are not reachable from this codebase, so the contract is the deliverable: a versioned JSON envelope or
// a CSV, a dry run that reports every bad row, an idempotency key so a retried upload never applies twice, and an error
// report the sender can fix and resend. Pure: no database, no Express.
import { createHash } from "node:crypto";
import { parseCsv, toCsv } from "./quiz-engine.js";

export const SYNC_VERSION = "1.0";
export const SYNC_CONTRACT = "measur-sync";
export const MAX_SYNC_ROWS = 2000;

export type SyncEntity = "students" | "staff" | "enrolments" | "grades" | "competency-results";
export type SyncRow = Record<string, string | number | null>;
export type SyncRowError = { row: number; key: string; field: string; message: string };

type Spec = {
  label: string;
  columns: string[];
  required: string[]; // needed on an inbound row
  key: string; // natural key the sender uses
  importable: boolean; // inbound allowed at all
  readRoles: string[];
  writeRoles: string[];
  why?: string; // shown when inbound is refused
};

const REG = ["REGISTRAR", "ICT_ADMIN", "SUPER_ADMIN"];
const EXAMS = ["REGISTRAR", "EXAMINATION_OFFICER", "ICT_ADMIN", "SUPER_ADMIN"];

export const SYNC_ENTITIES: Record<SyncEntity, Spec> = {
  students: {
    label: "Student records",
    key: "admissionNumber",
    importable: true,
    readRoles: REG,
    writeRoles: REG,
    columns: [
      "admissionNumber",
      "studentNumber",
      "fullName",
      "email",
      "programmeCode",
      "intake",
      "studyMode",
      "academicStatus",
    ],
    required: ["admissionNumber"],
  },
  staff: {
    label: "Staff records",
    key: "staffNumber",
    importable: true,
    readRoles: ["HR_OFFICER", "ICT_ADMIN", "SUPER_ADMIN"],
    writeRoles: ["HR_OFFICER", "ICT_ADMIN", "SUPER_ADMIN"],
    columns: [
      "staffNumber",
      "fullName",
      "email",
      "department",
      "tvetaLicenceNumber",
      "licenceExpiry",
    ],
    required: ["staffNumber"],
  },
  enrolments: {
    label: "Course enrolments",
    key: "admissionNumber+unitCode+semester",
    importable: true,
    readRoles: REG,
    writeRoles: REG,
    columns: ["admissionNumber", "unitCode", "semester", "status", "finalGrade"],
    required: ["admissionNumber", "unitCode", "semester", "status"],
  },
  grades: {
    label: "Results",
    key: "admissionNumber+unitCode+assessment",
    importable: false,
    readRoles: EXAMS,
    writeRoles: [],
    columns: [
      "admissionNumber",
      "unitCode",
      "semester",
      "assessment",
      "score",
      "totalMarks",
      "competencyResult",
      "approved",
      "gradedAt",
    ],
    required: [],
    why: "Results are never overwritten by an upload. A mark changes only through a results-amendment request approved by a second person.",
  },
  "competency-results": {
    label: "Competency results",
    key: "admissionNumber+competency",
    importable: false,
    readRoles: EXAMS,
    writeRoles: [],
    columns: [
      "admissionNumber",
      "competency",
      "level",
      "assessmentScore",
      "achievedAt",
      "trainerVerified",
    ],
    required: [],
    why: "Competency results come only from a trainer or examiner verifying evidence; an upload cannot award one.",
  },
};

export const SYNC_ENTITY_LIST = Object.keys(SYNC_ENTITIES) as SyncEntity[];
export const isSyncEntity = (v: unknown): v is SyncEntity =>
  typeof v === "string" && v in SYNC_ENTITIES;

const STATUSES = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "WITHDRAWN", "GRADUATED", "EXCLUDED"];
const ENROL_STATUSES = ["in_progress", "completed", "failed", "withdrawn"];

export function readProblem(entity: SyncEntity, role: string): string | null {
  return SYNC_ENTITIES[entity].readRoles.includes(role)
    ? null
    : `Your role cannot export ${SYNC_ENTITIES[entity].label.toLowerCase()}.`;
}
export function writeProblem(entity: SyncEntity, role: string): string | null {
  const s = SYNC_ENTITIES[entity];
  if (!s.importable) return s.why ?? "This record type cannot be imported.";
  return s.writeRoles.includes(role) ? null : `Your role cannot import ${s.label.toLowerCase()}.`;
}

/** Stable text of rows, so the same data always gives the same checksum whatever order keys arrive in. */
export function checksum(rows: SyncRow[]): string {
  const stable = rows.map((r) =>
    Object.keys(r)
      .sort()
      .map((k) => [k, r[k] ?? null]),
  );
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex").slice(0, 32);
}

export function buildEnvelope(
  entity: SyncEntity,
  rows: SyncRow[],
  generatedAt: Date,
  filters: Record<string, string> = {},
) {
  return {
    contract: SYNC_CONTRACT,
    version: SYNC_VERSION,
    entity,
    generatedAt: generatedAt.toISOString(),
    filters,
    count: rows.length,
    checksum: checksum(rows),
    rows,
  };
}

export function keyOf(entity: SyncEntity, row: SyncRow): string {
  return SYNC_ENTITIES[entity].key
    .split("+")
    .map((k) => String(row[k] ?? "").trim())
    .join("|");
}

const clean = (v: unknown): string | number | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

/** Turns an uploaded envelope (object or JSON text) into rows plus problems with the envelope itself. */
export function readEnvelope(
  entity: SyncEntity,
  input: unknown,
): { rows: SyncRow[]; errors: SyncRowError[]; declaredChecksum?: string } {
  const errors: SyncRowError[] = [];
  let doc: unknown = input;
  if (typeof input === "string") {
    try {
      doc = JSON.parse(input);
    } catch {
      return {
        rows: [],
        errors: [{ row: 0, key: "", field: "file", message: "That is not valid JSON." }],
      };
    }
  }
  const d = doc as {
    contract?: unknown;
    version?: unknown;
    entity?: unknown;
    rows?: unknown;
    checksum?: unknown;
  } | null;
  if (!d || typeof d !== "object")
    return {
      rows: [],
      errors: [{ row: 0, key: "", field: "file", message: "Expected a JSON object." }],
    };
  if (d.contract !== SYNC_CONTRACT)
    errors.push({
      row: 0,
      key: "",
      field: "contract",
      message: `contract must be "${SYNC_CONTRACT}".`,
    });
  if (typeof d.version !== "string" || d.version.split(".")[0] !== SYNC_VERSION.split(".")[0])
    errors.push({
      row: 0,
      key: "",
      field: "version",
      message: `Unsupported version ${String(d.version)}; this server speaks ${SYNC_VERSION}.`,
    });
  if (d.entity !== entity)
    errors.push({
      row: 0,
      key: "",
      field: "entity",
      message: `This file holds "${String(d.entity)}", not "${entity}".`,
    });
  if (!Array.isArray(d.rows)) {
    errors.push({ row: 0, key: "", field: "rows", message: "rows must be a list." });
    return { rows: [], errors };
  }
  if (d.rows.length > MAX_SYNC_ROWS)
    errors.push({
      row: 0,
      key: "",
      field: "rows",
      message: `At most ${MAX_SYNC_ROWS} rows per upload; split the file.`,
    });
  const cols = SYNC_ENTITIES[entity].columns;
  const rows = (d.rows as Record<string, unknown>[])
    .slice(0, MAX_SYNC_ROWS)
    .map((r) => Object.fromEntries(cols.map((c) => [c, clean(r?.[c])])) as SyncRow);
  const declared = typeof d.checksum === "string" ? d.checksum : undefined;
  if (declared && errors.length === 0 && declared !== checksum(rows))
    errors.push({
      row: 0,
      key: "",
      field: "checksum",
      message: "The checksum does not match the rows; the file was changed or cut short.",
    });
  return { rows, errors, declaredChecksum: declared };
}

/** CSV with a header line -> rows. Header names are matched case-insensitively; unknown columns are reported, not dropped silently. */
export function readCsv(
  entity: SyncEntity,
  text: string,
): { rows: SyncRow[]; errors: SyncRowError[] } {
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (table.length === 0)
    return {
      rows: [],
      errors: [{ row: 0, key: "", field: "file", message: "The file is empty." }],
    };
  const cols = SYNC_ENTITIES[entity].columns;
  const byLower = new Map(cols.map((c) => [c.toLowerCase(), c]));
  const header = table[0].map((h) => byLower.get(h.trim().toLowerCase()) ?? null);
  const errors: SyncRowError[] = [];
  table[0].forEach((h, i) => {
    if (!header[i])
      errors.push({
        row: 1,
        key: "",
        field: h.trim() || `column ${i + 1}`,
        message: `Unknown column. Expected: ${cols.join(", ")}.`,
      });
  });
  for (const need of SYNC_ENTITIES[entity].required)
    if (!header.includes(need))
      errors.push({ row: 1, key: "", field: need, message: "Required column is missing." });
  if (table.length - 1 > MAX_SYNC_ROWS)
    errors.push({
      row: 0,
      key: "",
      field: "rows",
      message: `At most ${MAX_SYNC_ROWS} rows per upload; split the file.`,
    });
  const rows = table.slice(1, MAX_SYNC_ROWS + 1).map((cells) => {
    const r = Object.fromEntries(cols.map((c) => [c, null])) as SyncRow;
    header.forEach((h, i) => {
      if (h) r[h] = clean(cells[i]);
    });
    return r;
  });
  return { rows, errors };
}

/** Field checks that need no database. Row numbers are the sender's own: 1-based data rows. */
export function rowProblems(entity: SyncEntity, row: SyncRow, rowNo: number): SyncRowError[] {
  const spec = SYNC_ENTITIES[entity];
  const key = keyOf(entity, row);
  const out: SyncRowError[] = [];
  const bad = (field: string, message: string) => out.push({ row: rowNo, key, field, message });
  for (const f of spec.required) if (row[f] === null || row[f] === undefined) bad(f, "Required.");
  if (entity === "students") {
    if (row.academicStatus && !STATUSES.includes(String(row.academicStatus).toUpperCase()))
      bad("academicStatus", `Must be one of ${STATUSES.join(", ")}.`);
    if (row.studyMode && String(row.studyMode).length > 40) bad("studyMode", "Too long.");
  }
  if (entity === "staff") {
    if (row.licenceExpiry && Number.isNaN(Date.parse(String(row.licenceExpiry))))
      bad("licenceExpiry", "Use a date such as 2027-06-30.");
  }
  if (entity === "enrolments") {
    if (row.status && !ENROL_STATUSES.includes(String(row.status)))
      bad("status", `Must be one of ${ENROL_STATUSES.join(", ")}.`);
    if (row.status === "completed" && !row.finalGrade)
      bad("finalGrade", "A completed enrolment needs a final grade.");
    if (row.status !== "completed" && row.finalGrade)
      bad("finalGrade", "A final grade is only allowed on a completed enrolment.");
  }
  if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(row.email)))
    bad("email", "Not an email address.");
  return out;
}

/** The first row of a repeated natural key wins; later copies are reported so the sender notices a clash. */
export function duplicateProblems(entity: SyncEntity, rows: SyncRow[]): SyncRowError[] {
  const seen = new Map<string, number>();
  const out: SyncRowError[] = [];
  rows.forEach((r, i) => {
    const k = keyOf(entity, r);
    if (!k.replace(/\|/g, "")) return;
    if (seen.has(k))
      out.push({
        row: i + 1,
        key: k,
        field: SYNC_ENTITIES[entity].key,
        message: `Repeats row ${seen.get(k)}.`,
      });
    else seen.set(k, i + 1);
  });
  return out;
}

export function idempotencyKeyProblem(key: unknown): string | null {
  if (typeof key !== "string" || !/^[A-Za-z0-9._:-]{8,80}$/.test(key))
    return "Send an idempotency key of 8-80 letters, digits or . _ : - so a retry is never applied twice.";
  return null;
}

export type SyncSummary = {
  entity: SyncEntity;
  dryRun: boolean;
  received: number;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
  errors: SyncRowError[];
  replayed?: boolean;
};

export function summaryLine(s: SyncSummary): string {
  const head = s.dryRun ? "Dry run (nothing saved)" : "Applied";
  return `${head}: ${s.received} received, ${s.created} new, ${s.updated} updated, ${s.unchanged} unchanged, ${s.rejected} rejected.`;
}

export function errorReportCsv(errors: SyncRowError[]): string {
  return toCsv([
    ["row", "key", "field", "message"],
    ...errors.map((e) => [e.row, e.key, e.field, e.message]),
  ]);
}

/** A one-page description of the contract, served so the other side can build against it without asking. */
export function describeContract() {
  return {
    contract: SYNC_CONTRACT,
    version: SYNC_VERSION,
    maxRowsPerUpload: MAX_SYNC_ROWS,
    flow: [
      "GET /sync/:entity.json or .csv to export",
      "POST /sync/:entity/import with dryRun=true first",
      "fix the rows in the error report",
      "POST again with dryRun=false and the same Idempotency-Key",
    ],
    entities: SYNC_ENTITY_LIST.map((e) => ({
      entity: e,
      label: SYNC_ENTITIES[e].label,
      key: SYNC_ENTITIES[e].key,
      columns: SYNC_ENTITIES[e].columns,
      required: SYNC_ENTITIES[e].required,
      importable: SYNC_ENTITIES[e].importable,
      ...(SYNC_ENTITIES[e].why ? { whyNotImportable: SYNC_ENTITIES[e].why } : {}),
    })),
    stubbed:
      "No outbound call to the main portal or academic-records system is made here; the other side pulls the export or posts an import.",
  };
}
