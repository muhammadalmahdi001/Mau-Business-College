import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    grant: {
      verifierId: string;
      bodyId: string;
      scopePortfolioIds: string[];
      scopeUnits?: string[];
      validFrom: string;
      validTo: string;
      readOnly: boolean;
      reference: string;
      revokedOn?: string;
      allowDownload: boolean;
    };
    request: {
      portfolioId: string;
      unitCode?: string;
      action: "view" | "download" | "annotate";
      onDate: string;
    };
  },
  { allowed: true; variant: "redacted_pack" | "view_only"; auditNote: string }
>(
  {
    code: "POE-VER-023",
    name: "Support external verifier access under controlled permissions",
    roles: ["external_verifier", "qa_officer", "programme_coordinator"],
    covers: ["POE-SEC-007"],
  },
  ({ grant: g, request: r }, ctx) => {
    if (ctx.actor.roles.includes("external_verifier") && ctx.actor.id !== g.verifierId)
      throw forbidden("access grant belongs to another verifier");
    if (g.revokedOn && g.revokedOn <= r.onDate) throw forbidden("access revoked");
    if (r.onDate < g.validFrom || r.onDate > g.validTo)
      throw forbidden("outside the access period");
    if (!g.scopePortfolioIds.includes(r.portfolioId))
      throw forbidden("portfolio not in the granted scope");
    if (r.unitCode && g.scopeUnits && !g.scopeUnits.includes(r.unitCode))
      throw forbidden("unit not in the granted scope");
    if (r.action === "annotate" && g.readOnly) throw forbidden("grant is read-only");
    if (r.action === "download" && !g.allowDownload)
      throw forbidden("download not permitted by the grant");
    return {
      allowed: true as const,
      variant: r.action === "download" ? ("redacted_pack" as const) : ("view_only" as const),
      auditNote: `external access ${g.reference}: ${r.action} ${r.portfolioId}`,
    };
  },
);
