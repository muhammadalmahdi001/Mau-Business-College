// B6 DPR-031 scheduled retention reviews, DPR-030 deletion evidence, DPR-032 backup-expiry coordination. Pure (no database).
import { createHash } from "node:crypto";
import { DAY } from "./b6-util.js";

export const CYCLE_MONTHS = 12;
export const OUTCOMES = [
  { id: "keep", label: "Keep as is" },
  { id: "dispose", label: "Dispose of what is due" },
  { id: "shorten", label: "Shorten the period" },
  { id: "extend", label: "Extend the period (needs a reason)" },
] as const;
export const METHODS = [
  { id: "row_delete", label: "Rows deleted from the database" },
  { id: "anonymise", label: "Fields anonymised" },
  { id: "file_wipe", label: "Files securely deleted" },
  { id: "mixed", label: "Rows and files" },
] as const;
export const BACKUP_DAYS = 35;
export const nextDue = (from: Date) =>
  new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + CYCLE_MONTHS, from.getUTCDate(), 12),
  );
export const reviewState = (status: string, dueAt: Date, now: Date) =>
  status === "completed"
    ? "completed"
    : dueAt.getTime() < now.getTime()
      ? "overdue"
      : dueAt.getTime() - now.getTime() <= 30 * DAY
        ? "due_soon"
        : "scheduled";
export function outcomeProblem(outcome: string, note: string, hold: boolean): string | null {
  if (!OUTCOMES.some((o) => o.id === outcome)) return "Choose an outcome.";
  if (note.trim().length < 20)
    return "Record what you checked and decided (20 characters or more).";
  if (outcome === "dispose" && hold)
    return "This class is under a legal hold or retention exception. It cannot be disposed of.";
  if (outcome === "extend" && note.trim().length < 40)
    return "To extend retention, give the legal reason in at least 40 characters.";
  return null;
}
/** SHA-256 over the facts of a deletion, so the certificate can be checked later. */
export const digestOf = (e: {
  recordClass: string;
  itemCount: number;
  method: string;
  executedAt: Date;
  sourceRef: string | null;
}) =>
  createHash("sha256")
    .update(
      `${e.recordClass}|${e.itemCount}|${e.method}|${e.executedAt.toISOString()}|${e.sourceRef ?? ""}`,
    )
    .digest("hex");
export const backupExpiry = (executedAt: Date, days = BACKUP_DAYS) =>
  new Date(executedAt.getTime() + days * DAY);
export type Ev = {
  code: string;
  recordClass: string;
  executedAt: Date;
  backupExpiresAt: Date | null;
  verifiedAt: Date | null;
  itemCount: number;
};
/** DPR-032: deleted data may still sit in backups until they roll over. Say when the deletion is truly complete. */
export function backupStatus(e: Ev, now: Date) {
  if (!e.backupExpiresAt)
    return {
      state: "unknown",
      label: "Backup expiry not recorded",
      daysLeft: null as number | null,
    };
  const d = Math.ceil((e.backupExpiresAt.getTime() - now.getTime()) / DAY);
  if (d > 0)
    return {
      state: "in_backups",
      label: `Still in backups for ${d} more day${d === 1 ? "" : "s"}`,
      daysLeft: d,
    };
  return e.verifiedAt
    ? { state: "complete", label: "Gone from backups, verified", daysLeft: 0 }
    : { state: "verify", label: "Backups rolled over. Verify to complete", daysLeft: 0 };
}
export const verifyProblem = (e: Ev, verifierId: string, executorId: string | null, now: Date) =>
  e.verifiedAt
    ? "This deletion is already verified."
    : !e.backupExpiresAt
      ? "Record the backup expiry first."
      : e.backupExpiresAt.getTime() > now.getTime()
        ? "The backups have not rolled over yet."
        : executorId && executorId === verifierId
          ? "Someone other than the person who deleted must verify."
          : null;
