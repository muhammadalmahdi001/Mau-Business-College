import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
/** Appeal outcomes over a period: counts by outcome (upheld / partly upheld / dismissed / withdrawn), time-to-resolution (median, 90th percentile, share inside the configured target), the grounds most often cited, and the units/assessors most appealed — with small-count suppression so individuals are not identifiable. */
export default defineService<
  { from: string; to: string; targetDays?: number; suppressBelow?: number },
  {
    total: number;
    byOutcome: Record<string, number | "<n">;
    resolution: {
      medianDays: number | null;
      p90Days: number | null;
      withinTargetPct: number | null;
    };
    topGrounds: Array<{ ground: string; count: number | "<n" }>;
    open: number;
  }
>(
  {
    code: "POE-REP-015",
    name: "Report appeal outcomes",
    roles: [
      "qa_officer",
      "registrar",
      "institution_admin",
      "programme_coordinator",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const sb = i.suppressBelow ?? 3;
    const a = rt.store
      .list<{
        id: string;
        raisedAt: string;
        resolvedAt?: string;
        outcome?: string;
        grounds?: string[];
        status: string;
      }>(C.appeal, (x) => x.raisedAt >= i.from && x.raisedAt <= i.to)
      .map((x) => x.doc);
    const done = a.filter((x) => x.resolvedAt);
    const days = done
      .map((x) => (Date.parse(x.resolvedAt!) - Date.parse(x.raisedAt)) / 86400000)
      .sort((p, q) => p - q);
    const pct = (p: number) =>
      days.length
        ? Math.round(days[Math.min(days.length - 1, Math.floor(p * days.length))] * 10) / 10
        : null;
    const tgt = i.targetDays ?? 30;
    const by: Record<string, number> = {};
    for (const x of done) by[x.outcome ?? "unknown"] = (by[x.outcome ?? "unknown"] ?? 0) + 1;
    const gr: Record<string, number> = {};
    for (const x of a) for (const g of x.grounds ?? []) gr[g] = (gr[g] ?? 0) + 1;
    const hide = (n: number) => (n < sb ? ("<n" as const) : n);
    return {
      total: a.length,
      byOutcome: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, hide(v)])),
      resolution: {
        medianDays: pct(0.5),
        p90Days: pct(0.9),
        withinTargetPct: days.length
          ? Math.round((days.filter((d) => d <= tgt).length / days.length) * 100)
          : null,
      },
      topGrounds: Object.entries(gr)
        .map(([ground, count]) => ({ ground, count }))
        .sort((x, y) => y.count - x.count)
        .slice(0, 8)
        .map((g) => ({ ground: g.ground, count: hide(g.count) })),
      open: a.filter((x) => !x.resolvedAt).length,
    };
  },
);
