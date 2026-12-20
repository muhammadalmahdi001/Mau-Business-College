import { defineService, ensure, forbidden } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
/** Builds a controlled export pack descriptor and the export-log entry (date + recipient, POE-CDACC-027). Only approved/verified portfolios may be exported. */
export default defineService<
  {
    portfolio: { id: string; state: string };
    manifestSha256: string;
    recipient: { name: string; organisation: string; purpose: string };
    redactions: string[];
    method: "manual_handover" | "secure_link";
  },
  {
    pack: { portfolioId: string; manifestSha256: string; exportedAt: string; exportedBy: string };
    logEntry: {
      at: string;
      by: string;
      recipient: string;
      organisation: string;
      purpose: string;
      method: string;
      packSha256: string;
    };
    notes: string[];
  }
>(
  {
    code: "POE-CDACC-026",
    name: "Support controlled export of candidate evidence packs",
    roles: ["registrar", "programme_coordinator", "centre_manager", "institution_admin"],
    covers: ["POE-CDACC-027", "POE-CDACC-028"],
  },
  ({ portfolio, manifestSha256, recipient, redactions, method }, ctx) => {
    if (!["verified", "archived"].includes(portfolio.state))
      throw forbidden("only verified or archived portfolios can be exported");
    ensure(
      recipient.name.trim() && recipient.organisation.trim() && recipient.purpose.trim(),
      "recipient name, organisation and purpose are required",
    );
    const at = ctx.now().toISOString();
    const pack = {
      portfolioId: portfolio.id,
      manifestSha256,
      exportedAt: at,
      exportedBy: ctx.actor.id,
    };
    return {
      pack,
      logEntry: {
        at,
        by: ctx.actor.id,
        recipient: recipient.name,
        organisation: recipient.organisation,
        purpose: recipient.purpose,
        method,
        packSha256: sha256Hex(canonicalJson({ pack, redactions })),
      },
      notes: [
        "Export recorded as a MANUAL handover; it is not a portal submission.",
        "No submission reference exists until the recipient confirms (POE-CDACC-029).",
      ],
    };
  },
);
