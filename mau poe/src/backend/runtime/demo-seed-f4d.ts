import type { PoeApp } from "./app";

/**
 * Stream D reads the audit trail, health checks, file records, retention holds and acceptance sign-offs that the rest of the system writes,
 * so it has no trial data of its own: inventing audit entries or check results would make the dashboards say things that did not happen.
 */
export async function seedDemoF4d(app: PoeApp): Promise<void> {
  void app;
}
