import { defineService } from "../../core/service";

export interface ReconcileInput {
  unitId: string;
  poeOutcome: string | null;
  gradebookOutcome: string | null;
  policy: "gradebook_authoritative" | "poe_authoritative";
  mapping: Record<string, string>;
  gradebookRecordedAt?: string;
  poeDecidedAt?: string;
}
export interface ReconcileOutput {
  status: "in_agreement" | "differs" | "missing_in_gradebook" | "missing_in_poe" | "both_missing";
  authoritativeOutcome: string | null;
  action: "none" | "update_poe_view" | "submit_pending_to_gradebook" | "review";
  note: string;
}

/** Reconciles a PoE decision with the official gradebook record; when policy says the gradebook is authoritative, PoE never overrides it. */
export default defineService<ReconcileInput, ReconcileOutput>(
  {
    code: "POE-DEC-015",
    name: "Preserve the official gradebook as the authoritative grade record when configured by institutional policy",
    roles: ["registrar", "qa_officer", "institution_admin", "system_admin"],
  },
  ({ poeOutcome, gradebookOutcome, policy, mapping }) => {
    if (poeOutcome === null && gradebookOutcome === null)
      return {
        status: "both_missing",
        authoritativeOutcome: null,
        action: "none",
        note: "no result recorded anywhere",
      };
    if (gradebookOutcome === null)
      return {
        status: "missing_in_gradebook",
        authoritativeOutcome: policy === "poe_authoritative" ? poeOutcome : null,
        action: "submit_pending_to_gradebook",
        note:
          policy === "gradebook_authoritative"
            ? "send as a pending entry; the gradebook stays the official record until it is confirmed there"
            : "send to the gradebook",
      };
    if (poeOutcome === null)
      return {
        status: "missing_in_poe",
        authoritativeOutcome: gradebookOutcome,
        action: "update_poe_view",
        note: "show the official gradebook result in the portfolio",
      };
    const mapped = mapping[poeOutcome] ?? poeOutcome;
    if (mapped === gradebookOutcome)
      return {
        status: "in_agreement",
        authoritativeOutcome: gradebookOutcome,
        action: "none",
        note: "records agree",
      };
    return policy === "gradebook_authoritative"
      ? {
          status: "differs",
          authoritativeOutcome: gradebookOutcome,
          action: "update_poe_view",
          note: `portfolio says '${poeOutcome}' but the official record says '${gradebookOutcome}'; the official record stands and the difference needs review`,
        }
      : {
          status: "differs",
          authoritativeOutcome: poeOutcome,
          action: "review",
          note: "PoE is authoritative; the gradebook should be corrected after review",
        };
  },
);
