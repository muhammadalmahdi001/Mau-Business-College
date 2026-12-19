// A35 DEX — pure rules for data exports: who may export what, expiry, one-time-token download limits, scope checks, portability sections. No database here.
import { createHash, randomBytes } from "node:crypto";

export const MAX_ROWS = 20000;
export const EXPIRY_HOURS = 72;
export const MAX_DOWNLOADS = 3;
export const MAX_ACTIVE_JOBS = 5;
/** kind -> roles allowed. Learners' own portability export is separate (DATA030). */
export const JOB_KINDS: Record<string, { label: string; roles: string[] }> = {
  courses: {
    label: "Courses",
    roles: ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR", "PRINCIPAL"],
  },
  attendance: {
    label: "Attendance",
    roles: ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"],
  },
  assessments: {
    label: "Assessments",
    roles: ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL", "QA_OFFICER"],
  },
};
export const mayRunJob = (role: string, kind: string) => !!JOB_KINDS[kind]?.roles.includes(role);
export const kindsFor = (role: string) => Object.keys(JOB_KINDS).filter((k) => mayRunJob(role, k));

export type JobParams = {
  courseId?: string | null;
  programmeId?: string | null;
  from?: string | null;
  to?: string | null;
};
export function paramsProblem(kind: string, p: JobParams): string | null {
  if (!JOB_KINDS[kind]) return `Choose one of: ${Object.keys(JOB_KINDS).join(", ")}.`;
  for (const k of ["from", "to"] as const)
    if (p[k] && Number.isNaN(new Date(p[k]!).getTime())) return `"${k}" is not a valid date.`;
  if (p.from && p.to && new Date(p.from) > new Date(p.to))
    return "The start date must be before the end date.";
  if (kind === "attendance" && !p.courseId && !p.programmeId && !(p.from && p.to))
    return "Give a course, a programme, or a date range so the file isn't the whole college.";
  if (
    kind === "attendance" &&
    p.from &&
    p.to &&
    (new Date(p.to).getTime() - new Date(p.from).getTime()) / 86_400_000 > 366
  )
    return "Attendance exports cover at most one year.";
  return null;
}
export const expiryFrom = (now: Date, hours = EXPIRY_HOURS) =>
  new Date(now.getTime() + hours * 3_600_000);
export const newToken = () => randomBytes(24).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const fileHash = (s: string) => createHash("sha256").update(s).digest("hex");

export type JobState = {
  status: string;
  expiresAt: Date;
  downloads: number;
  maxDownloads: number;
  purgedAt: Date | null;
  cancelledAt: Date | null;
};
export function downloadProblem(j: JobState, now: Date): string | null {
  if (j.cancelledAt) return "This export was cancelled.";
  if (j.purgedAt || j.expiresAt.getTime() <= now.getTime())
    return "This export has expired. Ask for a new one.";
  if (j.status !== "ready")
    return j.status === "failed"
      ? "This export failed. Ask for it again."
      : "The export isn't ready yet.";
  if (j.downloads >= j.maxDownloads)
    return `This export has been downloaded ${j.maxDownloads} times, which is the limit. Ask for a new one.`;
  return null;
}
export function cancelProblem(status: string): string | null {
  return ["queued", "running", "ready"].includes(status)
    ? null
    : `A ${status} export can't be cancelled.`;
}
export const csvCell = (v: unknown): string => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (cols: string[], rows: Record<string, unknown>[]) =>
  [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";

/** DATA030 — what a learner can take with them, section by section. */
export const PORTABILITY_SECTIONS = [
  "profile",
  "enrolments",
  "results",
  "attendance",
  "submissions",
  "feedback",
  "notifications",
] as const;
export function sectionsProblem(sections: string[]): string | null {
  if (!sections.length) return "Choose at least one section.";
  const bad = sections.find((s) => !(PORTABILITY_SECTIONS as readonly string[]).includes(s));
  return bad ? `"${bad}" isn't a section. Choose from: ${PORTABILITY_SECTIONS.join(", ")}.` : null;
}
export function portabilityCooldownProblem(
  lastAt: Date | null,
  now: Date,
  hours = 24,
): string | null {
  return lastAt && now.getTime() - lastAt.getTime() < hours * 3_600_000
    ? `You can ask for your data once every ${hours} hours.`
    : null;
}
