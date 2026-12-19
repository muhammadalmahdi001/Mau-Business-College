import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
export default svc({
  id: "ICTL-009",
  lab: "ICTL",
  title: "Computer performance diagnosis",
  summary:
    "Interprets synthetic system metrics against thresholds, identifies the bottleneck (CPU, memory/swap, disk, network) and the offending process with a concrete corrective action.",
  fields: [
    f("metrics", "json", {
      cpuPct: 38,
      memPct: 96,
      swapPct: 71,
      diskBusyPct: 98,
      diskQueue: 14,
      diskFreePct: 12,
      netUtilPct: 5,
      loadAvg: 2.1,
      cores: 4,
    }),
    f("processes", "json", [
      { name: "chrome", cpu: 12, memMb: 3100 },
      { name: "backupd", cpu: 4, memMb: 400, diskMbps: 140 },
      { name: "office", cpu: 6, memMb: 900 },
    ]),
  ],
  run(i) {
    const m = i.metrics,
      F = [];
    const add = (res, sev, why, fix) => F.push({ resource: res, severity: sev, why, fix });
    if (m.cpuPct > 85)
      add(
        "CPU",
        "high",
        `CPU ${m.cpuPct}%`,
        "Identify top CPU process; consider scheduling or upgrade",
      );
    if (m.loadAvg > m.cores * 1.5)
      add("CPU", "high", `Load ${m.loadAvg} on ${m.cores} cores`, "Too many runnable tasks");
    if (m.memPct > 90 && m.swapPct > 25)
      add(
        "Memory",
        "high",
        `RAM ${m.memPct}% and swap ${m.swapPct}% → thrashing`,
        "Close heavy apps or add RAM",
      );
    else if (m.memPct > 90) add("Memory", "medium", `RAM ${m.memPct}%`, "Check memory leaks");
    if (m.diskBusyPct > 90 || m.diskQueue > 8)
      add(
        "Disk",
        "high",
        `Disk busy ${m.diskBusyPct}%, queue ${m.diskQueue}`,
        "Pause backup/indexing, move to SSD",
      );
    if (m.diskFreePct < 15)
      add(
        "Disk space",
        m.diskFreePct < 5 ? "high" : "medium",
        `${m.diskFreePct}% free`,
        "Clean up, extend volume",
      );
    if (m.netUtilPct > 85)
      add("Network", "medium", `Link ${m.netUtilPct}% utilised`, "Find top talker");
    const top = (k) => [...i.processes].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0];
    const ranked = F.sort((a, b) => (b.severity === "high") - (a.severity === "high"));
    const memHog = top("memMb"),
      diskHog = top("diskMbps");
    return {
      bottleneck: ranked[0]?.resource || "none (system healthy)",
      findings: ranked,
      suspects: {
        memory: memHog?.name,
        disk: diskHog?.diskMbps ? diskHog.name : undefined,
        cpu: top("cpu")?.name,
      },
      healthy: F.length === 0,
    };
  },
});
