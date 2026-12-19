import { buildRoleMaps } from "./role-table.mjs";
// Explicit role-mapping contract (INT-014). Default-deny: a role that is not listed gets NO access to the other lab.
// No broad equivalence: VTL "admin" is only reachable from platform_admin, or by an explicit per-identity override
// recorded by a platform administrator (and audited). institution_admin does NOT become VTL admin automatically.
export const VBL_ROLES = [
  "platform_admin",
  "institution_admin",
  "trainer",
  "assessor",
  "qa",
  "student",
  "employer_supervisor",
];
// VBL role -> platform-neutral role name used in the integration contracts
export const NEUTRAL = {
  student: "student",
  trainer: "trainer",
  assessor: "assessor",
  institution_admin: "academic_administrator",
  platform_admin: "root_administrator",
  qa: null,
  employer_supervisor: null,
};
// VBL role -> VTL role (null = no VTL access)
export const VBL_TO_VTL = {
  student: "student",
  trainer: "trainer",
  assessor: "trainer",
  institution_admin: "trainer",
  platform_admin: "admin",
  qa: null,
  employer_supervisor: null,
};
export const VTL_ROLES = ["student", "trainer", "admin"];
// Who may manage the integration layer itself
export const INTEGRATION_ADMIN = new Set(["platform_admin", "institution_admin"]);
export const INTEGRATION_ROOT = new Set(["platform_admin"]);
export function vtlRoleFor(vblRole, override = null) {
  if (override) {
    if (!VTL_ROLES.includes(override)) return null;
    return override;
  }
  return Object.hasOwn(VBL_TO_VTL, vblRole) ? VBL_TO_VTL[vblRole] : null;
}
export const neutralRole = (vblRole) => (Object.hasOwn(NEUTRAL, vblRole) ? NEUTRAL[vblRole] : null);
// Portal role names (future main portal) -> VBL role; used by the stand-in assertion issuer and the readiness contract.
export const PORTAL_TO_VBL = buildRoleMaps().portalToVbl; // INT-192: derived from integration/authentication/role-table.mjs (same content as before)
