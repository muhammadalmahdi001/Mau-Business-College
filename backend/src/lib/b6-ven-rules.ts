// B6 DPR-045 vendor risk scoring, DPR-046 data-processing agreement completeness, DPR-047 subprocessors. Pure (no database).
import { DAY } from "./b6-util.js";

export const FACTORS = [
  { id: "dataSensitivity", label: "Sensitivity of data they handle", weight: 3 },
  { id: "volume", label: "Volume of records", weight: 2 },
  { id: "access", label: "Level of access (read, write, admin)", weight: 2 },
  { id: "security", label: "Weakness of their security evidence", weight: 3 },
  { id: "location", label: "Data held outside Kenya", weight: 2 },
  { id: "dependency", label: "How hard they are to replace", weight: 1 },
  { id: "incidents", label: "Past incidents or complaints", weight: 2 },
] as const;
export type Factors = Record<string, number>;
const MAX = FACTORS.reduce((a, f) => a + f.weight * 3, 0);
export const factorProblem = (f: Factors) => {
  for (const x of FACTORS) {
    const v = f[x.id];
    if (!Number.isInteger(v) || v < 0 || v > 3) return `Rate “${x.label}” from 0 to 3.`;
  }
  return null;
};
export const scoreOf = (f: Factors) =>
  Math.round((FACTORS.reduce((a, x) => a + x.weight * (f[x.id] ?? 0), 0) / MAX) * 100);
export const levelOf = (s: number) => (s >= 70 ? "high" : s >= 40 ? "medium" : "low");
export const reviewMonths = (level: string) =>
  level === "high" ? 6 : level === "medium" ? 12 : 24;
export const reviewDue = (from: Date, level: string) =>
  new Date(
    Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth() + reviewMonths(level),
      from.getUTCDate(),
      12,
    ),
  );
export const isKenya = (c: string) => /^(kenya|ke)$/i.test(c.trim());

export const CLAUSES = [
  { id: "purposeLimited", label: "Uses data only on the college's instructions", required: true },
  { id: "security", label: "Appropriate security measures", required: true },
  { id: "breachNotice", label: "Tells the college of a breach quickly", required: true },
  {
    id: "subprocessorConsent",
    label: "No subprocessor without the college's consent",
    required: true,
  },
  { id: "deletionOnExit", label: "Deletes or returns data when the contract ends", required: true },
  { id: "auditRights", label: "Lets the college check compliance", required: false },
  { id: "crossBorderBasis", label: "States the basis for sending data abroad", required: false },
] as const;
export const KINDS = [
  { id: "dpa", label: "Data processing agreement" },
  { id: "scc", label: "Standard contractual clauses" },
  { id: "nda", label: "Confidentiality agreement" },
] as const;
export const MAX_BREACH_HOURS = 72;

export type Agreement = {
  kind: string;
  signedAt: Date;
  expiresAt: Date | null;
  clauses: Record<string, boolean>;
  breachNoticeHours: number | null;
};
export function agreementProblem(a: Agreement, crossBorder: boolean, now: Date): string | null {
  if (!KINDS.some((k) => k.id === a.kind)) return "Choose the kind of agreement.";
  if (a.signedAt.getTime() > now.getTime() + DAY) return "The signing date is in the future.";
  if (a.expiresAt && a.expiresAt.getTime() <= a.signedAt.getTime())
    return "The end date must be after the signing date.";
  if (
    a.kind === "dpa" &&
    a.clauses.breachNotice &&
    (a.breachNoticeHours == null || a.breachNoticeHours < 1)
  )
    return "Enter the number of hours within which they must tell you of a breach.";
  if (a.breachNoticeHours != null && a.breachNoticeHours > MAX_BREACH_HOURS)
    return `A breach notice period over ${MAX_BREACH_HOURS} hours leaves too little time for the 72-hour regulator notice.`;
  if (crossBorder && a.kind === "dpa" && !a.clauses.crossBorderBasis)
    return "This supplier holds data abroad. The agreement must state the basis for the transfer.";
  return null;
}
export function completeness(a: Agreement | null) {
  if (!a)
    return { score: 0, missing: CLAUSES.filter((c) => c.required).map((c) => c.label), ok: false };
  const missing = CLAUSES.filter((c) => c.required && !a.clauses[c.id]).map((c) => c.label);
  const have = CLAUSES.filter((c) => a.clauses[c.id]).length;
  return { score: Math.round((have / CLAUSES.length) * 100), missing, ok: missing.length === 0 };
}
export const expiryState = (e: Date | null, now: Date) =>
  !e
    ? "no_end"
    : e.getTime() < now.getTime()
      ? "expired"
      : e.getTime() - now.getTime() <= 60 * DAY
        ? "expiring"
        : "current";
/** May a vendor be approved to handle personal data? */
export function approvalProblem(
  level: string,
  best: Agreement | null,
  crossBorder: boolean,
  now: Date,
): string | null {
  const c = completeness(best);
  if (!best || best.kind === "nda") return "Record a data processing agreement first.";
  if (expiryState(best.expiresAt, now) === "expired") return "The latest agreement has expired.";
  if (!c.ok) return `The agreement is missing: ${c.missing.join("; ")}.`;
  if (level === "high" && !best.clauses.auditRights)
    return "A high-risk supplier must give the college the right to audit.";
  if (crossBorder && !best.clauses.crossBorderBasis)
    return "State the basis for the transfer abroad.";
  return null;
}
export const SUB_STATUS = ["proposed", "approved", "objected", "removed"] as const;
export const OBJECTION_DAYS = 14;
