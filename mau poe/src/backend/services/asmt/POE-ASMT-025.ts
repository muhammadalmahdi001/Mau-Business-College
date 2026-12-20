import { defineService } from "../../core/service";
export default defineService<
  { criteria: Array<{ id: string; weight?: number }>; expectedTotal?: number; tolerance?: number },
  { ok: boolean; total: number; problems: string[]; normalised?: Record<string, number> }
>(
  {
    code: "POE-ASMT-025",
    name: "Support performance-criteria weighting where specified",
    roles: ["internal_assessor", "qa_officer", "programme_coordinator"],
  },
  ({ criteria, expectedTotal = 100, tolerance = 0.01 }) => {
    const p: string[] = [];
    const w = criteria.filter((c) => c.weight !== undefined);
    if (w.length && w.length !== criteria.length)
      p.push("either all or no criteria must carry weights");
    if (w.some((c) => (c.weight as number) <= 0)) p.push("weights must be positive");
    const total = w.reduce((a, c) => a + (c.weight as number), 0);
    if (w.length && Math.abs(total - expectedTotal) > tolerance)
      p.push(`weights sum to ${total}, expected ${expectedTotal}`);
    return {
      ok: !p.length,
      total,
      problems: p,
      normalised:
        w.length && !p.length
          ? Object.fromEntries(w.map((c) => [c.id, (c.weight as number) / total]))
          : undefined,
    };
  },
);
