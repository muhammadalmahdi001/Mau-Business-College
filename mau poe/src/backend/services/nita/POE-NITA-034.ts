import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      id: string;
      area: string;
      required: boolean;
      status: "ready" | "partial" | "not_ready";
      evidenceRef?: string;
      checkedOn?: string;
    }>;
    testDate: string;
    maxEvidenceAgeDays?: number;
  },
  {
    ready: boolean;
    scorePct: number;
    blockers: string[];
    staleEvidence: string[];
    byArea: Record<string, { ready: number; total: number }>;
  }
>(
  {
    code: "POE-NITA-034",
    name: "Support testing-centre readiness records",
    roles: ["centre_manager", "qa_officer", "programme_coordinator"],
    covers: ["POE-NITA-035", "POE-NITA-036"],
  },
  ({ items, testDate, maxEvidenceAgeDays = 30 }) => {
    const byArea: Record<string, { ready: number; total: number }> = {};
    const blockers: string[] = [];
    const stale: string[] = [];
    let pts = 0;
    for (const i of items) {
      const a = (byArea[i.area] ??= { ready: 0, total: 0 });
      a.total++;
      if (i.status === "ready") a.ready++;
      pts += i.status === "ready" ? 1 : i.status === "partial" ? 0.5 : 0;
      if (i.required && i.status !== "ready") blockers.push(`${i.id} (${i.area}): ${i.status}`);
      if (i.status === "ready" && (!i.evidenceRef || !i.checkedOn))
        blockers.push(`${i.id}: readiness claimed without evidence reference and date`);
      if (
        i.checkedOn &&
        (Date.parse(testDate) - Date.parse(i.checkedOn)) / 86400000 > maxEvidenceAgeDays
      )
        stale.push(i.id);
    }
    return {
      ready: !blockers.length && !stale.length,
      scorePct: items.length ? Math.round((pts / items.length) * 1000) / 10 : 0,
      blockers,
      staleEvidence: stale,
      byArea,
    };
  },
);
