// B5 STD-017 scholarship application rules. Pure (no database).
export const DAY = 86_400_000;
export const KINDS = [
  { id: "scholarship", label: "Scholarship" },
  { id: "sponsorship", label: "Sponsorship" },
  { id: "discount", label: "Fee discount" },
] as const;
export const PRINCIPAL_ONLY_ABOVE = 100_000; // KES awarded to one student
export const MIN_STATEMENT = 100;
export type CallInput = {
  title: string;
  sponsorName: string;
  kind: string;
  amountKes: number;
  places: number;
  semester: string;
  criteria: string;
  needBased: boolean;
  opensAt: Date;
  closesAt: Date;
};
export function callProblem(c: CallInput, now: Date): string | null {
  if (c.title.trim().length < 5) return "Give the opportunity a title of at least 5 characters.";
  if (c.sponsorName.trim().length < 2) return "Name the sponsor.";
  if (!KINDS.some((k) => k.id === c.kind)) return "Choose the kind of support.";
  if (!Number.isInteger(c.amountKes) || c.amountKes < 1000 || c.amountKes > 5_000_000)
    return "The amount per student must be a whole number from KES 1,000 to 5,000,000.";
  if (!Number.isInteger(c.places) || c.places < 1 || c.places > 500)
    return "Places must be a whole number from 1 to 500.";
  if (c.semester.trim().length < 3) return "Say which semester or year the support covers.";
  if (c.criteria.trim().length < 20) return "Describe who qualifies in at least 20 characters.";
  if (Number.isNaN(c.opensAt.getTime()) || Number.isNaN(c.closesAt.getTime()))
    return "Choose valid dates.";
  if (c.closesAt.getTime() <= c.opensAt.getTime())
    return "The closing date must be after the opening date.";
  if (c.closesAt.getTime() < now.getTime()) return "The closing date has already passed.";
  return null;
}
/** What the student can do right now with this call, and why not. */
export function eligibility(
  i: {
    status: string;
    opensAt: Date;
    closesAt: Date;
    academicStatus: string;
    programmeId: string;
    eligibleProgrammeIds: string[];
    alreadyApplied: boolean;
  },
  now: Date,
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (i.status !== "open") reasons.push("This opportunity is closed.");
  if (now < i.opensAt) reasons.push("Applications have not opened yet.");
  if (now > i.closesAt) reasons.push("The closing date has passed.");
  if (i.academicStatus !== "ACTIVE")
    reasons.push("Only students with an active academic status can apply.");
  if (i.eligibleProgrammeIds.length && !i.eligibleProgrammeIds.includes(i.programmeId))
    reasons.push("This opportunity is not open to your programme.");
  if (i.alreadyApplied) reasons.push("You have already applied.");
  return { ok: reasons.length === 0, reasons };
}
export type AppInput = {
  statement: string;
  householdIncomeKes: number | null;
  dependants: number;
  referee: string | null;
};
export function applicationProblem(a: AppInput, needBased: boolean): string | null {
  if (a.statement.trim().length < MIN_STATEMENT)
    return `Tell the committee why you are applying, in at least ${MIN_STATEMENT} characters.`;
  if (a.statement.length > 3000) return "Keep the statement under 3,000 characters.";
  if (!Number.isInteger(a.dependants) || a.dependants < 0 || a.dependants > 30)
    return "Dependants must be a whole number from 0 to 30.";
  if (needBased && a.householdIncomeKes == null)
    return "This opportunity looks at need, so give your household's monthly income.";
  if (
    a.householdIncomeKes != null &&
    (!Number.isInteger(a.householdIncomeKes) ||
      a.householdIncomeKes < 0 ||
      a.householdIncomeKes > 10_000_000)
  )
    return "Household income must be a whole number of shillings, zero or more.";
  return null;
}
export const FLOW: Record<string, string[]> = {
  submitted: ["shortlisted", "awarded", "declined", "withdrawn"],
  shortlisted: ["awarded", "declined", "withdrawn"],
  awarded: [],
  declined: [],
  withdrawn: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
/** Need-based calls rank by income per household member (lowest first); others by who applied first. */
export function rank<
  T extends { createdAt: Date; householdIncomeKes: number | null; dependants: number },
>(rows: T[], needBased: boolean): T[] {
  const need = (r: T) => (r.householdIncomeKes ?? Number.MAX_SAFE_INTEGER) / (1 + r.dependants);
  return [...rows].sort(
    (a, b) => (needBased ? need(a) - need(b) : 0) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
}
export function awardProblem(i: {
  callAmountKes: number;
  places: number;
  awardedSoFar: number;
  awardedKes: number;
  note: string;
}): string | null {
  if (i.note.trim().length < 10) return "Give a decision note of at least 10 characters.";
  if (!Number.isInteger(i.awardedKes) || i.awardedKes < 1)
    return "Enter the amount to award in whole shillings.";
  if (i.awardedKes > i.callAmountKes)
    return `The most that can be awarded is KES ${i.callAmountKes.toLocaleString("en-KE")}.`;
  if (i.awardedSoFar >= i.places) return "All places for this opportunity are already awarded.";
  return null;
}
export function mayAward(role: string, awardedKes: number): string | null {
  if (
    !["FINANCE_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(role)
  )
    return "Your role cannot decide scholarship applications.";
  if (awardedKes > PRINCIPAL_ONLY_ABOVE && !["PRINCIPAL", "SUPER_ADMIN"].includes(role))
    return `Awards above KES ${PRINCIPAL_ONLY_ABOVE.toLocaleString("en-KE")} need the Principal.`;
  return null;
}
export const callCode = (n: number, now: Date) =>
  `SCH-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
export const appCode = (callCodeStr: string, n: number) =>
  `${callCodeStr}-A${String(n).padStart(3, "0")}`;
