import { defineService } from "../../core/service";
export default defineService<
  {
    tasks: Array<{ id: string; method: string; criterionIds: string[] }>;
    criteria: Array<{ id: string; code: string }>;
  },
  {
    matrix: Array<{ criterionId: string; code: string; byMethod: Record<string, string[]> }>;
    unassessed: string[];
    singleMethod: string[];
  }
>(
  {
    code: "POE-ASMT-023",
    name: "Support assessment evidence matrices",
    roles: ["trainer", "internal_assessor", "qa_officer", "internal_verifier"],
    covers: ["POE-ASMT-024", "POE-ASMT-007", "POE-ASMT-008"],
  },
  ({ tasks, criteria }) => {
    const matrix = criteria.map((c) => {
      const by: Record<string, string[]> = {};
      for (const t of tasks) if (t.criterionIds.includes(c.id)) (by[t.method] ??= []).push(t.id);
      return { criterionId: c.id, code: c.code, byMethod: by };
    });
    return {
      matrix,
      unassessed: matrix.filter((m) => !Object.keys(m.byMethod).length).map((m) => m.code),
      singleMethod: matrix.filter((m) => Object.keys(m.byMethod).length === 1).map((m) => m.code),
    };
  },
);
