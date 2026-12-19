// A39 BKP — one timer that drives the programme's own sweeps: escalate open backup alerts (every 15 min), and once a day remind about restore drills, expire old backups, alert on tier 1 recovery-point breaches and on encryption gaps. Each task is isolated so one failure never stops the others.
import { escalate } from "./backup-alert-routing-service.js";
import { remindDue } from "./restore-drill-schedule-service.js";
import { sweep } from "./backup-retention-service.js";
import { alertBreaches } from "./service-recovery-point-service.js";
import { check } from "./backup-encryption-service.js";
let timer: NodeJS.Timeout | null = null,
  lastDaily = "";
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {};
  const run = async (k: string, f: () => Promise<unknown>) => {
    try {
      out[k] = await f();
    } catch (e) {
      out[k] = { error: (e as Error).message };
    }
  };
  await run("escalate", () => escalate(now));
  const day = now.toISOString().slice(0, 10);
  if (day !== lastDaily && now.getUTCHours() >= 2) {
    lastDaily = day;
    await run("drills", () => remindDue(now));
    await run("retention", () => sweep(null, false, now));
    await run("rpo", () => alertBreaches(now));
    await run("encryption", () => check(null, true, 30, now));
  }
  return out;
}
export const startBackupProgrammeSweep = () => {
  if (timer || process.env.BACKUP_PROGRAMME_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 15 * 60_000);
  timer.unref?.();
};
export const stopBackupProgrammeSweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
