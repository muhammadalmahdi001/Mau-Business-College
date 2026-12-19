// A39 ADM020 — backup-monitoring dashboard. One call for the administrator's backup page: backup health against the RPO, failover readiness, open alerts, restore drills coming due, encryption gaps, and recent damaged runs. Each section is fetched independently so one failing section shows an error without blanking the page. Holders of a live "backup_view" delegation may use it too.
import { fail } from "./a35-kit.js";
import { mayAct } from "./area-delegation-service.js";
import { health } from "./backup-integration-service.js";
import { check as failover } from "./failover-readiness-service.js";
import { openAlerts } from "./backup-alert-routing-service.js";
import { board } from "./restore-drill-schedule-service.js";
import { check as encryption } from "./backup-encryption-service.js";
import { damaged } from "./backup-integrity-service.js";
const ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function dashboard(actor: { id: string; role: string }, now = new Date()) {
  if (!(await mayAct(actor, "backup_view", ROLES))) return fail(403, "Not allowed.");
  const as = { id: actor.id, role: ROLES.includes(actor.role) ? actor.role : "AUDITOR" };
  const part = async <T>(f: () => Promise<T>) => {
    try {
      return { ok: true as const, data: await f() };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  };
  const [h, f, a, d, e, dm] = await Promise.all([
    part(() => health(as, now)),
    part(() => failover(as, now)),
    part(() => openAlerts(as) as Promise<{ resolvedAt: Date | null }[]>),
    part(() => board(as, now) as Promise<{ state: string }[]>),
    part(() => encryption(as, false, 30, now)),
    part(() => damaged(as)),
  ]);
  const alerts = a.ok ? (a.data as { resolvedAt: Date | null }[]).filter((x) => !x.resolvedAt) : [],
    drills = d.ok ? (d.data as { state: string }[]).filter((x) => x.state !== "scheduled") : [];
  const attention = [
    h.ok && !(h.data as { withinRpo: boolean }).withinRpo
      ? "Newest backup is outside the recovery point objective."
      : null,
    f.ok && !(f.data as { ready: boolean }).ready ? "Failover readiness checks are failing." : null,
    alerts.length ? `${alerts.length} open backup alert(s).` : null,
    drills.length ? `${drills.length} restore drill(s) due or overdue.` : null,
    e.ok && !(e.data as { clean: boolean }).clean
      ? "Some backups are not encrypted with the active key."
      : null,
    dm.ok && (dm.data as unknown[]).length ? "A backup failed its integrity check." : null,
  ].filter(Boolean);
  return {
    generatedAt: now,
    attention,
    healthy: attention.length === 0,
    health: h,
    failover: f,
    alerts: { ok: a.ok, data: alerts },
    drills: { ok: d.ok, data: drills },
    encryption: e,
    damaged: dm,
  };
}
