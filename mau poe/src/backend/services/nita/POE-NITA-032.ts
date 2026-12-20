import { defineService } from "../../core/service";
export interface VerificationRecord {
  reference: string;
  method: "issuer_portal_manual" | "issuer_letter" | "issuer_email" | "physical_inspection";
  verifiedBy: string;
  verifiedOn: string;
  issuerRefNo?: string;
  outcome: "confirmed" | "not_confirmed" | "no_reply";
}
/** Records HOW a certificate was verified and judges how much that proof is worth. Only an authorised verification channel the college has documented counts; "no reply" is never treated as confirmation; old confirmations go stale. */
export default defineService<
  {
    records: VerificationRecord[];
    authorisedMethods: Array<VerificationRecord["method"]>;
    reference: string;
    asOf: string;
    staleAfterDays?: number;
  },
  {
    status: "verified" | "not_confirmed" | "unverified" | "stale";
    basis: VerificationRecord | null;
    reasons: string[];
  }
>(
  {
    code: "POE-NITA-032",
    name: "Support certificate verification records where an authorised verification process exists",
    roles: ["registrar", "qa_officer", "centre_manager"],
  },
  ({ records, authorisedMethods, reference, asOf, staleAfterDays = 365 }) => {
    const mine = records
      .filter((r) => r.reference === reference)
      .sort((a, b) => b.verifiedOn.localeCompare(a.verifiedOn));
    const reasons: string[] = [];
    if (!mine.length)
      return { status: "unverified", basis: null, reasons: ["no verification recorded"] };
    const neg = mine.find((r) => r.outcome === "not_confirmed");
    if (neg)
      return {
        status: "not_confirmed",
        basis: neg,
        reasons: [`issuer did not confirm (${neg.verifiedOn})`],
      };
    const ok = mine.find(
      (r) => r.outcome === "confirmed" && authorisedMethods.includes(r.method) && !!r.verifiedBy,
    );
    if (!ok) {
      if (mine.some((r) => r.outcome === "no_reply")) reasons.push("issuer has not replied");
      if (mine.some((r) => r.outcome === "confirmed" && !authorisedMethods.includes(r.method)))
        reasons.push(
          "confirmation came through a method that is not an authorised verification channel",
        );
      return {
        status: "unverified",
        basis: null,
        reasons: reasons.length ? reasons : ["no usable confirmation"],
      };
    }
    const age = (Date.parse(asOf) - Date.parse(ok.verifiedOn)) / 86400000;
    if (age > staleAfterDays)
      return { status: "stale", basis: ok, reasons: [`confirmed ${Math.floor(age)} days ago`] };
    return { status: "verified", basis: ok, reasons };
  },
);
