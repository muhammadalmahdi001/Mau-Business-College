import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
/** Subsystem health report built from the recorded probe history: current status per probe, how long each has been failing, availability over the window, and trend (last 5 vs previous 5). */
export default defineService<
  { windowHours?: number },
  {
    overall: "healthy" | "degraded" | "down" | "unknown";
    probes: Array<{
      name: string;
      status: string;
      failingForMin: number | null;
      availabilityPct: number;
      samples: number;
      trend: "improving" | "worsening" | "stable";
    }>;
    since: string;
    samples: number;
  }
>(
  {
    code: "POE-ADM-022",
    name: "Support subsystem health reporting",
    roles: ["institution_admin", "system_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const win = (i.windowHours ?? 24) * 3600_000;
    const since = new Date(ctx.now().getTime() - win).toISOString();
    const rows = rt.store
      .list<{ at: string; probes: Array<{ name: string; ok: boolean; detail?: string }> }>(
        C.health,
        (h) => h.at >= since,
      )
      .map((x) => x.doc)
      .sort((a, b) => a.at.localeCompare(b.at));
    const names = [...new Set(rows.flatMap((r) => (r.probes ?? []).map((p) => p.name)))].sort();
    const probes = names.map((n) => {
      const s = rows
        .map((r) => ({ at: r.at, ok: (r.probes ?? []).find((p) => p.name === n)?.ok }))
        .filter((x): x is { at: string; ok: boolean } => x.ok !== undefined);
      const up = s.filter((x) => x.ok).length;
      let fail: number | null = null;
      const last = s[s.length - 1];
      if (last && !last.ok) {
        let k = s.length - 1;
        while (k > 0 && !s[k - 1].ok) k--;
        fail = Math.round((Date.parse(last.at) - Date.parse(s[k].at)) / 60000);
      }
      const rate = (a: typeof s) => (a.length ? a.filter((x) => x.ok).length / a.length : 1);
      const recent = rate(s.slice(-5));
      const prev = rate(s.slice(-10, -5));
      return {
        name: n,
        status: !last ? "unknown" : last.ok ? "ok" : "failing",
        failingForMin: fail,
        availabilityPct: s.length ? Math.round((up / s.length) * 1000) / 10 : 0,
        samples: s.length,
        trend:
          s.length < 6
            ? ("stable" as const)
            : recent > prev
              ? ("improving" as const)
              : recent < prev
                ? ("worsening" as const)
                : ("stable" as const),
      };
    });
    const failing = probes.filter((p) => p.status === "failing").length;
    return {
      overall: !probes.length
        ? "unknown"
        : failing === 0
          ? "healthy"
          : failing >= Math.ceil(probes.length / 2)
            ? "down"
            : "degraded",
      probes,
      since,
      samples: rows.length,
    };
  },
);
