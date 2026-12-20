import { defineService } from "../../core/service";
export default defineService<
  {
    decisions: Array<{ id: string; evidenceIds: string[]; status: string }>;
    evidence: Array<{ id: string; status: string; sha256?: string }>;
    snapshotEvidenceIds?: string[];
  },
  {
    problems: Array<{ decisionId: string; issue: string; evidenceId?: string }>;
    orphanedDecisions: string[];
    traceablePct: number;
  }
>(
  {
    code: "POE-AUD-014",
    name: "Maintain traceable references between evidence and decisions",
    roles: ["qa_officer", "auditor", "internal_verifier", "system_admin"],
  },
  ({ decisions, evidence, snapshotEvidenceIds }) => {
    const ev = new Map(evidence.map((e) => [e.id, e]));
    const problems: Array<{ decisionId: string; issue: string; evidenceId?: string }> = [];
    const orphan: string[] = [];
    for (const d of decisions) {
      if (!d.evidenceIds.length) {
        orphan.push(d.id);
        problems.push({ decisionId: d.id, issue: "decision cites no evidence" });
        continue;
      }
      for (const id of d.evidenceIds) {
        const e = ev.get(id);
        if (!e)
          problems.push({ decisionId: d.id, issue: "cited evidence not found", evidenceId: id });
        else {
          if (["withdrawn", "rejected"].includes(e.status) && d.status !== "recommended")
            problems.push({
              decisionId: d.id,
              issue: `final decision relies on ${e.status} evidence`,
              evidenceId: id,
            });
          if (!e.sha256)
            problems.push({
              decisionId: d.id,
              issue: "cited evidence has no recorded hash",
              evidenceId: id,
            });
          if (snapshotEvidenceIds && !snapshotEvidenceIds.includes(id))
            problems.push({
              decisionId: d.id,
              issue: "cited evidence is not in the submitted snapshot",
              evidenceId: id,
            });
        }
      }
    }
    const bad = new Set(problems.map((p) => p.decisionId));
    return {
      problems,
      orphanedDecisions: orphan,
      traceablePct: decisions.length
        ? Math.round(((decisions.length - bad.size) / decisions.length) * 1000) / 10
        : 100,
    };
  },
);
