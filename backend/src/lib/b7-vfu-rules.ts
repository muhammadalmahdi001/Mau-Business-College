// B7 ATT-011/012 follow-up tracker: due dates by source, escalation ladder, closing rules. Pure (no database).
import { DAY } from "./b6-util.js";

export const LEVELS = [
  { level: 0, role: "owner", label: "Owner" },
  { level: 1, role: "ATTACHMENT_OFFICER", label: "Attachment officer" },
  { level: 2, role: "DEPUTY_PRINCIPAL", label: "Deputy Principal" },
  { level: 3, role: "PRINCIPAL", label: "Principal" },
] as const;
/** Days overdue before each escalation step. */
export const STEPS = [1, 4, 8] as const;
export const SEVERITY_DUE_HOURS: Record<string, number> = {
  critical: 24,
  serious: 72,
  minor: 7 * 24,
};

export function levelFor(dueAt: Date, now: Date, severityHint?: string): number {
  const late = (now.getTime() - dueAt.getTime()) / DAY;
  let l = 0;
  for (let i = 0; i < STEPS.length; i++)
    if (late >= STEPS[i] * (severityHint === "critical" ? 0.5 : 1)) l = i + 1;
  return l;
}
export type Item = { status: string; dueAt: Date; level: number };
export function state(i: Item, now: Date): "done" | "waived" | "overdue" | "due_soon" | "open" {
  if (i.status === "done") return "done";
  if (i.status === "waived") return "waived";
  if (i.dueAt.getTime() < now.getTime()) return "overdue";
  return i.dueAt.getTime() - now.getTime() < 2 * DAY ? "due_soon" : "open";
}
export function addProblem(i: { action: string; dueAt: Date; now: Date }): string | null {
  if (i.action.trim().length < 15) return "Describe the action in at least 15 characters.";
  if (i.dueAt.getTime() < i.now.getTime() - 3_600_000) return "The due date has passed.";
  if (i.dueAt.getTime() > i.now.getTime() + 90 * DAY)
    return "A follow-up should fall due within 90 days.";
  return null;
}
export function doneProblem(note: string, kind: "done" | "waived", role: string): string | null {
  if (kind === "done" && note.trim().length < 15)
    return "Say what was done in at least 15 characters.";
  if (kind === "waived") {
    if (!["ATTACHMENT_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"].includes(role))
      return "Only the attachment officer or senior staff waive an action.";
    if (note.trim().length < 25) return "Explain why it is waived in at least 25 characters.";
  }
  return null;
}
export const SOURCE_LABEL: Record<string, string> = {
  visit: "Workplace visit",
  incident: "Incident",
  assessment: "Workplace assessment",
  verification: "Employer verification",
};

/** Derive follow-ups that already exist in B5 records so the tracker starts complete. */
export function fromVisit(v: {
  id: string;
  followUpBy: Date | null;
  followUpDone: boolean;
  outcome: string;
  summary: string;
}) {
  if (!v.followUpBy || v.followUpDone) return null;
  return {
    sourceType: "visit",
    sourceId: v.id,
    action: `Follow up the ${v.outcome} workplace visit: ${v.summary}`.slice(0, 300),
    dueAt: v.followUpBy,
  };
}
export function fromIncident(x: {
  id: string;
  code: string;
  severity: string;
  status: string;
  escalateDue: Date | null;
  occurredAt: Date;
  kind: string;
}) {
  if (["resolved", "closed"].includes(x.status)) return null;
  const due =
    x.escalateDue ??
    new Date(x.occurredAt.getTime() + (SEVERITY_DUE_HOURS[x.severity] ?? 168) * 3_600_000);
  return {
    sourceType: "incident",
    sourceId: x.id,
    action: `Resolve ${x.severity} ${x.kind.replace(/_/g, " ")} incident ${x.code}`,
    dueAt: due,
  };
}
export function digest(items: { state: string; level: number }[]) {
  return {
    overdue: items.filter((i) => i.state === "overdue").length,
    dueSoon: items.filter((i) => i.state === "due_soon").length,
    escalated: items.filter((i) => i.level > 0 && !["done", "waived"].includes(i.state)).length,
  };
}
