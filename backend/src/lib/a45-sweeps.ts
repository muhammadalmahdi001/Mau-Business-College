// A45 — background sweeps for the AI and integration services. Each tick is guarded so one failure never stops the others; all are unref'd so they never hold the process open, and none starts under test.
import { evaluate as budgetAlerts } from "./ai-budget-alerts-service.js";
import { autoCheck as killAuto } from "./ai-integration-kill-switch-service.js";
import { sweepExpired as cacheSweep } from "./ai-response-caching-service.js";
import { snapshot as healthSnapshot } from "./ai-provider-health-monitoring-service.js";
import { detect as latencyDetect } from "./ai-latency-monitoring-service.js";
import { startAiRetentionSweep } from "./ai-data-retention-policies-service.js";
import { flush as completionsFlush } from "./course-completion-synchronization-service.js";
import { retryQueued as helpdeskRetry } from "./helpdesk-integration-service.js";

import { sweep as proctorRetention } from "./privacy-aware-proctoring-integration-service.js"; // A46 INT026

let started = false;
const every = (ms: number, label: string, fn: () => Promise<unknown>) => {
  const t = setInterval(() => {
    void fn().catch((e) => console.error(`A45 sweep ${label} failed:`, (e as Error).message));
  }, ms);
  t.unref?.();
};
export function startA45Sweeps(): boolean {
  if (started || process.env.NODE_ENV === "test") return false;
  started = true;
  every(15 * 60_000, "ai-budget-alerts", () => budgetAlerts());
  every(5 * 60_000, "ai-kill-switch", () => killAuto());
  every(60 * 60_000, "ai-cache", () => cacheSweep());
  every(10 * 60_000, "ai-health", () => healthSnapshot());
  every(10 * 60_000, "ai-latency", () => latencyDetect());
  every(5 * 60_000, "completions", async () => {
    if (process.env.SIS_URL && process.env.SIS_SECRET) await completionsFlush(null);
  });
  every(10 * 60_000, "helpdesk", () => helpdeskRetry(null));
  every(6 * 60 * 60_000, "proctor-retention", () => proctorRetention()); // A46 INT026: recordings are removed when the policy says
  startAiRetentionSweep();
  return true;
}
