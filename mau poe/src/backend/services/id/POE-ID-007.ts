import { defineService } from "../../core/service";
export default defineService<
  {
    centreCode: string;
    bodyId: string;
    onDate: string;
    registry: Array<{
      code: string;
      status: "active" | "suspended" | "closed";
      validFrom: string;
      validTo?: string;
      bodyIds: string[];
    }>;
  },
  { valid: boolean; reason: string }
>(
  {
    code: "POE-ID-007",
    name: "Support applicable assessment-centre identification",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
  },
  ({ centreCode, bodyId, onDate, registry }) => {
    const c = registry.find((x) => x.code === centreCode.trim().toUpperCase());
    if (!c)
      return {
        valid: false,
        reason:
          "centre code not in the supplied registry (entries must come from an official source)",
      };
    if (c.status !== "active") return { valid: false, reason: `centre is ${c.status}` };
    if (!c.bodyIds.includes(bodyId))
      return { valid: false, reason: `centre is not registered for ${bodyId}` };
    if (onDate < c.validFrom || (c.validTo && onDate > c.validTo))
      return { valid: false, reason: "centre registration not valid on that date" };
    return { valid: true, reason: "ok" };
  },
);
