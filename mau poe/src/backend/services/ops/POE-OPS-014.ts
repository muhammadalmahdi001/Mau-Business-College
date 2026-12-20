import { defineService } from "../../core/service";
/** Degradation planner: given which external services are down, says exactly what the subsystem can still do, what is queued for later, what must be refused, and what message to show — so the UI never just says "error". */
export interface Dependency {
  name: string;
  down: boolean;
  since?: string;
}
const BEHAVIOUR: Record<
  string,
  { affects: string[]; queued: string[]; refused: string[]; message: string }
> = {
  smtp: {
    affects: ["email notifications"],
    queued: ["email notifications are held and retried"],
    refused: [],
    message: "Email is delayed; in-app notices still work.",
  },
  sms: {
    affects: ["sms notifications"],
    queued: ["sms notifications are held and retried"],
    refused: [],
    message: "Text messages are delayed.",
  },
  host_lms: {
    affects: ["directory sync", "grade posting"],
    queued: ["grade posts", "directory changes"],
    refused: ["enrolment-dependent portfolio creation for unknown learners"],
    message:
      "The main portal is unreachable; existing portfolios stay available and changes sync when it returns.",
  },
  clamav: {
    affects: ["malware scanning"],
    queued: [],
    refused: [],
    message: "External virus scanning is down; the built-in scanner is protecting uploads.",
  },
  storage: {
    affects: ["uploads", "downloads", "exports"],
    queued: ["exports"],
    refused: ["uploads", "downloads"],
    message: "File storage is unavailable; you can still read portfolio text and decisions.",
  },
  database_mirror: {
    affects: ["reporting mirror"],
    queued: ["mirror writes"],
    refused: [],
    message: "Reporting figures may lag.",
  },
};
export default defineService<
  { dependencies: Dependency[]; asOf: string },
  {
    mode: "normal" | "degraded" | "read_only";
    unaffected: boolean;
    actions: Array<{
      dependency: string;
      down: boolean;
      downMin: number | null;
      affects: string[];
      queued: string[];
      refused: string[];
      message: string;
    }>;
    banner: string | null;
    unknown: string[];
  }
>(
  {
    code: "POE-OPS-014",
    name: "Support graceful handling of unavailable external services",
    roles: "any",
  },
  ({ dependencies, asOf }) => {
    const unknown = dependencies.filter((d) => !BEHAVIOUR[d.name]).map((d) => d.name);
    const down = dependencies.filter((d) => d.down && BEHAVIOUR[d.name]);
    const actions = down.map((d) => ({
      dependency: d.name,
      down: true,
      downMin: d.since
        ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(d.since)) / 60000))
        : null,
      ...BEHAVIOUR[d.name],
    }));
    const readOnly = down.some((d) => d.name === "storage");
    return {
      mode: readOnly ? "read_only" : down.length ? "degraded" : "normal",
      unaffected: !down.length,
      actions,
      banner: actions.length ? actions.map((a) => a.message).join(" ") : null,
      unknown,
    };
  },
);
