import { defineService, forbidden } from "../../core/service";
export const APPROVED_INTEGRATIONS: string[] = []; // empty in Batch 1: no verified, authorised CDACC interface is documented
export default defineService<
  { claim: string; integrationId?: string; approvedIntegrations?: string[] },
  { allowed: true; wording: string }
>(
  {
    code: "POE-CDACC-030",
    name: "Never claim direct CDACC portal integration without a verified, authorised interface",
    roles: "any",
    covers: ["POE-INT-021", "POE-INT-022"],
  },
  ({ claim, integrationId, approvedIntegrations = APPROVED_INTEGRATIONS }) => {
    const direct =
      /\b(integrat|connect|sync|submitted to|sent to|automatically)\b/i.test(claim) &&
      /cdacc/i.test(claim);
    if (direct && !(integrationId && approvedIntegrations.includes(integrationId)))
      throw forbidden(
        'no verified CDACC integration exists; use wording such as "exported for manual submission"',
      );
    return { allowed: true, wording: direct ? claim : "exported for manual submission" };
  },
);
