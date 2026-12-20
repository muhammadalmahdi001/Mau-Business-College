import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { DAY_MS, queueNotification, type PortfolioDoc, type StaffDoc } from "../../runtime/domain";

export interface Tier {
  afterDays: number;
  audience: "learner" | "trainer" | "coordinator";
  template: string;
}
export const DEFAULT_TIERS: Tier[] = [
  { afterDays: 14, audience: "learner", template: "nudge.learner" },
  { afterDays: 30, audience: "trainer", template: "nudge.trainer" },
  { afterDays: 60, audience: "coordinator", template: "nudge.coordinator" },
];

/** Which tiers apply after `idleDays` of inactivity: only the HIGHEST reached tier fires, and each tier fires once per idle spell. */
export function tierFor(idleDays: number, tiers: Tier[] = DEFAULT_TIERS): Tier | null {
  return (
    [...tiers].sort((a, b) => b.afterDays - a.afterDays).find((t) => idleDays >= t.afterDays) ??
    null
  );
}

export default defineService<
  { tiers?: Tier[] },
  { nudged: Array<{ portfolioId: string; idleDays: number; audience: string }>; examined: number }
>(
  {
    code: "POE-AUTO-016",
    name: "Nudge dormant learners with escalating audiences",
    roles: ["system_admin", "institution_admin", "programme_coordinator"],
  },
  ({ tiers = DEFAULT_TIERS }, ctx) => {
    const rt = needRt(ctx);
    ensure(
      tiers.every((t) => t.afterDays > 0),
      "tier thresholds must be positive",
    );
    const now = ctx.now();
    const nudged: Array<{ portfolioId: string; idleDays: number; audience: string }> = [];
    let examined = 0;
    const coordinators = rt.store
      .list<StaffDoc>(C.staff, (s) => s.active && s.roles.includes("programme_coordinator"))
      .map((s) => s.doc.id);
    for (const { doc: p } of rt.store.list<PortfolioDoc>(
      C.portfolio,
      (x) => x.state === "active",
    )) {
      examined++;
      const last = p.lastActivityAt ?? p.createdAt;
      const idle = Math.floor((now.getTime() - Date.parse(last)) / DAY_MS);
      const t = tierFor(idle, tiers);
      if (!t) continue;
      const to =
        t.audience === "learner"
          ? [p.learnerId]
          : t.audience === "trainer"
            ? p.trainerId
              ? [p.trainerId]
              : []
            : coordinators;
      let any = false;
      for (const r of to)
        if (
          queueNotification(
            rt.store,
            {
              to: r,
              channel: "email",
              template: t.template,
              vars: { portfolioId: p.id, idleDays: String(idle) },
              dedupeKey: `dormant:${p.id}:${last.slice(0, 10)}:${t.afterDays}:${r}`,
            },
            now.toISOString(),
          ).queued
        )
          any = true;
      if (any) nudged.push({ portfolioId: p.id, idleDays: idle, audience: t.audience });
    }
    return { nudged, examined };
  },
);
