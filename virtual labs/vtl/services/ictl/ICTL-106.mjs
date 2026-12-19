import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// RAID capacity, fault tolerance, write penalty, rebuild time and unrecoverable-read-error risk during rebuild.
const LV = {
  raid0: { min: 2, par: 0, wp: 1, tol: () => 0 },
  raid1: { min: 2, par: 0, wp: 2, tol: (n) => n - 1 },
  raid5: { min: 3, par: 1, wp: 4, tol: () => 1 },
  raid6: { min: 4, par: 2, wp: 6, tol: () => 2 },
  raid10: { min: 4, par: 0, wp: 2, tol: (n) => n / 2 },
};
export default svc({
  id: "ICTL-106",
  lab: "ICTL",
  title: "RAID design calculator: capacity, write penalty, rebuild & URE risk",
  summary:
    "For each RAID level computes usable capacity, guaranteed fault tolerance, random-write IOPS after the write penalty, rebuild duration and the probability of hitting an unrecoverable read error while rebuilding, then checks the design against the stated requirement.",
  fields: [
    f("drives", "number", 8),
    f("driveTB", "number", 8),
    f("driveIops", "number", 150),
    f("rebuildMBps", "number", 100),
    f("ureBitsPerError", "number", 1e14, "datasheet: 1 error per N bits read"),
    f("requiredUsableTB", "number", 40),
    f("requiredTolerance", "number", 2),
  ],
  run(i) {
    need(i.drives >= 2 && i.drives <= 64 && i.driveTB > 0, "drives 2-64, driveTB > 0");
    const rows = Object.entries(LV).map(([name, L]) => {
      if (i.drives < L.min || (name === "raid10" && i.drives % 2))
        return {
          level: name,
          supported: false,
          reason:
            name === "raid10" && i.drives % 2
              ? "needs an even drive count"
              : `needs at least ${L.min} drives`,
        };
      const usable =
          name === "raid1"
            ? i.driveTB
            : name === "raid10"
              ? (i.drives / 2) * i.driveTB
              : (i.drives - L.par) * i.driveTB,
        tol = L.tol(i.drives),
        rebuildH = (i.driveTB * 1e6) / i.rebuildMBps / 3600,
        bitsRead =
          (name === "raid1" || name === "raid10" ? 1 : name === "raid0" ? 0 : i.drives - 1) *
          i.driveTB *
          8e12,
        ure = name === "raid0" ? null : 1 - Math.exp(-bitsRead / i.ureBitsPerError),
        ok = usable >= i.requiredUsableTB && Math.floor(tol) >= i.requiredTolerance;
      return {
        level: name,
        supported: true,
        usableTB: round(usable, 1),
        efficiencyPct: round((usable / (i.drives * i.driveTB)) * 100, 1),
        guaranteedFailuresTolerated: name === "raid10" ? 1 : tol,
        bestCaseFailuresTolerated: tol,
        randomReadIops: i.drives * i.driveIops,
        randomWriteIops: Math.round((i.drives * i.driveIops) / L.wp),
        writePenalty: L.wp,
        rebuildHours: round(rebuildH, 1),
        ureRiskDuringRebuildPct: ure === null ? "n/a (no redundancy)" : round(ure * 100, 2),
        meetsRequirement: ok && (name !== "raid10" ? true : i.requiredTolerance <= 1),
      };
    });
    return {
      levels: rows,
      recommended:
        rows.filter((r) => r.meetsRequirement).sort((a, b) => b.usableTB - a.usableTB)[0]?.level ||
        "none meets both capacity and tolerance with these drives",
      warnings: [
        "RAID is not a backup: it does not protect against deletion, corruption or ransomware.",
        "Large RAID5 arrays carry a significant URE risk during rebuild: prefer RAID6/RAID10 for big drives.",
      ],
      note: "RAID10 guaranteed tolerance is 1 drive; surviving more depends on which mirror pairs fail.",
    };
  },
});
