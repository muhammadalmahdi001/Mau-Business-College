// A39 ONB020/021 — daily sweep: remind owners of help articles due for review, nudge people whose onboarding has stalled, and remind owners of overdue accessibility fixes. Isolated per task; disable with HELP_SWEEP=false.
import { remindOwners } from "./help-review-schedule-service.js";
import { nudgeStalled } from "./onboarding-completion-tracking-service.js";
import { sweepOverdue } from "./accessibility-compliance-tracker-service.js";
let timer: NodeJS.Timeout | null = null,
  last = "";
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {};
  const run = async (k: string, f: () => Promise<unknown>) => {
    try {
      out[k] = await f();
    } catch (e) {
      out[k] = { error: (e as Error).message };
    }
  };
  const day = now.toISOString().slice(0, 10);
  if (day === last || now.getUTCHours() < 5) return { skipped: true };
  last = day;
  await run("reviews", () => remindOwners(now));
  await run("onboarding", () => nudgeStalled(null, now));
  await run("a11y", () => sweepOverdue(now));
  return out;
}
export const startHelpReviewSweep = () => {
  if (timer || process.env.HELP_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 3_600_000);
  timer.unref?.();
};
