// A37 DATA — pure rules for the eight new importers (trainers, cohorts, curriculum, learning content, assignments, grades,
// attendance, competency records), bulk user updates, partial-import policy, rollback, sensitive-import approval and migration
// validation / reconciliation. No database or express imports; "now" is always passed in.
import { createHash } from "node:crypto";

export type Col37 = {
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
  help = "",
  aliases: string[] = [],
): Col37 => ({ name, required, example, help, aliases });
export type NewEntity =
  | "trainers"
  | "cohorts"
  | "curriculum"
  | "content"
  | "assignments"
  | "grades"
  | "attendance"
  | "competencies"
  | "userupdates";
export const NEW_ENTITY_LIST: NewEntity[] = [
  "trainers",
  "cohorts",
  "curriculum",
  "content",
  "assignments",
  "grades",
  "attendance",
  "competencies",
  "userupdates",
];
export const isNewEntity = (e: string): e is NewEntity => (NEW_ENTITY_LIST as string[]).includes(e);

const HR = ["SUPER_ADMIN", "HR_OFFICER", "REGISTRAR"],
  ACAD = ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR"],
  EXAM = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"];
export const ENTITIES37: Record<NewEntity, { label: string; roles: string[]; columns: Col37[] }> = {
  trainers: {
    label: "Trainers",
    roles: HR,
    columns: [
      col("email", true, "trainer@example.org", "Account must exist with the TRAINER role", [
        "e-mail",
        "trainer email",
      ]),
      col("fullName", true, "Peter Kaburu", "", ["name", "full name"]),
      col("staffNumber", false, "TR-0042", "Unique staff number", ["staff no", "staff number"]),
      col("department", false, "Industrial and Energy Engineering"),
      col("tvetaLicenceNumber", false, "TVETA/TR/1234", "", [
        "licence",
        "licence number",
        "tveta licence",
      ]),
      col("licenceExpiry", false, "2027-06-30", "YYYY-MM-DD", ["licence expiry", "expiry"]),
    ],
  },
  cohorts: {
    label: "Cohorts",
    roles: ACAD,
    columns: [
      col("code", true, "ENG-2026-S1", "Unique cohort code", ["cohort", "cohort code"]),
      col("programmeSlug", true, "business-management", "Programme slug", ["programme", "program"]),
      col("intake", true, "2026", "Intake year", ["year", "intake year"]),
      col("studyMode", false, "FULL_TIME", "FULL_TIME, PART_TIME, DISTANCE or EVENING"),
      col("capacity", false, "40", "Whole number 1–500"),
      col("startsOn", false, "2026-09-07", "YYYY-MM-DD", ["start", "start date"]),
    ],
  },
  curriculum: {
    label: "Curriculum (units)",
    roles: ACAD,
    columns: [
      col("programmeSlug", true, "business-management", "", ["programme", "program"]),
      col("unitCode", true, "BUS101", "", ["unit", "code", "unit code"]),
      col("title", true, "Introduction to Business", "", ["unit title", "name"]),
      col("semester", true, "1", "Whole number 1–12"),
      col("creditHours", false, "3", "1–12, default 3", ["credits", "credit hours"]),
      col(
        "outcomes",
        false,
        "Explain markets|Prepare a budget",
        "Separate learning outcomes with |",
        ["learning outcomes"],
      ),
    ],
  },
  content: {
    label: "Learning content",
    roles: [...ACAD, "TRAINER"],
    columns: [
      col("unitCode", true, "BUS101", "", ["unit", "unit code"]),
      col("courseTitle", true, "Introduction to Business", "Course (class) the lesson belongs to", [
        "course",
        "course title",
      ]),
      col("moduleTitle", true, "Week 1", "Created when missing", ["module"]),
      col("lessonTitle", true, "What is a business?", "", ["lesson", "title"]),
      col("contentType", true, "reading", "video, reading, interactive or scorm", ["type"]),
      col("contentUrl", false, "https://example.org/video", "Required for video and scorm", [
        "url",
      ]),
      col("contentBody", false, "Text of the reading", "Required for reading", ["body", "text"]),
      col("durationMins", false, "20", "Whole minutes"),
    ],
  },
  assignments: {
    label: "Assignments",
    roles: [...ACAD, "TRAINER"],
    columns: [
      col("unitCode", true, "BUS101", "", ["unit", "unit code"]),
      col("courseTitle", true, "Introduction to Business", "", ["course", "course title"]),
      col("title", true, "Business plan outline", "", ["assignment", "assignment title"]),
      col("instructions", true, "Write a one-page outline.", "", ["description"]),
      col("dueAt", true, "2026-10-15", "YYYY-MM-DD or full date-time", ["due", "due date"]),
      col("totalMarks", true, "50", "1–1000", ["marks", "total marks", "out of"]),
      col("category", false, "ASSIGNMENT", "ASSIGNMENT, PRACTICAL, PROJECT or CAT"),
    ],
  },
  grades: {
    label: "Grades",
    roles: EXAM,
    columns: [
      col("assessmentId", true, "cl9...", "Assessment id from the portal", [
        "assessment",
        "assessment id",
      ]),
      col("studentNumber", true, "STU-0001", "", ["student number", "student no", "student"]),
      col("score", true, "72", "0 up to the assessment total", ["mark", "marks"]),
      col("feedback", false, "Good analysis", "", ["comment", "comments"]),
    ],
  },
  attendance: {
    label: "Attendance",
    roles: [...ACAD, "TRAINER"],
    columns: [
      col("studentNumber", true, "STU-0001", "", ["student number", "student no", "student"]),
      col("unitCode", true, "BUS101", "", ["unit", "unit code"]),
      col("sessionDate", true, "2026-09-14", "YYYY-MM-DD", ["date", "session date"]),
      col("status", true, "PRESENT", "PRESENT, ABSENT, LATE or EXCUSED", ["attendance"]),
      col("note", false, "", ""),
    ],
  },
  competencies: {
    label: "Competency records",
    roles: [...ACAD, "TRAINER"],
    columns: [
      col("studentNumber", true, "STU-0001", "", ["student number", "student no", "student"]),
      col("programmeSlug", true, "business-management", "", ["programme", "program"]),
      col(
        "competencyName",
        true,
        "Prepare financial statements",
        "Must already exist for the programme",
        ["competency", "competency name"],
      ),
      col("level", false, "competent", "developing, competent or advanced; default developing"),
      col("achievedAt", false, "2026-11-01", "YYYY-MM-DD", ["achieved", "date achieved"]),
      col("evidenceSummary", false, "Observed practical", "", ["evidence"]),
    ],
  },
  userupdates: {
    label: "Bulk user updates",
    roles: ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN"],
    columns: [
      col("email", true, "jane@example.org", "Identifies the account to change", [
        "e-mail",
        "current email",
      ]),
      col("phone", false, "+254700000000", "Blank = leave unchanged", ["mobile"]),
      col("fullName", false, "Jane Wanjiku", "Updates the learner / trainer / staff profile name", [
        "name",
      ]),
      col("isActive", false, "true", "true or false"),
      col("mustChangePassword", false, "true", "true or false"),
    ],
  },
};

/** Entities whose commit needs a second approver once `data.requireImportApproval` is on (DATA021). */
export const SENSITIVE_ENTITIES = ["results", "grades", "staff", "userupdates"] as const;
export const isSensitive = (e: string) => (SENSITIVE_ENTITIES as readonly string[]).includes(e);
/** Roles that may approve a sensitive import. */
export const IMPORT_APPROVERS = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR", "ICT_ADMIN"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/;
const intIn = (v: string, lo: number, hi: number) => /^\d+$/.test(v) && +v >= lo && +v <= hi;
export const validDate = (v: string) =>
  DATE.test(v) &&
  !Number.isNaN(new Date(v.includes("T") || v.includes(" ") ? v : `${v}T00:00:00Z`).getTime());
const STUDY = ["FULL_TIME", "PART_TIME", "DISTANCE", "EVENING"],
  CONTENT = ["video", "reading", "interactive", "scorm"],
  ATT = ["PRESENT", "ABSENT", "LATE", "EXCUSED"],
  LEVELS = ["developing", "competent", "advanced"],
  CATS = ["ASSIGNMENT", "PRACTICAL", "PROJECT", "CAT"];
const bool = (v: string) => ["true", "false"].includes(v.toLowerCase());

export function validateRow37(e: NewEntity, r: Record<string, string>, now: Date): string[] {
  const p: string[] = [];
  for (const c of ENTITIES37[e].columns)
    if (c.required && !r[c.name]) p.push(`${c.name} is required`);
  if (e === "trainers") {
    if (r.email && !EMAIL.test(r.email)) p.push("email is not a valid e-mail");
    if (r.licenceExpiry && !validDate(r.licenceExpiry))
      p.push("licenceExpiry must be a date such as 2027-06-30");
    if (r.staffNumber && !/^[A-Za-z0-9/_-]{2,30}$/.test(r.staffNumber))
      p.push("staffNumber may use letters, digits, / _ - (2–30 characters)");
  }
  if (e === "cohorts") {
    if (r.code && !/^[A-Za-z0-9/_-]{3,40}$/.test(r.code))
      p.push("code may use letters, digits, / _ - (3–40 characters)");
    if (
      r.intake &&
      !(/^\d{4}$/.test(r.intake) && +r.intake >= 1990 && +r.intake <= now.getUTCFullYear() + 2)
    )
      p.push("intake must be a year such as 2026");
    if (r.studyMode && !STUDY.includes(r.studyMode.toUpperCase()))
      p.push(`studyMode must be one of ${STUDY.join(", ")}`);
    if (r.capacity && !intIn(r.capacity, 1, 500))
      p.push("capacity must be a whole number from 1 to 500");
    if (r.startsOn && !validDate(r.startsOn)) p.push("startsOn must be a date such as 2026-09-07");
  }
  if (e === "curriculum") {
    if (r.semester && !intIn(r.semester, 1, 12))
      p.push("semester must be a whole number from 1 to 12");
    if (r.creditHours && !intIn(r.creditHours, 1, 12))
      p.push("creditHours must be a whole number from 1 to 12");
    if (r.title && r.title.length > 200) p.push("title is longer than 200 characters");
    if (r.unitCode && !/^[A-Za-z0-9/_-]{2,20}$/.test(r.unitCode))
      p.push("unitCode may use letters, digits, / _ - (2–20 characters)");
  }
  if (e === "content") {
    const t = r.contentType?.toLowerCase();
    if (t && !CONTENT.includes(t)) p.push(`contentType must be one of ${CONTENT.join(", ")}`);
    if ((t === "video" || t === "scorm") && !r.contentUrl)
      p.push(`contentUrl is required for ${t} lessons`);
    if (r.contentUrl && !/^https:\/\//i.test(r.contentUrl))
      p.push("contentUrl must start with https://");
    if (t === "reading" && !r.contentBody) p.push("contentBody is required for reading lessons");
    if (r.durationMins && !intIn(r.durationMins, 1, 1000))
      p.push("durationMins must be a whole number from 1 to 1000");
  }
  if (e === "assignments") {
    if (r.dueAt && !validDate(r.dueAt)) p.push("dueAt must be a date such as 2026-10-15");
    if (r.totalMarks && !intIn(r.totalMarks, 1, 1000))
      p.push("totalMarks must be a whole number from 1 to 1000");
    if (r.category && !CATS.includes(r.category.toUpperCase()))
      p.push(`category must be one of ${CATS.join(", ")}`);
  }
  if (e === "grades") {
    if (r.score && !(Number.isFinite(Number(r.score)) && Number(r.score) >= 0))
      p.push("score must be a number, 0 or more");
  }
  if (e === "attendance") {
    if (r.sessionDate && !validDate(r.sessionDate))
      p.push("sessionDate must be a date such as 2026-09-14");
    else if (r.sessionDate && new Date(r.sessionDate).getTime() > now.getTime() + 86_400_000)
      p.push("sessionDate is in the future");
    if (r.status && !ATT.includes(r.status.toUpperCase()))
      p.push(`status must be one of ${ATT.join(", ")}`);
  }
  if (e === "competencies") {
    if (r.level && !LEVELS.includes(r.level.toLowerCase()))
      p.push(`level must be one of ${LEVELS.join(", ")}`);
    if (r.achievedAt && !validDate(r.achievedAt))
      p.push("achievedAt must be a date such as 2026-11-01");
  }
  if (e === "userupdates") {
    if (r.email && !EMAIL.test(r.email)) p.push("email is not a valid e-mail");
    if (r.phone && !/^\+?[0-9 ()-]{7,20}$/.test(r.phone))
      p.push("phone must be 7–20 digits, optionally starting with +");
    if (r.isActive && !bool(r.isActive)) p.push("isActive must be true or false");
    if (r.mustChangePassword && !bool(r.mustChangePassword))
      p.push("mustChangePassword must be true or false");
    if (!r.phone && !r.fullName && !r.isActive && !r.mustChangePassword)
      p.push("give at least one field to change");
  }
  return p;
}

const l = (s: string | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
export function dedupeKeys37(e: NewEntity, r: Record<string, string>): string[] {
  switch (e) {
    case "trainers":
      return [`mail:${l(r.email)}`];
    case "cohorts":
      return [`cohort:${l(r.code)}`];
    case "curriculum":
      return [`unit:${l(r.programmeSlug)}|${l(r.unitCode)}`];
    case "content":
      return [
        `lesson:${l(r.unitCode)}|${l(r.courseTitle)}|${l(r.moduleTitle)}|${l(r.lessonTitle)}`,
      ];
    case "assignments":
      return [`asg:${l(r.unitCode)}|${l(r.courseTitle)}|${l(r.title)}`];
    case "grades":
      return [`grade:${l(r.assessmentId)}|${l(r.studentNumber)}`];
    case "attendance":
      return [`att:${l(r.studentNumber)}|${l(r.unitCode)}|${(r.sessionDate ?? "").slice(0, 10)}`];
    case "competencies":
      return [`comp:${l(r.studentNumber)}|${l(r.programmeSlug)}|${l(r.competencyName)}`];
    case "userupdates":
      return [`mail:${l(r.email)}`];
  }
}

// ---- DATA012 bulk user updates: diff of what would change ------------------------------------------------------------
export type UserNow = {
  email: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  fullName: string | null;
};
export type Change = {
  line: number;
  email: string;
  field: string;
  before: string;
  after: string;
  userId?: string;
};
export function diffUserUpdate(line: number, r: Record<string, string>, cur: UserNow): Change[] {
  const out: Change[] = [];
  const push = (field: string, before: string, after: string) => {
    if (before !== after) out.push({ line, email: cur.email, field, before, after });
  };
  if (r.phone) push("phone", cur.phone ?? "", r.phone.replace(/[ ()-]/g, ""));
  if (r.fullName) push("fullName", cur.fullName ?? "", r.fullName.trim());
  if (r.isActive)
    push("isActive", String(cur.isActive), String(r.isActive.toLowerCase() === "true"));
  if (r.mustChangePassword)
    push(
      "mustChangePassword",
      String(cur.mustChangePassword),
      String(r.mustChangePassword.toLowerCase() === "true"),
    );
  return out;
}
/** Deactivating the last active super admin is never allowed through an import. */
export const lastAdminProblem = (changes: Change[], activeSuperAdmins: string[]): string | null => {
  const off = changes
    .filter((c) => c.field === "isActive" && c.after === "false")
    .map((c) => c.email.toLowerCase());
  const remaining = activeSuperAdmins.filter((e) => !off.includes(e.toLowerCase()));
  return activeSuperAdmins.length > 0 && remaining.length === 0
    ? "This file would deactivate every active super administrator."
    : null;
};

// ---- DATA019 partial-import handling ------------------------------------------------------------------------------------
export type Policy = "skip_bad" | "abort_on_error";
export const POLICIES: Policy[] = ["skip_bad", "abort_on_error"];
export const policyProblem = (policy: Policy, problemRows: number): string | null =>
  policy === "abort_on_error" && problemRows > 0
    ? `${problemRows} row(s) have problems and the policy is "stop on any error", so nothing was imported. Fix the rows (download the error file) or choose "skip bad rows".`
    : null;
export type Outcome = { line: number; problem: string; raw: Record<string, string> };
/** The CSV of rows that did not import, in the original column order, so the file can be fixed and uploaded again. */
export function resumeCsv(headers: string[], failed: Outcome[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return (
    [
      [...headers, "problem"].map(esc).join(","),
      ...failed.map((f) => [...headers.map((h) => f.raw[h] ?? ""), f.problem].map(esc).join(",")),
    ].join("\n") + "\n"
  );
}
export const resumeProblem = (status: string, failed: number): string | null =>
  status === "rolled_back"
    ? "This import was rolled back; start a new import instead."
    : failed === 0
      ? "Every row of this import was imported; there is nothing to resume."
      : null;

// ---- DATA020 rollback ---------------------------------------------------------------------------------------------------
export const ROLLBACK_DAYS = 7;
export const rollbackDeadline = (committedAt: Date) =>
  new Date(committedAt.getTime() + ROLLBACK_DAYS * 86_400_000);
export function rollbackProblem(
  m: {
    status: string;
    committedAt: Date;
    entity: string;
    canRollback: boolean;
    touched: number;
    createdCount: number;
  },
  now: Date,
): string | null {
  if (m.status === "rolled_back") return "This import has already been rolled back.";
  if (m.status !== "committed") return `An import that is ${m.status} cannot be rolled back.`;
  if (now.getTime() > rollbackDeadline(m.committedAt).getTime())
    return `The ${ROLLBACK_DAYS}-day rollback window has closed.`;
  if (!m.canRollback)
    return `${m.entity} imports cannot be rolled back here; reverse grades through a grade-change request.`;
  if (m.createdCount === 0) return "This import created nothing that could be rolled back.";
  if (m.touched > 0)
    return `${m.touched} imported record(s) have been used since (marked, submitted or enrolled), so the import cannot be rolled back as a whole.`;
  return null;
}
export const ROLLBACKABLE: Record<string, boolean> = {
  students: true,
  courses: true,
  staff: false,
  results: false,
  questions: true,
  trainers: true,
  cohorts: true,
  curriculum: true,
  content: true,
  assignments: true,
  grades: false,
  attendance: true,
  competencies: true,
  userupdates: true,
};

// ---- DATA021 approval of sensitive imports --------------------------------------------------------------------------------
export type Approval = {
  status: "none" | "pending" | "approved" | "rejected";
  requestedById: string;
};
export function approvalDecisionProblem(
  a: Approval,
  approverId: string,
  approverRole: string,
  approve: boolean,
  note: string,
): string | null {
  if (a.status !== "pending") return `This import is ${a.status}, not waiting for approval.`;
  if (!IMPORT_APPROVERS.includes(approverRole))
    return "Only a super administrator, principal, registrar or ICT administrator can approve an import.";
  if (approverId === a.requestedById)
    return "A second person has to approve this import; you uploaded it.";
  if (!approve && note.trim().length < 5) return "Say why you are rejecting it.";
  return null;
}
export const commitApprovalProblem = (
  needsApproval: boolean,
  a: Approval | null,
): string | null => {
  if (!needsApproval) return null;
  if (!a || a.status === "none")
    return "This import changes grades or accounts, so a second person must approve it before it is written.";
  if (a.status === "pending") return "Waiting for a second person to approve this import.";
  if (a.status === "rejected") return "This import was rejected.";
  return null;
};

// ---- DATA034 migration validation / DATA035 reconciliation ----------------------------------------------------------------
export type EntityCounts = { entity: string; source: number; target: number };
export const rowChecksum = (rows: Record<string, unknown>[]): string => {
  const h = createHash("sha256");
  for (const line of rows
    .map((r) =>
      JSON.stringify(
        Object.keys(r)
          .sort()
          .map((k) => [k, r[k]]),
      ),
    )
    .sort())
    h.update(line + "\n");
  return h.digest("hex");
};
export type ValidationFinding = {
  entity: string;
  check: "count" | "orphans" | "duplicates";
  ok: boolean;
  detail: string;
};
export function validateMigration(i: {
  entity: string;
  source: number;
  target: number;
  orphans: number;
  duplicates: number;
}): ValidationFinding[] {
  return [
    {
      entity: i.entity,
      check: "count",
      ok: i.source === i.target,
      detail:
        i.source === i.target
          ? `${i.target} rows`
          : `source ${i.source} vs target ${i.target} (${i.target - i.source >= 0 ? "+" : ""}${i.target - i.source})`,
    },
    {
      entity: i.entity,
      check: "orphans",
      ok: i.orphans === 0,
      detail:
        i.orphans === 0
          ? "no orphaned references"
          : `${i.orphans} row(s) point at a record that does not exist`,
    },
    {
      entity: i.entity,
      check: "duplicates",
      ok: i.duplicates === 0,
      detail: i.duplicates === 0 ? "no duplicate keys" : `${i.duplicates} duplicate key(s)`,
    },
  ];
}
export type Reconciled = {
  entity: string;
  sourceCount: number;
  targetCount: number;
  sourceChecksum: string;
  targetChecksum: string;
  status: "match" | "count_mismatch" | "content_mismatch";
  missingInTarget: string[];
  unexpectedInTarget: string[];
};
export function reconcile(
  entity: string,
  source: Record<string, unknown>[],
  target: Record<string, unknown>[],
  key: string,
): Reconciled {
  const sk = new Set(source.map((r) => String(r[key]))),
    tk = new Set(target.map((r) => String(r[key])));
  const missing = [...sk].filter((k) => !tk.has(k)),
    extra = [...tk].filter((k) => !sk.has(k));
  const sc = rowChecksum(source),
    tc = rowChecksum(target);
  return {
    entity,
    sourceCount: source.length,
    targetCount: target.length,
    sourceChecksum: sc,
    targetChecksum: tc,
    status:
      source.length !== target.length || missing.length || extra.length
        ? "count_mismatch"
        : sc === tc
          ? "match"
          : "content_mismatch",
    missingInTarget: missing.slice(0, 50),
    unexpectedInTarget: extra.slice(0, 50),
  };
}
export const migrationVerdict = (
  findings: ValidationFinding[],
  recs: Reconciled[],
): "pass" | "fail" =>
  findings.every((f) => f.ok) && recs.every((r) => r.status === "match") ? "pass" : "fail";
