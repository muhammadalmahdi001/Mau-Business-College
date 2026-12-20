import type { Job, JobQueue, Store } from "./types";
import type { StoreEventBus } from "./events";
import type { WebhookService } from "../platform/webhooks";

/**
 * Housekeeping for collections that only ever grew. Finished jobs (the scheduler adds about two thousand a day on its own), delivered
 * events, old integration call logs and webhook deliveries were never removed, and the queue scans its whole collection on every
 * claim, so each day of uptime made every job a little slower. Nothing here removes anything a consumer still needs: events stay
 * until every subscriber has passed them, only finished jobs go, and dead jobs are kept long enough to investigate.
 */
export interface RetentionPolicy {
  eventDays: number;
  doneJobDays: number;
  deadJobDays: number;
  integrationCalls: number;
  webhookDeliveryDays: number;
}
export const DEFAULT_RETENTION: RetentionPolicy = {
  eventDays: 30,
  doneJobDays: 3,
  deadJobDays: 60,
  integrationCalls: 2000,
  webhookDeliveryDays: 30,
};
export interface RetentionReport {
  eventsRemoved: number;
  jobsRemoved: number;
  jobKeysRemoved: number;
  callsRemoved: number;
  deliveriesRemoved: number;
  ranAt: string;
}

export function runRetention(
  deps: { store: Store; bus: StoreEventBus; now: () => Date; webhooks?: WebhookService },
  policy: RetentionPolicy = DEFAULT_RETENTION,
): RetentionReport {
  const { store, bus } = deps;
  const nowMs = deps.now().getTime();
  const iso = (days: number) => new Date(nowMs - days * 86_400_000).toISOString();

  // Events: remove up to the newest event older than the cutoff (events are in sequence order, so age is monotonic).
  let cutoffSeq = 0;
  const eventCut = iso(policy.eventDays);
  for (let s = bus.floor() + 1, last = bus.lastSeq(); s <= last; s++) {
    const e = store.get<{ at: string }>("bus.events", String(s).padStart(12, "0"));
    if (!e) continue;
    if (e.at >= eventCut) break;
    cutoffSeq = s;
  }
  const eventsRemoved = cutoffSeq ? bus.prune(cutoffSeq) : 0;

  // Jobs: finished work and its idempotency key go together, or a later enqueue with the same key would find a missing job.
  const doneCut = iso(policy.doneJobDays);
  const deadCut = iso(policy.deadJobDays);
  let jobsRemoved = 0;
  let jobKeysRemoved = 0;
  const keyOf = new Map<string, string>();
  for (const k of store.list<{ jobId: string }>("queue.keys")) keyOf.set(k.doc.jobId, k.id);
  for (const { id, doc: j } of store.list<Job>(
    "queue.jobs",
    (x) =>
      (x.status === "done" && x.updatedAt < doneCut) ||
      (x.status === "dead" && x.updatedAt < deadCut),
  )) {
    // Scheduled and rule-driven keys embed their own time, so dropping them cannot cause a repeat; export and webhook keys are unique per record.
    store.delete("queue.jobs", id);
    jobsRemoved++;
    const k = keyOf.get(id);
    if (k && store.delete("queue.keys", k)) jobKeysRemoved++;
  }

  // Integration call log: keep the newest N.
  let callsRemoved = 0;
  const calls = store
    .list<{ at: string }>("integration.calls")
    .sort((a, b) => a.doc.at.localeCompare(b.doc.at));
  for (const c of calls.slice(0, Math.max(0, calls.length - policy.integrationCalls))) {
    store.delete("integration.calls", c.id);
    callsRemoved++;
  }

  const deliveriesRemoved = deps.webhooks ? deps.webhooks.prune(policy.webhookDeliveryDays) : 0;
  // Automation run log mirrors events; keep the same window.
  const runCut = iso(policy.eventDays);
  for (const r of store.list<{ at: string }>("auto.runs", (x) => x.at < runCut))
    store.delete("auto.runs", r.id);
  return {
    eventsRemoved,
    jobsRemoved,
    jobKeysRemoved,
    callsRemoved,
    deliveriesRemoved,
    ranAt: deps.now().toISOString(),
  };
}
export type { JobQueue };
