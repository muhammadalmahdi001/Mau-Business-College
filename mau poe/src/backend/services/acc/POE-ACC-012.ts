import { defineService } from "../../core/service";
export default defineService<
  {
    request: {
      evidenceKind: string;
      alternativeKind: string;
      criterionIds: string[];
      reason: string;
    };
    approval?: { approvedBy: string; accommodationRef: string };
    allowedAlternatives: Record<string, string[]>;
    criteriaRequiringDirectObservation: string[];
  },
  { permitted: boolean; reasons: string[]; mustBeAssessorObserved: boolean }
>(
  {
    code: "POE-ACC-012",
    name: "Support alternative evidence formats where authorised",
    roles: ["internal_assessor", "programme_coordinator", "student"],
  },
  ({ request: r, approval, allowedAlternatives, criteriaRequiringDirectObservation }) => {
    const why: string[] = [];
    if (!approval) why.push("alternative format needs an approved accommodation");
    if (!(allowedAlternatives[r.evidenceKind] ?? []).includes(r.alternativeKind))
      why.push(`${r.alternativeKind} is not an allowed alternative to ${r.evidenceKind}`);
    if (r.reason.trim().length < 15) why.push("reason required");
    const direct = r.criterionIds.filter((c) => criteriaRequiringDirectObservation.includes(c));
    return { permitted: !why.length, reasons: why, mustBeAssessorObserved: direct.length > 0 };
  },
);
