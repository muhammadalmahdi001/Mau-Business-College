import { defineService } from "../../core/service";
export default defineService<
  {
    sections: Array<{
      name: string;
      weight: number;
      score: number;
      max: number;
      sectionPassPct?: number;
    }>;
    overallPassPct: number;
  },
  { overallPct: number; passed: boolean; failedSections: string[]; problems: string[] }
>(
  {
    code: "POE-NITA-025",
    name: "Support applicable oral and theoretical assessment records",
    roles: ["internal_assessor", "trainer"],
  },
  ({ sections, overallPassPct }) => {
    const problems: string[] = [];
    const w = sections.reduce((a, s) => a + s.weight, 0);
    if (Math.abs(w - 100) > 0.01) problems.push(`weights total ${w}, expected 100`);
    let total = 0;
    const failed: string[] = [];
    for (const s of sections) {
      if (s.score < 0 || s.score > s.max || s.max <= 0) {
        problems.push(`${s.name}: invalid score`);
        continue;
      }
      const pct = (s.score / s.max) * 100;
      total += (pct * s.weight) / 100;
      if (s.sectionPassPct !== undefined && pct < s.sectionPassPct) failed.push(s.name);
    }
    const o = Math.round(total * 10) / 10;
    return {
      overallPct: o,
      passed: !problems.length && !failed.length && o >= overallPassPct,
      failedSections: failed,
      problems,
    };
  },
);
