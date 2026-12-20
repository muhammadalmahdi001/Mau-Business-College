import { defineService } from "../../core/service";
export default defineService<
  {
    links: Array<{
      activityKind: string;
      criterionIds: string[];
      approvedBy?: string;
      requiresAssessorReview: boolean;
    }>;
    criteria: Array<{ id: string; code: string; required: boolean }>;
  },
  {
    valid: boolean;
    problems: string[];
    criteriaOnlyEvidencedBySimulation: string[];
    unlinkedRequiredCriteria: string[];
  }
>(
  {
    code: "POE-VBL-002",
    name: "Link VBL practical activities to competency criteria",
    roles: ["programme_coordinator", "qa_officer", "internal_assessor"],
  },
  ({ links, criteria }) => {
    const ids = new Set(criteria.map((c) => c.id));
    const problems: string[] = [];
    for (const l of links) {
      if (!l.approvedBy) problems.push(`${l.activityKind}: link not approved`);
      for (const c of l.criterionIds)
        if (!ids.has(c)) problems.push(`${l.activityKind}: unknown criterion ${c}`);
      if (!l.requiresAssessorReview)
        problems.push(`${l.activityKind}: simulation links must require assessor review`);
    }
    const linked = new Set(links.flatMap((l) => l.criterionIds));
    return {
      valid: !problems.length,
      problems,
      criteriaOnlyEvidencedBySimulation: criteria
        .filter((c) => linked.has(c.id))
        .map((c) => c.code),
      unlinkedRequiredCriteria: criteria
        .filter((c) => c.required && !linked.has(c.id))
        .map((c) => c.code),
    };
  },
);
