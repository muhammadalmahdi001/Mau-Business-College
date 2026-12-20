/** Ports the host LMS must implement. NONE are verified against the real repository in Batch 1 (repo not supplied). */
export interface AuditSink {
  append(event: {
    at: string;
    actor: string;
    action: string;
    entity: string;
    entityId: string;
    data?: unknown;
  }): Promise<void>;
}
export interface FileStore {
  put(
    key: string,
    bytes: Uint8Array,
    meta: Record<string, string>,
  ): Promise<{ key: string; sha256: string }>;
  getSigned(key: string, ttlSec: number): Promise<string>;
  head(key: string): Promise<{ sizeBytes: number; sha256: string } | null>;
}
export interface GradebookPort {
  getOfficial(
    studentId: string,
    unitId: string,
  ): Promise<{ outcome: string; recordedAt: string } | null>;
  submitPending(rec: {
    studentId: string;
    unitId: string;
    outcome: string;
    sourceId: string;
  }): Promise<{ ref: string }>;
}
export interface VblPort {
  fetchCompletions(
    sinceIso: string,
  ): Promise<Array<{ activityId: string; learnerId: string; completedAt: string; kind: string }>>;
}
export interface Notifier {
  send(n: {
    to: string;
    template: string;
    vars: Record<string, string>;
    dedupeKey: string;
  }): Promise<void>;
}
export interface IdentityPort {
  resolveActor(req: unknown): Promise<{ id: string; roles: string[] } | null>;
}
