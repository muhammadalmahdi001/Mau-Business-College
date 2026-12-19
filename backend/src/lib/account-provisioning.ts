// A4 (IAM043, ACL001) — who may create or suspend which roles. Before this, an ICT admin could create a
// SUPER_ADMIN account (or deactivate one), which defeats the role hierarchy. Pure, so it is unit-tested.
export const PRIVILEGED_ROLES: readonly string[] = ["SUPER_ADMIN", "ICT_ADMIN"];

/** SUPER_ADMIN manages every role; ICT_ADMIN manages every role except the privileged ones. */
export function canManageRole(actorRole: string, targetRole: string): boolean {
  if (actorRole === "SUPER_ADMIN") return true;
  if (actorRole === "ICT_ADMIN") return !PRIVILEGED_ROLES.includes(targetRole);
  return false;
}
