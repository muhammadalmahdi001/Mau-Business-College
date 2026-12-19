// B4 HOD-012 programme resource request rules. Pure.
export const KINDS = [
  { id: "equipment", label: "Equipment" },
  { id: "consumables", label: "Consumables and materials" },
  { id: "software", label: "Software and licences" },
  { id: "facility", label: "Facility or room changes" },
  { id: "staffing", label: "Part-time or extra staffing" },
  { id: "books", label: "Books and learning resources" },
] as const;
export const PRIORITIES = ["low", "normal", "high", "critical"] as const;
export const PRINCIPAL_ONLY_ABOVE = 200_000; // KES
export const LONG_JUSTIFICATION_ABOVE = 100_000;
export type Item = { name: string; qty: number; unitKes: number };
export type Req = {
  kind: string;
  title: string;
  justification: string;
  items: Item[];
  priority: string;
  studentsAffected: number;
  neededBy: Date;
};
export const total = (items: Item[]) =>
  items.reduce((a, i) => a + Math.round(i.qty) * Math.round(i.unitKes), 0);
export function requestProblem(r: Req, now: Date): string | null {
  if (!KINDS.some((k) => k.id === r.kind)) return "Choose what kind of resource this is.";
  if (r.title.trim().length < 5) return "Give the request a short title.";
  if (!r.items.length) return "List at least one item.";
  for (const [n, i] of r.items.entries()) {
    if (i.name.trim().length < 2) return `Item ${n + 1} needs a name.`;
    if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > 10_000)
      return `Item ${n + 1}: quantity must be a whole number from 1 to 10,000.`;
    if (!Number.isInteger(i.unitKes) || i.unitKes < 0 || i.unitKes > 50_000_000)
      return `Item ${n + 1}: unit cost must be a whole number of shillings.`;
  }
  const t = total(r.items);
  if (t <= 0) return "The total is zero. Enter unit costs.";
  if (r.justification.trim().length < (t > LONG_JUSTIFICATION_ABOVE ? 100 : 30))
    return t > LONG_JUSTIFICATION_ABOVE
      ? "A request above KES 100,000 needs a justification of at least 100 characters."
      : "Give a justification of at least 30 characters.";
  if (!(PRIORITIES as readonly string[]).includes(r.priority)) return "Choose a priority.";
  if (
    !Number.isInteger(r.studentsAffected) ||
    r.studentsAffected < 0 ||
    r.studentsAffected > 100_000
  )
    return "Students affected must be a whole number.";
  if (r.priority === "critical" && r.studentsAffected === 0)
    return "A critical request must say how many students are affected.";
  if (Number.isNaN(r.neededBy.getTime()) || r.neededBy.getTime() < now.getTime() - 86_400_000)
    return "Choose a date that is today or later.";
  return null;
}
export const periodOf = (d: Date) => `${d.getUTCFullYear()}-S${d.getUTCMonth() < 6 ? 1 : 2}`;
/** Approved budget minus spending tagged to the department, never below zero in the display but kept signed for the rule. */
export const headroom = (approvedBudget: number, spent: number) =>
  Math.round(approvedBudget - spent);
export type Decider = "PRINCIPAL" | "DEPUTY_PRINCIPAL" | "SUPER_ADMIN" | string;
export function mayDecide(role: string, totalKes: number): string | null {
  if (!["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(role))
    return "Only the Principal or Deputy Principal can decide resource requests.";
  if (totalKes > PRINCIPAL_ONLY_ABOVE && role === "DEPUTY_PRINCIPAL")
    return `Requests above KES ${PRINCIPAL_ONLY_ABOVE.toLocaleString("en-KE")} need the Principal.`;
  return null;
}
export const FLOW: Record<string, string[]> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["endorsed", "rejected", "withdrawn"],
  endorsed: ["approved", "partly_approved", "rejected", "withdrawn"],
  approved: ["fulfilled"],
  partly_approved: ["fulfilled"],
  rejected: [],
  withdrawn: [],
  fulfilled: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
export function approvalProblem(
  totalKes: number,
  approvedKes: number | null | undefined,
  outcome: "approved" | "partly_approved" | "rejected",
  note: string,
): string | null {
  if (note.trim().length < 10) return "Give a decision note of at least 10 characters.";
  if (outcome === "approved" && approvedKes != null && approvedKes !== totalKes)
    return "A full approval is for the full amount. Use 'approve part' for a smaller amount.";
  if (outcome === "partly_approved") {
    if (!Number.isInteger(approvedKes) || (approvedKes as number) <= 0)
      return "Enter the amount you are approving.";
    if ((approvedKes as number) >= totalKes)
      return "A part approval must be less than the amount requested.";
  }
  return null;
}
export const RANK: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 };
export const queueOrder = <T extends { priority: string; neededBy: Date }>(rows: T[]) =>
  [...rows].sort(
    (a, b) =>
      (RANK[a.priority] ?? 9) - (RANK[b.priority] ?? 9) ||
      a.neededBy.getTime() - b.neededBy.getTime(),
  );
export const codeFor = (year: number, n: number) => `PR-${year}-${String(n).padStart(4, "0")}`;
