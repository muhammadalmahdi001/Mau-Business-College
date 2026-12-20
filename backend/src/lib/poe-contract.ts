// MAU Portfolio of Evidence (POE) integration — pure helpers shared with the Live Class contract.
// POE is a separate service with its own API and database; the portal only provides identity:
//   POST /auth {externalId,password} (header X-Portal-Key) and an OpenID Connect provider.
export { authorizeProblem, pkceChallenge, redirectWith, safeEqual } from "./live-class-contract.js";

/** What POE needs to know about a portal person's role. POE maps these onto its own role names. */
export type PoeRole = "student" | "trainer" | "admin" | "auditor" | "registrar" | "coordinator" | "assessor";

/** Portal role -> POE role family. Anything not listed has no POE access. */
export function poeRole(portalRole: string): PoeRole | null {
  switch (portalRole) {
    case "STUDENT":
      return "student";
    case "TRAINER":
      return "trainer";
    case "SUPER_ADMIN":
    case "ICT_ADMIN":
    case "PRINCIPAL":
    case "DEPUTY_PRINCIPAL":
      return "admin";
    case "QA_OFFICER":
      return "auditor";
    case "REGISTRAR":
      return "registrar";
    case "PROGRAMME_COORDINATOR":
    case "DEPARTMENT_HEAD":
      return "coordinator";
    case "EXTERNAL_EXAMINER":
      return "assessor";
    default:
      return null;
  }
}
