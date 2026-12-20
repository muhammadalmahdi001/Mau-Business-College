import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    official?: { outcome: string; recordedAt: string; recordedBy: string } | null;
    incoming: { outcome: string; status: "recommended" | "final" | "corrected" };
    policy: "gradebook_authoritative" | "poe_authoritative";
  },
  { action: "write" | "hold_pending" | "noop"; reason: string }
>(
  {
    code: "POE-DEC-016",
    name: "Prevent unapproved PoE outcomes from overwriting official grades",
    roles: "any",
    covers: ["POE-DEC-015"],
  },
  ({ official, incoming, policy }) => {
    if (incoming.status === "recommended") {
      return {
        action: "hold_pending",
        reason: "recommendations are never written as official results",
      };
    }
    if (official && official.outcome === incoming.outcome)
      return { action: "noop", reason: "identical to official record" };
    if (official && policy === "gradebook_authoritative")
      throw forbidden(
        "gradebook is authoritative; a different official grade exists. Raise a reconciliation case.",
      );
    return { action: "write", reason: "approved decision, no conflicting official grade" };
  },
);
