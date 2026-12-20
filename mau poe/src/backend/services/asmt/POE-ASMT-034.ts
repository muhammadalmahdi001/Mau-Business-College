import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    material: {
      id: string;
      confidential: boolean;
      releaseAt?: string;
      allowedRoles: string[];
      learnerRelease?: boolean;
    };
    action: "view" | "download";
  },
  { allowed: true; audit: { materialId: string; by: string; at: string; action: string } }
>(
  { code: "POE-ASMT-034", name: "Preserve confidential assessment materials", roles: "any" },
  ({ material: m, action }, ctx) => {
    const now = ctx.now().toISOString();
    const isLearner =
      ctx.actor.roles.includes("student") &&
      !ctx.actor.roles.some((r) => m.allowedRoles.includes(r));
    if (isLearner) {
      if (m.confidential && (!m.learnerRelease || !m.releaseAt || m.releaseAt > now))
        throw forbidden("material is not released to learners");
    } else if (!ctx.actor.roles.some((r) => m.allowedRoles.includes(r)))
      throw forbidden("role may not access this material");
    if (m.confidential && action === "download" && isLearner)
      throw forbidden("confidential materials cannot be downloaded by learners");
    return {
      allowed: true as const,
      audit: { materialId: m.id, by: ctx.actor.id, at: now, action },
    };
  },
);
