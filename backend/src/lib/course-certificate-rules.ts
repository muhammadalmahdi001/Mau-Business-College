// A23 (GAM002, CER002, CER004) — course certificates and the completion badge that goes with them. Pure functions.
// Before: the grade was any string the caller sent, the certificate code was course-prefix + student-prefix + a timestamp
// (guessable), issuing and revoking left no audit entry, the student was not told, and no completion badge was awarded.
import { BADGE_NAME_MAX } from "./badge-awards.js";

export const CERT_GRADE_MAX = 20;
export const REVOKE_REASON_MAX = 500;

/** A grade label: letters, digits, spaces and + - % . only; empty means PASS. */
export function certificateGrade(
  input: unknown,
): { ok: true; value: string } | { ok: false; message: string } {
  if (input === undefined || input === null || input === "") return { ok: true, value: "PASS" };
  if (typeof input !== "string")
    return { ok: false, message: "The grade must be text, for example PASS, MERIT or 72%." };
  const v = input.trim().replace(/\s+/g, " ");
  if (v === "") return { ok: true, value: "PASS" };
  if (v.length > CERT_GRADE_MAX || !/^[A-Za-z0-9 +\-%.]+$/.test(v))
    return {
      ok: false,
      message: `Use a short grade such as PASS, MERIT or 72% (up to ${CERT_GRADE_MAX} characters, no symbols).`,
    };
  return { ok: true, value: v.toUpperCase() === v || /\d/.test(v) ? v : v.toUpperCase() };
}

/** Unguessable, readable code: CC-XXXX-XXXX-XXXX from 12 random hex digits. */
export function certificateCodeFrom(hex: string): string {
  const h = hex
    .replace(/[^0-9a-f]/gi, "")
    .toUpperCase()
    .padEnd(12, "0")
    .slice(0, 12);
  return `CC-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}

/** The badge a student earns with a course certificate. Name is capped to the badge-name limit. */
export function completionBadgeName(courseTitle: string): string {
  const prefix = "Completed: ";
  const title = courseTitle.trim().replace(/\s+/g, " ");
  const room = BADGE_NAME_MAX - prefix.length;
  return prefix + (title.length > room ? `${title.slice(0, room - 1).trimEnd()}…` : title);
}

export function issueProblem(o: {
  enrolled: boolean;
  existing: { revoked: boolean } | null;
}): string | null {
  if (!o.enrolled) return "That student is not enrolled in this course.";
  if (o.existing && !o.existing.revoked)
    return "A certificate has already been issued for this course.";
  return null;
}

export function revokeProblem(o: {
  alreadyRevoked: boolean;
  reason: string | undefined;
}): string | null {
  if (o.alreadyRevoked) return "That certificate is already revoked.";
  if (!(o.reason ?? "").trim()) return "Give a reason for taking the certificate back.";
  if ((o.reason ?? "").length > REVOKE_REASON_MAX)
    return `A reason can be at most ${REVOKE_REASON_MAX} characters.`;
  return null;
}

export type HistoryEvent = {
  kind: "badge" | "microcredential" | "course_certificate";
  title: string;
  detail: string | null;
  at: Date;
};
/** One newest-first achievement history from the three sources (GAM013). */
export function mergeHistory(events: HistoryEvent[]): HistoryEvent[] {
  return [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** CER003/CER004/CER024: a course-certificate code has a fixed shape, so the public verify can tell it from a signed document ID. */
export function isCourseCertificateCode(input: string): boolean {
  return /^CC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(input.trim().toUpperCase());
}

/** What the public may see about a course certificate. Never the grade, the student id or any contact detail. */
export function publicCourseCertificateView(c: {
  certificateCode: string | null;
  revoked: boolean;
  issuedAt: Date;
  studentName: string;
  courseTitle: string;
}) {
  return {
    valid: true, // the record exists; Verify.tsx shows "Revoked document" when revoked is true (same as transcripts)
    authentic: null, // course certificates are not signed documents
    revoked: c.revoked,
    documentId: c.certificateCode,
    type: "course_certificate" as const,
    studentName: c.studentName,
    programme: c.courseTitle,
    issuedAt: c.issuedAt,
  };
}
