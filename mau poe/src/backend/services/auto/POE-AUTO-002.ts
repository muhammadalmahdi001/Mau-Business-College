import { defineService, ensure } from "../../core/service";
import { cronMatches, nextRun, parseCron } from "../../runtime/cron";

/** Previews when a cron expression will fire and what a downtime would do, so an operator can check a schedule BEFORE saving it. */
export default defineService<
  {
    cron: string;
    fromIso: string;
    count?: number;
    tzOffsetMinutes?: number;
    downtime?: { fromIso: string; toIso: string };
    misfire?: "skip" | "fire_once";
  },
  {
    valid: boolean;
    error?: string;
    nextRuns: string[];
    minGapMinutes: number | null;
    firesPerDay: number;
    downtimeEffect?: {
      missedSlots: number;
      wouldRun: "nothing" | "one catch-up";
      catchUpFor?: string;
    };
  }
>(
  {
    code: "POE-AUTO-002",
    name: "Preview schedule fire times and downtime behaviour",
    roles: ["system_admin", "institution_admin", "qa_officer", "programme_coordinator"],
  },
  ({ cron, fromIso, count = 5, tzOffsetMinutes = 180, downtime, misfire = "skip" }) => {
    ensure(Number.isFinite(Date.parse(fromIso)), "fromIso must be a date");
    ensure(count >= 1 && count <= 50, "count must be 1..50");
    let spec;
    try {
      spec = parseCron(cron);
    } catch (e: any) {
      return {
        valid: false,
        error: String(e.message),
        nextRuns: [],
        minGapMinutes: null,
        firesPerDay: 0,
      };
    }
    const runs: number[] = [];
    let t = Date.parse(fromIso);
    try {
      for (let i = 0; i < count; i++) {
        t = nextRun(spec, t, tzOffsetMinutes);
        runs.push(t);
      }
    } catch (e: any) {
      return {
        valid: false,
        error: String(e.message),
        nextRuns: [],
        minGapMinutes: null,
        firesPerDay: 0,
      };
    }
    let minGap: number | null = null;
    for (let i = 1; i < runs.length; i++) {
      const g = (runs[i] - runs[i - 1]) / 60000;
      if (minGap === null || g < minGap) minGap = g;
    }
    // fires per day measured over the 24h after fromIso
    let perDay = 0;
    {
      let c = Date.parse(fromIso);
      const end = c + 86400000;
      while (perDay < 2000) {
        c = nextRun(spec, c, tzOffsetMinutes);
        if (c > end) break;
        perDay++;
      }
    }
    let downtimeEffect;
    if (downtime) {
      const a = Date.parse(downtime.fromIso),
        b = Date.parse(downtime.toIso);
      ensure(b > a, "downtime must end after it starts");
      let missed = 0;
      let c = a;
      let last = 0;
      while (missed < 100000) {
        c = nextRun(spec, c, tzOffsetMinutes);
        if (c > b) break;
        missed++;
        last = c;
      }
      downtimeEffect = {
        missedSlots: missed,
        wouldRun: (misfire === "fire_once" && missed > 0 ? "one catch-up" : "nothing") as
          | "nothing"
          | "one catch-up",
        catchUpFor:
          misfire === "fire_once" && missed > 0 ? new Date(last).toISOString() : undefined,
      };
    }
    void cronMatches;
    return {
      valid: true,
      nextRuns: runs.map((r) => new Date(r).toISOString()),
      minGapMinutes: minGap,
      firesPerDay: perDay,
      downtimeEffect,
    };
  },
);
