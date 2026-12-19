// B5 RIN-010 inspection findings and RIN-011 official responses. Pure (no database).
export const DAY = 86_400_000;
export const AREAS = [
  { id: "governance", label: "Governance" },
  { id: "training", label: "Training delivery" },
  { id: "assessment", label: "Assessment" },
  { id: "facilities", label: "Facilities" },
  { id: "safety", label: "Health and safety" },
  { id: "records", label: "Records" },
  { id: "finance", label: "Finance" },
  { id: "staffing", label: "Staffing" },
] as const;
export const SEVERITIES = ["observation", "minor", "major", "critical"] as const;
export const DEFAULT_DUE_DAYS: Record<string, number> = {
  critical: 14,
  major: 30,
  minor: 60,
  observation: 90,
};
export const dueDefault = (severity: string, from: Date) =>
  new Date(from.getTime() + (DEFAULT_DUE_DAYS[severity] ?? 30) * DAY);
export type FindingInput = {
  inspectionRef: string;
  area: string;
  standardRef: string | null;
  title: string;
  description: string;
  severity: string;
  responseDue: Date;
};
export function findingProblem(f: FindingInput, now: Date): string | null {
  if (f.inspectionRef.trim().length < 3) return "Give the inspection reference.";
  if (!AREAS.some((a) => a.id === f.area)) return "Choose the area.";
  if (f.title.trim().length < 5) return "Give the finding a short title.";
  if (f.description.trim().length < 30)
    return "Describe the finding in at least 30 characters, with what was seen and where.";
  if (!(SEVERITIES as readonly string[]).includes(f.severity)) return "Choose a severity.";
  if (Number.isNaN(f.responseDue.getTime())) return "Choose a response date.";
  const days = (f.responseDue.getTime() - now.getTime()) / DAY;
  if (days < 1) return "The response date must be at least a day away.";
  if (days > 180) return "The response date cannot be more than 180 days away.";
  return null;
}
export type Action = { action: string; owner: string; due: Date };
export function responseProblem(
  i: { severity: string; body: string; actions: Action[] },
  now: Date,
): string | null {
  if (i.body.trim().length < 50)
    return "Write the response in at least 50 characters: what the college accepts, disputes and will do.";
  const needPlan = i.severity === "major" || i.severity === "critical";
  if (needPlan && !i.actions.length)
    return `A ${i.severity} finding needs an action plan with at least one action.`;
  for (const [n, a] of i.actions.entries()) {
    if (a.action.trim().length < 10)
      return `Action ${n + 1}: describe the action in at least 10 characters.`;
    if (a.owner.trim().length < 2) return `Action ${n + 1}: name who owns it.`;
    if (Number.isNaN(a.due.getTime()) || a.due.getTime() < now.getTime() - DAY)
      return `Action ${n + 1}: choose a due date from today.`;
    if (a.due.getTime() > now.getTime() + 365 * DAY)
      return `Action ${n + 1}: a due date cannot be more than a year away.`;
  }
  return null;
}
export const FLOW: Record<string, string[]> = {
  issued: ["response_drafted"],
  response_drafted: ["responded"],
  responded: ["accepted", "returned"],
  returned: ["response_drafted"],
  accepted: ["closed"],
  closed: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
export const DRAFTERS = ["QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
export const SIGNERS = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
/** The official response goes out over the Principal's or Deputy's name; someone else's draft needs their read first (they submit, so they own it). */
export const maySubmit = (role: string) => SIGNERS.includes(role);
export type Clock = { state: "on_time" | "due_soon" | "overdue" | "done"; days: number };
export function clock(status: string, due: Date, now: Date, answeredAt?: Date | null): Clock {
  const days = Math.ceil((due.getTime() - now.getTime()) / DAY);
  if (!["issued", "response_drafted", "returned"].includes(status)) return { state: "done", days };
  return { state: days < 0 ? "overdue" : days <= 7 ? "due_soon" : "on_time", days };
}
export const findingCode = (n: number, now: Date) =>
  `INSP-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
