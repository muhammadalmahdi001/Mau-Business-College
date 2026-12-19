// B2 HRM-020 / HRM-022 / HRM-027 — offboarding, asset return and grievances. Pure.
export const EXIT_REASONS = [
  "resignation",
  "termination",
  "retirement",
  "end_of_contract",
  "redundancy",
] as const;

export function offboardingStartProblem(i: {
  reason: string;
  lastDay: Date;
  now: Date;
  alreadyOpen: boolean;
  actorId: string;
  subjectId: string;
}): string | null {
  if (!(EXIT_REASONS as readonly string[]).includes(i.reason))
    return "Choose why the person is leaving.";
  if (i.actorId === i.subjectId) return "You cannot start your own offboarding.";
  if (i.alreadyOpen) return "Offboarding has already started for this person.";
  const startOfToday = Date.UTC(i.now.getUTCFullYear(), i.now.getUTCMonth(), i.now.getUTCDate());
  if (i.lastDay.getTime() < startOfToday - 30 * 86_400_000)
    return "The last working day is more than 30 days ago.";
  return null;
}

export type Blocker = { code: "assets" | "contract" | "exit_interview" | "workflow"; text: string };
export function completionBlockers(i: {
  unreturnedAssets: number;
  lostAssets: number;
  activeContract: boolean;
  exitInterviewDone: boolean;
  reason: string;
}): Blocker[] {
  const out: Blocker[] = [];
  if (i.unreturnedAssets > 0)
    out.push({
      code: "assets",
      text: `${i.unreturnedAssets} asset${i.unreturnedAssets === 1 ? " has" : "s have"} not been returned.`,
    });
  if (i.activeContract)
    out.push({
      code: "contract",
      text: "The staff member still has an active contract. End it first.",
    });
  if (!i.exitInterviewDone && i.reason !== "termination")
    out.push({ code: "exit_interview", text: "No exit interview has been recorded." });
  return out;
}
export const canComplete = (b: Blocker[]) => b.length === 0;

export const ASSET_CONDITIONS = ["good", "damaged", "lost"] as const;
export function assetAssignProblem(i: {
  name: string;
  tag: string;
  tagInUse: boolean;
}): string | null {
  if (i.name.trim().length < 2) return "Name the asset.";
  if (!/^[A-Za-z0-9][A-Za-z0-9\-/]{2,24}$/.test(i.tag.trim()))
    return "An asset tag is 3 to 25 letters, digits, dashes or slashes.";
  if (i.tagInUse) return "That asset tag is already assigned to someone and not yet returned.";
  return null;
}
export function assetReturnProblem(i: {
  condition: string;
  note?: string;
  alreadyReturned: boolean;
}): string | null {
  if (i.alreadyReturned) return "This asset was already returned.";
  if (!(ASSET_CONDITIONS as readonly string[]).includes(i.condition))
    return "Choose the condition it came back in.";
  if (i.condition !== "good" && (i.note ?? "").trim().length < 5)
    return "Describe the damage or loss.";
  return null;
}

export const GRIEVANCE_CATEGORIES = [
  "workload",
  "conduct",
  "pay",
  "safety",
  "discrimination",
  "other",
] as const;
const G_NEXT: Record<string, string[]> = {
  received: ["investigating", "withdrawn"],
  investigating: ["resolved", "escalated", "withdrawn"],
  escalated: ["resolved", "withdrawn"],
};

export function grievanceProblem(i: {
  category: string;
  summary: string;
  detail: string;
  against?: string | null;
  selfId: string;
}): string | null {
  if (!(GRIEVANCE_CATEGORIES as readonly string[]).includes(i.category))
    return "Choose what the grievance is about.";
  if (i.summary.trim().length < 8) return "Give a short summary (at least 8 characters).";
  if (i.detail.trim().length < 30) return "Describe what happened (at least 30 characters).";
  if (i.against && i.against === i.selfId) return "You cannot raise a grievance against yourself.";
  return null;
}
export function grievanceMoveProblem(i: {
  from: string;
  to: string;
  note: string;
  assigneeId: string | null;
  actorId: string;
  raiserId: string;
  againstId: string | null;
}): string | null {
  if (!(G_NEXT[i.from] ?? []).includes(i.to))
    return `A grievance that is ${i.from} cannot become ${i.to}.`;
  if (i.actorId === i.raiserId) return "You cannot handle your own grievance.";
  if (i.againstId && i.actorId === i.againstId)
    return "You cannot handle a grievance raised against you.";
  if (["resolved", "escalated"].includes(i.to) && i.note.trim().length < 10)
    return "Record the outcome or the reason for escalating (at least 10 characters).";
  return null;
}
export function assignGrievanceProblem(
  assigneeId: string,
  raiserId: string,
  againstId: string | null,
): string | null {
  if (assigneeId === raiserId) return "The person who raised the grievance cannot investigate it.";
  if (againstId && assigneeId === againstId)
    return "The person the grievance is against cannot investigate it.";
  return null;
}
export const caseNumber = (year: number, seq: number) =>
  `GRV-${year}-${String(seq).padStart(4, "0")}`;
export const daysOpen = (createdAt: Date, resolvedAt: Date | null, now: Date) =>
  Math.floor(((resolvedAt ?? now).getTime() - createdAt.getTime()) / 86_400_000);
/** HR aims to acknowledge within 5 working days and resolve within 30 days. */
export const grievanceSla = (
  status: string,
  createdAt: Date,
  resolvedAt: Date | null,
  now: Date,
) => {
  const d = daysOpen(createdAt, resolvedAt, now);
  if (["resolved", "withdrawn"].includes(status)) return { late: false, days: d };
  return { late: d > 30 || (status === "received" && d > 7), days: d };
};
