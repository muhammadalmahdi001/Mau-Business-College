import type { Actor, PoeService } from "../core/types";

/**
 * Ports and records of the standalone runtime. The runtime exists so the PoE subsystem can run on its own (store, events,
 * queue, schedules, blobs, automation) and be pointed at the main school portal's infrastructure later by swapping ports.
 */

export interface Versioned<T = any> {
  id: string;
  version: number;
  doc: T;
}

/** Synchronous document store. `put` with `ifVersion` is optimistic concurrency; `transaction` is all-or-nothing. */
export interface Store {
  get<T = any>(col: string, id: string): T | null;
  version(col: string, id: string): number;
  put<T = any>(col: string, id: string, doc: T, opts?: { ifVersion?: number }): number;
  delete(col: string, id: string, opts?: { ifVersion?: number }): boolean;
  list<T = any>(col: string, pred?: (doc: T, id: string) => boolean): Array<Versioned<T>>;
  count(col: string): number;
  collections(): string[];
  transaction<R>(fn: (tx: Store) => R): R;
  /** Monotonic counter per name (gap-free for the life of the store); used for sequential numbering. */
  nextSeq(name: string): number;
  /** Current value of every counter, so a backup can carry them (a restored store must never reissue an id). */
  counters(): Record<string, number>;
  /** Moves a counter forward to at least `value`; never backwards. Used by restore. */
  raiseSeq(name: string, value: number): void;
  export(): Record<string, Record<string, { version: number; doc: any }>>;
}

export interface DomainEvent<T = any> {
  seq: number;
  id: string;
  at: string;
  type: string;
  actor: string;
  entity?: { kind: string; id: string };
  data: T;
}
export interface EventBus {
  publish<T = any>(
    type: string,
    data: T,
    meta?: { actor?: string; entity?: { kind: string; id: string } },
  ): DomainEvent<T>;
  /** Handlers are at-least-once; `name` identifies the durable cursor. */
  subscribe(
    name: string,
    pattern: string,
    handler: (e: DomainEvent) => void | Promise<void>,
  ): () => void;
  /** Delivers every pending event to every subscriber; returns delivered count. */
  drain(): Promise<number>;
  since(seq: number, limit?: number): DomainEvent[];
  lastSeq(): number;
  /** Removes delivered history up to `beforeSeq` without touching events a subscriber still has to consume. */
  prune?(beforeSeq: number): number;
}

export type JobStatus = "queued" | "running" | "done" | "failed" | "dead";
export interface Job<I = any, R = any> {
  id: string;
  type: string;
  input: I;
  actor: Actor;
  key?: string;
  priority: number;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  leaseUntil?: string;
  workerId?: string;
  createdAt: string;
  updatedAt: string;
  lastError?: { message: string; at: string; transient: boolean };
  result?: R;
  history: Array<{ at: string; event: string; note?: string }>;
}
export interface JobQueue {
  enqueue<I = any>(j: {
    type: string;
    input: I;
    actor?: Actor;
    key?: string;
    priority?: number;
    runAt?: string;
    maxAttempts?: number;
  }): Job<I>;
  claim(workerId: string, types?: string[], leaseMs?: number): Job | null;
  complete(id: string, result?: unknown): Job;
  fail(id: string, err: { message: string; transient: boolean }): Job;
  heartbeat(id: string, extraMs?: number): Job;
  reapExpired(): number;
  get(id: string): Job | null;
  stats(): {
    queued: number;
    running: number;
    done: number;
    failed: number;
    dead: number;
    oldestQueuedAgeSec: number | null;
  };
  redrive(id: string): Job;
}

export interface BlobMeta {
  key: string;
  sha256: string;
  sizeBytes: number;
  createdAt: string;
  keyId: string;
  refs: number;
  /** true once a copy in remote storage (Backblaze B2) was confirmed */ remote?: boolean;
}
export interface BlobStore {
  put(
    source: Uint8Array | AsyncIterable<Uint8Array>,
    opts?: { expectSha256?: string; localOnly?: boolean },
  ): Promise<BlobMeta>;
  head(key: string): BlobMeta | null;
  read(key: string): AsyncIterable<Uint8Array>;
  readAll(key: string, maxBytes?: number): Promise<Uint8Array>;
  verify(key: string): Promise<{ ok: boolean; reason?: string }>;
  release(key: string): { removed: boolean; refs: number };
  rewrapKeys(newKeyId: string): Promise<{ rewrapped: number }>;
  list(): BlobMeta[];
  /** Present on the real store: remote tier upkeep and status. */
  drainRemoteDeletes?(max?: number): Promise<{ deleted: number; failed: number; pending: number }>;
  trimCache?(maxBytes?: number): { evicted: number; freedBytes: number; cacheBytes: number };
  storageInfo?(): Record<string, unknown>;
  migrateToRemote?(
    limit?: number,
  ): Promise<{ uploaded: number; failed: number; remaining: number }>;
}

export interface Notifier {
  /** Delivers one rendered message. Returns a provider reference. Throws on failure (the dispatcher retries / dead-letters). */
  send(m: {
    channel: "email" | "sms";
    to: string;
    subject: string;
    body: string;
    dedupeKey: string;
  }): Promise<{ ref: string }>;
}

export interface RuntimeConfig {
  nodeEnv: "development" | "production" | "test";
  timezone: string;
  tzOffsetMinutes: number;
  dataDir: string | null;
  publicBaseUrl?: string;
  features: Record<string, boolean>;
}

export interface Runtime {
  store: Store;
  bus: EventBus;
  queue: JobQueue;
  blobs: BlobStore;
  clock: () => Date;
  config: RuntimeConfig;
  /** Invokes a registered service with an explicit actor; used by automation and workers. */
  call<O = any>(code: string, input: unknown, actor: Actor): Promise<O>;
  services: Record<string, PoeService>;
  /** Purpose-bound key derivation; services never see the master secret. */
  keys: { derive(purpose: string): Uint8Array };
  notifier: Notifier;
  /** Institution settings in force (set by createApp). Services read them through `resolve`; null means "nothing approved", and every caller keeps its built-in behaviour then. */
  settings?: {
    resolve<T = any>(
      kind: string,
      scope?: string,
    ): {
      versionId: string;
      version: number;
      scope: string;
      contentHash: string;
      content: T;
    } | null;
  };
  /** Writes an entry to the append-only hash-chained audit log (POE-AUD-011). */
  audit(entry: {
    actor: string;
    action: string;
    entity: string;
    entityId: string;
    data?: unknown;
  }): { seq: number; hash: string };
}

export const SYSTEM_ACTOR_ID = "system:automation";
