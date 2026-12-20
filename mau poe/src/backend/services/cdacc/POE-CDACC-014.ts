import { defineService } from "../../core/service";
export interface IVRecord {
  id: string;
  assessmentId: string;
  verifierId: string;
  assessorId: string;
  sampledOn: string;
  method: "portfolio_review" | "observation" | "interview";
  outcome: "agreed" | "disagreed" | "amended";
  comments?: string;
  actionDueOn?: string;
  actionClosedOn?: string;
}
/** Internal verification records: verifier is independent of the assessor, outcome has reasons, disagreements carry a dated action, and each assessor's sampling rate meets the configured minimum. */
export default defineService<
  {
    assessments: Array<{ id: string; assessorId: string; decidedOn: string }>;
    records: IVRecord[];
    minSamplePct: number;
    asOf: string;
  },
  {
    problems: string[];
    perAssessor: Array<{
      assessorId: string;
      decisions: number;
      sampled: number;
      pct: number;
      meetsRate: boolean;
      disagreements: number;
    }>;
    openActions: string[];
    overdueActions: string[];
  }
>(
  {
    code: "POE-CDACC-014",
    name: "Support applicable internal verification records",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
  },
  ({ assessments, records, minSamplePct, asOf }) => {
    const problems: string[] = [];
    const byA = new Map(assessments.map((a) => [a.id, a]));
    const open: string[] = [];
    const over: string[] = [];
    for (const r of records) {
      const a = byA.get(r.assessmentId);
      if (!a) {
        problems.push(`${r.id}: assessment ${r.assessmentId} unknown`);
        continue;
      }
      if (r.verifierId === r.assessorId || r.verifierId === a.assessorId)
        problems.push(`${r.id}: verifier is not independent of the assessor`);
      if (r.assessorId !== a.assessorId)
        problems.push(`${r.id}: assessor does not match the assessment`);
      if (r.outcome !== "agreed" && !r.comments?.trim())
        problems.push(`${r.id}: ${r.outcome} needs written reasons`);
      if (r.sampledOn < a.decidedOn) problems.push(`${r.id}: sampled before the decision was made`);
      if (r.outcome !== "agreed" && !r.actionClosedOn) {
        open.push(r.id);
        if (!r.actionDueOn) problems.push(`${r.id}: open action has no due date`);
        else if (r.actionDueOn < asOf) over.push(r.id);
      }
    }
    const ids = [...new Set(assessments.map((a) => a.assessorId))].sort();
    const perAssessor = ids.map((id) => {
      const dec = assessments.filter((a) => a.assessorId === id);
      const s = new Set(
        records.filter((r) => dec.some((a) => a.id === r.assessmentId)).map((r) => r.assessmentId),
      );
      const pct = dec.length ? Math.round((s.size / dec.length) * 100) : 0;
      return {
        assessorId: id,
        decisions: dec.length,
        sampled: s.size,
        pct,
        meetsRate: pct >= minSamplePct,
        disagreements: records.filter((r) => r.assessorId === id && r.outcome !== "agreed").length,
      };
    });
    return { problems, perAssessor, openActions: open, overdueActions: over };
  },
);
