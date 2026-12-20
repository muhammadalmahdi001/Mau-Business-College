import type { PoeApp } from "./app";

const started = new WeakSet<object>();

/** Gauges that are read from the live system on every scrape, so a dashboard can never show a stale number. */
export function startPlatformMetrics(app: PoeApp): void {
  if (started.has(app)) return;
  started.add(app);
  app.metrics.pull(() => {
    const q = app.rt.queue.stats();
    const last = app.rt.bus.lastSeq();
    const rows: Array<{
      name: string;
      help: string;
      labels?: Record<string, string>;
      value: number;
    }> = [];
    for (const k of ["queued", "running", "done", "failed", "dead"] as const)
      rows.push({ name: "poe_jobs", help: "Jobs by state", labels: { state: k }, value: q[k] });
    rows.push({
      name: "poe_job_oldest_queued_age_seconds",
      help: "Age of the oldest queued job",
      value: q.oldestQueuedAgeSec ?? 0,
    });
    rows.push({ name: "poe_event_last_seq", help: "Highest event sequence number", value: last });
    for (const c of app.store.list<{ seq: number }>("bus.cursors"))
      rows.push({
        name: "poe_event_subscriber_lag",
        help: "Events a subscriber has not yet consumed",
        labels: { subscriber: c.id },
        value: Math.max(0, last - c.doc.seq),
      });
    for (const col of [
      "poe.portfolio",
      "poe.evidence",
      "poe.decision",
      "queue.jobs",
      "bus.events",
      "webhook.deliveries",
      "audit.chain",
    ])
      rows.push({
        name: "poe_store_documents",
        help: "Documents per collection",
        labels: { collection: col },
        value: app.store.count(col),
      });
    const si = (app.rt.blobs as any).storageInfo?.() as Record<string, number | string> | undefined;
    if (si) {
      rows.push(
        {
          name: "poe_storage_blobs",
          help: "Evidence files by place",
          labels: { place: "remote" },
          value: Number(si.remoteBlobs),
        },
        {
          name: "poe_storage_blobs",
          help: "Evidence files by place",
          labels: { place: "local_only" },
          value: Number(si.localOnlyBlobs),
        },
      );
      rows.push(
        {
          name: "poe_storage_pending_remote_deletes",
          help: "Released files whose remote copy is not yet deleted",
          value: Number(si.pendingRemoteDeletes),
        },
        {
          name: "poe_storage_upload_failures_total",
          help: "Failed uploads to remote storage",
          value: Number(si.uploadFailures),
        },
        {
          name: "poe_storage_uploaded_bytes_total",
          help: "Bytes uploaded to remote storage",
          value: Number(si.uploadedBytes),
        },
        {
          name: "poe_storage_fetched_bytes_total",
          help: "Bytes fetched back from remote storage",
          value: Number(si.fetchedBytes),
        },
        {
          name: "poe_storage_cache_evictions_total",
          help: "Files evicted from the local cache",
          value: Number(si.evicted),
        },
      );
    }
    rows.push({
      name: "poe_blobs_stored",
      help: "Evidence files in storage",
      value: app.store.count("file.meta"),
    });
    const loop = (app as any).loopStats?.();
    if (loop) {
      rows.push({ name: "poe_loop_passes_total", help: "Server loop passes", value: loop.passes });
      rows.push({
        name: "poe_loop_failures_total",
        help: "Server loop passes that failed",
        value: loop.failures,
      });
      rows.push({
        name: "poe_loop_last_duration_ms",
        help: "Duration of the last loop pass",
        value: loop.lastDurationMs,
      });
    }
    rows.push({
      name: "poe_process_uptime_seconds",
      help: "Process uptime",
      value: Math.round(process.uptime()),
    });
    rows.push({
      name: "poe_process_resident_memory_bytes",
      help: "Resident memory",
      value: process.memoryUsage().rss,
    });
    return rows;
  });
}
