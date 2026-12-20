import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    finding: {
      subjectKind: "portfolio" | "evidence" | "decision" | "assessor";
      subjectId: string;
      category: string;
      severity: "minor" | "major" | "critical";
      description: string;
      evidenceRefs: string[];
      criterionRef?: string;
    };
    verifierId: string;
  },
  {
    record: {
      id: string;
      subjectKind: string;
      subjectId: string;
      category: string;
      severity: string;
      description: string;
      evidenceRefs: string[];
      recordedBy: string;
      at: string;
      status: "open";
      separateFromOutcome: true;
    };
  }
>(
  {
    code: "POE-VER-011",
    name: "Record verifier findings",
    roles: ["internal_verifier", "external_verifier", "qa_officer"],
    covers: ["POE-VER-029"],
  },
  ({ finding: f, verifierId }, ctx) => {
    ensure(ctx.actor.id === verifierId, "finding must be recorded by the verifier");
    ensure(f.description.trim().length >= 30, "describe the finding (30+ characters)");
    ensure(f.evidenceRefs.length > 0, "cite what the finding is based on");
    return {
      record: {
        id: `F-${f.subjectKind}-${f.subjectId}-${f.category}`.replace(/\s+/g, "_").slice(0, 80),
        subjectKind: f.subjectKind,
        subjectId: f.subjectId,
        category: f.category,
        severity: f.severity,
        description: f.description.trim(),
        evidenceRefs: f.evidenceRefs,
        recordedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        status: "open" as const,
        separateFromOutcome: true as const,
      },
    };
  },
);
