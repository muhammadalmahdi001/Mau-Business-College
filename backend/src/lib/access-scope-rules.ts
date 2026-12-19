// A31 ACL004-008/011/012/020/022/023/024/028 — scoped access grants. Pure rules.
// Semantics (backwards compatible): a user with NO active grant of a scope type keeps their role's normal reach.
// Once they hold one or more active grants of that type, they are limited to those scopes (and what sits under them).
export const SCOPE_TYPES = ["programme", "cohort", "unit", "assessment", "content"] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];
export const PERMISSIONS = ["view", "manage", "grade", "moderate"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type Grant = {
  id: string;
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  status: string;
  expiresAt: Date | null;
  grantedById: string;
  approvedById: string | null;
  lastReviewedAt: Date | null;
  createdAt: Date;
};
/** Where a scope sits: its ancestors by type, e.g. a unit knows its programme. */
export type Ancestry = Partial<Record<ScopeType, string>>;

export const RANK: Record<string, number> = { view: 0, grade: 1, moderate: 1, manage: 2 };
export const isActive = (g: Grant, now: Date) =>
  g.status === "active" && (!g.expiresAt || g.expiresAt.getTime() > now.getTime());

export function checkGrant(
  input: {
    userId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    expiresAt?: Date | null;
  },
  now = new Date(),
): string | null {
  if (!input.userId) return "Pick the person.";
  if (!(SCOPE_TYPES as readonly string[]).includes(input.scopeType))
    return "Scope must be programme, cohort, unit, assessment or content.";
  if (!input.scopeId) return "Pick what the access applies to.";
  if (!(PERMISSIONS as readonly string[]).includes(input.permission))
    return "Permission must be view, manage, grade or moderate.";
  if (input.expiresAt && input.expiresAt.getTime() <= now.getTime())
    return "The expiry date must be in the future.";
  if (input.expiresAt && input.expiresAt.getTime() > now.getTime() + 366 * 86_400_000)
    return "Access can be granted for at most one year at a time; renew it at review.";
  return null;
}

/** Programme-wide "manage" and anything on an assessment's grading are privileged: they need a second person's approval. */
export function needsApproval(scopeType: string, permission: string): boolean {
  return (
    (scopeType === "programme" && permission === "manage") ||
    (scopeType === "assessment" && permission === "moderate")
  );
}
export function canApprove(
  g: Pick<Grant, "grantedById" | "userId" | "status">,
  approverId: string,
): string | null {
  if (g.status !== "pending_approval") return "This grant is not waiting for approval.";
  if (approverId === g.grantedById) return "The person who requested the grant cannot approve it.";
  if (approverId === g.userId) return "You cannot approve your own access.";
  return null;
}

/** Separation of duties: nobody both grades and moderates the same assessment, and nobody approves their own grant. */
export function dutyConflict(
  existing: Grant[],
  proposed: { userId: string; scopeType: string; scopeId: string; permission: string },
  now: Date,
): string | null {
  if (proposed.scopeType !== "assessment") return null;
  const other =
    proposed.permission === "grade"
      ? "moderate"
      : proposed.permission === "moderate"
        ? "grade"
        : null;
  if (!other) return null;
  const clash = existing.some(
    (g) =>
      isActive(g, now) &&
      g.userId === proposed.userId &&
      g.scopeType === "assessment" &&
      g.scopeId === proposed.scopeId &&
      g.permission === other,
  );
  return clash ? "The same person cannot both grade and moderate one assessment." : null;
}

/** Does a user's set of grants allow `need` on a target? Parent scopes cover their children. */
export function allows(
  grants: Grant[],
  now: Date,
  target: { type: ScopeType; id: string; ancestry?: Ancestry },
  need: Permission,
  opts: { noInherit?: ReadonlySet<string> } = {},
): boolean {
  const mine = grants.filter((g) => isActive(g, now));
  const hasAnyOfType = mine.some((g) => g.scopeType === target.type);
  const covering = mine.filter(
    (g) =>
      (g.scopeType === target.type && g.scopeId === target.id) ||
      (g.scopeType !== target.type &&
        !opts.noInherit?.has(g.id) &&
        target.ancestry?.[g.scopeType as ScopeType] === g.scopeId),
  ); // A32 ACL013: a grant marked non-inheriting covers only its own scope
  if (
    covering.some(
      (g) =>
        (RANK[g.permission] ?? 0) >= RANK[need] &&
        (g.permission === need || need === "view" || g.permission === "manage"),
    )
  )
    return true;
  // Not restricted at this level (no grant of the type and none above that covers it) → role default applies.
  const restrictedAbove = mine.some(
    (g) => g.scopeType !== target.type && target.ancestry && g.scopeType in target.ancestry,
  );
  return !hasAnyOfType && !restrictedAbove;
}

const TYPE_WORDS: Record<ScopeType, string> = {
  programme: "programme",
  cohort: "cohort",
  unit: "unit",
  assessment: "assessment",
  content: "lesson or content item",
};
const NEED_WORDS: Record<Permission, string> = {
  view: "view",
  manage: "change",
  grade: "grade",
  moderate: "moderate",
};
/** Staff-facing explanation when a scoped grant does not cover a request. */
export function denialMessage(type: ScopeType, need: Permission): string {
  return `Your access does not allow you to ${NEED_WORDS[need]} this ${TYPE_WORDS[type]}. Ask an administrator to extend your access if you need it.`;
}

/** For listing queries: the ids a user is limited to for a scope type, or null when unrestricted. */
export function scopeFilter(grants: Grant[], now: Date, type: ScopeType): string[] | null {
  const ids = grants.filter((g) => isActive(g, now) && g.scopeType === type).map((g) => g.scopeId);
  return ids.length ? [...new Set(ids)] : null;
}

/** What a person can actually do, grouped for the "effective permissions" screen. */
export function effectiveSummary(role: string, grants: Grant[], now: Date) {
  const active = grants.filter((g) => isActive(g, now));
  const by = new Map<
    string,
    { scopeType: string; scopeId: string; permissions: string[]; expiresAt: Date | null }
  >();
  for (const g of active) {
    const k = `${g.scopeType}:${g.scopeId}`;
    const e = by.get(k) ?? {
      scopeType: g.scopeType,
      scopeId: g.scopeId,
      permissions: [],
      expiresAt: g.expiresAt,
    };
    if (!e.permissions.includes(g.permission)) e.permissions.push(g.permission);
    by.set(k, e);
  }
  return {
    role,
    restrictedTypes: SCOPE_TYPES.filter((t) => active.some((g) => g.scopeType === t)),
    scopes: [...by.values()].sort(
      (a, b) => a.scopeType.localeCompare(b.scopeType) || a.scopeId.localeCompare(b.scopeId),
    ),
    pendingApproval: grants.filter((g) => g.status === "pending_approval").length,
  };
}

export const REVIEW_INTERVAL_DAYS = 180;
/** Active grants not reviewed (or created) within the interval, oldest first. */
export function dueForReview(grants: Grant[], now: Date, days = REVIEW_INTERVAL_DAYS) {
  return grants
    .filter((g) => isActive(g, now))
    .map((g) => ({ g, since: g.lastReviewedAt ?? g.createdAt }))
    .filter((x) => now.getTime() - x.since.getTime() > days * 86_400_000)
    .sort((a, b) => a.since.getTime() - b.since.getTime())
    .map((x) => ({
      ...x.g,
      daysSinceReview: Math.floor((now.getTime() - x.since.getTime()) / 86_400_000),
    }));
}

export type Denial = { userId: string; at: Date };
/** Users with 5+ denied attempts inside a 15-minute window. */
export function unauthorizedBursts(denials: Denial[], threshold = 5, windowMin = 15) {
  const by = new Map<string, number[]>();
  for (const d of denials) by.set(d.userId, [...(by.get(d.userId) ?? []), d.at.getTime()]);
  const out: { userId: string; count: number; firstAt: Date; lastAt: Date }[] = [];
  for (const [userId, ts] of by) {
    ts.sort((a, b) => a - b);
    let lo = 0,
      best = { n: 0, i: 0, j: 0 };
    for (let hi = 0; hi < ts.length; hi++) {
      while (ts[hi] - ts[lo] > windowMin * 60_000) lo++;
      if (hi - lo + 1 > best.n) best = { n: hi - lo + 1, i: lo, j: hi };
    }
    if (best.n >= threshold)
      out.push({
        userId,
        count: best.n,
        firstAt: new Date(ts[best.i]),
        lastAt: new Date(ts[best.j]),
      });
  }
  return out.sort((a, b) => b.count - a.count);
}
