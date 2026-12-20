import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { ExportJobDoc } from "./POE-OPS-001";
/** Export failure monitor: failure rate over a window, repeating causes grouped, exports stuck in running beyond a limit, and an alert level. Raising an alert event is idempotent per day. */
export default defineService<
  { windowHours?: number; stuckAfterMin?: number; failureRateAlert?: number; raise?: boolean },
  {
    total: number;
    failed: number;
    failureRate: number;
    stuck: string[];
    causes: Array<{ cause: string; count: number }>;
    level: "ok" | "warn" | "critical";
    raised: boolean;
  }
>(
  {
    code: "POE-OPS-010",
    name: "Monitor export failures",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const since = new Date(now.getTime() - (i.windowHours ?? 24) * 3600_000).toISOString();
    const rows = rt.store
      .list<ExportJobDoc>(C.exportJobs, (e) => e.requestedAt >= since)
      .map((x) => x.doc);
    const failed = rows.filter((r) => r.status === "failed");
    const stuck = rows
      .filter(
        (r) =>
          r.status === "running" &&
          now.getTime() - Date.parse(r.requestedAt) > (i.stuckAfterMin ?? 60) * 60000,
      )
      .map((r) => r.id);
    const by = new Map<string, number>();
    for (const f of failed) {
      const k = (f.error ?? "unknown").replace(/\d+/g, "N").slice(0, 80);
      by.set(k, (by.get(k) ?? 0) + 1);
    }
    const rate = rows.length ? failed.length / rows.length : 0;
    const alertAt = i.failureRateAlert ?? 0.2;
    const level =
      rate >= alertAt * 2 || stuck.length >= 3
        ? "critical"
        : rate >= alertAt || stuck.length
          ? "warn"
          : "ok";
    let raised = false;
    if (i.raise && level !== "ok") {
      const key = `export-alert:${now.toISOString().slice(0, 10)}:${level}`;
      if (!rt.store.get("ops.alerts", key)) {
        rt.store.put("ops.alerts", key, { at: now.toISOString(), level, rate, stuck });
        rt.bus.publish("ops.export_alert", { level, failureRate: rate, stuck });
        raised = true;
      }
    }
    return {
      total: rows.length,
      failed: failed.length,
      failureRate: Math.round(rate * 1000) / 1000,
      stuck,
      causes: [...by].map(([cause, count]) => ({ cause, count })).sort((a, b) => b.count - a.count),
      level,
      raised,
    };
  },
);
