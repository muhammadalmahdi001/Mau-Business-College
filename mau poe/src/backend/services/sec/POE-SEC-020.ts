import { defineService } from "../../core/service";

export interface AuditMutationInput {
  operation: "insert" | "update" | "delete" | "truncate";
  actorRole: string;
  entryAgeDays?: number;
  retentionDays: number;
  legalHold: boolean;
}
export interface AuditMutationOutput {
  allowed: boolean;
  reason: string;
}

/** Audit logs are append-only: ordinary users and administrators can only add entries; the sole deletion path is the retention job after the period ends and with no legal hold. */
export default defineService<AuditMutationInput, AuditMutationOutput>(
  {
    code: "POE-SEC-020",
    name: "Protect audit logs against ordinary-user modification",
    roles: "any",
  },
  ({ operation, actorRole, entryAgeDays, retentionDays, legalHold }) => {
    if (operation === "insert") return { allowed: true, reason: "appending is always allowed" };
    if (operation === "update")
      return { allowed: false, reason: "audit entries are never rewritten" };
    if (operation === "truncate")
      return { allowed: false, reason: "the audit log cannot be truncated" };
    if (actorRole !== "retention_job")
      return { allowed: false, reason: "only the retention job may delete audit entries" };
    if (legalHold) return { allowed: false, reason: "the entry is under legal hold" };
    if (entryAgeDays === undefined || entryAgeDays < retentionDays)
      return {
        allowed: false,
        reason: `the entry is inside its ${retentionDays}-day retention period`,
      };
    return { allowed: true, reason: "retention period has ended and no hold applies" };
  },
);
