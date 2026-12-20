import { defineService } from "../../core/service";
export default defineService<
  {
    questions: Array<{ id: string; max: number }>;
    marker1: Record<string, number>;
    marker2?: Record<string, number>;
    passMarkPct: number;
    maxVariancePct?: number;
  },
  {
    total: number;
    max: number;
    pct: number;
    passed: boolean | null;
    needsThirdMarker: boolean;
    disputedQuestions: string[];
    problems: string[];
  }
>(
  {
    code: "POE-ASMT-011",
    name: "Support written knowledge assessment",
    roles: ["trainer", "internal_assessor", "rpl_assessor"],
  },
  ({ questions, marker1, marker2, passMarkPct, maxVariancePct = 10 }) => {
    const problems: string[] = [];
    const max = questions.reduce((a, q) => a + q.max, 0);
    const dispute: string[] = [];
    for (const q of questions) {
      const m = marker1[q.id];
      if (m === undefined) problems.push(`${q.id}: unmarked`);
      else if (m < 0 || m > q.max) problems.push(`${q.id}: mark outside 0-${q.max}`);
      if (
        marker2 &&
        marker2[q.id] !== undefined &&
        m !== undefined &&
        (Math.abs(marker2[q.id] - m) / q.max) * 100 > maxVariancePct
      )
        dispute.push(q.id);
    }
    const final = (q: { id: string }) =>
      marker2 && marker2[q.id] !== undefined && marker1[q.id] !== undefined
        ? (marker1[q.id] + marker2[q.id]) / 2
        : (marker1[q.id] ?? 0);
    const total = Math.round(questions.reduce((a, q) => a + final(q), 0) * 100) / 100;
    const pct = max ? Math.round((total / max) * 1000) / 10 : 0;
    return {
      total,
      max,
      pct,
      passed: problems.length || dispute.length ? null : pct >= passMarkPct,
      needsThirdMarker: dispute.length > 0,
      disputedQuestions: dispute,
      problems,
    };
  },
);
