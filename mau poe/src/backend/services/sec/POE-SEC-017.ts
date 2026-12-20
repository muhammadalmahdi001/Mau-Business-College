import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
/** Access-log entry that identifies WHAT was accessed without copying the evidence content or personal details into the log. */
export default defineService<
  {
    evidenceId: string;
    action: "view" | "download" | "preview" | "export";
    confidential: boolean;
    purpose?: string;
    ip?: string;
    variant?: string;
  },
  {
    entry: {
      at: string;
      actor: string;
      roles: string[];
      evidenceId: string;
      action: string;
      confidential: boolean;
      purpose?: string;
      ipHash?: string;
      variant?: string;
    };
  }
>(
  {
    code: "POE-SEC-017",
    name: "Record access to sensitive evidence",
    roles: "any",
    covers: ["POE-SEC-018", "POE-SEC-033"],
  },
  (i, ctx) => ({
    entry: {
      at: ctx.now().toISOString(),
      actor: ctx.actor.id,
      roles: ctx.actor.roles,
      evidenceId: i.evidenceId,
      action: i.action,
      confidential: i.confidential,
      purpose: i.purpose?.trim() || undefined,
      ipHash: i.ip ? sha256Hex(i.ip + ":poe").slice(0, 16) : undefined,
      variant: i.variant,
    },
  }),
);
