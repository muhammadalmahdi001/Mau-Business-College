import { defineService } from "../../core/service";
type Reason = "lost" | "stolen" | "damaged" | "name_change" | "error_on_certificate";
const NEEDS: Record<Reason, string[]> = {
  lost: ["sworn_statement", "identity_document", "fee_receipt"],
  stolen: ["police_abstract", "identity_document", "fee_receipt"],
  damaged: ["damaged_original", "identity_document", "fee_receipt"],
  name_change: ["legal_name_change_document", "identity_document", "original_certificate"],
  error_on_certificate: [
    "original_certificate",
    "identity_document",
    "evidence_of_correct_details",
  ],
};
const FLOW: Record<string, string[]> = {
  draft: ["submitted_for_review"],
  submitted_for_review: ["returned", "ready_to_send"],
  returned: ["submitted_for_review"],
  ready_to_send: ["sent_to_issuer"],
  sent_to_issuer: ["issuer_acknowledged"],
  issuer_acknowledged: [],
};
/** Prepares a replacement-certificate REQUEST (never the certificate): which documents are needed for the reason given (a configurable default list), what is missing, and whether the file may move to the next step. The issuer's own acknowledgement reference is recorded only when it is supplied. */
export default defineService<
  {
    reason: Reason;
    attached: string[];
    status: string;
    to?: string;
    issuerAckRef?: string;
    originalCertificateRef: string;
    requiredOverride?: Record<string, string[]>;
  },
  { missing: string[]; complete: boolean; mayMoveTo: string[]; moved?: string; problems: string[] }
>(
  {
    code: "POE-NITA-033",
    name: "Support replacement-certificate request references where applicable",
    roles: ["registrar", "centre_manager"],
  },
  ({ reason, attached, status, to, issuerAckRef, originalCertificateRef, requiredOverride }) => {
    const need = (requiredOverride ?? NEEDS)[reason] ?? [];
    const missing = need.filter((d) => !attached.includes(d));
    const problems: string[] = [];
    if (!originalCertificateRef.trim()) problems.push("original certificate reference is required");
    const next = (FLOW[status] ?? []).filter(
      (n) => !(n === "submitted_for_review" && (missing.length || problems.length)),
    );
    let moved: string | undefined;
    if (to) {
      if (!(FLOW[status] ?? []).includes(to)) problems.push(`cannot move from ${status} to ${to}`);
      else if (!next.includes(to)) problems.push("documents are still missing");
      else if (to === "issuer_acknowledged" && !issuerAckRef?.trim())
        problems.push(
          "an acknowledgement is only recorded when the issuer has supplied its reference",
        );
      else moved = to;
    }
    return { missing, complete: !missing.length, mayMoveTo: next, moved, problems };
  },
);
