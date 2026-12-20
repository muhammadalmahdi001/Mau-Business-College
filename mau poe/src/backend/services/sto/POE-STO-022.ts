import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    operation: "archive" | "restore";
    portfolioIds: string[];
    reason: string;
    approvedBy?: string;
    legalHoldIds?: string[];
    integrityVerified?: boolean;
  },
  {
    entry: {
      at: string;
      by: string;
      operation: string;
      count: number;
      reason: string;
      approvedBy: string;
      integrityVerified: boolean;
    };
  }
>(
  {
    code: "POE-STO-022",
    name: "Record archive and restore operations",
    roles: ["system_admin", "registrar", "institution_admin"],
  },
  (i, ctx) => {
    ensure(i.portfolioIds.length > 0, "no portfolios selected");
    ensure(i.reason.trim().length >= 15, "documented reason required");
    ensure(
      !!i.approvedBy && i.approvedBy !== ctx.actor.id,
      "approval by a different officer is required",
    );
    if (i.operation === "restore" && !i.integrityVerified)
      throw forbidden(
        "restored data must pass integrity verification (hash check) before being recorded as restored",
      );
    if (i.operation === "archive" && i.legalHoldIds?.length)
      throw forbidden("portfolios under legal hold must not be moved by an archive operation");
    return {
      entry: {
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        operation: i.operation,
        count: i.portfolioIds.length,
        reason: i.reason,
        approvedBy: i.approvedBy!,
        integrityVerified: !!i.integrityVerified,
      },
    };
  },
);
