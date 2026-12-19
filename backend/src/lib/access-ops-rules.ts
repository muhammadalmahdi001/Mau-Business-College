// A32 ACL013-016,021,030 — inheritance explanation, explicit denials, delegation, expiry, change approvals, emergency access. Pure rules.
import {
  PERMISSIONS,
  RANK,
  SCOPE_TYPES,
  allows,
  isActive,
  type Ancestry,
  type Grant,
  type Permission,
  type ScopeType,
} from "./access-scope-rules.js";

type Target = { type: ScopeType; id: string; ancestry?: Ancestry };
const DAY = 86_400_000;

// ACL013 — which grant gave access, and was it inherited?
export type Coverage = {
  allowed: boolean;
  via: {
    grantId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    inherited: boolean;
  } | null;
  reason: string;
};
export function explainCoverage(
  grants: Grant[],
  now: Date,
  target: Target,
  need: Permission,
  noInherit: ReadonlySet<string> = new Set(),
): Coverage {
  const mine = grants.filter((g) => isActive(g, now));
  const direct = mine.find(
    (g) =>
      g.scopeType === target.type &&
      g.scopeId === target.id &&
      (RANK[g.permission] ?? 0) >= RANK[need] &&
      (g.permission === need || need === "view" || g.permission === "manage"),
  );
  if (direct)
    return {
      allowed: true,
      via: {
        grantId: direct.id,
        scopeType: direct.scopeType,
        scopeId: direct.scopeId,
        permission: direct.permission,
        inherited: false,
      },
      reason: "A grant on this exact item allows it.",
    };
  const parent = mine.find(
    (g) =>
      g.scopeType !== target.type &&
      target.ancestry?.[g.scopeType as ScopeType] === g.scopeId &&
      (RANK[g.permission] ?? 0) >= RANK[need] &&
      (g.permission === need || need === "view" || g.permission === "manage"),
  );
  if (parent && noInherit.has(parent.id))
    return {
      allowed: false,
      via: null,
      reason: `The ${parent.scopeType} grant covers only the ${parent.scopeType} itself; inheritance is switched off for it.`,
    };
  if (parent)
    return {
      allowed: true,
      via: {
        grantId: parent.id,
        scopeType: parent.scopeType,
        scopeId: parent.scopeId,
        permission: parent.permission,
        inherited: true,
      },
      reason: `Inherited from a ${parent.scopeType}-level grant.`,
    };
  const ok = allows(grants, now, target, need, { noInherit });
  return {
    allowed: ok,
    via: null,
    reason: ok
      ? "No restricting grants apply, so the role's normal access applies."
      : "Restricting grants exist and none of them covers this item.",
  };
}

// ACL014 — explicit denials
export type DenyRule = {
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
};
export const denyActive = (r: Pick<DenyRule, "expiresAt" | "revokedAt">, now: Date) =>
  !r.revokedAt && (!r.expiresAt || r.expiresAt.getTime() > now.getTime());
export function denyRuleProblem(
  i: {
    scopeType: string;
    scopeId: string;
    permission: string;
    reason: string;
    expiresAt?: Date | null;
  },
  now = new Date(),
): string | null {
  if (!(SCOPE_TYPES as readonly string[]).includes(i.scopeType))
    return "Pick what kind of thing is being closed off.";
  if (!i.scopeId) return "Pick the item.";
  if (i.permission !== "*" && !(PERMISSIONS as readonly string[]).includes(i.permission))
    return "Pick a permission, or all.";
  if ((i.reason ?? "").trim().length < 10) return "State the reason for the denial.";
  if (i.expiresAt && i.expiresAt.getTime() <= now.getTime())
    return "The end date must be in the future.";
  if (i.expiresAt && i.expiresAt.getTime() > now.getTime() + 366 * DAY)
    return "A denial lasts at most a year; renew it at review.";
  return null;
}
/** Denying "view" closes everything, since nothing can be changed or graded without seeing it. A denial always beats a grant. */
export function deniedBy(
  rules: DenyRule[],
  target: Target,
  need: Permission,
  now: Date,
): DenyRule | null {
  return (
    rules.find(
      (r) =>
        denyActive(r, now) &&
        ((r.scopeType === target.type && r.scopeId === target.id) ||
          target.ancestry?.[r.scopeType as ScopeType] === r.scopeId) &&
        (r.permission === "*" || r.permission === "view" || r.permission === need),
    ) ?? null
  );
}

// ACL015 — delegation
export const MAX_DELEGATION_DAYS = 30;
export const capDelegated = (p: string): string => (p === "manage" ? "grade" : p);
export type Delegation = {
  id: string;
  grantId: string;
  fromUserId: string;
  toUserId: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
};
export function delegationProblem(
  i: { fromUserId: string; toUserId: string; endsAt: Date; reason: string },
  src: Pick<Grant, "userId" | "status" | "expiresAt" | "scopeType" | "permission">,
  now = new Date(),
): string | null {
  if (src.userId !== i.fromUserId) return "You can only delegate access you hold yourself.";
  if (!isActive({ ...(src as Grant) }, now))
    return "That access is not active, so it cannot be delegated.";
  if (i.toUserId === i.fromUserId) return "Pick someone other than yourself.";
  if ((i.reason ?? "").trim().length < 10) return "Give the reason for the delegation.";
  if (i.endsAt.getTime() <= now.getTime()) return "The delegation must end in the future.";
  if (i.endsAt.getTime() > now.getTime() + MAX_DELEGATION_DAYS * DAY)
    return `Delegation lasts at most ${MAX_DELEGATION_DAYS} days.`;
  if (src.expiresAt && i.endsAt.getTime() > src.expiresAt.getTime())
    return "A delegation cannot outlast the access it comes from.";
  if (src.scopeType === "programme" && src.permission === "manage")
    return "Programme-wide management cannot be delegated; ask for a grant instead.";
  return null;
}
export function delegatedGrant(d: Delegation, src: Grant): Grant {
  return {
    ...src,
    id: `deleg:${d.id}`,
    userId: d.toUserId,
    permission: capDelegated(src.permission),
    status: "active",
    expiresAt: new Date(Math.min(d.endsAt.getTime(), src.expiresAt?.getTime() ?? Infinity)),
    grantedById: d.fromUserId,
    approvedById: d.fromUserId,
  };
}
export const delegationLive = (d: Delegation, srcActive: boolean, now: Date) =>
  d.status === "active" &&
  srcActive &&
  d.startsAt.getTime() <= now.getTime() + 60_000 &&
  d.endsAt.getTime() > now.getTime();

// ACL016 — time-limited access
export function expiringSoon(grants: Grant[], now: Date, days = 14) {
  return grants
    .filter(
      (g) => isActive(g, now) && g.expiresAt && g.expiresAt.getTime() - now.getTime() <= days * DAY,
    )
    .map((g) => ({
      ...g,
      daysLeft: Math.max(0, Math.ceil((g.expiresAt!.getTime() - now.getTime()) / DAY)),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
export function renewalProblem(
  g: Pick<Grant, "expiresAt" | "status">,
  newExpiry: Date,
  reason: string,
  now = new Date(),
): string | null {
  if (g.status !== "active") return "Only an active grant can be renewed.";
  if (!g.expiresAt) return "This grant has no end date, so there is nothing to renew.";
  if (newExpiry.getTime() <= g.expiresAt.getTime())
    return "The new end date must be later than the current one.";
  if (newExpiry.getTime() > now.getTime() + 366 * DAY)
    return "Access can be renewed for at most a year from today.";
  if ((reason ?? "").trim().length < 5) return "Say why it is being renewed.";
  return null;
}
export const reminderDue = (g: Pick<Grant, "expiresAt">, now: Date, days = 7) =>
  !!g.expiresAt &&
  g.expiresAt.getTime() > now.getTime() &&
  g.expiresAt.getTime() - now.getTime() <= days * DAY;

// ACL021 — change approvals
export const CHANGE_KINDS = ["extend", "upgrade", "downgrade", "revoke"] as const;
export function changeRequestProblem(
  i: { kind: string; newPermission?: string | null; newExpiresAt?: Date | null; reason: string },
  g: Pick<Grant, "permission" | "expiresAt" | "status">,
  now = new Date(),
): string | null {
  if (!(CHANGE_KINDS as readonly string[]).includes(i.kind)) return "Pick the kind of change.";
  if (g.status !== "active") return "Only an active grant can be changed.";
  if ((i.reason ?? "").trim().length < 10) return "Explain why the change is needed.";
  if (i.kind === "extend")
    return i.newExpiresAt
      ? renewalProblem(g, i.newExpiresAt, i.reason, now)
      : "Give the new end date.";
  if (i.kind === "upgrade" || i.kind === "downgrade") {
    if (!i.newPermission || !(PERMISSIONS as readonly string[]).includes(i.newPermission))
      return "Pick the new permission.";
    const d = (RANK[i.newPermission] ?? 0) - (RANK[g.permission] ?? 0);
    if (i.kind === "upgrade" && d <= 0)
      return "An upgrade must give more than the current permission.";
    if (i.kind === "downgrade" && d >= 0)
      return "A downgrade must give less than the current permission.";
  }
  return null;
}
export function changeDecisionProblem(
  r: { status: string; requestedById: string },
  holderId: string,
  approverId: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (approverId === r.requestedById) return "A different person must decide a request you raised.";
  if (approverId === holderId) return "You cannot decide a change to your own access.";
  if (!approve && !(note ?? "").trim()) return "Say why the change was refused.";
  return null;
}
export function changePatch(
  r: { kind: string; newPermission: string | null; newExpiresAt: Date | null },
  now: Date,
): { permission?: string; expiresAt?: Date; status?: string; revokedAt?: Date } {
  if (r.kind === "revoke") return { status: "revoked", revokedAt: now };
  if (r.kind === "extend" && r.newExpiresAt) return { expiresAt: r.newExpiresAt };
  if ((r.kind === "upgrade" || r.kind === "downgrade") && r.newPermission)
    return { permission: r.newPermission };
  return {};
}
/** Upgrades to a privileged level go back through the normal approval path rather than applying silently. */
export const upgradeNeedsFullApproval = (
  scopeType: string,
  newPermission: string | null | undefined,
) =>
  (scopeType === "programme" && newPermission === "manage") ||
  (scopeType === "assessment" && newPermission === "moderate");

// ACL030 — emergency (break-glass) access
export const MAX_EMERGENCY_HOURS = 4;
export function emergencyProblem(
  i: {
    userId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    justification: string;
    authorizedById: string;
    expiresAt: Date;
  },
  now = new Date(),
): string | null {
  if (!(SCOPE_TYPES as readonly string[]).includes(i.scopeType) || !i.scopeId)
    return "Pick what the emergency access is for.";
  if (!["view", "grade", "manage"].includes(i.permission))
    return "Emergency access can be view, grade or manage.";
  if ((i.justification ?? "").trim().length < 20)
    return "Write a clear justification (at least a couple of sentences).";
  if (i.authorizedById === i.userId) return "Someone else must authorise your emergency access.";
  if (i.expiresAt.getTime() <= now.getTime()) return "The end time must be in the future.";
  if (i.expiresAt.getTime() > now.getTime() + MAX_EMERGENCY_HOURS * 3_600_000)
    return `Emergency access lasts at most ${MAX_EMERGENCY_HOURS} hours.`;
  return null;
}
export type Emergency = {
  id: string;
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  status: string;
  startsAt: Date;
  expiresAt: Date;
  reviewedAt: Date | null;
};
export const emergencyActive = (
  e: Pick<Emergency, "status" | "expiresAt" | "startsAt">,
  now: Date,
) =>
  e.status === "active" &&
  e.expiresAt.getTime() > now.getTime() &&
  e.startsAt.getTime() <= now.getTime() + 60_000;
export const emergencyGrant = (e: Emergency): Grant => ({
  id: `emerg:${e.id}`,
  userId: e.userId,
  scopeType: e.scopeType,
  scopeId: e.scopeId,
  permission: e.permission,
  status: "active",
  expiresAt: e.expiresAt,
  grantedById: "emergency",
  approvedById: "emergency",
  lastReviewedAt: null,
  createdAt: e.startsAt,
});
export const emergencyNeedsReview = (
  e: Pick<Emergency, "status" | "expiresAt" | "reviewedAt">,
  now: Date,
) => !e.reviewedAt && (e.status === "closed" || e.expiresAt.getTime() <= now.getTime());
export function emergencyReviewProblem(
  e: { reviewedAt: Date | null; status: string; expiresAt: Date },
  reviewerId: string,
  userId: string,
  authorizedById: string,
  note: string,
  now: Date,
): string | null {
  if (e.reviewedAt) return "This emergency access has already been reviewed.";
  if (e.status === "active" && e.expiresAt.getTime() > now.getTime())
    return "Review happens once the emergency access has ended.";
  if (reviewerId === userId || reviewerId === authorizedById)
    return "A third person must review emergency access.";
  if ((note ?? "").trim().length < 10) return "Record what was done and whether it was justified.";
  return null;
}
