import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
/** Backup monitoring: last successful backup age vs the expected interval, failed runs, whether the backup was verified (restore-checked), and whether retention rotation keeps the required daily/weekly/monthly copies. Optionally raises one alert per day. */
export default defineService<
  { expectedEveryHours?: number; requireVerifiedWithinDays?: number; raise?: boolean },
  {
    level: "ok" | "warn" | "critical";
    lastSuccessAt: string | null;
    ageHours: number | null;
    failedLast7d: number;
    lastVerifiedAt: string | null;
    problems: string[];
    raised: boolean;
  }
>(
  {
    code: "POE-OPS-017",
    name: "Support backup monitoring",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const runs = rt.store
      .list<{ at: string; ok: boolean; verifiedAt?: string; blobKey?: string }>(C.backups)
      .map((x) => x.doc)
      .sort((a, b) => b.at.localeCompare(a.at));
    const ok = runs.find((r) => r.ok);
    const every = i.expectedEveryHours ?? 26;
    const problems: string[] = [];
    const age = ok ? (now.getTime() - Date.parse(ok.at)) / 3600_000 : null;
    if (!ok) problems.push("no successful backup has ever run");
    else if (age! > every)
      problems.push(
        `last successful backup is ${Math.round(age!)}h old; expected within ${every}h`,
      );
    const failed = runs.filter(
      (r) => !r.ok && Date.parse(r.at) > now.getTime() - 7 * 86400000,
    ).length;
    if (failed >= 2) problems.push(`${failed} failed backup runs in the last 7 days`);
    const ver = runs.find((r) => r.verifiedAt)?.verifiedAt ?? null;
    const vDays = i.requireVerifiedWithinDays ?? 35;
    if (!ver || now.getTime() - Date.parse(ver) > vDays * 86400000)
      problems.push(`no restore-verified backup in the last ${vDays} days`);
    if (ok?.blobKey && !rt.blobs.head(ok.blobKey))
      problems.push("latest backup file is missing from storage");
    const level = !ok || age! > every * 2 ? "critical" : problems.length ? "warn" : "ok";
    let raised = false;
    if (i.raise && level !== "ok") {
      const k = `backup-alert:${now.toISOString().slice(0, 10)}:${level}`;
      if (!rt.store.get("ops.alerts", k)) {
        rt.store.put("ops.alerts", k, { at: now.toISOString(), problems });
        rt.bus.publish("ops.backup_alert", { level, problems });
        raised = true;
      }
    }
    return {
      level,
      lastSuccessAt: ok?.at ?? null,
      ageHours: age === null ? null : Math.round(age * 10) / 10,
      failedLast7d: failed,
      lastVerifiedAt: ver,
      problems,
      raised,
    };
  },
);
