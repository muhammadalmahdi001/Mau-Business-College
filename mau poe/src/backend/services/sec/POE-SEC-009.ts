import { defineService, forbidden } from "../../core/service";
/** Central object-level access decision. Default deny; roles never grant blanket portfolio access (least privilege, POE-SEC-008/011). */
export interface Grant {
  actorId: string;
  portfolioId: string;
  role: string;
  scope: "assigned" | "sample" | "external_scoped";
  expiresAt?: string;
}
export default defineService<
  {
    portfolio: { id: string; learnerId: string; programmeId: string };
    action: "view" | "download" | "edit" | "review" | "verify" | "export";
    grants: Grant[];
    programmeCoordinatorOf?: string[];
  },
  { allowed: true; basis: string }
>(
  {
    code: "POE-SEC-009",
    name: "Prevent cross-learner evidence disclosure",
    roles: "any",
    covers: ["POE-SEC-008", "POE-SEC-011", "POE-SEC-003", "POE-SEC-010", "POE-SEC-007"],
  },
  ({ portfolio: p, action, grants, programmeCoordinatorOf = [] }, ctx) => {
    const a = ctx.actor;
    const now = ctx.now().toISOString();
    if (a.id === p.learnerId && a.roles.includes("student")) {
      if (["view", "download", "edit"].includes(action)) return { allowed: true, basis: "owner" };
      throw forbidden(`learner cannot ${action}`);
    }
    const g = grants.find(
      (x) => x.actorId === a.id && x.portfolioId === p.id && (!x.expiresAt || x.expiresAt > now),
    );
    const need: Record<string, string[]> = {
      view: [
        "trainer",
        "internal_assessor",
        "rpl_assessor",
        "internal_verifier",
        "external_assessor",
        "external_verifier",
        "qa_officer",
        "auditor",
      ],
      download: ["internal_assessor", "internal_verifier", "external_verifier", "qa_officer"],
      edit: [],
      review: ["internal_assessor", "rpl_assessor"],
      verify: ["internal_verifier", "external_verifier"],
      export: ["registrar"],
    };
    if (g && need[action]?.includes(g.role) && a.roles.includes(g.role as never))
      return { allowed: true, basis: `grant:${g.scope}` };
    if (
      a.roles.includes("programme_coordinator") &&
      programmeCoordinatorOf.includes(p.programmeId) &&
      ["view"].includes(action)
    )
      return { allowed: true, basis: "programme_coordinator" };
    if (a.roles.includes("registrar") && ["view", "export"].includes(action))
      return { allowed: true, basis: "registrar" };
    throw forbidden("access denied");
  },
);
