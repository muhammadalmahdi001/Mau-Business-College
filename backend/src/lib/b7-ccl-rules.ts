// B7 CNL-008 counselling case closure: reasons, checklist, no-contact evidence, review sampling. Pure (no database).
import { DAY } from "./b6-util.js";

export const REASONS = [
  {
    id: "goals_met",
    label: "Goals met",
    needs: ["studentInformed", "followUpOffered", "planClosed", "recordsSealed"],
  },
  {
    id: "referred_out",
    label: "Referred to another service",
    needs: ["studentInformed", "referralConfirmed", "planClosed", "recordsSealed"],
  },
  {
    id: "student_withdrew",
    label: "Student chose to stop",
    needs: ["studentInformed", "followUpOffered", "planClosed", "recordsSealed"],
  },
  {
    id: "no_contact",
    label: "Could not reach the student",
    needs: ["planClosed", "recordsSealed"],
  },
  {
    id: "left_programme",
    label: "Student left the programme",
    needs: ["planClosed", "recordsSealed"],
  },
  {
    id: "other",
    label: "Another reason",
    needs: ["studentInformed", "planClosed", "recordsSealed"],
  },
] as const;
export const CHECKS = [
  { id: "studentInformed", label: "The student was told the case is closing" },
  { id: "followUpOffered", label: "A follow-up contact was offered" },
  { id: "referralConfirmed", label: "The receiving service confirmed the referral" },
  { id: "planClosed", label: "Any support plan was completed or ended" },
  { id: "recordsSealed", label: "Session notes are filed in the restricted store" },
] as const;
export const CHANNELS = ["phone", "sms", "email", "in_person"] as const;
export const SAMPLE_RATE = 0.1;

export function reasonOf(id: string) {
  return REASONS.find((r) => r.id === id) ?? null;
}
export type Attempt = { attemptedAt: Date; reachedStudent: boolean };
/** Three attempts, at least two days apart, none reached, the last at least 5 days ago. */
export function noContactProblem(attempts: Attempt[], now: Date): string | null {
  const a = [...attempts].sort((x, y) => x.attemptedAt.getTime() - y.attemptedAt.getTime());
  if (a.some((x) => x.reachedStudent))
    return "The student was reached, so “could not reach” does not apply.";
  if (a.length < 3) return `Record at least 3 contact attempts first (${a.length} so far).`;
  for (let i = 1; i < a.length; i++)
    if (a[i].attemptedAt.getTime() - a[i - 1].attemptedAt.getTime() < 2 * DAY - 1000)
      return "Contact attempts must be at least 2 days apart to count.";
  if (now.getTime() - a[a.length - 1].attemptedAt.getTime() < 5 * DAY)
    return "Wait 5 days after the last attempt before closing.";
  return null;
}
export function closeProblem(i: {
  reason: string;
  checklist: Record<string, boolean>;
  referredTo: string | null;
  followUpOn: Date | null;
  now: Date;
  attempts: Attempt[];
  openPlans: number;
}): string | null {
  const r = reasonOf(i.reason);
  if (!r) return "Choose the reason for closing.";
  for (const c of r.needs)
    if (!i.checklist[c]) return `Tick “${CHECKS.find((x) => x.id === c)!.label}” before closing.`;
  if (i.reason === "referred_out" && !(i.referredTo ?? "").trim())
    return "Record the service the student was referred to on the case first.";
  if (i.reason === "no_contact") {
    const p = noContactProblem(i.attempts, i.now);
    if (p) return p;
  }
  if (i.openPlans > 0 && i.checklist.planClosed)
    return "A support plan is still active. Complete or end it first.";
  if (i.checklist.followUpOffered && i.followUpOn && i.followUpOn.getTime() <= i.now.getTime())
    return "The follow-up date must be in the future.";
  if (
    i.checklist.followUpOffered &&
    i.followUpOn &&
    i.followUpOn.getTime() > i.now.getTime() + 120 * DAY
  )
    return "A follow-up should be within 120 days.";
  return null;
}
/** Deterministic sampling so a lead counsellor reviews about one case in ten. */
export function sampled(requestId: string): boolean {
  let h = 0;
  for (const ch of requestId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 100) / 100 < SAMPLE_RATE;
}
export const statusFor = (reason: string) => (reason === "referred_out" ? "referred" : "completed");
export function reviewProblem(outcome: string, note: string) {
  if (!["sound", "query"].includes(outcome)) return "Choose sound or query.";
  if (outcome === "query" && note.trim().length < 20)
    return "Say what to check in at least 20 characters.";
  return null;
}
