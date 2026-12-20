import { defineService } from "../../core/service";
export default defineService<
  {
    failures: Array<{ integration: string; at: string; transient: boolean; consecutive: number }>;
    notifyAfterConsecutive?: number;
    alreadyNotified: string[];
  },
  Array<{ integration: string; level: "warning" | "critical"; message: string; dedupeKey: string }>
>(
  { code: "POE-NOT-010", name: "Notify authorised users of integration failures", roles: "any" },
  ({ failures, notifyAfterConsecutive = 3, alreadyNotified }) =>
    failures
      .filter((f) => f.consecutive >= notifyAfterConsecutive)
      .map((f) => ({
        integration: f.integration,
        level:
          !f.transient || f.consecutive >= notifyAfterConsecutive * 3
            ? ("critical" as const)
            : ("warning" as const),
        message: `${f.integration} has failed ${f.consecutive} time(s) in a row${f.transient ? "" : " with a non-retryable error"}. Portfolio work is unaffected; synchronisation will resume when it recovers.`,
        dedupeKey: `integration:${f.integration}:${f.consecutive >= notifyAfterConsecutive * 3 ? "crit" : "warn"}`,
      }))
      .filter((n) => !alreadyNotified.includes(n.dedupeKey)),
);
