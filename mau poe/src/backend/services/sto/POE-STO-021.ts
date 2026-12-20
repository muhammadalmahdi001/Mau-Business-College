import { defineService } from "../../core/service";
export interface DrInputs {
  backups: Array<{ at: string; verified: boolean }>;
  blobsReplicatedAt?: string;
  lastRestoreDrillAt?: string;
  targets: { rpoHours: number; rtoHours: number };
  estimatedRestoreMinutes?: number;
  keyEscrowHolders: number;
  contacts: Array<{ role: string; name: string; phone?: string }>;
  asOf: string;
}
/** Disaster-recovery readiness from facts: current RPO (age of newest verified backup vs target), blob replication age, whether a restore drill was run recently and whether the measured restore time fits the RTO, key-escrow holders (>= 2), and contactable owners. Produces an ordered recovery runbook with the numbers filled in. */
export default defineService<
  DrInputs,
  {
    ready: boolean;
    rpoHoursNow: number | null;
    rpoOk: boolean;
    rtoOk: boolean | null;
    gaps: string[];
    runbook: Array<{ step: number; action: string; who?: string; note?: string }>;
  }
>(
  {
    code: "POE-STO-021",
    name: "Support disaster-recovery procedures",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (d) => {
    const gaps: string[] = [];
    const v = d.backups.filter((b) => b.verified).sort((a, b) => b.at.localeCompare(a.at))[0];
    const hrs = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 3600_000;
    const rpo = v ? Math.round(hrs(d.asOf, v.at) * 10) / 10 : null;
    const rpoOk = rpo !== null && rpo <= d.targets.rpoHours;
    if (!v) gaps.push("no verified backup exists");
    else if (!rpoOk)
      gaps.push(`newest verified backup is ${rpo}h old; target is ${d.targets.rpoHours}h`);
    if (!d.blobsReplicatedAt) gaps.push("evidence files are not replicated off this machine");
    else if (hrs(d.asOf, d.blobsReplicatedAt) > d.targets.rpoHours)
      gaps.push("evidence file copy is older than the RPO");
    if (!d.lastRestoreDrillAt) gaps.push("no restore drill has ever been run");
    else if (hrs(d.asOf, d.lastRestoreDrillAt) > 24 * 180)
      gaps.push("last restore drill was over 6 months ago");
    const rtoOk =
      d.estimatedRestoreMinutes === undefined
        ? null
        : d.estimatedRestoreMinutes / 60 <= d.targets.rtoHours;
    if (rtoOk === false)
      gaps.push(
        `measured restore takes ${d.estimatedRestoreMinutes} min; target is ${d.targets.rtoHours * 60} min`,
      );
    if (d.keyEscrowHolders < 2)
      gaps.push("the encryption master secret must be held by at least two people");
    const lead = d.contacts[0];
    const steps = [
      {
        action: "Declare the incident, stop writes (put the subsystem in read-only mode)",
        who: lead?.name,
        note: lead ? `${lead.role}${lead.phone ? " " + lead.phone : ""}` : undefined,
      },
      { action: `Retrieve the master secret from escrow (${d.keyEscrowHolders} holder(s))` },
      {
        action: `Restore evidence files, then the newest verified metadata backup${v ? ` (${v.at})` : ""}`,
      },
      { action: "Run POE-STO-020 and require every check to pass" },
      { action: "Replay events since the backup time; re-run the schedulers' missed jobs" },
      { action: "Re-open for writes; notify users; record the incident and actual RPO/RTO" },
    ].map((s, k) => ({ step: k + 1, ...s }));
    return { ready: !gaps.length, rpoHoursNow: rpo, rpoOk, rtoOk, gaps, runbook: steps };
  },
);
