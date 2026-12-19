// A19 (LMS031 + DATA rows) — pure rules for bulk import and export: templates, header mapping, row validation,
// duplicate detection, error report, export permission matrix, anonymised analytics rows. No database or express imports.
import { createHmac } from "node:crypto";
import {
  ENTITIES37,
  dedupeKeys37,
  isNewEntity,
  validateRow37,
  type NewEntity,
} from "./a37-data-rules.js"; // A37 DATA002–DATA012

export type OldEntity = "students" | "courses" | "questions" | "results" | "staff";
export type Entity = OldEntity | NewEntity;
export type Col = {
  name: string;
  required: boolean;
  aliases: string[];
  example: string;
  help: string;
};

const col = (
  name: string,
  required: boolean,
  example: string,
  help: string,
  aliases: string[] = [],
): Col => ({ name, required, example, help, aliases });

const OLD_ENTITIES: Record<OldEntity, { label: string; roles: string[]; columns: Col[] }> = {
  students: {
    label: "Students",
    roles: ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER"],
    columns: [
      col("admissionNumber", true, "B13/08321/22", "Unique admission number", [
        "admission no",
        "adm no",
        "admission number",
        "reg no",
        "registration number",
      ]),
      col("email", true, "jane@example.org", "Login e-mail", ["e-mail", "email address"]),
      col("firstName", true, "Jane", "", ["first name", "given name"]),
      col("lastName", true, "Wanjiku", "", ["last name", "surname", "family name"]),
      col("programmeSlug", true, "business-management", "Programme code or slug", [
        "programme",
        "program",
        "programme code",
        "course",
      ]),
      col("enrollmentYear", false, "2026", "Four-digit year", ["intake", "year", "enrolment year"]),
      col("studyMode", false, "FULL_TIME", "FULL_TIME, PART_TIME, DISTANCE or EVENING", [
        "mode",
        "study mode",
      ]),
    ],
  },
  courses: {
    label: "Courses",
    roles: ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR"],
    columns: [
      col("unitCode", true, "BUS101", "Unit code", ["unit", "unit code", "code"]),
      col("title", true, "Introduction to Business", "", ["course title", "name"]),
      col("trainerEmail", true, "trainer@example.org", "Must be an existing trainer", [
        "trainer",
        "lecturer email",
      ]),
      col("description", false, "", ""),
    ],
  },
  questions: {
    label: "Question bank",
    roles: ["SUPER_ADMIN", "EXAMINATION_OFFICER"],
    columns: [
      col("unitCode", true, "BUS101", "Unit the question belongs to", ["unit", "unit code"]),
      col("type", true, "mcq", "mcq, true_false, short_answer or essay", ["question type"]),
      col("prompt", true, "Which is a current asset?", "", ["question", "question text"]),
      col("options", false, "Cash|Land|Goodwill", "Separate choices with |", ["choices"]),
      col("correctAnswer", false, "Cash", "For mcq/true_false: the exact correct choice", [
        "answer",
        "correct",
      ]),
      col("marks", false, "2", "Positive number, default 1", ["points", "mark"]),
      col("difficulty", false, "medium", "easy, medium or hard"),
      col("topic", false, "Accounting", ""),
    ],
  },
  results: {
    label: "Results",
    roles: ["SUPER_ADMIN"],
    columns: [
      col("studentEmail", true, "jane@example.org", "", ["student", "email"]),
      col("assessmentId", true, "cl9...", "Assessment id from the portal", [
        "assessment",
        "assessment id",
      ]),
      col("score", true, "72", "0 up to the assessment total", ["mark", "marks"]),
    ],
  },
  staff: {
    label: "Staff",
    roles: ["SUPER_ADMIN"],
    columns: [
      col("email", true, "staff@example.org", "", ["e-mail"]),
      col("firstName", true, "Peter", "", ["first name"]),
      col("lastName", true, "Kaburu", "", ["last name", "surname"]),
      col("role", true, "TRAINER", "Portal role", ["position"]),
      col("department", false, "Engineering", ""),
      col("title", false, "Senior Lecturer", "Job title"),
    ],
  },
};

export const ENTITIES: Record<Entity, { label: string; roles: string[]; columns: Col[] }> = {
  ...OLD_ENTITIES,
  ...ENTITIES37,
}; // A37
export const mayImport = (role: string, e: Entity) => ENTITIES[e].roles.includes(role);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function templateCsv(e: Entity): string {
  const cols = ENTITIES[e].columns;
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return (
    [cols.map((c) => c.name).join(","), cols.map((c) => esc(c.example)).join(",")].join("\n") + "\n"
  );
}

export type Mapping = Record<string, string | null>; // canonical column -> file header (or null)

/** Match file headers to canonical columns by name or alias. A caller-supplied mapping wins for the columns it names. */
export function autoMap(
  e: Entity,
  headers: string[],
  override: Mapping = {},
): { mapping: Mapping; missingRequired: string[]; unmatchedHeaders: string[] } {
  const mapping: Mapping = {};
  const used = new Set<string>();
  for (const c of ENTITIES[e].columns) {
    const forced = override[c.name];
    if (forced !== undefined) {
      mapping[c.name] = headers.includes(forced ?? "") ? forced : null;
      if (mapping[c.name]) used.add(forced as string);
      continue;
    }
    const keys = [c.name, ...c.aliases].map(norm);
    const hit = headers.find((h) => !used.has(h) && keys.includes(norm(h)));
    mapping[c.name] = hit ?? null;
    if (hit) used.add(hit);
  }
  return {
    mapping,
    missingRequired: ENTITIES[e].columns
      .filter((c) => c.required && !mapping[c.name])
      .map((c) => c.name),
    unmatchedHeaders: headers.filter((h) => !used.has(h)),
  };
}

export function applyMapping(
  e: Entity,
  rows: Record<string, string>[],
  mapping: Mapping,
): Record<string, string>[] {
  return rows.map((r) =>
    Object.fromEntries(
      ENTITIES[e].columns.map((c) => [
        c.name,
        (mapping[c.name] ? r[mapping[c.name] as string] : "")?.trim() ?? "",
      ]),
    ),
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDY = ["FULL_TIME", "PART_TIME", "DISTANCE", "EVENING"];
const QTYPES = ["mcq", "true_false", "short_answer", "essay"];

/** Problems with one canonical row. Empty array = importable (subject to database checks the service makes). */
export function validateRow(
  e: Entity,
  r: Record<string, string>,
  nowYear = new Date().getUTCFullYear(),
): string[] {
  if (isNewEntity(e)) return validateRow37(e, r, new Date());
  const p: string[] = [];
  for (const c of ENTITIES[e].columns)
    if (c.required && !r[c.name]) p.push(`${c.name} is required`);
  const email = (k: string) => {
    if (r[k] && !EMAIL.test(r[k])) p.push(`${k} is not a valid e-mail`);
  };
  if (e === "students") {
    email("email");
    if (
      r.enrollmentYear &&
      !(
        /^\d{4}$/.test(r.enrollmentYear) &&
        +r.enrollmentYear >= 1990 &&
        +r.enrollmentYear <= nowYear + 1
      )
    )
      p.push("enrollmentYear must be a year such as 2026");
    if (r.studyMode && !STUDY.includes(r.studyMode.toUpperCase()))
      p.push(`studyMode must be one of ${STUDY.join(", ")}`);
  }
  if (e === "courses") {
    email("trainerEmail");
    if (r.title.length > 200) p.push("title is longer than 200 characters");
  }
  if (e === "staff") {
    email("email");
    if (r.role && !/^[A-Z_]+$/.test(r.role))
      p.push("role must be upper case with underscores, e.g. TRAINER");
  }
  if (e === "results") {
    email("studentEmail");
    if (r.score && !(Number.isFinite(Number(r.score)) && Number(r.score) >= 0))
      p.push("score must be a number, 0 or more");
  }
  if (e === "questions") {
    if (r.type && !QTYPES.includes(r.type.toLowerCase()))
      p.push(`type must be one of ${QTYPES.join(", ")}`);
    if (
      r.marks &&
      !(Number.isInteger(Number(r.marks)) && Number(r.marks) >= 1 && Number(r.marks) <= 100)
    )
      p.push("marks must be a whole number from 1 to 100");
    if (r.difficulty && !["easy", "medium", "hard"].includes(r.difficulty.toLowerCase()))
      p.push("difficulty must be easy, medium or hard");
    const t = r.type?.toLowerCase();
    if (t === "mcq" || t === "true_false") {
      const opts =
        t === "true_false"
          ? ["true", "false"]
          : r.options
              .split("|")
              .map((o) => o.trim())
              .filter(Boolean);
      if (t === "mcq" && opts.length < 2)
        p.push("an mcq question needs at least two options separated by |");
      if (!r.correctAnswer) p.push("correctAnswer is required for mcq and true_false");
      else if (!opts.map((o) => o.toLowerCase()).includes(r.correctAnswer.toLowerCase()))
        p.push("correctAnswer must match one of the options");
    }
  }
  return p;
}

/** The text that makes two rows "the same" for duplicate detection (lower case, trimmed). */
export function dedupeKeys(e: Entity, r: Record<string, string>): string[] {
  if (isNewEntity(e)) return dedupeKeys37(e, r);
  const l = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  if (e === "students") return [`adm:${l(r.admissionNumber)}`, `mail:${l(r.email)}`];
  if (e === "courses") return [`unit:${l(r.unitCode)}|${l(r.title)}`];
  if (e === "questions") return [`q:${l(r.unitCode)}|${l(r.prompt)}`];
  if (e === "results") return [`res:${l(r.studentEmail)}|${l(r.assessmentId)}`];
  return [`mail:${l(r.email)}`];
}

/** Rows (1-based file line numbers, header = line 1) that repeat an earlier row in the same file → the earlier line. */
export function duplicatesInFile(e: Entity, rows: Record<string, string>[]): Map<number, number> {
  const seen = new Map<string, number>();
  const out = new Map<number, number>();
  rows.forEach((r, i) => {
    const line = i + 2;
    for (const k of dedupeKeys(e, r)) {
      if (!k.endsWith(":")) {
        const first = seen.get(k);
        if (first !== undefined && !out.has(line)) out.set(line, first);
        else if (first === undefined) seen.set(k, line);
      }
    }
  });
  return out;
}

export type RowIssue = { line: number; key: string; problems: string[] };
export function errorReportCsv(issues: RowIssue[]): (string | number)[][] {
  return [
    ["Line", "Identifier", "Problem"],
    ...issues.flatMap((i) => i.problems.map((p) => [i.line, i.key, p])),
  ];
}

export type Preview = {
  total: number;
  ready: number;
  invalid: number;
  duplicateInFile: number;
  duplicateExisting: number;
};
export function summarisePreview(
  total: number,
  issues: RowIssue[],
  dupFile: Map<number, number>,
  existing: Set<number>,
): Preview {
  const bad = new Set(issues.map((i) => i.line));
  return {
    total,
    ready: total - new Set([...bad, ...dupFile.keys(), ...existing]).size,
    invalid: bad.size,
    duplicateInFile: dupFile.size,
    duplicateExisting: existing.size,
  };
}

// ---- export permission matrix (single source for the export routes) ---------------------------
export const EXPORT_MATRIX: Record<string, string[]> = {
  students: ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER"],
  staff: ["SUPER_ADMIN", "HR_OFFICER"],
  courses: ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR"],
  results: ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"],
  grades: ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"],
  analytics: ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"],
  audit: ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"],
};
export const mayExport = (role: string, kind: string) => (EXPORT_MATRIX[kind] ?? []).includes(role);
export const exportKindsFor = (role: string) =>
  Object.keys(EXPORT_MATRIX).filter((k) => mayExport(role, k));

// ---- anonymised analytics (DATA027, DATA031) ---------------------------------------------------
export const pseudonym = (value: string, secret: string) =>
  createHmac("sha256", secret).update(value).digest("hex").slice(0, 12);
export const MIN_GROUP = 5;

/** Replace identity with a stable pseudonym, coarsen dates to month, drop names. Cohorts under MIN_GROUP are suppressed. */
export function anonymiseResults(
  rows: { studentId: string; unitCode: string; percent: number; at: Date }[],
  secret: string,
) {
  const size = new Map<string, Set<string>>();
  for (const r of rows) size.set(r.unitCode, (size.get(r.unitCode) ?? new Set()).add(r.studentId));
  const kept = rows.filter((r) => (size.get(r.unitCode)?.size ?? 0) >= MIN_GROUP);
  return {
    suppressedRows: rows.length - kept.length,
    rows: kept.map((r) => ({
      student: pseudonym(r.studentId, secret),
      unitCode: r.unitCode,
      percent: Math.round(r.percent * 10) / 10,
      month: r.at.toISOString().slice(0, 7),
    })),
  };
}
