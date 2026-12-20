import type { PoeApp } from "./app";
import { seedDemoF4a } from "./demo-seed-f4a";
import { seedDemoF4b } from "./demo-seed-f4b";
import { seedDemoF4c } from "./demo-seed-f4c";
import { seedDemoF4d } from "./demo-seed-f4d";

/**
 * Batch F4 trial data. Runs after the F1-F3 cohorts exist, in a fixed order, so the dashboards have history to draw:
 * a, learner activity over past weeks; b, a placement with logbook entries, an RPL file and an appeal; c, review and verification
 * history for staff dashboards; d, programme-wide and system-wide history. Every step is idempotent and tolerates the previous one being absent.
 */
export async function seedDemoF4All(app: PoeApp): Promise<void> {
  for (const step of [seedDemoF4a, seedDemoF4b, seedDemoF4c, seedDemoF4d]) {
    try {
      await step(app);
    } catch (e: any) {
      console.error(`F4 demo seed step ${step.name} skipped:`, e?.message ?? e);
    }
  }
}
