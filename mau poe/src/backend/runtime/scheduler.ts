import { nextRun, parseCron } from "./cron";
import { C } from "./collections";
import type { JobQueue, Store } from "./types";

export type MisfirePolicy = "skip" | "fire_once";
export interface ScheduleEntry {
  id: string;
  description: string;
  cron: string;
  service: string;
  input: unknown;
  enabled: boolean;
  misfire: MisfirePolicy;
  nextFireAt: string;
  lastFiredAt?: string;
  lastJobId?: string;
  actorRoles?: string[];
}

/**
 * Durable scheduler. A tick turns every due entry into a queue job whose idempotency key contains the scheduled instant, so a
 * double tick, a restart in the middle of a tick, or two nodes sharing a store can never enqueue the same occurrence twice.
 * After downtime the misfire policy decides: 'fire_once' runs one catch-up for the latest missed slot, 'skip' runs nothing.
 */
export class Scheduler {
  constructor(
    private store: Store,
    private queue: JobQueue,
    private now: () => Date,
    private offsetMin = 180,
  ) {}

  register(e: Omit<ScheduleEntry, "nextFireAt"> & { nextFireAt?: string }): ScheduleEntry {
    const spec = parseCron(e.cron);
    void spec; // throws on bad expressions
    const existing = this.store.get<ScheduleEntry>(C.schedules, e.id);
    const entry: ScheduleEntry = {
      ...e,
      nextFireAt:
        e.nextFireAt ??
        new Date(nextRun(e.cron, this.now().getTime(), this.offsetMin)).toISOString(),
    };
    if (existing && existing.cron === e.cron) entry.nextFireAt = existing.nextFireAt; // re-registering on boot must not move a pending fire time
    if (existing) {
      entry.lastFiredAt = existing.lastFiredAt;
      entry.lastJobId = existing.lastJobId;
    }
    this.store.put(C.schedules, e.id, entry);
    return entry;
  }

  tick(): {
    fired: Array<{ id: string; jobId: string; scheduledFor: string }>;
    skipped: Array<{ id: string; missed: number }>;
  } {
    const nowMs = this.now().getTime();
    const fired: Array<{ id: string; jobId: string; scheduledFor: string }> = [];
    const skipped: Array<{ id: string; missed: number }> = [];
    for (const { doc: e } of this.store.list<ScheduleEntry>(
      C.schedules,
      (x) => x.enabled && Date.parse(x.nextFireAt) <= this.now().getTime(),
    )) {
      // count how many slots were missed so the report is honest about downtime
      let missed = 0;
      let cursor = Date.parse(e.nextFireAt);
      let latest = cursor;
      while (cursor <= nowMs && missed < 10_000) {
        latest = cursor;
        missed++;
        cursor = nextRun(e.cron, cursor, this.offsetMin);
      }
      const onTime = nowMs - latest < 90_000 && missed === 1;
      if (onTime || e.misfire === "fire_once") {
        const scheduledFor = new Date(latest).toISOString();
        const job = this.queue.enqueue({
          type: `service:${e.service}`,
          input: e.input,
          key: `sched:${e.id}@${scheduledFor}`,
          priority: 7,
          actor: { id: "system:scheduler", roles: (e.actorRoles as any) ?? ["system_admin"] },
        });
        e.lastFiredAt = scheduledFor;
        e.lastJobId = job.id;
        fired.push({ id: e.id, jobId: job.id, scheduledFor });
        if (missed > 1) skipped.push({ id: e.id, missed: missed - 1 });
      } else skipped.push({ id: e.id, missed });
      e.nextFireAt = new Date(cursor).toISOString();
      this.store.put(C.schedules, e.id, e);
    }
    return { fired, skipped };
  }

  list(): ScheduleEntry[] {
    return this.store
      .list<ScheduleEntry>(C.schedules)
      .map((v) => v.doc)
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}

/** Default recurring work that makes the subsystem self-running. Every entry names a real service. */
export const DEFAULT_SCHEDULES: Array<Omit<ScheduleEntry, "nextFireAt">> = [
  {
    id: "review-sla-sweep",
    description: "Escalate assessor reviews that are overdue or about to be",
    cron: "*/30 * * * *",
    service: "POE-AUTO-004",
    input: { mode: "sweep" },
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "deadline-reminders",
    description: "Remind learners and staff of approaching deadlines",
    cron: "0 8 * * *",
    service: "POE-AUTO-005",
    input: { mode: "sweep" },
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "evidence-expiry-sweep",
    description: "Mark evidence past its validity date as expired",
    cron: "15 1 * * *",
    service: "POE-AUTO-013",
    input: {},
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "retention-sweep",
    description: "Propose disposal for records past retention (never deletes without approval)",
    cron: "30 2 * * 0",
    service: "POE-AUTO-008",
    input: { retentionYears: 7 },
    enabled: true,
    misfire: "skip",
  },
  {
    id: "nightly-backup",
    description: "Back up portfolio metadata, verify it and rotate old copies",
    cron: "0 3 * * *",
    service: "POE-AUTO-009",
    input: {},
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "daily-digest",
    description: "Build the daily pending-work digest for assessors and verifiers",
    cron: "30 7 * * 1-5",
    service: "POE-AUTO-014",
    input: {},
    enabled: true,
    misfire: "skip",
  },
  {
    id: "dormant-learner-nudge",
    description: "Nudge learners with no portfolio activity",
    cron: "0 9 * * 1",
    service: "POE-AUTO-016",
    input: {},
    enabled: true,
    misfire: "skip",
  },
  {
    id: "data-quality-scan",
    description: "Find orphaned evidence, unmapped criteria and broken references",
    cron: "45 2 * * *",
    service: "POE-AUTO-017",
    input: {},
    enabled: true,
    misfire: "skip",
  },
  {
    id: "health-supervisor",
    description: "Evaluate subsystem health and trip circuit breakers",
    cron: "* * * * *",
    service: "POE-AUTO-018",
    input: {},
    enabled: true,
    misfire: "skip",
  },
  {
    id: "notification-dispatch",
    description: "Send queued notifications respecting quiet hours and rate caps",
    cron: "*/5 * * * *",
    service: "POE-AUTO-021",
    input: {},
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "backup-monitor",
    description: "Check that the latest backup is recent and verified",
    cron: "30 4 * * *",
    service: "POE-OPS-017",
    input: { raise: true },
    enabled: true,
    misfire: "fire_once",
  },
  {
    id: "verification-sampling",
    description: "Select decisions for internal verification sampling",
    cron: "0 6 * * 1",
    service: "POE-AUTO-006",
    input: { ratePct: 20 },
    enabled: true,
    misfire: "skip",
  },
];
