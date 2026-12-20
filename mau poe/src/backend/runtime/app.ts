import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendLink, type ChainLink, GENESIS } from "../core/chain";
import { appendFileSync } from "node:fs";
import { deriveKey } from "../core/crypto";
import { PoeError } from "../core/service";
import type { Actor } from "../core/types";
import { createGateway } from "../http/gateway";
import { SERVICES_BY_CODE } from "../services";
import { Automation } from "./automation";
import { EncryptedBlobStore, type Keyring } from "./blobs";
import { C } from "./collections";
import { StoreEventBus } from "./events";
import { StoreJobQueue } from "./queue";
import { DEFAULT_SCHEDULES, Scheduler } from "./scheduler";
import { JournalStore, MemoryStore } from "./store";
import type { Runtime, RuntimeConfig, Store } from "./types";
import { Worker } from "./worker";

import { makeNotifier } from "./host-notifier";
import { SettingsService } from "../platform/settings/service";
import { AccommodationService } from "../platform/settings/accommodations";
import { QualityService } from "../platform/settings/quality";
import { ApiKeyService } from "../platform/apikeys";
import { WebhookService, JOB_TYPE as WEBHOOK_JOB } from "../platform/webhooks";
import {
  DEFAULT_RETENTION,
  runRetention,
  type RetentionPolicy,
  type RetentionReport,
} from "./retention";
import { Registry } from "./metrics";
export interface AppOptions {
  /** Directory for the journal, snapshot and encrypted blobs. Omit for a throw-away in-memory run (blobs go to a temp dir). */
  dataDir?: string;
  /** Master secret (>= 32 chars). Data-encryption and token-signing keys are derived from it per purpose. */
  secret: string;
  clock?: () => Date;
  tzOffsetMinutes?: number;
  fsync?: boolean;
  extraKeys?: Record<string, Uint8Array>;
  currentKeyId?: string;
  features?: Record<string, boolean>;
  /** Delivery adapter. Default writes one JSON line per message to <dataDir>/notifications.log (a record, not a delivery). */
  notifier?: import("./types").Notifier;
  /** Replaces fetch for outbound webhooks (tests). */
  fetchImpl?: typeof fetch;
  /** Only for local development: accept `x-poe-dev-actor: id:role,role` instead of a bearer token. Never enable in production. */
  allowDevActorHeader?: boolean;
  /** Second storage tier for evidence files (Backblaze B2). The local blobs folder then acts as a size-limited cache. */
  remoteStore?: import("./b2").RemoteObjects;
  cacheMaxBytes?: number;
  /** Direct email (SMTP) and SMS delivery used when no notification integration is configured. */
  providers?: import("./providers").Providers;
}

export interface PoeApp {
  rt: Runtime;
  store: Store;
  worker: Worker;
  scheduler: Scheduler;
  automation: Automation;
  gateway: ReturnType<typeof createGateway>;
  options: AppOptions;
  signingKey: Uint8Array;
  /** Institution settings with review and effective dates (templates, sampling, exports, checklists, accommodations). */
  settings: SettingsService;
  accommodations: AccommodationService;
  quality: QualityService;
  apiKeys: ApiKeyService;
  webhooks: WebhookService;
  metrics: Registry;
  /** Removes finished jobs, delivered events and old logs; also run on a schedule by the server loop. */
  retention(policy?: RetentionPolicy): RetentionReport;
  /** Runs scheduler tick → event delivery → job execution until nothing is left to do; returns rounds used. */
  settle(maxRounds?: number): Promise<{ rounds: number; jobs: number }>;
  close(): void;
}

export function createApp(opts: AppOptions): PoeApp {
  if (!opts.secret || opts.secret.length < 32)
    throw new PoeError(
      "CONFIG",
      "secret must be at least 32 characters (use a random value from your secret store)",
      500,
    );
  const clock = opts.clock ?? (() => new Date());
  const store: Store = opts.dataDir
    ? new JournalStore({ dir: join(opts.dataDir, "db"), fsync: opts.fsync, compactEveryOps: 5000 })
    : new MemoryStore();
  const blobDir = opts.dataDir
    ? join(opts.dataDir, "blobs")
    : mkdtempSync(join(tmpdir(), "poe-blobs-"));
  mkdirSync(blobDir, { recursive: true });
  const currentKeyId = opts.currentKeyId ?? "k1";
  const ring: Keyring = {
    current: currentKeyId,
    keys: {
      [currentKeyId]: deriveKey(opts.secret, `blob-kek:${currentKeyId}`),
      ...(opts.extraKeys ?? {}),
    },
  };
  const blobs = new EncryptedBlobStore(
    blobDir,
    ring,
    store,
    clock,
    opts.remoteStore,
    opts.cacheMaxBytes,
  );
  const bus = new StoreEventBus(store, clock);
  const queue = new StoreJobQueue(store, clock);
  const config: RuntimeConfig = {
    nodeEnv: (process.env.NODE_ENV as any) ?? "development",
    timezone: "Africa/Nairobi",
    tzOffsetMinutes: opts.tzOffsetMinutes ?? 180,
    dataDir: opts.dataDir ?? null,
    features: opts.features ?? {},
  };

  const rt: Runtime = {
    store,
    bus,
    queue,
    blobs,
    clock,
    config,
    services: SERVICES_BY_CODE,
    keys: { derive: (purpose: string) => deriveKey(opts.secret, purpose) },
    notifier: opts.notifier ?? makeNotifier(() => rt, opts.dataDir ?? null, opts.providers),
    async call(code, input, actor: Actor) {
      const s = SERVICES_BY_CODE[code];
      if (!s) throw new PoeError("UNKNOWN_SERVICE", `no service ${code}`, 404);
      return s.execute(input as never, { actor, now: clock, rt });
    },
    audit(entry) {
      return store.transaction((tx) => {
        const head = tx.get<{ seq: number; hash: string }>(C.audit, "head") ?? {
          seq: 0,
          hash: GENESIS,
        };
        const prev: Array<ChainLink<unknown>> = head.seq
          ? [{ seq: head.seq, at: "", prevHash: "", hash: head.hash, payload: null }]
          : [];
        const link = appendLink(prev, entry, clock().toISOString());
        tx.put(C.audit, String(link.seq).padStart(10, "0"), link);
        tx.put(C.audit, "head", { seq: link.seq, hash: link.hash });
        return { seq: link.seq, hash: link.hash };
      });
    },
  };

  const automation = new Automation(rt);
  automation.seed();
  automation.attach();
  const scheduler = new Scheduler(store, queue, clock, config.tzOffsetMinutes);
  for (const s of DEFAULT_SCHEDULES) scheduler.register(s as never);
  const worker = new Worker(rt);
  const settings = new SettingsService(rt);
  const accommodations = new AccommodationService(rt, settings);
  const quality = new QualityService(rt, settings);
  const apiKeys = new ApiKeyService(rt);
  const webhooks = new WebhookService(rt, opts.fetchImpl);
  webhooks.attach();
  worker.register(WEBHOOK_JOB, (job) => webhooks.deliver(job));
  rt.settings = settings;
  const metrics = new Registry();
  let retentionPolicy = DEFAULT_RETENTION;
  const gateway = createGateway({
    now: clock,
    rt,
    audit: (e) => {
      rt.audit({
        actor: e.actor,
        action: e.ok ? "service.call" : `service.denied:${e.error}`,
        entity: "service",
        entityId: e.code,
      });
    },
  });

  return {
    rt,
    store,
    worker,
    scheduler,
    automation,
    gateway,
    options: opts,
    signingKey: deriveKey(opts.secret, "token-signing"),
    settings,
    accommodations,
    quality,
    apiKeys,
    webhooks,
    metrics,
    retention(policy) {
      if (policy) retentionPolicy = policy;
      return runRetention({ store, bus, now: clock, webhooks }, retentionPolicy);
    },
    async settle(maxRounds = 25) {
      let jobs = 0;
      let rounds = 0;
      for (; rounds < maxRounds; rounds++) {
        scheduler.tick();
        settings.promoteDue();
        const delivered = await bus.drain();
        const w = await worker.drain();
        jobs += w.processed;
        if (!delivered && !w.processed) break;
      }
      return { rounds, jobs };
    },
    close() {
      (store as JournalStore).close?.();
    },
  };
}
