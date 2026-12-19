// B3 HRM-026 — retention periods and the test for when a record may be proposed for disposal.
export const CLASSES = [
  {
    key: "recruitment_unsuccessful",
    label: "Unsuccessful job applicants",
    defaultMonths: 12,
    basis:
      "Recruitment records are kept for 12 months after a decision so a challenge can be answered.",
  },
  {
    key: "grievance_closed",
    label: "Closed grievance narratives",
    defaultMonths: 84,
    basis: "Closed grievances are kept for 7 years in case of later legal claims.",
  },
] as const;
export type ClassKey = (typeof CLASSES)[number]["key"];
export const classInfo = (k: string) => CLASSES.find((c) => c.key === k) ?? null;

export function policyProblem(months: number, basis: string): string | null {
  if (!Number.isInteger(months) || months < 1)
    return "Retention must be a whole number of months, 1 or more.";
  if (months > 600) return "Retention cannot be longer than 50 years.";
  if (basis.trim().length < 10)
    return "State the legal or business basis in at least 10 characters.";
  return null;
}

export const cutoff = (now: Date, months: number) => {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
};
export const isDue = (closedAt: Date, months: number, now: Date) => closedAt <= cutoff(now, months);

export function proposalProblem(ids: string[], held: Set<string>): string | null {
  if (ids.length === 0) return "Nothing is due for disposal.";
  const blocked = ids.filter((i) => held.has(i));
  if (blocked.length)
    return `${blocked.length} record(s) are under a legal hold and cannot be disposed of.`;
  return null;
}

export function decideProblem(
  status: string,
  proposerId: string,
  deciderId: string,
  decision: "approve" | "reject",
  note: string,
): string | null {
  if (status !== "proposed") return "This proposal has already been decided.";
  if (proposerId === deciderId) return "A different person must approve the disposal.";
  if (decision === "reject" && note.trim().length < 5) return "Say why the disposal is rejected.";
  return null;
}

export function disposeProblem(
  status: string,
  proposerId: string,
  approverId: string | null,
  actorId: string,
): string | null {
  if (status !== "approved") return "Only an approved proposal can be carried out.";
  if (actorId === proposerId && actorId === approverId)
    return "Disposal needs two different people.";
  return null;
}

export const certificateNo = (now: Date, seq: number) =>
  `HRD-${now.getUTCFullYear()}-${String(seq).padStart(4, "0")}`;
