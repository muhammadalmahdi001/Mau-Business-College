import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    report: {
      authorName: string;
      authorRole: string;
      relationshipToLearner: string;
      contact: string;
      contactVerified: boolean;
      periodObserved: { from: string; to: string };
      criteriaAddressed: string[];
      narrative: string;
      structuredRatings?: Array<{
        criterionId: string;
        rating: "not_observed" | "observed_partially" | "observed_fully";
      }>;
      declaration: boolean;
    };
    learnerId: string;
  },
  { usable: boolean; problems: string[]; weight: "corroborating"; mayDetermineCompetence: false }
>(
  {
    code: "POE-ASMT-015",
    name: "Support third-party reports where appropriate",
    roles: ["internal_assessor", "rpl_assessor", "trainer"],
  },
  ({ report: r }) => {
    const p = new Problems();
    p.check(r.contactVerified, "author contact must be verified by staff");
    p.check(
      !/parent|mother|father|brother|sister|spouse|family/i.test(r.relationshipToLearner),
      "reports from relatives are not accepted",
    );
    p.check(r.periodObserved.to >= r.periodObserved.from, "observation period invalid");
    p.check(r.criteriaAddressed.length > 0, "criteria addressed required");
    p.check(words(r.narrative) >= 40, "narrative needs 40+ words");
    p.check(r.declaration, "declaration of accuracy required");
    for (const s of r.structuredRatings ?? [])
      p.check(
        r.criteriaAddressed.includes(s.criterionId),
        `${s.criterionId}: rated but not listed as addressed`,
      );
    return {
      usable: p.ok,
      problems: p.list,
      weight: "corroborating" as const,
      mayDetermineCompetence: false as const,
    };
  },
);
