// A15 (SEC023, SEC025) — the one writer for "an administrator did something" and "someone took personal data out" audit rows.
// Logging must not break the action it records, but a failed audit write is reported to the structured log, never swallowed.
import { prisma } from "./prisma.js";
import { logger } from "./logger.js";
import { scrubMetadata } from "./audit-scrub.js";
export { scrubMetadata };

export type AdminAction = {
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  ip?: string;
};

export async function recordAdminAction(a: AdminAction): Promise<void> {
  try {
    const meta = scrubMetadata({ ...a.metadata, ...(a.ip ? { ip: a.ip } : {}) });
    await prisma.auditLog.create({
      data: {
        userId: a.userId,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        ...(meta ? { metadata: meta as object } : {}),
      },
    });
  } catch (err) {
    logger.error("audit_write_failed", { err, action: a.action, entityType: a.entityType });
  }
}

/** SEC025 — a bulk export of personal data: who, which export, how many rows, with which filters. */
export function recordDataExport(
  userId: string,
  exportName: string,
  rowCount: number,
  filters?: Record<string, unknown>,
  ip?: string,
): Promise<void> {
  return recordAdminAction({
    userId,
    action: "PERSONAL_DATA_EXPORTED",
    entityType: "Export",
    entityId: exportName,
    metadata: { rows: rowCount, ...(filters ? { filters } : {}) },
    ip,
  });
}
