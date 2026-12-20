import { defineService } from "../../core/service";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[]; verifiedEvidenceIds: string[] },
  {
    gaps: Array<{ criterionId: string; code: string; gapType: "no_evidence" | "unverified_only" }>;
    supplementaryActions: Array<{
      criterionId: string;
      suggested: "interview" | "practical_challenge" | "document_verification";
    }>;
  }
>(
  {
    code: "POE-RPL-008",
    name: "Identify evidence gaps",
    roles: ["rpl_assessor", "internal_assessor", "programme_coordinator"],
    covers: ["POE-RPL-007", "POE-RPL-014"],
  },
  ({ criteria, evidence, verifiedEvidenceIds }) => {
    const ver = new Set(verifiedEvidenceIds);
    const gaps: Array<{
      criterionId: string;
      code: string;
      gapType: "no_evidence" | "unverified_only";
    }> = [];
    const act: Array<{
      criterionId: string;
      suggested: "interview" | "practical_challenge" | "document_verification";
    }> = [];
    for (const c of criteria.filter((x) => x.required)) {
      const ev = evidence.filter(
        (e) => e.criterionIds.includes(c.id) && ["submitted", "accepted"].includes(e.status),
      );
      if (!ev.length) {
        gaps.push({ criterionId: c.id, code: c.code, gapType: "no_evidence" });
        act.push({ criterionId: c.id, suggested: "practical_challenge" });
      } else if (!ev.some((e) => ver.has(e.id))) {
        gaps.push({ criterionId: c.id, code: c.code, gapType: "unverified_only" });
        act.push({
          criterionId: c.id,
          suggested: ev.some((e) => e.kind === "work_sample")
            ? "interview"
            : "document_verification",
        });
      }
    }
    return { gaps, supplementaryActions: act };
  },
);
