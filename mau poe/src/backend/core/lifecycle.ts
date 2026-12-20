import type { PortfolioState, Role } from "./types";
export interface Transition {
  from: PortfolioState;
  to: PortfolioState;
  roles: Role[];
  requiresReason?: boolean;
}
export const TRANSITIONS: Transition[] = [
  { from: "draft", to: "active", roles: ["student", "trainer", "programme_coordinator"] },
  { from: "active", to: "submitted", roles: ["student"] },
  {
    from: "submitted",
    to: "under_review",
    roles: ["internal_assessor", "rpl_assessor", "programme_coordinator"],
  },
  {
    from: "under_review",
    to: "returned",
    roles: ["internal_assessor", "rpl_assessor"],
    requiresReason: true,
  },
  { from: "under_review", to: "verified", roles: ["internal_verifier"] },
  { from: "returned", to: "active", roles: ["student"] },
  { from: "verified", to: "archived", roles: ["registrar", "institution_admin"] },
  {
    from: "draft",
    to: "withdrawn",
    roles: ["student", "registrar", "programme_coordinator"],
    requiresReason: true,
  },
  {
    from: "active",
    to: "withdrawn",
    roles: ["registrar", "programme_coordinator"],
    requiresReason: true,
  },
];
