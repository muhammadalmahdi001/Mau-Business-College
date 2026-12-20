import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    guide: {
      taskId: string;
      evidenceToLookFor: Array<{ criterionId: string; indicators: string[] }>;
      criticalAspects: string[];
      benchmarkAnswers?: Array<{ questionId: string; points: string[] }>;
      confidentialMarked: boolean;
      safetyBriefing: string;
      moderationNotes?: string;
    };
    criterionIds: string[];
  },
  { valid: boolean; problems: string[]; criteriaWithoutIndicators: string[] }
>(
  {
    code: "POE-ASMT-005",
    name: "Record assessor instructions",
    roles: ["trainer", "internal_assessor", "qa_officer", "internal_verifier"],
  },
  ({ guide: g, criterionIds }) => {
    const p = new Problems();
    const have = new Map(g.evidenceToLookFor.map((e) => [e.criterionId, e.indicators]));
    const missing = criterionIds.filter((c) => !have.get(c)?.length);
    p.check(!missing.length, `no indicators for: ${missing.join(", ")}`);
    p.check(g.confidentialMarked, "assessor guides must be marked confidential");
    p.check(words(g.safetyBriefing) >= 8, "safety briefing instructions required");
    p.check(g.criticalAspects.length > 0, "list the critical aspects of competence");
    for (const b of g.benchmarkAnswers ?? [])
      p.check(b.points.length >= 2, `${b.questionId}: benchmark answer needs at least 2 points`);
    return { valid: p.ok, problems: p.list, criteriaWithoutIndicators: missing };
  },
);
