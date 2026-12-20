import { defineService } from "../../core/service";
/** Written assessment evidence: attempt is attributable (candidate, date, paper), timed within the allowed duration, marked against a scheme with per-question marks within the maximum, totals add up, and moderation sampling is flagged for borderline results. */
export default defineService<
  {
    paper: {
      id: string;
      maxMarks: number;
      passMark: number;
      durationMin: number;
      questions: Array<{ no: string; max: number }>;
    };
    attempt: {
      candidateId: string;
      startedAt: string;
      submittedAt: string;
      marks: Array<{ no: string; awarded: number }>;
      reportedTotal?: number;
      markedBy?: string;
      secondMarkedBy?: string;
    };
    borderlineBand?: number;
  },
  {
    totalAwarded: number;
    outcome: "pass" | "fail";
    problems: string[];
    overtimeMin: number;
    borderline: boolean;
    needsSecondMark: boolean;
  }
>(
  {
    code: "POE-CDACC-010",
    name: "Support written assessment evidence where required",
    roles: ["internal_assessor", "programme_coordinator", "qa_officer"],
  },
  ({ paper, attempt, borderlineBand = 3 }) => {
    const problems: string[] = [];
    const q = new Map(paper.questions.map((x) => [x.no, x.max]));
    let tot = 0;
    const seen = new Set<string>();
    for (const m of attempt.marks) {
      const max = q.get(m.no);
      if (max === undefined) {
        problems.push(`question ${m.no} is not on the paper`);
        continue;
      }
      if (seen.has(m.no)) problems.push(`question ${m.no} marked twice`);
      seen.add(m.no);
      if (m.awarded < 0 || m.awarded > max)
        problems.push(`question ${m.no}: ${m.awarded} is outside 0-${max}`);
      else tot += m.awarded;
    }
    for (const k of q.keys()) if (!seen.has(k)) problems.push(`question ${k} has no mark`);
    if (paper.questions.reduce((n, x) => n + x.max, 0) !== paper.maxMarks)
      problems.push("question maxima do not add up to the paper total");
    if (attempt.reportedTotal !== undefined && attempt.reportedTotal !== tot)
      problems.push(`reported total ${attempt.reportedTotal} differs from calculated ${tot}`);
    const mins = (Date.parse(attempt.submittedAt) - Date.parse(attempt.startedAt)) / 60000;
    if (mins < 0) problems.push("submitted before it started");
    const over = Math.max(0, Math.round(mins - paper.durationMin));
    if (over > 0) problems.push(`${over} minute(s) over the allowed ${paper.durationMin}`);
    if (!attempt.markedBy) problems.push("marker not recorded");
    const border = Math.abs(tot - paper.passMark) <= borderlineBand;
    const need = border && !attempt.secondMarkedBy;
    if (attempt.secondMarkedBy && attempt.secondMarkedBy === attempt.markedBy)
      problems.push("second marker must be a different person");
    return {
      totalAwarded: tot,
      outcome: tot >= paper.passMark ? "pass" : "fail",
      problems,
      overtimeMin: over,
      borderline: border,
      needsSecondMark: need,
    };
  },
);
