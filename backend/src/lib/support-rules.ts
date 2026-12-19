// A16 (SUP002–SUP015) — support-ticket rules with no database access, so they can be tested directly.
// Categories, status moves, who a ticket is routed to, response-time targets and the response-time report live
// here; support-service.ts applies them to the database.
import { SUPPORT_CATEGORIES, isSupportCategory, type SupportCategory } from "./learning-support.js";

export { SUPPORT_CATEGORIES, isSupportCategory };
export type { SupportCategory };

export const TICKET_STATUSES = ["open", "in_progress", "escalated", "resolved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Roles that see every ticket. Others see only tickets assigned to them (and ICT sees technical ones). */
export const SUPPORT_DESK_ROLES = ["COUNSELLOR", "REGISTRAR", "SUPER_ADMIN"] as const;
/** Roles a ticket can be assigned to. */
export const ASSIGNABLE_ROLES = [
  "COUNSELLOR",
  "REGISTRAR",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
] as const;
export const MIN_RESOLUTION_NOTE = 5;
export const MAX_MESSAGE = 5000;

/** Which role normally answers a category — used to pick an assignee automatically. */
export const CATEGORY_OWNER_ROLE: Record<SupportCategory, string> = {
  learning_support: "COUNSELLOR",
  technical: "ICT_ADMIN",
  academic_appeal: "REGISTRAR",
  other: "COUNSELLOR",
};

const MOVES: Record<TicketStatus, TicketStatus[]> = {
  open: ["in_progress", "escalated", "resolved"],
  in_progress: ["open", "escalated", "resolved"],
  escalated: ["in_progress", "resolved"],
  resolved: ["open"], // reopening
};

export type StatusProblem = { status: number; message: string } | null;

export function statusChangeProblem(
  from: string,
  to: string,
  resolutionNote?: string | null,
): StatusProblem {
  if (!TICKET_STATUSES.includes(to as TicketStatus))
    return { status: 400, message: "Unknown ticket status." };
  if (from === to) return null;
  if (
    !TICKET_STATUSES.includes(from as TicketStatus) ||
    !MOVES[from as TicketStatus].includes(to as TicketStatus)
  ) {
    return {
      status: 409,
      message: `A ticket that is ${from.replace("_", " ")} cannot be moved to ${to.replace("_", " ")}.`,
    };
  }
  if (to === "resolved" && (resolutionNote ?? "").trim().length < MIN_RESOLUTION_NOTE) {
    return {
      status: 400,
      message: "Say how the ticket was resolved (at least 5 characters) before closing it.",
    };
  }
  return null;
}

/** Least-loaded active staff member of the owning role; ties go to the lowest id so the choice is stable. */
export function pickAssignee(candidates: { id: string; open: number }[]): string | null {
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => a.open - b.open || a.id.localeCompare(b.id))[0].id;
}

/** Hours within which the first staff reply is expected. */
export const FIRST_RESPONSE_TARGET_HOURS: Record<TicketPriority, number> = {
  urgent: 4,
  high: 8,
  normal: 24,
  low: 72,
};

// A31 SUP014: targets an administrator has configured override the defaults (loaded by support-workflow-service).
let targetOverrides: Partial<Record<TicketPriority, number>> = {};
export const setTargetOverrides = (o: Partial<Record<TicketPriority, number>>) => {
  targetOverrides = { ...o };
};
export const targetHours = (priority: string) =>
  targetOverrides[priority as TicketPriority] ??
  FIRST_RESPONSE_TARGET_HOURS[priority as TicketPriority] ??
  24;

export type SlaFacts = {
  createdAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  status: string;
  priority: string;
};

/** "met" and "missed" are settled; "due" and "overdue" are still running. A ticket closed with no reply counts as answered at closing. */
export function responseSla(
  t: SlaFacts,
  now = new Date(),
): {
  state: "met" | "missed" | "due" | "overdue";
  dueAt: Date;
  hoursToFirstResponse: number | null;
} {
  const dueAt = new Date(t.createdAt.getTime() + targetHours(t.priority) * 3_600_000);
  const answeredAt = t.firstResponseAt ?? t.resolvedAt;
  if (answeredAt) {
    const hours = Math.max(0, (answeredAt.getTime() - t.createdAt.getTime()) / 3_600_000);
    return {
      state: answeredAt <= dueAt ? "met" : "missed",
      dueAt,
      hoursToFirstResponse: Math.round(hours * 10) / 10,
    };
  }
  return { state: now > dueAt ? "overdue" : "due", dueAt, hoursToFirstResponse: null };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) =>
  xs.length
    ? xs.length % 2
      ? xs[(xs.length - 1) / 2]
      : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2
    : null;

/** SUP015 — first-response time report: overall, by priority and by category. */
export function responseTimeReport(rows: (SlaFacts & { category: string })[], now = new Date()) {
  const calc = (subset: typeof rows) => {
    const sla = subset.map((t) => responseSla(t, now));
    const answered = sla
      .filter((s) => s.hoursToFirstResponse !== null)
      .map((s) => s.hoursToFirstResponse as number)
      .sort((a, b) => a - b);
    const settled = sla.filter((s) => s.state === "met" || s.state === "missed");
    return {
      tickets: subset.length,
      answered: answered.length,
      avgFirstResponseHours: answered.length
        ? r1(answered.reduce((a, b) => a + b, 0) / answered.length)
        : null,
      medianFirstResponseHours: median(answered) === null ? null : r1(median(answered) as number),
      withinTargetPercent: settled.length
        ? r1((settled.filter((s) => s.state === "met").length / settled.length) * 100)
        : null,
      overdueNow: sla.filter((s) => s.state === "overdue").length,
    };
  };
  const by = (key: "priority" | "category", values: readonly string[]) =>
    Object.fromEntries(values.map((v) => [v, calc(rows.filter((r) => r[key] === v))]));
  return {
    overall: calc(rows),
    byPriority: by("priority", TICKET_PRIORITIES),
    byCategory: by("category", Object.keys(SUPPORT_CATEGORIES)),
  };
}

/** A ticket's category: the stored column when it is a known one, else the legacy "[Label] " subject prefix. */
export function categoryOf(stored: { category?: string | null; subject: string }): SupportCategory {
  if (isSupportCategory(stored.category) && stored.category !== "other") return stored.category;
  for (const [key, label] of Object.entries(SUPPORT_CATEGORIES))
    if (stored.subject.startsWith(`[${label}] `)) return key as SupportCategory;
  return "other";
}

export function messageProblem(body: unknown): string | null {
  const t = typeof body === "string" ? body.trim() : "";
  if (t.length < 1) return "Write a message first.";
  if (t.length > MAX_MESSAGE) return `Keep a message under ${MAX_MESSAGE} characters.`;
  return null;
}

/** Which tickets a staff role may open. null = all of them. */
export function staffTicketFilter(role: string, userId: string): Record<string, unknown> | null {
  if ((SUPPORT_DESK_ROLES as readonly string[]).includes(role)) return null;
  if (role === "ICT_ADMIN") return { OR: [{ assignedToId: userId }, { category: "technical" }] };
  return { assignedToId: userId };
}
