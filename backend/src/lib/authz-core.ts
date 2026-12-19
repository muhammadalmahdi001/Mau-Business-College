// A1 — IAM-001/IAM-002/IAM-003/IAM-010/IAM-015: pure, dependency-free authorization decisions.
// ADDITIVE: lib/permissions.ts (AD027 hasPermission, default-allow) is untouched and keeps working
// for its existing AI / INSIGHTS call sites. New protected actions must use this strict resolver.
//
// Permission identifiers use the RESOURCE.ACTION convention (e.g. "FINANCE.REFUND_APPROVE").
// They are NOT feature codes. Semantics: explicit denial wins; otherwise an explicit grant is
// required; the absence of any row is a denial.

export type PermissionRow = { isGranted: boolean };
export type Decision = {
  allowed: boolean;
  reason: "EXPLICIT_DENY" | "EXPLICIT_GRANT" | "NO_GRANT" | "INVALID_PERMISSION";
};

const PERMISSION_RE = /^[A-Z][A-Z0-9_]{1,40}\.[A-Z][A-Z0-9_]{1,40}$/;

export function parsePermission(
  permission: string,
): { resourceType: string; action: string } | null {
  if (!PERMISSION_RE.test(permission)) return null;
  const [resourceType, action] = permission.split(".");
  return { resourceType, action };
}

/** @param rows every RolePermission row matching the role + resource + action (normally 0 or 1). */
export function decideStrict(permission: string, rows: PermissionRow[]): Decision {
  if (!parsePermission(permission)) return { allowed: false, reason: "INVALID_PERMISSION" };
  if (rows.some((r) => r.isGranted === false)) return { allowed: false, reason: "EXPLICIT_DENY" };
  if (rows.some((r) => r.isGranted === true)) return { allowed: true, reason: "EXPLICIT_GRANT" };
  return { allowed: false, reason: "NO_GRANT" };
}

/** IAM-015 / WFL-014 — a requester must not approve their own sensitive request. */
export function violatesSeparationOfDuties(
  requesterId: string | null | undefined,
  approverId: string | null | undefined,
): boolean {
  if (!requesterId || !approverId) return true; // unknown actor on either side cannot be proven distinct
  return requesterId === approverId;
}

/** IAM-010 — a user must not grant a permission to their own role, or raise their own privilege. */
export function isSelfEscalation(
  actorRole: string,
  targetRole: string,
  targetIsGrant: boolean,
): boolean {
  return targetIsGrant && actorRole === targetRole;
}
