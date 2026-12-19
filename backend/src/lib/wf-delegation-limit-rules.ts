// B3 DIR-025 — pure rules for delegation limits. The most specific active limit wins: user, then role, then default.
export type Limit = {
  id: string;
  scope: "default" | "role" | "user";
  role?: string | null;
  userId?: string | null;
  maxAmount: number | null;
  maxDays: number | null;
  blockedCategories: string[];
  active: boolean;
  createdAt: Date;
};

export const ALL_WORKFLOWS = "*";
export const HARD_MAX_DAYS = 365;

export function pickLimit(limits: Limit[], who: { userId: string; role: string }): Limit | null {
  const live = limits
    .filter((l) => l.active)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return (
    live.find((l) => l.scope === "user" && l.userId === who.userId) ??
    live.find((l) => l.scope === "role" && l.role === who.role) ??
    live.find((l) => l.scope === "default") ??
    null
  );
}

export type Breach = {
  rule: "max_days" | "blocked_category" | "all_workflows_blocked" | "max_amount";
  detail: string;
};

export const daysBetween = (a: Date, b: Date) =>
  Math.max(1, Math.ceil((b.getTime() - a.getTime()) / 86_400_000));

/** A new delegation is checked against duration and category. definitionCategory is null when it covers every workflow. */
export function checkNewDelegation(
  limit: Limit | null,
  i: { startsAt: Date; endsAt: Date; definitionCategory: string | null; definitionName?: string },
): Breach[] {
  if (!limit) return [];
  const out: Breach[] = [];
  const days = daysBetween(i.startsAt, i.endsAt);
  if (limit.maxDays !== null && days > limit.maxDays)
    out.push({
      rule: "max_days",
      detail: `You asked for ${days} days; the longest allowed is ${limit.maxDays}.`,
    });
  const blocked = limit.blockedCategories;
  if (blocked.includes(ALL_WORKFLOWS))
    out.push({
      rule: "all_workflows_blocked",
      detail: "Delegation is switched off for your role.",
    });
  else if (i.definitionCategory === null && blocked.length)
    out.push({
      rule: "blocked_category",
      detail: `Delegating every workflow would include ${blocked.join(", ")}, which cannot be delegated. Pick one workflow instead.`,
    });
  else if (i.definitionCategory !== null && blocked.includes(i.definitionCategory))
    out.push({
      rule: "blocked_category",
      detail: `${i.definitionName ?? "This workflow"} is in the "${i.definitionCategory}" category, which cannot be delegated.`,
    });
  return out;
}

/** A delegate deciding a request is checked against amount and category. */
export function checkDelegateAction(
  limit: Limit | null,
  i: { amount: number | null; category: string },
): Breach[] {
  if (!limit) return [];
  const out: Breach[] = [];
  if (limit.maxAmount !== null && i.amount !== null && i.amount > limit.maxAmount)
    out.push({
      rule: "max_amount",
      detail: `This request is ${i.amount.toLocaleString("en-KE")}; a delegate may decide up to ${limit.maxAmount.toLocaleString("en-KE")}.`,
    });
  if (
    limit.blockedCategories.includes(ALL_WORKFLOWS) ||
    limit.blockedCategories.includes(i.category)
  )
    out.push({
      rule: i.category ? "blocked_category" : "all_workflows_blocked",
      detail: `Requests in the "${i.category}" category cannot be decided by a delegate.`,
    });
  return out;
}

export type LimitInput = {
  scope: string;
  role?: string | null;
  userId?: string | null;
  maxAmount?: number | null;
  maxDays?: number | null;
  blockedCategories: string[];
  reason: string;
};

export function limitProblem(i: LimitInput): string | null {
  if (!["default", "role", "user"].includes(i.scope)) return "Choose who the limit applies to.";
  if (i.scope === "role" && !i.role) return "Choose the role this limit applies to.";
  if (i.scope === "user" && !i.userId) return "Choose the person this limit applies to.";
  if (i.maxAmount !== null && i.maxAmount !== undefined && i.maxAmount < 0)
    return "The amount cannot be negative.";
  if (i.maxDays !== null && i.maxDays !== undefined && (i.maxDays < 1 || i.maxDays > HARD_MAX_DAYS))
    return `Days must be between 1 and ${HARD_MAX_DAYS}.`;
  if (
    (i.maxAmount ?? null) === null &&
    (i.maxDays ?? null) === null &&
    i.blockedCategories.length === 0
  )
    return "Set at least one limit: an amount, a number of days, or a category that cannot be delegated.";
  if (i.reason.trim().length < 10)
    return "Give a reason (at least 10 characters). It is kept in the history.";
  return null;
}

export function describeLimit(
  l: Pick<Limit, "maxAmount" | "maxDays" | "blockedCategories">,
): string[] {
  const out: string[] = [];
  if (l.maxAmount !== null)
    out.push(`Delegates decide up to ${l.maxAmount.toLocaleString("en-KE")}`);
  if (l.maxDays !== null) out.push(`Longest delegation ${l.maxDays} days`);
  if (l.blockedCategories.includes(ALL_WORKFLOWS)) out.push("No delegation at all");
  else if (l.blockedCategories.length)
    out.push(`Cannot delegate: ${l.blockedCategories.join(", ")}`);
  return out;
}
