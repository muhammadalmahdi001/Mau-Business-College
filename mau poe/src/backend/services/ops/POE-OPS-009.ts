import { defineService } from "../../core/service";
export default defineService<
  {
    attempts: Array<{ at: string; ok: boolean; errorKind?: string; sizeBytes?: number }>;
    windowMin: number;
    asOf: string;
    alertAtFailurePct: number;
    minAttempts: number;
  },
  {
    attempts: number;
    failures: number;
    failurePct: number;
    topErrors: Array<{ kind: string; count: number }>;
    alert: boolean;
    reason: string;
  }
>(
  {
    code: "POE-OPS-009",
    name: "Monitor upload failures",
    roles: ["system_admin", "qa_officer"],
    covers: ["POE-OPS-010", "POE-OPS-011"],
  },
  ({ attempts, windowMin, asOf, alertAtFailurePct, minAttempts }) => {
    const since = new Date(Date.parse(asOf) - windowMin * 60000).toISOString();
    const w = attempts.filter((a) => a.at >= since && a.at <= asOf);
    const f = w.filter((a) => !a.ok);
    const pct = w.length ? Math.round((f.length / w.length) * 1000) / 10 : 0;
    const c = new Map<string, number>();
    for (const x of f) c.set(x.errorKind ?? "unknown", (c.get(x.errorKind ?? "unknown") ?? 0) + 1);
    const alert = w.length >= minAttempts && pct >= alertAtFailurePct;
    return {
      attempts: w.length,
      failures: f.length,
      failurePct: pct,
      topErrors: [...c]
        .map(([kind, count]) => ({ kind, count }))
        .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind))
        .slice(0, 3),
      alert,
      reason:
        w.length < minAttempts
          ? "too few attempts to judge"
          : alert
            ? `failure rate ${pct}% >= ${alertAtFailurePct}%`
            : "within threshold",
    };
  },
);
