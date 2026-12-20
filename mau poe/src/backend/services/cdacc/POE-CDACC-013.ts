import { defineService } from "../../core/service";
export default defineService<
  {
    unitDecisions: Array<{
      unitCode: string;
      learners: number;
      competent: number;
      notYet: number;
      deferred: number;
    }>;
    observationsRecorded: number;
    questioningRecords: number;
    issuesNoted: string[];
    assessorId: string;
    declarationSigned: boolean;
  },
  {
    report: {
      totalLearners: number;
      competentPct: number;
      byUnit: Array<{ unitCode: string; competentPct: number }>;
      observationsRecorded: number;
      questioningRecords: number;
      issuesNoted: string[];
    };
    valid: boolean;
    problems: string[];
  }
>(
  {
    code: "POE-CDACC-013",
    name: "Support applicable internal assessor reports",
    roles: ["internal_assessor"],
  },
  ({ unitDecisions, observationsRecorded, questioningRecords, issuesNoted, declarationSigned }) => {
    const problems: string[] = [];
    if (!declarationSigned) problems.push("assessor declaration not signed");
    for (const u of unitDecisions)
      if (u.competent + u.notYet + u.deferred !== u.learners)
        problems.push(
          `${u.unitCode}: outcomes (${u.competent + u.notYet + u.deferred}) do not add up to learners (${u.learners})`,
        );
    const learners = unitDecisions.reduce((a, u) => a + u.learners, 0);
    const comp = unitDecisions.reduce((a, u) => a + u.competent, 0);
    return {
      report: {
        totalLearners: learners,
        competentPct: learners ? Math.round((comp / learners) * 1000) / 10 : 0,
        byUnit: unitDecisions.map((u) => ({
          unitCode: u.unitCode,
          competentPct: u.learners ? Math.round((u.competent / u.learners) * 1000) / 10 : 0,
        })),
        observationsRecorded,
        questioningRecords,
        issuesNoted,
      },
      valid: !problems.length,
      problems,
    };
  },
);
