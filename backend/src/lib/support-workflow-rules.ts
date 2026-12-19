// A31 SUP010/011/013/014/017-021/027/030/033 — escalation, reassignment, reopening, referrals, SLA config, workload, notices. Pure rules.
export const MIN_REASON = 10;
const reasonProblem = (r: string | null | undefined): string | null =>
  (r ?? "").trim().length < MIN_REASON
    ? `Give a reason of at least ${MIN_REASON} characters.`
    : null;

export function escalationProblem(
  t: { status: string },
  reason: string | null | undefined,
): string | null {
  if (t.status === "resolved") return "A resolved ticket cannot be escalated. Reopen it first.";
  if (t.status === "escalated") return "This ticket is already escalated.";
  return reasonProblem(reason);
}
const NEXT_PRIORITY: Record<string, string> = {
  low: "normal",
  normal: "high",
  high: "urgent",
  urgent: "urgent",
};
export const escalatedPriority = (p: string) => NEXT_PRIORITY[p] ?? "high";

export function reassignProblem(
  t: { status: string; assignedToId: string | null },
  toUserId: string,
  targetIsAssignable: boolean,
  reason: string | null | undefined,
): string | null {
  if (t.status === "resolved") return "A resolved ticket cannot be reassigned.";
  if (t.assignedToId === toUserId) return "The ticket is already assigned to that person.";
  if (!targetIsAssignable) return "That person cannot be assigned tickets.";
  return reasonProblem(reason);
}

export const REOPEN_WINDOW_DAYS = 14;
export const MAX_REOPENS = 2;
export function reopenProblem(
  t: { status: string; resolvedAt: Date | null },
  reopenCount: number,
  reason: string | null | undefined,
  now: Date,
): string | null {
  if (t.status !== "resolved") return "Only a resolved ticket can be reopened.";
  if (reopenCount >= MAX_REOPENS)
    return "This ticket has been reopened twice already. Please raise a new request.";
  if (t.resolvedAt && now.getTime() - t.resolvedAt.getTime() > REOPEN_WINDOW_DAYS * 86_400_000)
    return `Tickets can only be reopened within ${REOPEN_WINDOW_DAYS} days of being resolved.`;
  return reasonProblem(reason);
}

export const REFERRAL_TYPES = [
  "academic",
  "technical",
  "accessibility",
  "library",
  "assessment",
] as const;
export type ReferralType = (typeof REFERRAL_TYPES)[number];
/** Which roles can receive each kind of referral. */
export const REFERRAL_ROLES: Record<ReferralType, string[]> = {
  academic: ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TRAINER"],
  technical: ["ICT_ADMIN"],
  accessibility: ["COUNSELLOR"],
  library: ["LIBRARIAN"],
  assessment: ["EXAMINATION_OFFICER", "REGISTRAR"],
};
export function referralProblem(
  type: string,
  targetRole: string | null,
  note: string | null | undefined,
  openOfSameType: number,
): string | null {
  if (!(REFERRAL_TYPES as readonly string[]).includes(type))
    return "Referral type must be academic, technical, accessibility, library or assessment.";
  if (!targetRole) return "Choose who to refer the student to.";
  if (!REFERRAL_ROLES[type as ReferralType].includes(targetRole))
    return `A ${type} referral must go to ${REFERRAL_ROLES[type as ReferralType].map((r) => r.toLowerCase().replace(/_/g, " ")).join(" or ")}.`;
  if ((note ?? "").trim().length < 5)
    return "Add a short note for the person receiving the referral.";
  if (openOfSameType > 0) return `There is already an open ${type} referral on this ticket.`;
  return null;
}
const REFERRAL_MOVES: Record<string, string[]> = {
  open: ["accepted", "declined"],
  accepted: ["completed"],
  declined: [],
  completed: [],
};
export function referralMoveProblem(
  from: string,
  to: string,
  outcomeNote: string | null | undefined,
): string | null {
  if (!(REFERRAL_MOVES[from] ?? []).includes(to)) return `A ${from} referral cannot become ${to}.`;
  if ((to === "completed" || to === "declined") && (outcomeNote ?? "").trim().length < 5)
    return "Say what happened (at least 5 characters).";
  return null;
}

export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
/** Configured first-response targets: whole hours from 1 hour to 30 days; urgent can never be slower than high, and so on down. */
export function checkSlaTargets(
  t: Partial<Record<(typeof PRIORITIES)[number], number>>,
): string | null {
  for (const p of PRIORITIES) {
    const v = t[p];
    if (v === undefined) continue;
    if (!Number.isInteger(v) || v < 1 || v > 720)
      return `${p} must be a whole number of hours from 1 to 720.`;
  }
  const full = { urgent: 4, high: 8, normal: 24, low: 72, ...t };
  if (!(full.urgent <= full.high && full.high <= full.normal && full.normal <= full.low))
    return "A more urgent priority cannot have a longer target than a less urgent one.";
  return null;
}

export type Load = { assigneeId: string | null; status: string; overdue: boolean; createdAt: Date };
export function workload(rows: Load[], now: Date) {
  const by = new Map<
    string,
    {
      assigneeId: string | null;
      open: number;
      escalated: number;
      overdue: number;
      oldestDays: number;
    }
  >();
  for (const r of rows) {
    if (r.status === "resolved") continue;
    const k = r.assigneeId ?? "unassigned";
    const e = by.get(k) ?? {
      assigneeId: r.assigneeId,
      open: 0,
      escalated: 0,
      overdue: 0,
      oldestDays: 0,
    };
    e.open++;
    if (r.status === "escalated") e.escalated++;
    if (r.overdue) e.overdue++;
    e.oldestDays = Math.max(
      e.oldestDays,
      Math.floor((now.getTime() - r.createdAt.getTime()) / 86_400_000),
    );
    by.set(k, e);
  }
  const list = [...by.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open);
  return {
    list,
    totalOpen: list.reduce((s, x) => s + x.open, 0),
    unassigned: by.get("unassigned")?.open ?? 0,
  };
}

export function noticeProblem(n: {
  title: string;
  body: string;
  startsAt: Date;
  endsAt: Date;
}): string | null {
  if (n.title.trim().length < 3 || n.title.length > 120)
    return "Give the notice a title of 3 to 120 characters.";
  if (n.body.trim().length < 5 || n.body.length > 1000)
    return "Write the notice in 5 to 1000 characters.";
  if (n.endsAt.getTime() <= n.startsAt.getTime()) return "The notice must end after it starts.";
  if (n.endsAt.getTime() - n.startsAt.getTime() > 90 * 86_400_000)
    return "A notice can run for at most 90 days.";
  return null;
}
export const noticeActive = (
  n: { startsAt: Date; endsAt: Date; retractedAt: Date | null },
  now: Date,
) => !n.retractedAt && n.startsAt <= now && n.endsAt > now;

export type AuditItem = { at: Date; kind: string; actorId: string | null; detail: string };
/** One time-ordered trail from events, referrals and message *metadata* (never the text of private notes). */
export function auditTrail(
  events: {
    createdAt: Date;
    actorId: string;
    type: string;
    fromValue: string | null;
    toValue: string | null;
  }[],
  referrals: { createdAt: Date; createdById: string; type: string; status: string }[],
  messages: { createdAt: Date; authorId: string; internal: boolean }[],
): AuditItem[] {
  return [
    ...events.map((e) => ({
      at: e.createdAt,
      kind: e.type,
      actorId: e.actorId,
      detail: `${e.fromValue ?? "—"} → ${e.toValue ?? "—"}`,
    })),
    ...referrals.map((r) => ({
      at: r.createdAt,
      kind: "referral",
      actorId: r.createdById,
      detail: `${r.type} (${r.status})`,
    })),
    ...messages.map((m) => ({
      at: m.createdAt,
      kind: m.internal ? "internal_note" : "reply",
      actorId: m.authorId,
      detail: m.internal ? "staff note added" : "reply sent",
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
}
