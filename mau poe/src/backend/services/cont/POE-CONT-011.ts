import { defineService } from "../../core/service";
export default defineService<
  {
    evidence: Array<{ id: string; collectedAt: string; status: string; criterionIds: string[] }>;
    granularity?: "week" | "month";
  },
  Array<{ period: string; added: number; cumulativeItems: number; cumulativeCriteria: number }>
>(
  { code: "POE-CONT-011", name: "Generate cumulative evidence records", roles: "any" },
  ({ evidence, granularity = "month" }) => {
    const key = (d: string) => {
      const x = new Date(d);
      if (granularity === "month") return x.toISOString().slice(0, 7);
      const day = (x.getUTCDay() + 6) % 7;
      return new Date(x.getTime() - day * 86400000).toISOString().slice(0, 10);
    };
    const ev = evidence
      .filter((e) => !["withdrawn", "superseded", "rejected"].includes(e.status))
      .sort((a, b) => a.collectedAt.localeCompare(b.collectedAt));
    const periods = [...new Set(ev.map((e) => key(e.collectedAt)))];
    const seenC = new Set<string>();
    let total = 0;
    return periods.map((p) => {
      const here = ev.filter((e) => key(e.collectedAt) === p);
      here.forEach((e) => e.criterionIds.forEach((c) => seenC.add(c)));
      total += here.length;
      return {
        period: p,
        added: here.length,
        cumulativeItems: total,
        cumulativeCriteria: seenC.size,
      };
    });
  },
);
