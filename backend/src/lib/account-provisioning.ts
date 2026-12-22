// A4 (IAM043, ACL001) — who may create or suspend which roles. Before this, an ICT admin could create a
// SUPER_ADMIN account (or deactivate one), which defeats the role hierarchy. Pure, so it is unit-tested.
export const PRIVILEGED_ROLES: readonly string[] = ["SUPER_ADMIN", "ICT_ADMIN"];

/** HR can provision operational staff; ICT Admin cannot manage privileged identities. */
export function canManageRole(actorRole: string, targetRole: string): boolean {
  if (actorRole === "SUPER_ADMIN") return true;
  if (actorRole === "ICT_ADMIN") return !PRIVILEGED_ROLES.includes(targetRole);
  if (actorRole === "HR_OFFICER") {
    return !["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "BOARD_MEMBER"].includes(
      targetRole,
    );
  }
  return false;
}
