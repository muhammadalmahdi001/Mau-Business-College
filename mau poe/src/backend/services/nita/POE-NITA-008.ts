import { defineService } from "../../core/service";
export default defineService<
  {
    candidate: { trade: string; grade: string };
    registry: Array<{ trade: string; grades: string[]; active: boolean; sourceReference: string }>;
  },
  { valid: boolean; reason: string; registryVerified: boolean }
>(
  {
    code: "POE-NITA-008",
    name: "Support candidate trade and grade references where applicable",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
  },
  ({ candidate: c, registry }) => {
    const t = registry.find((r) => r.trade.toLowerCase() === c.trade.trim().toLowerCase());
    if (!t)
      return {
        valid: false,
        reason: "trade not in the supplied registry",
        registryVerified: false,
      };
    if (!t.active)
      return {
        valid: false,
        reason: "trade is inactive in the registry",
        registryVerified: !!t.sourceReference,
      };
    if (!t.grades.includes(c.grade.trim()))
      return {
        valid: false,
        reason: `grade not offered for ${t.trade}`,
        registryVerified: !!t.sourceReference,
      };
    return { valid: true, reason: "ok", registryVerified: !!t.sourceReference.trim() };
  },
);
