import type { Evidence, Portfolio, Role } from "../core/types";

/** Shapes of the documents the stateful services keep in the store (see collections.ts). The host LMS remains the system of record for people and courses. */
export interface PortfolioDoc extends Portfolio {
  trainerId?: string;
  lastActivityAt?: string;
  submittedAt?: string;
  dueAt?: string;
  stateHistory: Array<{ at: string; from: string; to: string; by: string; reason?: string }>;
}
export interface EvidenceDoc extends Evidence {
  fileKey?: string;
  scanVerdict?: "clean" | "suspicious" | "infected" | "error";
  quarantinedReason?: string;
}
export interface StaffDoc {
  id: string;
  name: string;
  roles: Role[];
  active: boolean;
  capacity: number;
  units?: string[];
  programmes?: string[];
  email?: string;
  phone?: string;
  supervisorId?: string;
  conflictsWith?: string[];
  onLeave?: Array<{ from: string; to: string }>;
}
export interface PersonDoc {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  kind: "student" | "staff";
  registrationNo?: string;
  programmeId?: string;
}
export interface ReviewDoc {
  id: string;
  portfolioId: string;
  assessorId: string;
  assignedAt: string;
  dueAt: string;
  status: "open" | "complete" | "reassigned";
  escalationLevel: number;
  lastEscalatedAt?: string;
  completedAt?: string;
}
export interface DecisionDoc {
  id: string;
  portfolioId: string;
  criterionId?: string;
  unitId?: string;
  outcome: string;
  decidedBy: string;
  decidedAt: string;
  rationale?: string;
  revision: number;
  supersedes?: string;
  status: "recommended" | "final" | "corrected";
  hash: string;
  prevHash: string;
}
export interface OutboxDoc {
  id: string;
  to: string;
  channel: "email" | "sms" | "inapp";
  template: string;
  vars: Record<string, string>;
  dedupeKey: string;
  createdAt: string;
  sendAfter: string;
  status: "pending" | "sent" | "failed" | "suppressed";
  attempts: number;
  lastError?: string;
  sentAt?: string;
  priority: "normal" | "urgent";
}
export interface CorrectiveActionDoc {
  id: string;
  title: string;
  ownerId: string;
  raisedAt: string;
  dueAt: string;
  status: "open" | "done";
  severity: "minor" | "major" | "critical";
  lastNotifiedLevel?: number;
  lastNotifiedAt?: string;
  /** Set when a verifier raised it from a finding (POE-VER-012). */ findingId?: string;
  portfolioId?: string;
  raisedBy?: string;
  doneAt?: string;
  doneNote?: string;
  closedAt?: string;
  closedBy?: string;
  closeNote?: string;
}

export const DAY_MS = 86_400_000;

/** Queues a notification, ignoring duplicates (same dedupeKey) so retried jobs never double-notify. */
export function queueNotification(
  store: import("./types").Store,
  n: Omit<OutboxDoc, "id" | "status" | "attempts" | "createdAt" | "sendAfter" | "priority"> & {
    sendAfter?: string;
    priority?: "normal" | "urgent";
  },
  nowIso: string,
): { queued: boolean; id: string } {
  const id = `N-${n.dedupeKey}`.replace(/[^A-Za-z0-9:_.@-]/g, "_").slice(0, 120);
  if (store.version("notify.outbox", id)) return { queued: false, id };
  store.put("notify.outbox", id, {
    ...n,
    id,
    status: "pending",
    attempts: 0,
    createdAt: nowIso,
    sendAfter: n.sendAfter ?? nowIso,
    priority: n.priority ?? "normal",
  } satisfies OutboxDoc);
  return { queued: true, id };
}
