import { defineService } from "../../core/service";
export default defineService<
  {
    evidence: {
      learnerId: string;
      status: string;
      confidential?: boolean;
      redactedVersionAvailable?: boolean;
    };
    action: "download" | "preview";
    purpose?: string;
  },
  { allowed: boolean; variant: "original" | "redacted" | "none"; reason: string }
>(
  {
    code: "POE-EVID-049",
    name: "Support evidence download according to permissions",
    roles: "any",
  },
  ({ evidence: e, action, purpose }, ctx) => {
    const a = ctx.actor;
    const owner = a.id === e.learnerId;
    const staff = a.roles.some((r) =>
      [
        "internal_assessor",
        "rpl_assessor",
        "internal_verifier",
        "external_verifier",
        "qa_officer",
      ].includes(r),
    );
    const trainer = a.roles.includes("trainer");
    if (["draft", "staged"].includes(e.status) && !owner)
      return {
        allowed: false,
        variant: "none",
        reason: "draft evidence is visible only to its owner",
      };
    if (e.status === "withdrawn" && !owner && !staff)
      return { allowed: false, variant: "none", reason: "withdrawn evidence" };
    if (!owner && !staff && !trainer)
      return { allowed: false, variant: "none", reason: "role not permitted" };
    if (e.confidential && !owner) {
      if (!staff)
        return {
          allowed: false,
          variant: "none",
          reason: "confidential employer evidence: staff only",
        };
      if (action === "download" && !(purpose ?? "").trim())
        return {
          allowed: false,
          variant: "none",
          reason: "a stated purpose is required to download confidential evidence",
        };
      return {
        allowed: true,
        variant:
          e.redactedVersionAvailable && !a.roles.includes("internal_verifier")
            ? "redacted"
            : "original",
        reason: "confidential access logged",
      };
    }
    return { allowed: true, variant: "original", reason: owner ? "owner" : "authorised staff" };
  },
);
