// B6 DPR-004 lawful-basis register and DPR-007 purpose-specific collection controls. Pure (no database).
import { DAY } from "./b6-util.js";

export const BASES = [
  { id: "consent", label: "Consent", needs: "How consent is asked for and how it is withdrawn." },
  { id: "contract", label: "Contract", needs: "Which contract the processing is needed for." },
  {
    id: "legal_obligation",
    label: "Legal obligation",
    needs: "The law or regulation that requires it.",
  },
  {
    id: "vital_interests",
    label: "Vital interests",
    needs: "Why someone's life or safety depends on it.",
  },
  {
    id: "public_interest",
    label: "Public interest or official duty",
    needs: "The task or the statutory function.",
  },
  {
    id: "legitimate_interest",
    label: "Legitimate interest",
    needs: "The interest and why the person's rights do not outweigh it.",
  },
] as const;
export const CATEGORIES = [
  "identity",
  "contact",
  "academic",
  "financial",
  "health",
  "disability",
  "counselling",
  "conduct",
  "employment",
  "biometric",
  "location",
  "images",
  "family",
  "religion",
  "ethnicity",
] as const;
/** Categories the law treats as sensitive. */
export const SENSITIVE = new Set([
  "health",
  "disability",
  "counselling",
  "biometric",
  "religion",
  "ethnicity",
  "family",
]);
export const GROUPS = [
  "applicants",
  "students",
  "alumni",
  "staff",
  "trainers",
  "employers",
  "visitors",
  "guardians",
  "children",
] as const;
export const REVIEW_MONTHS = 12;
export const MIN_NOTE = 30;

export type Draft = {
  activity: string;
  purpose: string;
  basis: string;
  basisNote: string;
  dataCategories: string[];
  subjectGroups: string[];
};
export const isSpecial = (cats: string[]) => cats.some((c) => SENSITIVE.has(c));
export const involvesChildren = (groups: string[]) =>
  groups.includes("children") || groups.includes("guardians");

/** What is wrong with a lawful-basis entry, or null. */
export function problem(d: Draft): string | null {
  if (d.activity.trim().length < 4)
    return "Name the activity, for example “Admission applications”.";
  if (d.purpose.trim().length < 15)
    return "Describe the purpose in at least 15 characters. A purpose such as “administration” is too vague.";
  if (/^(admin(istration)?|general|business|other|various|operations?)\.?$/i.test(d.purpose.trim()))
    return "That purpose is too vague. Say what the data is used for.";
  const b = BASES.find((x) => x.id === d.basis);
  if (!b) return "Choose a lawful basis.";
  if (d.basisNote.trim().length < MIN_NOTE) return `${b.needs} (at least ${MIN_NOTE} characters).`;
  if (d.dataCategories.length === 0) return "Choose the kinds of data collected.";
  if (d.dataCategories.some((c) => !(CATEGORIES as readonly string[]).includes(c)))
    return "One of the data categories is not recognised.";
  if (d.subjectGroups.length === 0) return "Choose whose data it is.";
  if (isSpecial(d.dataCategories) && d.basis === "legitimate_interest")
    return "Sensitive data cannot rest on legitimate interest alone. Use consent, a legal obligation or another basis.";
  if (
    involvesChildren(d.subjectGroups) &&
    d.basis === "consent" &&
    !/guardian|parent/i.test(d.basisNote)
  )
    return "Where children are involved, say how a parent or guardian gives consent.";
  if (d.basis === "consent" && !/withdraw/i.test(d.basisNote))
    return "Say how a person withdraws consent.";
  return null;
}
export const reviewDue = (from: Date) =>
  new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + REVIEW_MONTHS, from.getUTCDate(), 12),
  );

/** DPR-007: may a purpose use this activity's data? A purpose is allowed only when it matches the registered purpose closely enough or is listed as compatible. */
const STOP = new Set([
  "the",
  "and",
  "for",
  "of",
  "to",
  "a",
  "in",
  "on",
  "with",
  "our",
  "their",
  "students",
  "student",
  "data",
  "records",
  "record",
]);
const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3 && !STOP.has(w)),
  );
export function overlap(a: string, b: string) {
  const x = tokens(a),
    y = tokens(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const t of x) if (y.has(t)) n++;
  return n / Math.min(x.size, y.size);
}
export type Entry = {
  id: string;
  code: string;
  activity: string;
  purpose: string;
  basis: string;
  status: string;
  dataCategories: string[];
  compatible?: string[];
};
export function purposeVerdict(
  e: Entry | null,
  proposedPurpose: string,
  categoriesNeeded: string[],
): { allowed: boolean; reason: string; extra: string[] } {
  if (!e)
    return {
      allowed: false,
      reason:
        "This activity is not in the lawful-basis register. Register it before collecting data.",
      extra: [],
    };
  if (e.status !== "approved")
    return {
      allowed: false,
      reason: `The entry ${e.code} is ${e.status}, not approved.`,
      extra: [],
    };
  const extra = categoriesNeeded.filter((c) => !e.dataCategories.includes(c));
  if (extra.length)
    return {
      allowed: false,
      reason: `The register does not cover these data kinds: ${extra.join(", ")}. Collect only what is registered, or update the entry.`,
      extra,
    };
  const fit = overlap(e.purpose, proposedPurpose);
  if (fit >= 0.5)
    return { allowed: true, reason: `Matches the registered purpose in ${e.code}.`, extra: [] };
  return {
    allowed: false,
    reason: `“${proposedPurpose}” is a different purpose from the registered one. Register it as its own activity first.`,
    extra: [],
  };
}
export const dueState = (due: Date, now: Date) => {
  const d = Math.ceil((due.getTime() - now.getTime()) / DAY);
  return d < 0 ? "overdue" : d <= 30 ? "due_soon" : "ok";
};
/** A register of approved entries is complete when no collection touching these systems is unregistered. */
export function coverage(activities: string[], entries: { activity: string; status: string }[]) {
  const reg = new Set(
    entries.filter((e) => e.status === "approved").map((e) => e.activity.toLowerCase()),
  );
  const missing = activities.filter((a) => !reg.has(a.toLowerCase()));
  return { total: activities.length, covered: activities.length - missing.length, missing };
}
/** The places in the portal where personal data is collected. Coverage compares the register with this list. */
export const COLLECTION_POINTS = [
  "Admission applications",
  "Student registration",
  "Attendance records",
  "Assessment and results",
  "Fee payments",
  "Counselling support",
  "Industrial attachment",
  "Alumni tracer and directory",
  "Employer accounts",
  "Staff recruitment",
  "Staff personnel files",
  "Library borrowing",
  "Disability and accessibility support",
  "Campus security and incident reports",
] as const;
