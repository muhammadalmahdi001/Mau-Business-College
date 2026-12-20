import { defineService, ensure } from "../../core/service";

export interface MarkedQuestion {
  id: string;
  max: number;
  awarded: number;
  comment?: string;
}
export interface MarkedScriptInput {
  questions: MarkedQuestion[];
  recordedTotal?: number;
  secondMarkTotal?: number;
  tolerancePct?: number;
  passMarkPct?: number;
}
export interface MarkedScriptOutput {
  awarded: number;
  max: number;
  pct: number;
  totalMatchesRecord: boolean;
  feedbackGaps: string[];
  problems: string[];
  moderation: { differencePct: number; withinTolerance: boolean } | null;
  indicative: "at_or_above_pass_mark" | "below_pass_mark" | "no_pass_mark";
}

/** Verifies marked-script arithmetic, flags lost marks that carry no feedback, and compares an optional second mark. */
export default defineService<MarkedScriptInput, MarkedScriptOutput>(
  {
    code: "POE-EVID-018",
    name: "Capture relevant marked scripts and feedback",
    roles: ["trainer", "internal_assessor", "internal_verifier"],
  },
  ({ questions, recordedTotal, secondMarkTotal, tolerancePct = 5, passMarkPct }) => {
    ensure(questions.length > 0, "a marked script needs at least one question");
    const problems: string[] = [];
    for (const q of questions) {
      if (q.max <= 0) problems.push(`${q.id}: maximum mark must be positive`);
      if (q.awarded < 0 || q.awarded > q.max)
        problems.push(`${q.id}: awarded ${q.awarded} is outside 0..${q.max}`);
      if (Math.round(q.awarded * 2) !== q.awarded * 2)
        problems.push(`${q.id}: marks must be in steps of 0.5`);
    }
    const awarded = questions.reduce((a, q) => a + q.awarded, 0);
    const max = questions.reduce((a, q) => a + q.max, 0);
    const pct = max > 0 ? Math.round((awarded / max) * 1000) / 10 : 0;
    const totalMatchesRecord =
      recordedTotal === undefined ? true : Math.abs(recordedTotal - awarded) < 1e-9;
    if (!totalMatchesRecord)
      problems.push(
        `recorded total ${recordedTotal} does not equal the sum of question marks ${awarded}`,
      );
    const feedbackGaps = questions
      .filter((q) => q.awarded < q.max && !(q.comment ?? "").trim())
      .map((q) => q.id);
    const moderation =
      secondMarkTotal === undefined || max === 0
        ? null
        : (() => {
            const d = Math.round((Math.abs(secondMarkTotal - awarded) / max) * 1000) / 10;
            return { differencePct: d, withinTolerance: d <= tolerancePct };
          })();
    const indicative =
      passMarkPct === undefined
        ? "no_pass_mark"
        : pct >= passMarkPct
          ? "at_or_above_pass_mark"
          : "below_pass_mark";
    return {
      awarded,
      max,
      pct,
      totalMatchesRecord,
      feedbackGaps,
      problems,
      moderation,
      indicative,
    };
  },
);
