import { defineService } from "../../core/service";
import { daysBetween } from "../../core/validate";

export interface LogEntry {
  id: string;
  level: "debug" | "info" | "warn" | "error" | "security";
  at: string;
  legalHold?: boolean;
}
export interface LogRetentionOutput {
  purge: string[];
  keep: number;
  heldBack: string[];
  byLevel: Record<string, { purge: number; keep: number }>;
  problems: string[];
}

/** Applies configurable per-level retention to operational logs; entries under legal hold are never purged, and security logs may not be kept for less than a floor. */
export default defineService<
  {
    entries: LogEntry[];
    retentionDays: Record<"debug" | "info" | "warn" | "error" | "security", number>;
    securityFloorDays: number;
    asOf: string;
  },
  LogRetentionOutput
>(
  {
    code: "POE-OPS-018",
    name: "Support configurable retention for operational logs",
    roles: ["system_admin", "auditor", "qa_officer"],
  },
  ({ entries, retentionDays, securityFloorDays, asOf }) => {
    const problems: string[] = [];
    if (retentionDays.security < securityFloorDays)
      problems.push(
        `security logs must be kept at least ${securityFloorDays} days; configured ${retentionDays.security}`,
      );
    (Object.keys(retentionDays) as Array<keyof typeof retentionDays>).forEach((l) => {
      if (!Number.isInteger(retentionDays[l]) || retentionDays[l] < 1)
        problems.push(`retention for ${l} must be a whole number of days`);
    });
    const purge: string[] = [],
      held: string[] = [];
    const byLevel: Record<string, { purge: number; keep: number }> = {};
    if (problems.length) return { purge, keep: entries.length, heldBack: held, byLevel, problems };
    for (const e of entries) {
      const b = (byLevel[e.level] ??= { purge: 0, keep: 0 });
      const expired = daysBetween(e.at, asOf) > retentionDays[e.level];
      if (expired && e.legalHold) {
        held.push(e.id);
        b.keep++;
      } else if (expired) {
        purge.push(e.id);
        b.purge++;
      } else b.keep++;
    }
    return {
      purge: purge.sort(),
      keep: entries.length - purge.length,
      heldBack: held.sort(),
      byLevel,
      problems,
    };
  },
);
