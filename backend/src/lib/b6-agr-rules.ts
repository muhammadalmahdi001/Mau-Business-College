// B6 ATT-005 attachment agreement between student, employer and college. Pure: readiness to send, signing order, version rules.
import { DAY } from "./b6-util.js";
export const MIN_HOURS = 8;
export const MAX_HOURS = 48;
export const MAX_STIPEND = 200_000;
export type Terms = {
  duties: string;
  hoursPerWeek: number;
  stipendKes: number;
  insuranceCover: boolean;
  insuranceRef: string | null;
  confidentiality: boolean;
  supervisorName: string;
};
export function termsProblem(t: Terms): string | null {
  if (t.duties.trim().length < 40)
    return "Describe the trainee's duties in at least 40 characters.";
  if (!Number.isInteger(t.hoursPerWeek) || t.hoursPerWeek < MIN_HOURS || t.hoursPerWeek > MAX_HOURS)
    return `Hours per week must be between ${MIN_HOURS} and ${MAX_HOURS}.`;
  if (!Number.isInteger(t.stipendKes) || t.stipendKes < 0 || t.stipendKes > MAX_STIPEND)
    return `The monthly stipend must be between 0 and ${MAX_STIPEND} shillings.`;
  if (t.insuranceCover && (t.insuranceRef ?? "").trim().length < 4)
    return "Enter the insurance policy reference.";
  if (t.supervisorName.trim().length < 3) return "Name the workplace supervisor.";
  return null;
}
/** Things that must be true before the agreement goes out for signature. */
export function readyProblem(
  t: Terms,
  p: { startDate: Date; endDate: Date; status: string },
  now: Date,
): string | null {
  if (!t.insuranceCover)
    return "Attachment cannot start without insurance cover. Record the policy.";
  if (!t.confidentiality) return "The confidentiality clause must be accepted before signing.";
  if (p.status === "completed" || p.status === "terminated") return `The placement is ${p.status}.`;
  if (p.endDate.getTime() <= now.getTime()) return "The placement has already ended.";
  const weeks = Math.ceil((p.endDate.getTime() - p.startDate.getTime()) / (7 * DAY));
  if (weeks < 2)
    return "A placement shorter than two weeks needs the attachment officer's note, not an agreement.";
  return null;
}
export type Sig = {
  studentSignedAt: Date | null;
  employerSignedAt: Date | null;
  collegeSignedAt: Date | null;
};
export const allSigned = (s: Sig) =>
  !!(s.studentSignedAt && s.employerSignedAt && s.collegeSignedAt);
export const missing = (s: Sig) =>
  [
    !s.studentSignedAt && "the student",
    !s.employerSignedAt && "the employer",
    !s.collegeSignedAt && "the college",
  ].filter(Boolean) as string[];
export const signProblem = (status: string, already: Date | null, party: string) =>
  status !== "sent"
    ? status === "signed"
      ? "This agreement is fully signed."
      : "This agreement has not been sent for signature, or was withdrawn."
    : already
      ? `The ${party} has already signed.`
      : null;
/** The college signs last, so the other two have seen the final terms. */
export const collegeOrderProblem = (s: Sig) =>
  s.studentSignedAt && s.employerSignedAt
    ? null
    : `Wait for ${missing({ ...s, collegeSignedAt: new Date() }).join(" and ")} to sign first.`;
export const termsChanged = (a: Terms, b: Terms) =>
  a.duties !== b.duties ||
  a.hoursPerWeek !== b.hoursPerWeek ||
  a.stipendKes !== b.stipendKes ||
  a.insuranceCover !== b.insuranceCover ||
  a.insuranceRef !== b.insuranceRef ||
  a.confidentiality !== b.confidentiality ||
  a.supervisorName !== b.supervisorName;
export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  sent: "Out for signature",
  signed: "Signed by all",
  withdrawn: "Withdrawn",
};
